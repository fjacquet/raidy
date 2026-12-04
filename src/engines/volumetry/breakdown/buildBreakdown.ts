/**
 * Capacity breakdown builder for visualization.
 *
 * Builds a detailed breakdown of capacity allocation showing:
 * - Usable capacity
 * - Parity/redundancy overhead
 * - Hot spares
 * - Cache tier (if tiered)
 * - Various system overheads (ZFS slop, S2D reserve, etc.)
 * - Filesystem overhead
 */

import type { PowerScaleTierResult } from '@/types/results'
import type { ObjectScaleOptions, S2DOptions, Topology } from '@/types/topology'

export interface BreakdownEntry {
  label: string
  bytes: number
  percent: number
  color: string
}

export interface BreakdownInput {
  rawCapacity: number
  usableCapacity: number
  parityOverhead: number
  hotSpareOverhead: number
  cacheTierCapacity: number
  /** BeeGFS only: raw capacity of drives that do not complete a storage target (0 elsewhere) */
  beeGfsStrandedCapacity: number
  /** Lustre only: raw capacity of drives that do not complete an OST (0 elsewhere) */
  lustreStrandedCapacity: number
  /** Lustre only: capacity consumed by FLR mirror copies, carved out of parityOverhead */
  lustreFlrOverhead: number
  slopOverhead: number
  s2dReserve: number
  s2dInfraReserve: number
  synologySystemOverhead: number
  powerFlexFgOverhead: number
  netAppSnapshotReserve: number
  nutanixSystemOverhead: number
  objectscaleSystemOverhead: number
  objectscaleGeoOverhead: number
  powerstoreSnapshotReserve: number
  powerstoreSystemOverhead: number
  cephSafeCapacityReduction: number
  filesystemOverhead: number
  topology: Topology
  s2dOptions: S2DOptions
  objectscaleOptions: ObjectScaleOptions
  longhornFreeSpaceReserve: number
  longhornSnapshotReserve: number
}

/**
 * Build capacity breakdown for visualization.
 *
 * Creates an array of breakdown entries showing how raw capacity
 * is allocated across usable capacity and various overhead factors.
 *
 * @param input - Breakdown input with all overhead values
 * @returns Array of breakdown entries for visualization
 *
 * @example
 * const breakdown = buildBreakdown({
 *   rawCapacity: 100 * TB,
 *   usableCapacity: 67 * TB,
 *   parityOverhead: 33 * TB,
 *   // ... other overheads
 * })
 * // Returns:
 * // [
 * //   { label: 'Usable Capacity', bytes: 67TB, percent: 67, color: '...' },
 * //   { label: 'Parity/Redundancy', bytes: 33TB, percent: 33, color: '...' },
 * // ]
 */
export function buildBreakdown(input: BreakdownInput): BreakdownEntry[] {
  const {
    rawCapacity,
    usableCapacity,
    parityOverhead,
    hotSpareOverhead,
    cacheTierCapacity,
    beeGfsStrandedCapacity,
    lustreStrandedCapacity,
    lustreFlrOverhead,
    slopOverhead,
    s2dReserve,
    s2dInfraReserve,
    synologySystemOverhead,
    powerFlexFgOverhead,
    netAppSnapshotReserve,
    nutanixSystemOverhead,
    objectscaleSystemOverhead,
    objectscaleGeoOverhead,
    powerstoreSnapshotReserve,
    powerstoreSystemOverhead,
    cephSafeCapacityReduction,
    filesystemOverhead,
    topology,
    s2dOptions,
    objectscaleOptions,
    longhornFreeSpaceReserve,
    longhornSnapshotReserve,
  } = input

  const breakdown: BreakdownEntry[] = [
    {
      label: 'Usable Capacity',
      bytes: usableCapacity,
      percent: (usableCapacity / rawCapacity) * 100,
      color: 'var(--color-capacity)',
    },
    {
      label: 'Parity/Redundancy',
      bytes: parityOverhead - lustreFlrOverhead,
      percent: ((parityOverhead - lustreFlrOverhead) / rawCapacity) * 100,
      color: 'var(--color-parity)',
    },
    {
      label: 'Hot Spares',
      bytes: hotSpareOverhead,
      percent: (hotSpareOverhead / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    },
  ]

  // Cache tier is overhead (not usable capacity) - shown as dedicated cache
  if (cacheTierCapacity > 0) {
    const cacheLabel =
      topology.type === 'ceph'
        ? 'WAL/DB NVMe (Cache)'
        : topology.type === 'vsan_osa'
          ? 'vSAN OSA Cache Tier'
          : 'Cache Tier (NVMe/SSD)'
    breakdown.push({
      label: cacheLabel,
      bytes: cacheTierCapacity,
      percent: (cacheTierCapacity / rawCapacity) * 100,
      color: 'var(--color-cache)',
    })
  }

  // BeeGFS drives that do not complete a storage target: raw capacity that is neither usable
  // nor parity, so it needs its own bucket or the breakdown would not reconcile with raw.
  if (beeGfsStrandedCapacity > 0) {
    breakdown.push({
      label: 'BeeGFS Stranded Drives',
      bytes: beeGfsStrandedCapacity,
      percent: (beeGfsStrandedCapacity / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (lustreFlrOverhead > 0) {
    breakdown.push({
      label: 'FLR Mirror Overhead',
      bytes: lustreFlrOverhead,
      percent: (lustreFlrOverhead / rawCapacity) * 100,
      color: 'var(--color-parity)',
    })
  }

  if (lustreStrandedCapacity > 0) {
    breakdown.push({
      label: 'Lustre Stranded Drives',
      bytes: lustreStrandedCapacity,
      percent: (lustreStrandedCapacity / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (slopOverhead > 0) {
    breakdown.push({
      // Lustre's ZFS OSD slop is per OST pool, 1/32 bounded to 128 MiB..128 GiB
      label:
        topology.type === 'lustre'
          ? 'ZFS Slop Space (1/32, 128 MiB to 128 GiB)'
          : 'ZFS Slop Space (1/64)',
      bytes: slopOverhead,
      percent: (slopOverhead / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (s2dReserve > 0) {
    const reserveLabel =
      s2dOptions.reserveStrategy === 'node_failure'
        ? 'S2D Node Failure Reserve'
        : 'S2D Drive Failure Reserve'
    breakdown.push({
      label: reserveLabel,
      bytes: s2dReserve,
      percent: (s2dReserve / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (s2dInfraReserve > 0) {
    breakdown.push({
      label: 'S2D Infrastructure Volumes',
      bytes: s2dInfraReserve,
      percent: (s2dInfraReserve / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (synologySystemOverhead > 0) {
    breakdown.push({
      label: 'Synology System Partition',
      bytes: synologySystemOverhead,
      percent: (synologySystemOverhead / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (powerFlexFgOverhead > 0) {
    breakdown.push({
      label: 'PowerFlex FG Metadata',
      bytes: powerFlexFgOverhead,
      percent: (powerFlexFgOverhead / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (netAppSnapshotReserve > 0) {
    breakdown.push({
      label: 'NetApp Snapshot Reserve',
      bytes: netAppSnapshotReserve,
      percent: (netAppSnapshotReserve / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (nutanixSystemOverhead > 0) {
    breakdown.push({
      label: 'Nutanix System/CVM Reserve',
      bytes: nutanixSystemOverhead,
      percent: (nutanixSystemOverhead / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (objectscaleSystemOverhead > 0) {
    breakdown.push({
      label: 'ObjectScale System Overhead',
      bytes: objectscaleSystemOverhead,
      percent: (objectscaleSystemOverhead / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (objectscaleGeoOverhead > 0) {
    breakdown.push({
      label: `ObjectScale Geo-Replication (${objectscaleOptions.sites} sites)`,
      bytes: objectscaleGeoOverhead,
      percent: (objectscaleGeoOverhead / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (powerstoreSnapshotReserve > 0) {
    breakdown.push({
      label: 'PowerStore Snapshot Reserve',
      bytes: powerstoreSnapshotReserve,
      percent: (powerstoreSnapshotReserve / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (powerstoreSystemOverhead > 0) {
    breakdown.push({
      label: 'PowerStore System Overhead',
      bytes: powerstoreSystemOverhead,
      percent: (powerstoreSystemOverhead / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (cephSafeCapacityReduction > 0) {
    breakdown.push({
      label: 'Ceph Safe Capacity (85%)',
      bytes: cephSafeCapacityReduction,
      percent: (cephSafeCapacityReduction / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (longhornFreeSpaceReserve > 0) {
    breakdown.push({
      label: 'Longhorn Free-Space Reserve',
      bytes: longhornFreeSpaceReserve,
      percent: (longhornFreeSpaceReserve / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  if (longhornSnapshotReserve > 0) {
    breakdown.push({
      label: 'Longhorn Snapshot Reserve',
      bytes: longhornSnapshotReserve,
      percent: (longhornSnapshotReserve / rawCapacity) * 100,
      color: 'var(--color-overhead)',
    })
  }

  breakdown.push({
    label: 'Filesystem Overhead',
    bytes: filesystemOverhead,
    percent: (filesystemOverhead / rawCapacity) * 100,
    color: 'var(--color-overhead)',
  })

  return breakdown
}

/**
 * Build the PowerScale cluster breakdown: one usable segment for the whole cluster, plus per-tier
 * parity and (when non-zero) hot-spare segments.
 *
 * Every other platform's breakdown is label-only (no `category` field exists on `BreakdownEntry`
 * — see the interface above), so a multi-tier cluster is disambiguated the same way: each tier's
 * segments carry a label naming the pool (`nodeModel` + `protection`) rather than a shared
 * generic label repeated per tier.
 */
export function buildPowerScaleBreakdown(
  tiers: PowerScaleTierResult[],
  usableCapacity: number,
): BreakdownEntry[] {
  const rawCapacity = tiers.reduce((sum, t) => sum + t.rawCapacity, 0)
  if (rawCapacity === 0) return []

  const breakdown: BreakdownEntry[] = [
    {
      label: 'Usable Capacity',
      bytes: usableCapacity,
      percent: (usableCapacity / rawCapacity) * 100,
      color: 'var(--color-capacity)',
    },
  ]

  for (const tier of tiers) {
    const poolLabel = `${tier.nodeModel} ${tier.protection}`
    const parityBytes = tier.rawCapacity - tier.usableCapacity
    breakdown.push({
      label: `Parity/Redundancy — ${poolLabel}`,
      bytes: parityBytes,
      percent: (parityBytes / rawCapacity) * 100,
      color: 'var(--color-parity)',
    })

    if (tier.vhsReserve > 0) {
      breakdown.push({
        label: `Hot Spares (VHS) — ${poolLabel}`,
        bytes: tier.vhsReserve,
        percent: (tier.vhsReserve / rawCapacity) * 100,
        color: 'var(--color-overhead)',
      })
    }
  }

  return breakdown
}
