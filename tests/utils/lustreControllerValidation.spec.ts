/**
 * Controller-compatibility validation is level-aware for Lustre, as for BeeGFS: RAID6/RAID10
 * OSTs belong behind a RAID controller, a ZFS RAIDz2 OST needs an IT-mode HBA.
 */

import { describe, expect, it } from 'vitest'
import drivesData from '@/data/drives.json'
import type { Drive } from '@/types/drive'
import type { ControllerType, Topology } from '@/types/topology'
import { validateConfiguration } from '@/utils/validators'

const testHdd = (drivesData as Record<string, Drive>)['ent-hdd-7k2-sata-18tb-cmr'] as Drive

const codes = (topology: Topology, controller: ControllerType) =>
  validateConfiguration({
    drive: testHdd,
    driveCount: 12,
    topology,
    serverCount: 4,
    controller,
    ramPerNodeGb: 64,
  }).map((a) => a.code)

describe('Lustre controller compatibility', () => {
  it('rejects an HBA on lustre_raid6 and lustre_raid10', () => {
    expect(codes({ type: 'lustre', level: 'lustre_raid6' }, 'hba_nvme')).toContain(
      'LUSTRE_CONTROLLER_CLASS',
    )
    expect(codes({ type: 'lustre', level: 'lustre_raid10' }, 'lsi_9500')).toContain(
      'LUSTRE_CONTROLLER_CLASS',
    )
  })

  it('accepts a RAID controller on lustre_raid6 and lustre_raid10', () => {
    for (const level of ['lustre_raid6', 'lustre_raid10'] as const) {
      const found = codes({ type: 'lustre', level }, 'perc_h755')
      expect(found).not.toContain('LUSTRE_CONTROLLER_CLASS')
      expect(found).not.toContain('RAID_CONTROLLER_INCOMPATIBLE')
    }
  })

  it('rejects a RAID controller on lustre_raidz2, accepts an HBA', () => {
    expect(codes({ type: 'lustre', level: 'lustre_raidz2' }, 'perc_h755')).toContain(
      'RAID_CONTROLLER_INCOMPATIBLE',
    )
    expect(codes({ type: 'lustre', level: 'lustre_raidz2' }, 'lsi_9500')).not.toContain(
      'RAID_CONTROLLER_INCOMPATIBLE',
    )
  })

  it('accepts either class on lustre_single', () => {
    for (const controller of ['hba_nvme', 'perc_h755'] as ControllerType[]) {
      const found = codes({ type: 'lustre', level: 'lustre_single' }, controller)
      expect(found).not.toContain('LUSTRE_CONTROLLER_CLASS')
      expect(found).not.toContain('RAID_CONTROLLER_INCOMPATIBLE')
    }
  })

  it('never fires the Lustre alert for another platform', () => {
    expect(codes({ type: 'beegfs', level: 'beegfs_raid6' }, 'hba_nvme')).not.toContain(
      'LUSTRE_CONTROLLER_CLASS',
    )
  })
})
