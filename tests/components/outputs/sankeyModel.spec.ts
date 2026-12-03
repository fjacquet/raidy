import { describe, expect, it } from 'vitest'
import { buildFlowGraph, type ChipBox, placeChips } from '@/components/outputs/sankeyModel'
import type { VolumetryResult } from '@/types/results'

const TB = 1e12
const volumetry: VolumetryResult = {
  rawCapacity: 64 * TB,
  parityOverhead: 11 * TB,
  hotSpareOverhead: 4 * TB,
  slopOverhead: 0,
  filesystemOverhead: 7 * TB,
  usableCapacity: 42 * TB,
  effectiveCapacity: 63 * TB,
  efficiency: 66,
  breakdown: [],
}

describe('buildFlowGraph', () => {
  it('omits zero-value overheads', () => {
    const { nodes } = buildFlowGraph(volumetry)
    expect(nodes.map((n) => n.role)).toEqual([
      'raw',
      'parity',
      'hotSpares',
      'fsOverhead',
      'usable',
      'effective',
    ])
  })

  it('reports the compression ratio', () => {
    expect(buildFlowGraph(volumetry).compressionRatio).toBeCloseTo(1.5, 2)
  })

  it('hides the compression pill when there is no gain', () => {
    const { compressionRatio, links } = buildFlowGraph({
      ...volumetry,
      effectiveCapacity: volumetry.usableCapacity,
    })
    expect(compressionRatio).toBeNull()
    expect(links.at(-1)?.value).toBe(volumetry.usableCapacity)
  })
})

describe('placeChips', () => {
  const bounds = { width: 600, height: 400 }

  it('separates colliding chips', () => {
    const [a, b] = placeChips(
      [
        { x0: 100, x1: 114, y0: 100, y1: 102 },
        { x0: 100, x1: 114, y0: 103, y1: 105 },
      ],
      [60, 60],
      bounds,
    ) as [ChipBox, ChipBox]
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height + 6)
    expect(a.compact).toBe(true)
    expect(b.compact).toBe(true)
    expect(a.leader).toBeNull()
    expect(b.leader).not.toBeNull()
  })

  it('keeps right-column chips inside the width', () => {
    const [chip] = placeChips([{ x0: 346, x1: 360, y0: 50, y1: 150 }], [120], {
      width: 360,
      height: 300,
    }) as [ChipBox]
    expect(chip.x + chip.width).toBeLessThanOrEqual(356)
    expect(chip.x).toBeGreaterThanOrEqual(4)
  })

  it('puts the last column chip left of its node', () => {
    const chips = placeChips(
      [
        { x0: 10, x1: 24, y0: 10, y1: 200 },
        { x0: 500, x1: 514, y0: 10, y1: 200 },
      ],
      [50, 50],
      bounds,
    ) as [ChipBox, ChipBox]
    expect(chips[0].x).toBe(34)
    expect(chips[1].x).toBe(500 - 10 - 80)
  })

  it('places a two-line chip on a tall node', () => {
    const [chip] = placeChips([{ x0: 10, x1: 24, y0: 0, y1: 200 }], [60], bounds) as [ChipBox]
    expect(chip.compact).toBe(false)
    expect(chip.height).toBe(40)
  })

  it('pushes a column back up when it overflows the bottom', () => {
    const chips = placeChips(
      [
        { x0: 100, x1: 114, y0: 360, y1: 362 },
        { x0: 100, x1: 114, y0: 363, y1: 365 },
      ],
      [60, 60],
      bounds,
    ) as [ChipBox, ChipBox]
    for (const c of chips) expect(c.y + c.height).toBeLessThanOrEqual(400)
    expect(chips[1].y).toBeGreaterThanOrEqual(chips[0].y + chips[0].height + 6)
  })

  it('separates chips of different columns whose x ranges intersect (360px)', () => {
    const chips = placeChips(
      [
        { x0: 10, x1: 24, y0: 10, y1: 200 },
        { x0: 173, x1: 187, y0: 20, y1: 200 },
        { x0: 336, x1: 350, y0: 20, y1: 200 },
      ],
      [90, 90, 100],
      { width: 360, height: 420 },
    ) as [ChipBox, ChipBox, ChipBox]
    const [, usable, effective] = chips
    const xOverlap =
      usable.x < effective.x + effective.width && effective.x < usable.x + usable.width
    expect(xOverlap).toBe(true)
    const yApart =
      effective.y >= usable.y + usable.height + 6 || usable.y >= effective.y + effective.height + 6
    expect(yApart).toBe(true)
  })

  it('never places a chip above the top edge', () => {
    const chips = placeChips(
      [
        { x0: 100, x1: 114, y0: 0, y1: 2 },
        { x0: 100, x1: 114, y0: 3, y1: 5 },
      ],
      [60, 60],
      bounds,
    )
    for (const c of chips) expect(c.y).toBeGreaterThanOrEqual(4)
  })
})
