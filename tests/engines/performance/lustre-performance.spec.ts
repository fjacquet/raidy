/**
 * Lustre performance: write penalty, controller class, network model, latency, and the
 * deliberate stranded-OST-drive divergence from volumetry (same as BeeGFS, #91).
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { calculatePerformance, type PerformanceInput } from '@/engines/performance'
import { lustrePerformanceStrategy } from '@/engines/performance/strategies/lustre'
import { resolveNetworkModel } from '@/engines/performance/utils/bottleneck-chain'
import { calculateVolumetry } from '@/engines/volumetry'
import { useConfigStore } from '@/store'
import { CONTROLLER_LIMITS, DEFAULT_CONTROLLER_OPTIONS, DEFAULT_LUSTRE_OPTIONS } from '@/types'
import type { ControllerType, LustreOptions, Topology } from '@/types/topology'
import { testSsdNvme } from '../../fixtures/performance-vectors'
import {
  CAPACITY_DRIVE_ID,
  capacityDrive,
  FAST_DRIVE_ID,
  fastDrive,
} from '../../fixtures/tiering-fixtures'
import { createVolumetryInput } from '../../fixtures/vector-harness'

const raid6: Topology = { type: 'lustre', level: 'lustre_raid6' }

function inputFor(
  topology: Topology,
  controller: ControllerType,
  lustreOptions: LustreOptions = DEFAULT_LUSTRE_OPTIONS,
): PerformanceInput {
  return {
    drive: testSsdNvme,
    driveCount: 48,
    hotSpares: 0,
    serverCount: 1,
    topology,
    controllerOptions: { ...DEFAULT_CONTROLLER_OPTIONS, controller },
    readPercent: 70,
    randomPercent: 100,
    blockSize: '64K',
    networkSpeed: '400GbE',
    pcieGen: 'gen5',
    pcieLanes: 'x16',
    lustreOptions,
  }
}

describe('Lustre performance strategy', () => {
  it.each([
    ['lustre_raid6', 6],
    ['lustre_raidz2', 6],
    ['lustre_raid10', 2],
    ['lustre_single', 1],
  ])('%s write penalty is %i without FLR', (level, expected) => {
    expect(lustrePerformanceStrategy.getWritePenalty(level, { flrMirrors: 1 })).toBe(expected)
  })

  it.each([
    ['lustre_raid6', 12],
    ['lustre_raidz2', 12],
    ['lustre_raid10', 4],
    ['lustre_single', 2],
  ])('%s write penalty is %i with FLR mirrors', (level, expected) => {
    expect(lustrePerformanceStrategy.getWritePenalty(level, { flrMirrors: 2 })).toBe(expected)
  })

  it('defaults to 6 for unknown level and missing options', () => {
    expect(lustrePerformanceStrategy.getWritePenalty('unknown')).toBe(6)
  })

  it('calculateIOPS applies the penalty to the write fraction', () => {
    // 10 drives x 1000 IOPS, 50/50, raid6: 5000 + 5000/6
    expect(
      lustrePerformanceStrategy.calculateIOPS('lustre_raid6', 10, 1000, 50, { flrMirrors: 1 }),
    ).toBeCloseTo(5000 + 5000 / 6, 5)
  })

  it('FLR mirroring lowers write throughput through the engine', () => {
    const off = calculatePerformance(inputFor(raid6, 'hba_nvme'))
    const on = calculatePerformance(
      inputFor(raid6, 'hba_nvme', { ...DEFAULT_LUSTRE_OPTIONS, flrMirrors: 2 }),
    )
    expect(on.writePenalty as number).toBe((off.writePenalty as number) * 2)
    expect(on.maxWriteThroughputMBs).toBeLessThan(off.maxWriteThroughputMBs)
  })
})

describe('Lustre network model and latency', () => {
  it('is neutral without FLR', () => {
    expect(
      resolveNetworkModel('lustre', {
        level: 'lustre_raid6',
        readPercent: 30,
        serverCount: 4,
        lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS, flrMirrors: 1 },
      }),
    ).toEqual({ duplex: 1, compressionRatio: 1, trafficFraction: 1.0 })
  })

  it('doubles write traffic with FLR mirrors', () => {
    const model = resolveNetworkModel('lustre', {
      level: 'lustre_raid6',
      readPercent: 20,
      serverCount: 4,
      lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS, flrMirrors: 2 },
    })
    expect(model?.trafficFraction).toBeCloseTo(1.8, 5)
  })

  it('latency is above standard and equals the Ceph/BeeGFS client-server shape', () => {
    const lustre = calculatePerformance(inputFor(raid6, 'perc_h755')).estimatedLatencyUs as number
    const standard = calculatePerformance(
      inputFor({ type: 'standard', level: 'RAID6' }, 'perc_h755'),
    ).estimatedLatencyUs as number
    const beegfs = calculatePerformance(
      inputFor({ type: 'beegfs', level: 'beegfs_raid6' }, 'perc_h755'),
    ).estimatedLatencyUs as number
    expect(lustre).toBeGreaterThan(standard)
    expect(lustre).toBe(beegfs)
  })
})

describe('Lustre Controller layer ceiling', () => {
  beforeEach(() => {
    useConfigStore.setState({
      topology: { type: 'standard', level: 'RAID6' },
      controllerOptions: { ...DEFAULT_CONTROLLER_OPTIONS, controller: 'hba_nvme' },
    })
  })

  const layerFor = (topology: Topology, controller: ControllerType) => {
    const l = calculatePerformance(inputFor(topology, controller)).layers.find(
      (x) => x.name === CONTROLLER_LIMITS[controller].name,
    )
    expect(l, 'Controller layer not found').toBeDefined()
    return l as NonNullable<typeof l>
  }

  it('snaps lustre_raid6 to a RAID controller and models its ceiling', () => {
    useConfigStore.getState().setTopology(raid6)
    const snapped = useConfigStore.getState().controllerOptions.controller
    expect(CONTROLLER_LIMITS[snapped].isHba).toBe(false)
    expect(layerFor(raid6, snapped).iops).toBe(CONTROLLER_LIMITS[snapped].iops)
    expect(layerFor(raid6, 'perc_h755').iops).toBe(3_500_000)
  })

  it('keeps lustre_raidz2 on an HBA', () => {
    useConfigStore.getState().setTopology({ type: 'lustre', level: 'lustre_raidz2' })
    expect(CONTROLLER_LIMITS[useConfigStore.getState().controllerOptions.controller].isHba).toBe(
      true,
    )
  })
})

describe('Lustre tiered stranded-drive divergence', () => {
  it('volumetry drops stranded OST drives; performance prices them (as BeeGFS #91)', () => {
    const CAP = 25
    const lustreOptions: LustreOptions = {
      ...DEFAULT_LUSTRE_OPTIONS,
      drivesPerOst: 10,
      metadataTargets: true,
      tiering: {
        enabled: true,
        workingSetPercent: 20,
        fastTier: { driveId: FAST_DRIVE_ID, driveCount: 2 },
        capacityTier: { driveId: CAPACITY_DRIVE_ID, driveCount: CAP },
      },
    }
    const volumetry = calculateVolumetry(
      createVolumetryInput(0, raid6, { hotSpares: 0, lustreOptions }),
    )
    const performance = calculatePerformance({
      ...inputFor(raid6, 'perc_h755', lustreOptions),
      drive: fastDrive,
      driveCount: 0,
      tiering: {
        cacheTierCapacity: fastDrive.capacity_raw * 2,
        cacheTierDrive: fastDrive,
        cacheTierDriveCount: 2,
        capacityTierCapacity: capacityDrive.capacity_raw * CAP,
        capacityTierDrive: capacityDrive,
        capacityTierDriveCount: CAP,
      },
    })
    expect(volumetry.lustreDetails?.strandedDrives).toBe(5)
    const perfDrives =
      (performance.xfsAlignment?.swidth ?? 0) / (performance.xfsAlignment?.sunit ?? 1)
    expect(perfDrives).toBe(CAP)
  })
})
