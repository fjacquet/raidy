import { describe, expect, it } from 'vitest'
import { getNestedMapEfficiency, s2dStrategy } from '@/engines/volumetry/strategies/s2d'
import { DEFAULT_S2D_OPTIONS } from '@/types'
import { ConfigStateSchema } from '@/utils/schemas'

// Microsoft Learn, nested resiliency: nested mirror-accelerated parity efficiency (%).
const TABLE: [number, number, number, number][] = [
  [4, 35.7, 34.1, 32.6],
  [5, 37.7, 35.7, 33.9],
  [6, 39.1, 36.8, 34.7],
  [7, 40.0, 37.5, 35.3],
]
const SHARES = [0.1, 0.2, 0.3]

describe('getNestedMapEfficiency', () => {
  it.each(
    TABLE.flatMap(([d, ...row]) => row.map((pct, i) => [d, SHARES[i] as number, pct] as const)),
  )('%i drives/server, %f mirror share -> %f%%', (d, m, pct) => {
    expect(getNestedMapEfficiency(d, m)).toBeCloseTo(pct / 100, 3)
  })

  it('caps at 7 drives and floors at 4', () => {
    expect(getNestedMapEfficiency(8, 0.1)).toBe(getNestedMapEfficiency(7, 0.1))
    expect(getNestedMapEfficiency(12, 0.1)).toBe(getNestedMapEfficiency(7, 0.1))
    expect(getNestedMapEfficiency(3, 0.2)).toBe(getNestedMapEfficiency(4, 0.2))
  })

  it('worked example: 100 GB needs 256 GB at 6 drives, 10% mirror', () => {
    expect(Math.abs(1 / getNestedMapEfficiency(6, 0.1) - 2.56)).toBeLessThan(1e-9)
  })

  it('is monotonic in drives and mirror share', () => {
    for (const m of SHARES) {
      for (let d = 4; d < 7; d++) {
        expect(getNestedMapEfficiency(d + 1, m)).toBeGreaterThanOrEqual(
          getNestedMapEfficiency(d, m),
        )
      }
    }
    for (let d = 4; d <= 7; d++) {
      expect(getNestedMapEfficiency(d, 0.2)).toBeLessThanOrEqual(getNestedMapEfficiency(d, 0.1))
      expect(getNestedMapEfficiency(d, 0.3)).toBeLessThanOrEqual(getNestedMapEfficiency(d, 0.2))
    }
  })
})

describe('s2dStrategy nested levels and MAP mirror share', () => {
  const two = { ...DEFAULT_S2D_OPTIONS, faultDomains: 2 }

  it('nested_mirror is 25%', () => {
    expect(s2dStrategy.calculateDataFraction('nested_mirror', 8, two)).toBe(0.25)
  })

  it('nested_map uses drives per server', () => {
    const f = s2dStrategy.calculateDataFraction('nested_map', 16, { ...two, mapMirrorPercent: 20 })
    expect(f).toBeCloseTo(0.375, 3)
    expect(f).toBeCloseTo(getNestedMapEfficiency(8, 0.2), 12)
  })

  it('map keeps today value at 20% and honours 30%', () => {
    const o = { ...DEFAULT_S2D_OPTIONS, faultDomains: 7, isAllFlash: false }
    expect(s2dStrategy.calculateDataFraction('map', 16, o)).toBeCloseTo(0.1 + (0.8 * 2) / 3, 12)
    expect(
      s2dStrategy.calculateDataFraction('map', 16, { ...o, mapMirrorPercent: 30 }),
    ).toBeCloseTo(0.3 / 2 + (0.7 * 2) / 3, 12)
  })

  it('mirror ignores the MAP share', () => {
    const o = { ...DEFAULT_S2D_OPTIONS, mapMirrorPercent: 30 as const }
    expect(s2dStrategy.calculateDataFraction('mirror', 8, o)).toBe(0.5)
  })
})

describe('S2DOptions schema', () => {
  it('defaults mapMirrorPercent to 20 when absent (old shared URLs)', () => {
    const { mapMirrorPercent: _omit, ...legacy } = DEFAULT_S2D_OPTIONS
    const res = ConfigStateSchema.shape.s2dOptions.safeParse(legacy)
    expect(res.success).toBe(true)
    expect(res.data?.mapMirrorPercent).toBe(20)
  })
})
