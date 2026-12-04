import { describe, expect, it } from 'vitest'
import drivesData from '@/data/drives.json'
import type { Drive } from '@/types/drive'
import type { LustreCapacityDetails } from '@/types/results'
import { DEFAULT_LUSTRE_OPTIONS, type LustreOptions, type Topology } from '@/types/topology'
import { validateUrlState } from '@/utils/schemas'
import { validateConfiguration } from '@/utils/validators'

const testHdd = (drivesData as Record<string, Drive>)['ent-hdd-7k2-sata-18tb-cmr'] as Drive

function run(
  level: 'lustre_raid6' | 'lustre_raidz2' | 'lustre_raid10' | 'lustre_single',
  lustreOptions: Partial<LustreOptions>,
  extra: { driveCount?: number; lustreDetails?: LustreCapacityDetails } = {},
) {
  const topology: Topology = { type: 'lustre', level }
  return validateConfiguration({
    drive: testHdd,
    driveCount: extra.driveCount ?? 48,
    topology,
    serverCount: 4,
    controller: level === 'lustre_raidz2' ? 'lsi_9500' : 'perc_h755',
    lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS, ...lustreOptions },
    lustreDetails: extra.lustreDetails,
  })
}

const find = (alerts: ReturnType<typeof run>, code: string) => alerts.find((a) => a.code === code)
const details = (over: Partial<LustreCapacityDetails>): LustreCapacityDetails => ({
  mdtFloorBytes: 1,
  mdtFloorPerMdtBytes: 1,
  domPayloadBytes: 0,
  mdtUsableBytes: 2,
  status: 'ok',
  ostCount: 4,
  strandedDrives: 0,
  mdtCount: 1,
  ...over,
})

describe('LUSTRE_OST_WIDTH', () => {
  for (const level of ['lustre_raid6', 'lustre_raidz2'] as const) {
    it(`${level}: error at width 3, none at 4 and 24, warning at 25`, () => {
      const at = (w: number) => find(run(level, { drivesPerOst: w }), 'LUSTRE_OST_WIDTH')
      expect(at(3)?.severity).toBe('error')
      expect(at(4)).toBeUndefined()
      expect(at(24)).toBeUndefined()
      expect(at(25)?.severity).toBe('warning')
    })
  }

  it('does not apply to lustre_raid10 or lustre_single', () => {
    expect(find(run('lustre_raid10', { drivesPerOst: 2 }), 'LUSTRE_OST_WIDTH')).toBeUndefined()
    expect(find(run('lustre_single', { drivesPerOst: 1 }), 'LUSTRE_OST_WIDTH')).toBeUndefined()
  })
})

describe('LUSTRE_FLR_MIN_OSTS', () => {
  it('warns when FLR x2 has fewer than 2 OSTs', () => {
    const a = run('lustre_raid6', { flrMirrors: 2, drivesPerOst: 10 }, { driveCount: 10 })
    expect(find(a, 'LUSTRE_FLR_MIN_OSTS')?.severity).toBe('warning')
  })
  it('uses the engine ostCount when present', () => {
    const a = run('lustre_raid6', { flrMirrors: 2 }, { lustreDetails: details({ ostCount: 1 }) })
    expect(find(a, 'LUSTRE_FLR_MIN_OSTS')).toBeDefined()
  })
  it('is silent with 2 OSTs or without FLR', () => {
    expect(
      find(
        run('lustre_raid6', { flrMirrors: 2, drivesPerOst: 10 }, { driveCount: 20 }),
        'LUSTRE_FLR_MIN_OSTS',
      ),
    ).toBeUndefined()
    expect(
      find(run('lustre_raid6', { flrMirrors: 1 }, { driveCount: 10 }), 'LUSTRE_FLR_MIN_OSTS'),
    ).toBeUndefined()
  })
})

describe('LUSTRE_MDT_UNDER', () => {
  it('warns on under and unconfigured, not on ok or absent details', () => {
    for (const status of ['under', 'unconfigured'] as const) {
      const a = run('lustre_raid6', {}, { lustreDetails: details({ status }) })
      expect(find(a, 'LUSTRE_MDT_UNDER')?.severity).toBe('warning')
    }
    expect(
      find(run('lustre_raid6', {}, { lustreDetails: details({}) }), 'LUSTRE_MDT_UNDER'),
    ).toBeUndefined()
    expect(find(run('lustre_raid6', {}), 'LUSTRE_MDT_UNDER')).toBeUndefined()
  })
})

describe('non-finite and out-of-range Lustre options from a URL', () => {
  const base = { ...DEFAULT_LUSTRE_OPTIONS }
  const bad: Array<[string, unknown]> = [
    ['drivesPerOst', 0],
    ['drivesPerOst', 65],
    ['drivesPerOst', 1.5],
    ['drivesPerOst', Number.POSITIVE_INFINITY],
    ['mdtCount', 0],
    ['mdtCount', 65],
    ['mdtCount', Number.NaN],
    ['domKiB', -1],
    ['domKiB', Number.POSITIVE_INFINITY],
    ['expectedFiles', -5],
    ['expectedFiles', Number.POSITIVE_INFINITY],
  ]
  it.each(bad)('rejects %s = %s without crashing', (key, value) => {
    const res = validateUrlState({ lustreOptions: { ...base, [key]: value } })
    expect(res).toBeNull()
  })

  it('accepts the bounds', () => {
    expect(
      validateUrlState({ lustreOptions: { ...base, drivesPerOst: 64, mdtCount: 64 } }),
    ).not.toBeNull()
  })
})
