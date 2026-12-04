import { describe, expect, it } from 'vitest'
import { calculateVolumetry } from '@/engines/volumetry'
import { getLustreZfsSlopBytes, lustreStrategy } from '@/engines/volumetry/strategies/lustre'
import {
  DEFAULT_LUSTRE_OPTIONS,
  getControllerRequirement,
  type LustreOptions,
} from '@/types/topology'
import { createVolumetryInput } from '../../fixtures/vector-harness'

const MIB = 1024 ** 2
const GIB = 1024 ** 3
const opts = (o: Partial<LustreOptions> = {}): LustreOptions => ({
  ...DEFAULT_LUSTRE_OPTIONS,
  ...o,
})

describe('lustreStrategy.calculateDataFraction', () => {
  const levels = ['lustre_raid6', 'lustre_raid10', 'lustre_raidz2', 'lustre_single'] as const

  it('is the local fraction at drivesPerOst 10, one mirror', () => {
    const got = levels.map((l) => lustreStrategy.calculateDataFraction(l, 10, opts()))
    expect(got).toEqual([0.8, 0.5, 0.8, 1.0])
  })

  it('divides by flrMirrors 2', () => {
    const got = levels.map((l) =>
      lustreStrategy.calculateDataFraction(l, 10, opts({ flrMirrors: 2 })),
    )
    expect(got).toEqual([0.4, 0.25, 0.4, 0.5])
  })

  it('needs 250 TiB raw for 100 TiB protected on RAIDZ2 8+2 with 2 mirrors', () => {
    const fraction = lustreStrategy.calculateDataFraction(
      'lustre_raidz2',
      10,
      opts({ flrMirrors: 2 }),
    )
    expect(100 / fraction).toBeCloseTo(250, 9)
  })

  it('never returns a negative or NaN fraction for degenerate widths', () => {
    for (const drivesPerOst of [0, 1, 2, 3]) {
      const f = lustreStrategy.calculateDataFraction('lustre_raid6', 0, opts({ drivesPerOst }))
      expect(f).toBeGreaterThan(0)
      expect(Number.isFinite(f)).toBe(true)
    }
  })
})

describe('ZFS slop per OST pool', () => {
  it('floors a small pool at 128 MiB', () => {
    // 10 drives of GiB/8: pool = 10 x GiB/8 x 0.8 = 1 GiB, 1/32 = 32 MiB, so the floor applies
    expect(getLustreZfsSlopBytes('lustre_raidz2', GIB / 8, 10, opts())).toBe(128 * MIB)
  })

  it('uses 1/32 between the bounds', () => {
    // pool = 10 x 128 GiB x 0.8 = 1024 GiB; 1/32 = 32 GiB
    expect(getLustreZfsSlopBytes('lustre_raidz2', 128 * GIB, 10, opts())).toBe(32 * GIB)
  })

  it('caps a huge pool at 128 GiB', () => {
    expect(getLustreZfsSlopBytes('lustre_raidz2', 1000 * GIB, 10, opts())).toBe(128 * GIB)
  })

  it('divides the engine-wide slop by flrMirrors and is 0 for ldiskfs levels', () => {
    expect(getLustreZfsSlopBytes('lustre_raidz2', 1000 * GIB, 20, opts({ flrMirrors: 2 }))).toBe(
      128 * GIB,
    )
    expect(getLustreZfsSlopBytes('lustre_raid6', 1000 * GIB, 20, opts())).toBe(0)
  })
})

describe('Lustre engine reserves', () => {
  const lustre = (level: 'lustre_raid6' | 'lustre_raidz2') => ({ type: 'lustre', level }) as const

  it('subtracts the 5% ldiskfs reserve (and nothing else) on RAID6', () => {
    const r = calculateVolumetry(createVolumetryInput(10, lustre('lustre_raid6')))
    expect(r.usableCapacity).toBeCloseTo(7.6e12, 0)
    expect(r.slopOverhead ?? 0).toBe(0)
  })

  it('adds fsOverheadPercent on top of the 5% reserve', () => {
    const r = calculateVolumetry(
      createVolumetryInput(10, lustre('lustre_raid6'), {
        lustreOptions: opts({ fsOverheadPercent: 1 }),
      }),
    )
    expect(r.usableCapacity).toBeCloseTo(8e12 * 0.94, 0)
  })

  it('applies no 5% reserve on RAIDZ2 (slop only, no double count)', () => {
    const r = calculateVolumetry(createVolumetryInput(10, lustre('lustre_raidz2')))
    expect(r.usableCapacity).toBeCloseTo(8e12 - 128 * GIB, 0)
  })

  it('falls back to defaults when lustreOptions is absent', () => {
    const r = calculateVolumetry(createVolumetryInput(10, lustre('lustre_raid6')))
    expect(Number.isFinite(r.usableCapacity)).toBe(true)
  })
})

describe('Lustre controller requirement', () => {
  it('follows the level like BeeGFS', () => {
    expect(getControllerRequirement('lustre', 'lustre_raid6')).toBe('raid')
    expect(getControllerRequirement('lustre', 'lustre_raid10')).toBe('raid')
    expect(getControllerRequirement('lustre', 'lustre_raidz2')).toBe('hba')
    expect(getControllerRequirement('lustre', 'lustre_single')).toBe('either')
    expect(getControllerRequirement('lustre')).toBe('raid')
  })
})
