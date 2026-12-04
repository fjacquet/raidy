/**
 * Pins LustreOptionsPanel's OST derivation to the engine's lustreDetails output, the same
 * guard beegfsPanelHelpers.spec.ts gives BeeGFS: the panel shows OST/stranded counts before a
 * result exists and must never disagree with the capacity card once one does.
 */
import { describe, expect, it } from 'vitest'
import { deriveLustreOsts } from '@/components/inputs/topology-options/lustrePanelHelpers'
import { calculateVolumetry } from '@/engines/volumetry'
import { DEFAULT_LUSTRE_OPTIONS } from '@/types'
import type { LustreOptions, Topology } from '@/types/topology'
import { createVolumetryInput } from '../fixtures/vector-harness'

const raid6: Topology = { type: 'lustre', level: 'lustre_raid6' }

/** Mimics useVolumetryCalc.ts's engine-input scaling (driveCount*serverCount, hotSpares*serverCount). */
function runEngine(
  driveCount: number,
  serverCount: number,
  hotSpares: number,
  lustreOptions: LustreOptions,
) {
  return calculateVolumetry(
    createVolumetryInput(driveCount * serverCount, raid6, {
      hotSpares: hotSpares * serverCount,
      serverCount,
      lustreOptions,
    }),
  )
}

describe('Lustre panel/engine OST parity', () => {
  it('agrees with hot spares scaled by serverCount (24 drives/server, 2 servers, 3 spares/server)', () => {
    const opts: LustreOptions = { ...DEFAULT_LUSTRE_OPTIONS, drivesPerOst: 10 }
    const panel = deriveLustreOsts(24, 2, 3, opts)
    const engine = runEngine(24, 2, 3, opts)

    // 48 - 6 = 42 usable, 4 OSTs of 10, 2 stranded
    expect(panel).toEqual({ ostCount: 4, strandedDrives: 2 })
    expect(engine.lustreDetails?.ostCount).toBe(4)
    expect(engine.lustreDetails?.strandedDrives).toBe(2)
  })

  it('agrees when MDT tiering is active (Hardware driveCount ignored)', () => {
    const opts: LustreOptions = {
      ...DEFAULT_LUSTRE_OPTIONS,
      drivesPerOst: 10,
      metadataTargets: true,
      tiering: {
        enabled: true,
        workingSetPercent: 20,
        fastTier: { driveId: 'ent-nvme-pcie4-960gb-m2-ri', driveCount: 2 },
        capacityTier: { driveId: 'ent-hdd-7k2-sata-18tb-cmr', driveCount: 15 },
      },
    }
    const panel = deriveLustreOsts(999, 3, 2, opts)
    const engine = runEngine(0, 3, 2, opts)

    // 15*3 = 45, minus 2*3 spares = 39 -> 3 OSTs, 9 stranded
    expect(panel).toEqual({ ostCount: 3, strandedDrives: 9 })
    expect(engine.lustreDetails?.ostCount).toBe(3)
    expect(engine.lustreDetails?.strandedDrives).toBe(9)
  })
})
