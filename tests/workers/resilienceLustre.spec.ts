/**
 * Lustre resilience mapping. Structural (deterministic) assertions on `computeTopologyModel`
 * rather than Monte Carlo bands: tolerance per level and FLR pairing are exact properties of
 * the model, and the worker draws millions of Math.random calls (never spy on it).
 */
import { describe, expect, it } from 'vitest'
import type { SimulationInput } from '@/types/worker'
import { computeTopologyModel, getParityDrives } from '@/workers/resilienceWorker'

function model(raidLevel: string, overrides: Partial<SimulationInput> = {}) {
  return computeTopologyModel({
    driveCount: 40,
    raidLevel,
    driveCapacityBytes: 4e12,
    rebuildSpeedMBs: 150,
    ureRate: 15,
    afrPercent: 2,
    simulationCount: 1,
    serverCount: 4,
    ...overrides,
  })
}

describe('getParityDrives: Lustre levels', () => {
  it.each([
    ['lustre_raid6', 2],
    ['lustre_raidz2', 2],
    ['lustre_raid10', 1],
    ['lustre_single', 0],
  ])('%s tolerates %i per group', (level, expected) => {
    expect(getParityDrives(level)).toBe(expected)
  })
})

describe('computeTopologyModel: Lustre OSTs are fault groups', () => {
  it.each(['lustre_raid6', 'lustre_raidz2', 'lustre_raid10'])(
    '%s routes through the group model',
    (level) => {
      const topo = model(level)
      expect(topo.isGroup).toBe(true)
      expect(topo.isMirror).toBe(false)
      expect(topo.numGroups).toBe(4)
      expect(topo.groupWidths).toEqual([10, 10, 10, 10])
    },
  )

  it('lustre_single is not a group: drive-level, tolerance 0', () => {
    const topo = model('lustre_single')
    expect(topo.isGroup).toBe(false)
    expect(topo.parityDrives).toBe(0)
  })

  it('lustre_raid10 uses per-pair tolerance and a one-drive rebuild read', () => {
    const topo = model('lustre_raid10')
    expect(topo.usesPerPairGroupModel).toBe(true)
    // 4 OSTs x 5 mirror pairs each
    expect(topo.groupPairCount).toEqual([5, 5, 5, 5])
    // rebuild reads one partner, not width-1 drives: same URE as a lone mirror drive
    const oneDrive = 1 - (1 - 10 ** -15) ** (4e12 * 8)
    expect(topo.groupUreProbability[0]).toBeCloseTo(oneDrive, 12)
  })

  it('lustre_raid6 keeps the parity-group rebuild read (width - 1 drives)', () => {
    const topo = model('lustre_raid6')
    const wide = 1 - (1 - 10 ** -15) ** (4e12 * 8 * 9)
    expect(topo.groupUreProbability[0]).toBeCloseTo(wide, 12)
  })
})

describe('computeTopologyModel: FLR (mirrorCopies 2) pairs OSTs like BeeGFS buddy groups', () => {
  it('even OST count: adjacent OSTs merge into pairs, tolerance 2p+1, two nodes each', () => {
    const topo = model('lustre_raid6', { mirrorCopies: 2 })
    expect(topo.numGroups).toBe(2)
    expect(topo.parityPerGroup).toBe(5)
    expect(topo.groupWidths).toEqual([20, 20])
    expect(topo.groupNodeIndices).toEqual([
      [0, 1],
      [2, 3],
    ])
  })

  it('lustre_raid10 + FLR merges pairs and drops the per-pair model (same as BeeGFS)', () => {
    const topo = model('lustre_raid10', { mirrorCopies: 2 })
    expect(topo.numGroups).toBe(2)
    expect(topo.parityPerGroup).toBe(3)
    expect(topo.usesPerPairGroupModel).toBe(false)
  })

  it('odd OST count: credit withheld, unmerged', () => {
    const topo = model('lustre_raid6', { mirrorCopies: 2, driveCount: 30, serverCount: 3 })
    expect(topo.numGroups).toBe(3)
    expect(topo.parityPerGroup).toBe(2)
  })

  it('flrMirrors 1 (mirrorCopies 0) leaves the plain per-OST model untouched', () => {
    const topo = model('lustre_raid6', { mirrorCopies: 0 })
    expect(topo.numGroups).toBe(4)
    expect(topo.parityPerGroup).toBe(2)
  })

  it('lustre_single + FLR takes the drive-pair mirror path, as beegfs_single does', () => {
    const topo = model('lustre_single', { mirrorCopies: 2 })
    expect(topo.isMirror).toBe(true)
    expect(topo.effectiveMirrorCopies).toBe(2)
  })
})
