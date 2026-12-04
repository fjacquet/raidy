/**
 * Lustre volumetry strategy.
 *
 * Lustre federates OSTs (object storage targets); each OST is a local volume whose layout the
 * topology level names. File-level protection is FLR (File Level Redundancy) mirroring.
 *
 * Usable fraction = localFraction(level, drivesPerOst) / flrMirrors
 *
 * Reserves, in the order they are taken (all linear in capacity except the ZFS slop):
 * 1. ldiskfs levels (raid6, raid10, single): 5% reserved-block default on the OST filesystem.
 * 2. lustre_raidz2 (ZFS OSD): slop = clamp(ostPoolBytes / 32, 128 MiB, 128 GiB) PER OST pool,
 *    taken from the pool BEFORE the FLR division (FLR copies live on other OSTs, each with its
 *    own slop), so the engine-wide figure is nOst x clamp(pool / 32) / flrMirrors. Lustre's
 *    "about 3%" ZFS note is not applied on top (it describes the same overhead).
 *
 * Striping and PFL have no capacity effect. MDT sizing is advisory and never part of usable.
 *
 * @see https://doc.lustre.org/lustre_manual.xhtml
 */

import type { LustreOptions } from '@/types/topology'
import type { VolumetryStrategy } from './VolumetryStrategy'

/** Minimum drives per OST for each local layout (below this the level is degenerate). */
const MIN_DRIVES_PER_OST: Record<string, number> = {
  lustre_raid6: 4,
  lustre_raidz2: 4,
  lustre_raid10: 2,
  lustre_single: 1,
}

const MIB = 1024 ** 2
const GIB = 1024 ** 3

/** ldiskfs reserved-block default (mke2fs -m 5, applied to the OST filesystem). */
export const LDISKFS_RESERVED_FRACTION = 0.05

/** Data fraction of a single OST's local volume (before FLR). */
function getLocalFraction(level: string, drivesPerOst: number): number {
  const width = Math.max(MIN_DRIVES_PER_OST[level] ?? 4, Math.floor(drivesPerOst))
  switch (level) {
    case 'lustre_raid10':
      return 0.5
    case 'lustre_single':
      return 1
    default:
      // raid6, raidz2 and unknown levels: dual parity
      return (width - 2) / width
  }
}

/**
 * ZFS slop of one OST pool: 1/32 of the pool (spa_slop_shift 5), bounded to
 * 128 MiB .. 128 GiB (OpenZFS spa_misc.c).
 */
function getZfsSlopBytes(poolBytes: number): number {
  return Math.min(128 * GIB, Math.max(128 * MIB, poolBytes / 32))
}

/**
 * Engine-wide ZFS slop for `lustre_raidz2`, expressed on the post-FLR capacity (the figure the
 * generic overhead chain subtracts from capacityAfterParity). 0 for ldiskfs levels.
 */
export function getLustreZfsSlopBytes(
  level: string,
  driveCapacityRaw: number,
  usableDrives: number,
  options: LustreOptions,
): number {
  if (level !== 'lustre_raidz2' || usableDrives <= 0) return 0
  const width = Math.max(MIN_DRIVES_PER_OST.lustre_raidz2 ?? 4, Math.floor(options.drivesPerOst))
  const ostCount = usableDrives / width
  const poolBytes = driveCapacityRaw * width * getLocalFraction(level, width)
  return (ostCount * getZfsSlopBytes(poolBytes)) / options.flrMirrors
}

export const lustreStrategy: VolumetryStrategy = {
  calculateDataFraction(level: string, _driveCount: number, options?: unknown): number {
    const opts = options as LustreOptions | undefined
    const drivesPerOst = opts?.drivesPerOst ?? 10
    const flrMirrors = opts?.flrMirrors ?? 1
    return getLocalFraction(level, drivesPerOst) / flrMirrors
  },
}
