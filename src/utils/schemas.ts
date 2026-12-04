/**
 * Zod validation schemas for URL state deserialization.
 * Protects against malicious URL manipulation and invalid values.
 */

import { z } from 'zod'
import {
  BLOCK_SIZES,
  CARBON_REGIONS,
  FS_TYPES,
  NETWORK_SPEEDS,
  PCIE_GENS,
  PCIE_LANES,
} from '@/types/config'
import { CONTROLLER_TYPES } from '@/types/topology'

/**
 * Standard RAID level enum
 */
const StandardRaidLevelSchema = z.enum([
  'RAID0',
  'RAID1',
  'RAID1E',
  'RAID1_3WAY',
  'RAID3',
  'RAID4',
  'RAID5',
  'RAID5E',
  'RAID5EE',
  'RAID6',
  'RAID10',
  'RAID50',
  'RAID60',
])

/**
 * Topology schema - discriminated union by type
 */
const TopologySchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('standard'),
    level: StandardRaidLevelSchema,
  }),
  z.object({
    type: z.literal('zfs'),
    level: z.enum(['stripe', 'mirror', 'raidz1', 'raidz2', 'raidz3', 'draid1', 'draid2', 'draid3']),
  }),
  z.object({
    type: z.literal('s2d'),
    level: z.enum([
      'simple',
      'mirror',
      'parity',
      'dual_parity',
      'map',
      'nested_mirror',
      'nested_map',
    ]),
  }),
  z.object({
    type: z.literal('proprietary'),
    level: z.enum([
      'synology_shr',
      'synology_shr2',
      'synology_raid_f1',
      'netapp_raid_dp',
      'netapp_raid_tec',
    ]),
  }),
  z.object({
    type: z.literal('vsan_osa'),
    level: z.enum(['vsan_osa_raid1', 'vsan_osa_raid1_ftt2', 'vsan_osa_raid5', 'vsan_osa_raid6']),
  }),
  z.object({
    type: z.literal('vsan_esa'),
    level: z.enum(['vsan_esa_raid5', 'vsan_esa_raid6', 'vsan_esa_raid1']),
  }),
  z.object({
    type: z.literal('ceph'),
    level: z.enum([
      'ceph_replicated_2',
      'ceph_replicated_3',
      'ceph_ec_2_1',
      'ceph_ec_4_2',
      'ceph_ec_8_3',
      'ceph_ec_8_4',
    ]),
  }),
  z.object({
    type: z.literal('longhorn'),
    level: z.enum(['longhorn_r2', 'longhorn_r3']),
  }),
  z.object({
    type: z.literal('beegfs'),
    level: z.enum(['beegfs_raid6', 'beegfs_raid10', 'beegfs_raidz2', 'beegfs_single']),
  }),
  z.object({
    type: z.literal('lustre'),
    level: z.enum(['lustre_raid6', 'lustre_raid10', 'lustre_raidz2', 'lustre_single']),
  }),
  z.object({
    type: z.literal('powerflex'),
    level: z.enum([
      'powerflex_medium_2way',
      'powerflex_medium_3way',
      'powerflex_fine_2way',
      'powerflex_ec_4_1',
      'powerflex_ec_4_2',
      'powerflex_ec_8_2',
      'powerflex_ec_12_4',
    ]),
  }),
  z.object({
    type: z.literal('powerstore'),
    level: z.enum(['powerstore_raid5', 'powerstore_raid6', 'powerstore_raid10']),
  }),
  z.object({
    type: z.literal('powerscale'),
    level: z.literal('powerscale_onefs'),
  }),
  z.object({
    type: z.literal('objectscale'),
    level: z.enum([
      'objectscale_ec_12_4',
      'objectscale_ec_10_2',
      'objectscale_ec_24_4',
      'objectscale_mirror_3',
    ]),
  }),
  z.object({
    type: z.literal('nutanix'),
    level: z.enum(['nutanix_rf2', 'nutanix_rf3', 'nutanix_ec_rf2', 'nutanix_ec_rf3']),
  }),
  z.object({
    type: z.literal('powervault'),
    level: z.enum([
      'powervault_raid1',
      'powervault_raid5',
      'powervault_raid6',
      'powervault_raid10',
      'powervault_adapt',
    ]),
  }),
])

/**
 * ZFS options schema
 */
const ZfsOptionsSchema = z.object({
  ashift: z.union([z.literal(9), z.literal(12), z.literal(13)]),
  compression: z.boolean(),
  compressionType: z.enum(['lz4', 'zstd', 'gzip', 'off']),
  dedup: z.boolean(),
  recordsize: z.number().int().positive().finite(),
  maxOccupation: z.number().int().min(1).max(100).finite(),
})

/**
 * Storage tier schema (used by TieringConfig for dual drive-pool platforms)
 */
const StorageTierSchema = z.object({
  driveId: z.string(),
  driveCount: z.number().int().min(0).max(1000).finite(),
})

/**
 * Tiering configuration schema (fast tier / capacity tier pair)
 */
const TieringConfigSchema = z.object({
  enabled: z.boolean(),
  fastTier: StorageTierSchema,
  capacityTier: StorageTierSchema,
  workingSetPercent: z.number().min(0).max(100).finite(),
})

/**
 * S2D options schema
 */
const S2DOptionsSchema = z.object({
  // S2D clusters span 2–16 nodes (fault domains) per Microsoft Learn.
  faultDomains: z.number().int().min(2).max(16).finite(),
  mirrorCopies: z.union([z.literal(2), z.literal(3)]),
  rebuildReserve: z.boolean(),
  reserveStrategy: z.enum(['drive_failure', 'node_failure']),
  storageTiers: z.boolean(),
  tieringConfig: TieringConfigSchema.optional(),
  // Default keeps URLs saved before this field existed parsing (nested z.object requires keys).
  mapMirrorPercent: z.union([z.literal(10), z.literal(20), z.literal(30)]).default(20),
})

/**
 * vSAN options schema
 */
const VsanOptionsSchema = z.object({
  diskGroupMode: z.enum(['hybrid', 'all-flash']),
  compression: z.boolean(),
  compressionRatio: z.number().min(1).max(10).finite(),
  dedup: z.boolean(),
  dedupRatio: z.number().min(1).max(10).finite(),
  tiering: TieringConfigSchema.optional(),
})

/**
 * Ceph options schema
 */
const CephOptionsSchema = z.object({
  poolType: z.enum(['replicated', 'erasure']),
  replicationFactor: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  ecK: z.number().int().min(1).max(32).finite(),
  ecM: z.number().int().min(1).max(16).finite(),
  compression: z.boolean(),
  compressionAlgorithm: z.enum(['none', 'snappy', 'zstd', 'lz4']),
  walDbOffload: z.boolean(),
  safeCapacityThreshold: z.number().min(0).max(1).finite(),
  tiering: TieringConfigSchema.optional(),
})

/**
 * Longhorn options schema
 */
const LonghornOptionsSchema = z.object({
  diskMode: z.enum(['dedicated', 'root']),
  minimalAvailablePercent: z.number().min(0).max(100).finite(),
  snapshotHeadroom: z.number().min(1).max(5).finite(),
  growthHeadroom: z.number().min(1).max(5).finite(),
})

/**
 * BeeGFS options schema
 */
const BeeGfsOptionsSchema = z.object({
  drivesPerTarget: z.number().int().min(1).max(64).finite(),
  storageBuddyMirror: z.boolean(),
  metadataBuddyMirror: z.boolean(),
  fsOverheadPercent: z.number().min(0.5).max(5).finite(),
  metadataTargets: z.boolean(),
  tiering: TieringConfigSchema.optional(),
})

/**
 * Lustre options schema. Every field has a default so a URL saved with a partial object
 * (or an older build) still parses; defaults mirror DEFAULT_LUSTRE_OPTIONS.
 */
const LustreOptionsSchema = z.object({
  drivesPerOst: z.number().int().min(1).max(64).finite().default(10),
  flrMirrors: z.union([z.literal(1), z.literal(2)]).default(1),
  expectedFiles: z.number().int().min(0).max(1e12).finite().default(100_000_000),
  mdtCount: z.number().int().min(1).max(64).finite().default(1),
  domKiB: z.number().min(0).max(1024).finite().default(0),
  fsOverheadPercent: z.number().min(0).max(10).finite().default(0),
  metadataTargets: z.boolean().default(false),
  tiering: TieringConfigSchema.optional(),
})

/**
 * PowerFlex options schema
 */
const PowerFlexOptionsSchema = z.object({
  granularity: z.enum(['medium', 'fine']),
  protectionMode: z.enum(['mirror', 'erasure']),
  mirrorCopies: z.union([z.literal(2), z.literal(3)]),
  compression: z.boolean(),
  compressionRatio: z.number().min(1).max(10).finite(),
  fgOverhead: z.number().min(0).max(1).finite(),
})

/**
 * Controller options schema
 */
const ControllerOptionsSchema = z.object({
  controller: z.enum(CONTROLLER_TYPES),
  stripeSize: z.union([
    z.literal(64),
    z.literal(128),
    z.literal(256),
    z.literal(512),
    z.literal(1024),
  ]),
  readPolicy: z.enum(['read-ahead', 'no-read-ahead', 'adaptive']),
  writePolicy: z.enum(['write-back', 'write-through', 'write-back-with-bbu']),
  cacheSize: z.number().int().positive().finite().optional(),
})

/**
 * NetApp options schema
 */
const NetAppOptionsSchema = z.object({
  raidType: z.enum(['raid_dp', 'raid_tec']),
  // FRACTION, not a percent: overheadCalculator.ts multiplies capacityAfterParity by this
  // value directly (unlike powerstore's `snapshotReservePercent`, which is divided by 100
  // there; PowerScale's was retired with the drive-centric path). A `.max(100)` bound let a crafted link validate a 100x reserve; the panel
  // slider works in percent and divides by 100 on the way in.
  snapshotReserve: z.number().min(0).max(1).finite(),
  dataReductionRatio: z.number().min(1).max(20).finite(),
  waflOverhead: z.number().min(0).max(1).finite(),
  compression: z.boolean(),
  dedup: z.boolean(),
})

/**
 * Synology options schema
 */
const SynologyOptionsSchema = z.object({
  filesystem: z.enum(['btrfs', 'ext4']),
  systemPartitionSize: z.number().int().positive().finite(),
})

/**
 * Nutanix options schema
 */
const NutanixOptionsSchema = z.object({
  clusterType: z.enum(['all-flash', 'hybrid']),
  compression: z.boolean(),
  compressionRatio: z.number().min(1).max(10).finite(),
  dedup: z.boolean(),
  dedupRatio: z.number().min(1).max(10).finite(),
  systemOverhead: z.number().min(0).max(1).finite(),
  networkType: z.enum(['10gbe', '25gbe', 'rdma']),
  tiering: TieringConfigSchema.optional(),
})

/**
 * ObjectScale options schema
 */
const ObjectScaleOptionsSchema = z.object({
  systemOverheadPercent: z.number().min(0).max(100).finite(),
  sites: z.number().int().min(1).max(8).finite(),
  compression: z.boolean(),
  compressionRatio: z.number().min(1).max(10).finite(),
})

/**
 * PowerStore options schema
 */
const PowerStoreOptionsSchema = z.object({
  model: z.enum(['powerstore_3200', 'powerstore_5200t', 'powerstore_5200q', 'custom']),
  compression: z.boolean(),
  compressionRatio: z.number().min(1).max(10).finite(),
  dedup: z.boolean(),
  dedupRatio: z.number().min(1).max(10).finite(),
  snapshotReservePercent: z.number().min(0).max(100).finite(),
  systemOverheadPercent: z.number().min(0).max(100).finite(),
})

/**
 * PowerScale options schema.
 *
 * Nested `z.object()` strips unknown keys but REQUIRES declared ones, so the
 * removed compression/dedup/snapshot fields must not reappear here — a link
 * carrying them is migrated in `urlStorage.ts`, not validated here.
 */
const PowerScaleTierSchema = z.object({
  nodeModel: z.string().min(1).max(16),
  driveSizeTb: z.number().positive().finite(),
  // 3 is the smallest node count any catalog model supports; a crafted link
  // with fewer would find no efficiency curve and silently size to zero.
  nodeCount: z.number().int().min(3).max(252),
  protection: z.enum([
    '+1n',
    '+2n',
    '+3n',
    '+4n',
    '+2d:1n',
    '+3d:1n',
    '+3d:1n1d',
    '+4d:1n',
    '+4d:2n',
  ]),
  vhsDriveCount: z.number().int().min(0).max(64),
  vhsPercent: z.number().min(0).max(50).finite(),
  // Per-pool data-reduction override. `.min(1)` matters as much as `.finite()` here: DRR is a
  // reduction ratio, never an expansion, and 0 (or a negative) would zero out — or invert — a
  // pool's effective capacity from a hand-edited link. Bounded at 20 to match NetApp's
  // `dataReductionRatio`, the closest analog elsewhere in this schema. Optional so an unset
  // override (the default) and every link shared before this field existed keep parsing.
  drrOverride: z.number().min(1).max(20).finite().optional(),
})

const PowerScaleOptionsSchema = z.object({
  tiers: z.array(PowerScaleTierSchema).min(1).max(8),
})

/**
 * PowerVault options schema
 */
/**
 * Complete ConfigState schema matching Zustand store
 * Based on partialize function in configStore.ts
 *
 * Fields are optional to support Zustand's persist middleware,
 * which fills in defaults for missing fields from getDefaultState().
 * However, when fields ARE present, they must pass validation.
 *
 * Unknown top-level keys are stripped (Zod's default). The nested platform-option schemas are
 * already strict, and an unknown key merged into the live store is read by nobody yet re-persisted
 * on the next change — forward compatibility that only grows the URL.
 */
export const ConfigStateSchema = z.object({
  // Hardware
  driveId: z.string().min(1).optional(),
  driveCount: z.number().int().min(1).max(1000).finite().optional(),
  serverCount: z.number().int().min(1).max(100).finite().optional(),
  serverPowerWatts: z.number().int().positive().finite().optional(),

  // Topology
  topology: TopologySchema.optional(),
  hotSpares: z.number().int().min(0).max(100).finite().optional(),
  zfsOptions: ZfsOptionsSchema.optional(),
  s2dOptions: S2DOptionsSchema.optional(),
  vsanOptions: VsanOptionsSchema.optional(),
  cephOptions: CephOptionsSchema.optional(),
  longhornOptions: LonghornOptionsSchema.optional(),
  beeGfsOptions: BeeGfsOptionsSchema.optional(),
  lustreOptions: LustreOptionsSchema.optional(),
  powerFlexOptions: PowerFlexOptionsSchema.optional(),
  controllerOptions: ControllerOptionsSchema.optional(),
  netAppOptions: NetAppOptionsSchema.optional(),
  synologyOptions: SynologyOptionsSchema.optional(),
  nutanixOptions: NutanixOptionsSchema.optional(),
  objectscaleOptions: ObjectScaleOptionsSchema.optional(),
  powerstoreOptions: PowerStoreOptionsSchema.optional(),
  powerscaleOptions: PowerScaleOptionsSchema.optional(),

  // Workload
  readPercent: z.number().min(0).max(100).finite().optional(),
  blockSize: z.enum(BLOCK_SIZES).optional(),
  randomPercent: z.number().min(0).max(100).finite().optional(),
  dailyWriteVolume: z.number().nonnegative().finite().optional(),

  // Advanced
  compressionRatio: z.number().min(1).max(10).finite().optional(),
  dedupRatio: z.number().min(1).max(10).finite().optional(),
  networkSpeed: z.enum(NETWORK_SPEEDS).optional(),
  pcieGen: z.enum(PCIE_GENS).optional(),
  pcieLanes: z.enum(PCIE_LANES).optional(),
  pue: z.number().min(1).max(3).finite().optional(),
  carbonRegion: z.enum(CARBON_REGIONS).optional(),
  projectYears: z.number().int().min(1).max(20).finite().optional(),
  electricityCostPerKwh: z.number().positive().finite().optional(),
  fsType: z.enum(FS_TYPES).optional(),
  supportsReflink: z.boolean().optional(),
  backupRetention: z.number().int().positive().finite().optional(),
  dailyChangeRate: z.number().min(0).max(100).finite().optional(),
  unitSystem: z.enum(['binary', 'decimal']).optional(),
  performanceThreshold: z.number().min(0.5).max(1).finite().optional(),
})

export type ConfigState = z.infer<typeof ConfigStateSchema>

/**
 * Validate URL state against schema.
 * Returns validated data on success, null on validation failure.
 *
 * @param data - Unknown data from URL deserialization
 * @returns Validated ConfigState or null if invalid
 */
export function validateUrlState(data: unknown): ConfigState | null {
  const result = ConfigStateSchema.safeParse(data)

  if (result.success) {
    return result.data
  } else {
    // Log detailed validation errors for debugging
    console.error('Invalid URL state:', result.error.format())
    return null
  }
}
