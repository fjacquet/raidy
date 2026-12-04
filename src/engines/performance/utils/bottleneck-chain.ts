/**
 * Bottleneck identification for performance calculations.
 *
 * Identifies the limiting factor in storage performance by comparing:
 * 1. Media limit (drive IOPS/bandwidth)
 * 2. Controller limit (HBA/RAID controller throughput)
 * 3. Bus limit (PCIe interface bandwidth)
 * 4. Network limit (storage network throughput)
 *
 * Reports which layer binds and marks layers accordingly.
 */

import type { NetworkSpeed, PCIeGen, PCIeLanes } from '@/types/config'
import type { BottleneckLayer, BottleneckStatus } from '@/types/results'
import type {
  BeeGfsOptions,
  LustreOptions,
  TopologyType,
  VsanEsaTopology,
  VsanOptions,
  VsanOsaTopology,
} from '@/types/topology'

/** Every vSAN topology level — used to key the egress table exhaustively. */
type VsanLevel = VsanOsaTopology | VsanEsaTopology

/**
 * Identify performance bottleneck from layer array.
 *
 * Finds the layer with minimum throughput/IOPS, marks it as bottleneck,
 * and calculates utilization percentages for all layers.
 *
 * Mutates the layers array by setting isBottleneck and utilization.
 *
 * Returns DATA, not a sentence (#139). It used to build
 * `"Bottleneck: Controller (8000 MB/s)"` in English and hand it straight to the dashboard and the
 * export. An engine cannot translate — `src/engines/**` is pure functions with no i18n — so it now
 * says what it found and each render site writes the prose.
 *
 * @param layers - Array of bottleneck layers (media, controller, bus, network)
 * @returns Which layer binds and at what figure, or `{ kind: 'none' }`
 *
 * @example
 * const layers = [
 *   { name: 'Media', throughputMBs: 12000, iops: 100000, isBottleneck: false, utilization: 0 },
 *   { name: 'Controller', throughputMBs: 8000, iops: 80000, isBottleneck: false, utilization: 0 },
 *   { name: 'PCIe', throughputMBs: 10000, iops: 120000, isBottleneck: false, utilization: 0 },
 * ]
 * const status = identifyBottleneck(layers)
 * // { kind: 'layer', layerName: 'Controller', throughputMBs: 8000 }
 * // layers[1].isBottleneck === true
 */
export function identifyBottleneck(layers: BottleneckLayer[]): BottleneckStatus {
  // Find the bottleneck (lowest throughput)
  const minThroughput = Math.min(...layers.map((l) => l.throughputMBs))
  const minIOPS = Math.min(...layers.map((l) => l.iops))

  // Mark bottleneck and calculate utilization
  for (const layer of layers) {
    if (layer.throughputMBs === minThroughput || layer.iops === minIOPS) {
      layer.isBottleneck = true
    }
    layer.utilization = (minThroughput / layer.throughputMBs) * 100
  }

  const bottleneck = layers.find((l) => l.isBottleneck)
  return bottleneck
    ? { kind: 'layer', layerName: bottleneck.name, throughputMBs: Math.round(minThroughput) }
    : { kind: 'none' }
}

/**
 * Minimum throughput of the bottleneck chain, with `mediaThroughputMBs` standing in for the
 * media layer's own figure.
 *
 * Two callers need this: the burst derivation passes the media layer's throughput unchanged,
 * and the sustained derivation passes the capacity tier's steady-state figure instead (#112) —
 * because the burst media ceiling is inflated by the fast tier and would silently uncap the
 * sustained bandwidth. The media figure is the ONLY thing that differs; controller, PCIe and
 * network do not distinguish burst from sustained.
 *
 * The sustained path used to spell the chain out as its own `Math.min(...)` with its own
 * `isNvmeDirect` ternary (#127). That made chain membership a fact stated in two places, and
 * this engine has already paid for that shape twice — the S2D read blend copied into vSAN
 * (#111) and the duplicated raw-capacity derivation (#121). Here `layers` is the single source
 * of truth for which links exist: vSAN ESA is NVMe-direct and has no controller layer, so its
 * absence from the array is the whole of that decision.
 *
 * @param layers - The chain, media layer included
 * @param mediaLayer - Which entry of `layers` is the media layer (identity comparison)
 * @param mediaThroughputMBs - The media figure to use in its place
 * @returns Minimum throughput in MB/s
 */
export function chainMinThroughput(
  layers: BottleneckLayer[],
  mediaLayer: BottleneckLayer,
  mediaThroughputMBs: number,
): number {
  const infra = layers.filter((l) => l !== mediaLayer).map((l) => l.throughputMBs)
  return Math.min(mediaThroughputMBs, ...infra)
}

/**
 * Calculate PCIe bus bandwidth and IOPS limits.
 *
 * @param pcieGen - PCIe generation (gen3, gen4, gen5)
 * @param pcieLanes - Number of PCIe lanes (x4, x8, x16)
 * @param serverCount - Number of servers (for aggregation)
 * @param blockSizeBytes - Block size in bytes
 * @returns PCIe bandwidth in MB/s and IOPS limit
 */
export function calculatePcieLimits(
  pcieGen: PCIeGen,
  pcieLanes: PCIeLanes,
  serverCount: number,
  blockSizeBytes: number,
): { bandwidth: number; iops: number } {
  /** PCIe bandwidth per lane in MB/s */
  const PCIE_LANE_BANDWIDTH: Record<PCIeGen, number> = {
    gen3: 985, // ~1GB/s per lane
    gen4: 1969, // ~2GB/s per lane
    gen5: 3938, // ~4GB/s per lane
  }

  /** PCIe lane count */
  const PCIE_LANE_COUNT: Record<PCIeLanes, number> = {
    x4: 4,
    x8: 8,
    x16: 16,
  }

  // Each server has its own PCIe bus, so aggregate scales with serverCount.
  // PCIE_LANE_BANDWIDTH/PCIE_LANE_COUNT are Record<PCIeGen, …>/Record<PCIeLanes, …>, so
  // this lookup is exhaustive — TypeScript would fail the build if a table entry were
  // missing for a value in PCIE_GENS/PCIE_LANES, no runtime fallback needed.
  const laneBandwidth = PCIE_LANE_BANDWIDTH[pcieGen]
  const laneCount = PCIE_LANE_COUNT[pcieLanes]
  const pcieBandwidthPerServer = laneBandwidth * laneCount
  const pcieBandwidth = pcieBandwidthPerServer * serverCount
  const pcieIOPS = (pcieBandwidth * 1024 * 1024) / blockSizeBytes

  return { bandwidth: pcieBandwidth, iops: pcieIOPS }
}

/**
 * Optional refinements for the network bottleneck on distributed (HCI) storage.
 *
 * Defaults are neutral (1×) so non-vSAN platforms reproduce the simple aggregate
 * model exactly — no behavioural change outside callers that opt in.
 */
export interface NetworkModel {
  /** Full-duplex multiplier (2 = count both directions). */
  duplex: number
  /** On-the-wire compression ratio (data is compressed before replication). */
  compressionRatio: number
  /** Fraction of throughput that actually traverses the fabric (0..1). */
  trafficFraction: number
}

const DEFAULT_NETWORK_MODEL: NetworkModel = { duplex: 1, compressionRatio: 1, trafficFraction: 1 }

/**
 * vSAN network write amplification: how many copies of a logical write leave the
 * originating node. Mirroring replicates full copies (FTT remote copies cross the
 * fabric); erasure coding shards data so only ~1× logical write + small parity crosses.
 */
const VSAN_EGRESS_FACTOR: Record<VsanLevel, number> = {
  vsan_osa_raid1: 1.0, // FTT=1 mirror -> 1 remote copy
  vsan_esa_raid1: 1.0, // FTT=1 mirror (2-node) -> 1 remote copy
  vsan_osa_raid1_ftt2: 2.0, // FTT=2 mirror -> 2 remote copies
  vsan_osa_raid5: 1.0, // single-parity EC, sharded
  vsan_esa_raid5: 1.0, // adaptive single-parity EC, sharded
  vsan_osa_raid6: 1.0, // dual-parity EC, sharded
  vsan_esa_raid6: 1.0, // dual-parity EC, sharded
}

/**
 * Estimate the fraction of cluster throughput that crosses the vSAN network.
 *
 * Writes always egress to remote nodes (× the replication/EC factor); reads are
 * partly served by remote nodes since data is distributed across the cluster
 * (≈ (N−1)/N remote for evenly striped objects). A 0.1 floor avoids div-by-zero.
 *
 * @param level - vSAN topology level (e.g. 'vsan_esa_raid5')
 * @param readPercent - Read share of the workload (0..100)
 * @param serverCount - Number of cluster nodes
 * @returns Traffic fraction in (0, 1]
 */
export function getVsanNetworkTrafficFraction(
  level: string,
  readPercent: number,
  serverCount: number,
): number {
  const readRatio = readPercent / 100
  const writeRatio = 1 - readRatio
  const egress = VSAN_EGRESS_FACTOR[level as VsanLevel] ?? 1.0
  const remoteReadFraction = serverCount > 1 ? (serverCount - 1) / serverCount : 0
  const fraction = writeRatio * egress + readRatio * remoteReadFraction
  return Math.max(fraction, 0.1)
}

/**
 * Inputs a per-platform network model resolver may need. Not every resolver reads
 * every field (e.g. only vSAN reads `vsanOptions`).
 */
export interface NetworkModelContext {
  /** Topology level (e.g. 'vsan_esa_raid5', 'beegfs_raid6') */
  level: string
  /** Read share of the workload (0..100) */
  readPercent: number
  /** Number of cluster nodes */
  serverCount: number
  vsanOptions?: VsanOptions
  beeGfsOptions?: BeeGfsOptions
  lustreOptions?: LustreOptions
}

/** Resolves the network model refinement for one topology type from workload/cluster context. */
export type NetworkModelResolver = (ctx: NetworkModelContext) => NetworkModel

/**
 * vSAN network model: full-duplex fabric, optional on-the-wire compression (ESA), and
 * only the traffic that actually crosses nodes (writes × replication/EC + remote reads).
 */
function vsanNetworkModel(ctx: NetworkModelContext): NetworkModel {
  return {
    duplex: 2, // full-duplex
    compressionRatio: ctx.vsanOptions?.compression ? ctx.vsanOptions.compressionRatio : 1, // compress-on-wire
    trafficFraction: getVsanNetworkTrafficFraction(ctx.level, ctx.readPercent, ctx.serverCount),
  }
}

/**
 * BeeGFS network model: every write goes client → primary storage target, plus a second
 * copy to the buddy target when Storage Buddy Mirroring is on. Reads are single-copy (1×).
 * Without buddy mirroring this always resolves to exactly the neutral default: writeRatio
 * × 1 + readRatio × 1 = 1.0 regardless of the read/write mix. A 0.1 floor mirrors the vSAN
 * model's divide-by-zero guard; it is unreachable here (the no-buddy floor is already 1.0)
 * but kept for consistency with the rest of the table.
 */
function beeGfsNetworkModel(ctx: NetworkModelContext): NetworkModel {
  const readRatio = ctx.readPercent / 100
  const writeRatio = 1 - readRatio
  const writeAmplification = ctx.beeGfsOptions?.storageBuddyMirror ? 2 : 1
  const trafficFraction = Math.max(0.1, writeRatio * writeAmplification + readRatio * 1)
  return { ...DEFAULT_NETWORK_MODEL, trafficFraction }
}

/** Lustre network model: each write goes to every FLR mirror (flrMirrors copies); reads are 1x. */
function lustreNetworkModel(ctx: NetworkModelContext): NetworkModel {
  const readRatio = ctx.readPercent / 100
  const writeAmplification = ctx.lustreOptions?.flrMirrors ?? 1
  const trafficFraction = Math.max(0.1, (1 - readRatio) * writeAmplification + readRatio)
  return { ...DEFAULT_NETWORK_MODEL, trafficFraction }
}

/**
 * Per-platform network model lookup. Adding a platform's network behaviour is a table
 * entry here, not another branch in the performance engine orchestrator. Topologies with
 * no entry fall back to `calculateNetworkLimits`'s neutral default (1× everything).
 */
export const NETWORK_MODEL_BY_TOPOLOGY: Partial<Record<TopologyType, NetworkModelResolver>> = {
  vsan_osa: vsanNetworkModel,
  vsan_esa: vsanNetworkModel,
  beegfs: beeGfsNetworkModel,
  lustre: lustreNetworkModel,
}

/** Resolve the network model for a topology type, or `undefined` for the neutral default. */
export function resolveNetworkModel(
  topologyType: TopologyType,
  ctx: NetworkModelContext,
): NetworkModel | undefined {
  return NETWORK_MODEL_BY_TOPOLOGY[topologyType]?.(ctx)
}

/**
 * Calculate network bandwidth and IOPS limits.
 *
 * @param networkSpeed - Network speed (1GbE, 10GbE, etc.)
 * @param serverCount - Number of servers (for aggregation)
 * @param blockSizeBytes - Block size in bytes
 * @param model - Optional distributed-storage refinements (defaults to neutral 1×)
 * @returns Network bandwidth in MB/s and IOPS limit
 */
export function calculateNetworkLimits(
  networkSpeed: NetworkSpeed,
  serverCount: number,
  blockSizeBytes: number,
  model: NetworkModel = DEFAULT_NETWORK_MODEL,
): { bandwidth: number; iops: number } {
  /** Network speed in MB/s */
  const NETWORK_SPEED_MBS: Record<NetworkSpeed, number> = {
    '1GbE': 125,
    '10GbE': 1250,
    '25GbE': 3125,
    '40GbE': 5000,
    '100GbE': 12500,
    '200GbE': 25000,
    '400GbE': 50000,
  }

  // Each server has its own network uplink, so aggregate scales with serverCount.
  // The model raises the effective ceiling for full-duplex use and on-the-wire
  // compression, and lowers it by the fraction of traffic that crosses the fabric.
  // NETWORK_SPEED_MBS is Record<NetworkSpeed, …>: exhaustive lookup, same reasoning
  // as the PCIe table above (see calculatePCIeLimits).
  const networkBandwidthPerServer = NETWORK_SPEED_MBS[networkSpeed]
  const networkBandwidth =
    (networkBandwidthPerServer * serverCount * model.duplex * model.compressionRatio) /
    model.trafficFraction
  const networkIOPS = (networkBandwidth * 1024 * 1024) / blockSizeBytes

  return { bandwidth: networkBandwidth, iops: networkIOPS }
}
