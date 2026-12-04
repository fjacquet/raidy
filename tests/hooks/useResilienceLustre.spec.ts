/**
 * Lustre simulation scope: population and OST count come from the same whole-OST layout the
 * volumetry engine uses (`getLustreOstLayout`), so capacity and resilience describe one cluster.
 */
import { describe, expect, it } from 'vitest'
import { calculateVolumetry } from '@/engines/volumetry'
import { isOddTargetCountNoBuddyCredit, resolveLustreSimulationScope } from '@/hooks/useResilience'
import type { LustreOptions, Topology } from '@/types/topology'
import { DEFAULT_LUSTRE_OPTIONS } from '@/types/topology'
import { createVolumetryInput } from '../fixtures/vector-harness'

const raid6: Topology = { type: 'lustre', level: 'lustre_raid6' }
const lustre = (o: Partial<LustreOptions> = {}): LustreOptions => ({
  ...DEFAULT_LUSTRE_OPTIONS,
  ...o,
})

describe('resolveLustreSimulationScope', () => {
  it('excludes hot spares and stranded drives (20 drives x 5 servers, 2 spares, 12 per OST)', () => {
    // 100 - 10 spares = 90 usable -> 7 OSTs of 12 = 84 simulated, 6 stranded
    const scope = resolveLustreSimulationScope(20, 5, 2, lustre({ drivesPerOst: 12 }))
    expect(scope).toEqual({ driveCount: 84, groupCount: 7 })
  })

  it('falls back to one group of every usable drive below one whole OST', () => {
    expect(resolveLustreSimulationScope(8, 1, 0, lustre({ drivesPerOst: 12 }))).toEqual({
      driveCount: 8,
      groupCount: 1,
    })
  })

  it('agrees with volumetry on the whole-OST count', () => {
    const options = lustre({ drivesPerOst: 12 })
    const result = calculateVolumetry(
      createVolumetryInput(100, raid6, { serverCount: 5, hotSpares: 10, lustreOptions: options }),
    )
    const scope = resolveLustreSimulationScope(20, 5, 2, options)
    expect(scope.groupCount).toBe(result.lustreDetails?.ostCount)
    expect(100 - 10 - scope.driveCount).toBe(result.lustreDetails?.strandedDrives)
  })
})

describe('isOddTargetCountNoBuddyCredit: Lustre', () => {
  it('fires for a group level with FLR (2 copies) and an odd OST count', () => {
    expect(isOddTargetCountNoBuddyCredit(raid6, 2, 3)).toBe(true)
    expect(isOddTargetCountNoBuddyCredit({ type: 'lustre', level: 'lustre_raid10' }, 2, 5)).toBe(
      true,
    )
  })
  it('does not fire for an even count, no FLR, or lustre_single', () => {
    expect(isOddTargetCountNoBuddyCredit(raid6, 2, 4)).toBe(false)
    expect(isOddTargetCountNoBuddyCredit(raid6, 0, 3)).toBe(false)
    expect(isOddTargetCountNoBuddyCredit({ type: 'lustre', level: 'lustre_single' }, 2, 3)).toBe(
      false,
    )
  })
})
