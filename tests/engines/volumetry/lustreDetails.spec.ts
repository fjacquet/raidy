import { describe, expect, it } from 'vitest'
import { resolveTiering } from '@/engines/shared/tiering'
import { calculateVolumetry } from '@/engines/volumetry'
import { DEFAULT_LUSTRE_OPTIONS, type LustreOptions, type Topology } from '@/types/topology'
import { buildTieringConfig } from '../../fixtures/tiering-fixtures'
import { createVolumetryInput } from '../../fixtures/vector-harness'

const GIB = 1024 ** 3
const raid6: Topology = { type: 'lustre', level: 'lustre_raid6' }
const raidz2: Topology = { type: 'lustre', level: 'lustre_raidz2' }
const opts = (o: Partial<LustreOptions> = {}): LustreOptions => ({
  ...DEFAULT_LUSTRE_OPTIONS,
  ...o,
})
const run = (topology: Topology, o: Partial<LustreOptions>, drives = 10) =>
  calculateVolumetry(createVolumetryInput(drives, topology, { lustreOptions: opts(o) }))

describe('lustreDetails MDT floor', () => {
  it('ldiskfs: 100M files x 2 KiB x growth 2 = 409.6 GB, exact', () => {
    const d = run(raid6, { expectedFiles: 100e6 }).lustreDetails
    expect(d?.mdtFloorBytes).toBe(100e6 * 2 * 1024 * 2)
    expect(d?.mdtFloorBytes).toBe(409.6e9)
    expect(d?.domPayloadBytes).toBe(0)
  })

  it('ZFS doubles the per-inode term (4 KiB)', () => {
    const d = run(raidz2, { expectedFiles: 100e6 }).lustreDetails
    expect(d?.mdtFloorBytes).toBe(100e6 * 4 * 1024 * 2)
  })

  it('DoM adds expectedFiles x domKiB x 1024', () => {
    const d = run(raid6, { expectedFiles: 100e6, domKiB: 64 }).lustreDetails
    expect(d?.domPayloadBytes).toBe(100e6 * 64 * 1024)
    expect(d?.mdtFloorBytes).toBe(409.6e9 + 100e6 * 64 * 1024)
  })

  it('mdtCount 2 halves the per-MDT floor, not the total', () => {
    const d = run(raid6, { expectedFiles: 100e6, mdtCount: 2 }).lustreDetails
    expect(d?.mdtFloorBytes).toBe(409.6e9)
    expect(d?.mdtFloorPerMdtBytes).toBe(409.6e9 / 2)
  })

  it('expectedFiles 0 gives 0, no NaN', () => {
    const d = run(raid6, { expectedFiles: 0, domKiB: 64 }).lustreDetails
    expect(d?.mdtFloorBytes).toBe(0)
    expect(d?.mdtFloorPerMdtBytes).toBe(0)
  })

  it('multi-billion files stay finite and non-negative', () => {
    const d = run(raid6, { expectedFiles: 5e9, domKiB: 64, mdtCount: 4 }).lustreDetails
    for (const v of [d?.mdtFloorBytes, d?.mdtFloorPerMdtBytes, d?.domPayloadBytes]) {
      expect(Number.isFinite(v)).toBe(true)
      expect(v).toBeGreaterThanOrEqual(0)
    }
  })

  it('is advisory: usable does not depend on expectedFiles', () => {
    expect(run(raid6, { expectedFiles: 1e9 }).usableCapacity).toBe(
      run(raid6, { expectedFiles: 0 }).usableCapacity,
    )
  })

  it('passes fsOverheadPercent through as extraReservePercent', () => {
    expect(run(raid6, { fsOverheadPercent: 2 }).lustreDetails?.extraReservePercent).toBe(2)
  })

  it('is absent for other platforms', () => {
    const r = calculateVolumetry(createVolumetryInput(10, { type: 'standard', level: 'RAID6' }))
    expect(r.lustreDetails).toBeUndefined()
  })
})

describe('lustreDetails status and MDT tiering gate', () => {
  const tiering = buildTieringConfig(2, 10)

  it('is unconfigured when metadataTargets is false, even with tiering filled in', () => {
    const r = run(raid6, { tiering, metadataTargets: false })
    expect(r.lustreDetails?.status).toBe('unconfigured')
    expect(r.rawCapacity).toBe(10 * 1e12)
  })

  it('resolveTiering ignores lustre unless metadataTargets is on', () => {
    expect(resolveTiering(raid6, 1, { lustreOptions: opts({ tiering }) })).toBeNull()
    expect(
      resolveTiering(raid6, 1, { lustreOptions: opts({ tiering, metadataTargets: true }) }),
    ).not.toBeNull()
  })

  it('status ok when MDT usable meets the floor', () => {
    const r = run(raid6, { tiering, metadataTargets: true, expectedFiles: 1e6 }, 0)
    expect(r.lustreDetails?.status).toBe('ok')
    expect(r.rawCapacity).toBeGreaterThan(r.lustreDetails?.mdtUsableBytes ?? 0)
  })

  it('status under when the floor exceeds MDT usable', () => {
    const r = run(raid6, { tiering, metadataTargets: true, expectedFiles: 5e9 }, 0)
    expect(r.lustreDetails?.status).toBe('under')
  })
})

describe('whole-OST handling', () => {
  it('strands drives that do not fill an OST and reports them', () => {
    const r = run(raid6, {}, 25) // 2 OSTs of 10, 5 stranded
    expect(r.lustreDetails?.ostCount).toBe(2)
    expect(r.lustreDetails?.strandedDrives).toBe(5)
    expect(r.usableCapacity).toBeCloseTo(2 * 8e12 * 0.95, 0)
    const stranded = r.breakdown.find((b) => b.label === 'Lustre Stranded Drives')
    expect(stranded?.bytes).toBe(5e12)
  })

  it('uses the real width when drives < drivesPerOst: 4 raid6 = 1/2, never 0.8', () => {
    const r = run(raid6, {}, 4)
    expect(r.lustreDetails?.ostCount).toBe(1)
    expect(r.lustreDetails?.strandedDrives).toBe(0)
    expect(r.usableCapacity).toBeCloseTo(4e12 * 0.5 * 0.95, 0)
  })

  it('stays finite and non-negative at 0 drives', () => {
    const r = run(raid6, {}, 0)
    expect(r.usableCapacity).toBeGreaterThanOrEqual(0)
    expect(Number.isFinite(r.usableCapacity)).toBe(true)
  })
})

describe('Lustre breakdown lines', () => {
  const labels = (r: ReturnType<typeof run>) => r.breakdown.map((b) => b.label)

  it('ldiskfs: 5% reserve and FLR overhead are separate lines', () => {
    const r = run(raid6, { flrMirrors: 2 })
    expect(labels(r)).toContain('FLR Mirror Overhead')
    const flr = r.breakdown.find((b) => b.label === 'FLR Mirror Overhead')
    expect(flr?.bytes).toBeCloseTo(8e12 * 0.5, 0) // local 8e12, half is the second copy
    const fs = r.breakdown.find((b) => b.label === 'Filesystem Overhead')
    expect(fs?.bytes).toBeCloseTo(8e12 * 0.5 * 0.05, 0)
    const sum = r.breakdown.reduce((a, b) => a + b.bytes, 0)
    expect(sum).toBeCloseTo(r.rawCapacity, 0)
  })

  it('no FLR line without mirroring', () => {
    expect(labels(run(raid6, {}))).not.toContain('FLR Mirror Overhead')
  })

  it('ZFS: slop label is the Lustre-correct one', () => {
    const r = run(raidz2, {})
    expect(labels(r)).toContain('ZFS Slop Space (1/32, 128 MiB to 128 GiB)')
    expect(labels(r)).not.toContain('ZFS Slop Space (1/64)')
    expect(r.slopOverhead).toBe(128 * GIB)
  })

  it('plain ZFS keeps the 1/64 label', () => {
    const r = calculateVolumetry(createVolumetryInput(10, { type: 'zfs', level: 'raidz2' }))
    expect(r.breakdown.map((b) => b.label)).toContain('ZFS Slop Space (1/64)')
  })
})
