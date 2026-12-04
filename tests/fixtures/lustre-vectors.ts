/**
 * Lustre capacity vectors, hand-computed from the documented formulas (never copied from
 * engine output). Sources are the Task 0 verified pages (docs/superpowers/research/
 * 2026-12-04-lustre-capacity.md, figures tagged M):
 *   - Lustre Operations Manual (ldiskfs 5% reserved-block default, FLR mirroring):
 *     https://doc.lustre.org/lustre_manual.xhtml
 *   - OpenZFS spa_misc.c (slop = pool / 2^spa_slop_shift, shift 5, bounded 128 MiB..128 GiB):
 *     https://github.com/openzfs/zfs/blob/master/module/zfs/spa_misc.c
 *   - OpenZFS zfs.4 module parameters (spa_slop_shift):
 *     https://openzfs.github.io/openzfs-docs/man/master/4/zfs.4.html
 *
 * All vectors use `testDrive1TB` (1e12 B, no hot spares, fsOverheadPercent 0):
 *   ldiskfs:  usable = drives x 1e12 x localFraction / flrMirrors x 0.95
 *   raidz2:   usable = nOst x (ostPool - clamp(ostPool / 32, 128 MiB, 128 GiB)) / flrMirrors
 *             ostPool = p x 1e12 x (p - 2) / p ; 128 GiB = 137_438_953_472 B
 * With p = 10 an OST pool is 8e12 B, so pool / 32 = 2.5e11 B exceeds the ceiling and the
 * 128 GiB clamp applies.
 */
import type { LustreTopology, Topology } from '@/types/topology'
import { DEFAULT_LUSTRE_OPTIONS } from '@/types/topology'
import type { PlatformVector } from './vector-harness'

const TB = 1_000_000_000_000

function lustre(level: LustreTopology): Topology {
  return { type: 'lustre', level }
}

const MANUAL_URL = 'https://doc.lustre.org/lustre_manual.xhtml'
const SPA_URL = 'https://github.com/openzfs/zfs/blob/master/module/zfs/spa_misc.c'

export const lustreVectors: PlatformVector[] = [
  {
    // 10 x 1 TB, RAID6 8+2: 10e12 x 0.8 = 8e12; ldiskfs 5% reserve: x 0.95 = 7.6e12.
    name: 'Lustre RAID6 8+2, 10 drives, no FLR',
    topology: lustre('lustre_raid6'),
    drives: 10,
    serverCount: 1,
    driveSize: TB,
    expectedUsable: 7_600_000_000_000,
    tolerance: 0.001,
    source: 'Lustre manual: ldiskfs 5% reserved-block default; local RAID6 (p-2)/p',
    url: MANUAL_URL,
    overrides: { lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS } },
  },
  {
    // 10 x 1 TB, RAID10: 10e12 x 0.5 = 5e12; x 0.95 = 4.75e12.
    name: 'Lustre RAID10, 10 drives, no FLR',
    topology: lustre('lustre_raid10'),
    drives: 10,
    serverCount: 1,
    driveSize: TB,
    expectedUsable: 4_750_000_000_000,
    tolerance: 0.001,
    source: 'Lustre manual: ldiskfs 5% reserved-block default; local RAID10 = 50%',
    url: MANUAL_URL,
    overrides: { lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS } },
  },
  {
    // 10 single-drive OSTs: 10e12 x 1 = 10e12; x 0.95 = 9.5e12.
    name: 'Lustre single, 10 drives (one OST per drive), no FLR',
    topology: lustre('lustre_single'),
    drives: 10,
    serverCount: 1,
    driveSize: TB,
    expectedUsable: 9_500_000_000_000,
    tolerance: 0.001,
    source: 'Lustre manual: ldiskfs 5% reserved-block default; no local redundancy',
    url: MANUAL_URL,
    overrides: { lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS, drivesPerOst: 1 } },
  },
  {
    // 20 x 1 TB RAID6 8+2, FLR 2 copies: 20e12 x 0.8 / 2 = 8e12; x 0.95 = 7.6e12.
    name: 'Lustre RAID6 8+2, 20 drives, FLR 2 mirrors',
    topology: lustre('lustre_raid6'),
    drives: 20,
    serverCount: 2,
    driveSize: TB,
    expectedUsable: 7_600_000_000_000,
    tolerance: 0.001,
    source: 'Lustre manual: FLR mirroring (2 copies) over ldiskfs OSTs with 5% reserve',
    url: MANUAL_URL,
    overrides: { lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS, flrMirrors: 2 } },
  },
  {
    // 2 OSTs x 10 drives RAIDZ2 8+2: pool 8e12 each; slop = clamp(8e12 / 32 = 2.5e11) = 128 GiB
    // ceiling = 137_438_953_472. Usable = 2 x (8e12 - 137_438_953_472) = 15_725_122_093_056.
    name: 'Lustre RAIDZ2 8+2, 2 OSTs, no FLR (slop ceiling)',
    topology: lustre('lustre_raidz2'),
    drives: 20,
    serverCount: 2,
    driveSize: TB,
    expectedUsable: 15_725_122_093_056,
    tolerance: 0.0001,
    source: 'OpenZFS spa_misc.c: slop 1/32 of pool bounded to 128 MiB..128 GiB, per OST pool',
    url: SPA_URL,
    overrides: { lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS } },
  },
  {
    // Same, FLR 2: slop is taken per OST pool before the FLR division:
    // 15_725_122_093_056 / 2 = 7_862_561_046_528.
    name: 'Lustre RAIDZ2 8+2, 2 OSTs, FLR 2 mirrors (slop before FLR)',
    topology: lustre('lustre_raidz2'),
    drives: 20,
    serverCount: 2,
    driveSize: TB,
    expectedUsable: 7_862_561_046_528,
    tolerance: 0.0001,
    source: 'OpenZFS spa_misc.c per-pool slop + Lustre manual FLR mirroring',
    url: SPA_URL,
    overrides: { lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS, flrMirrors: 2 } },
  },
]
