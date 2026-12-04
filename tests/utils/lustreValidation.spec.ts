import { describe, expect, it } from 'vitest'
import drivesData from '@/data/drives.json'
import type { Drive } from '@/types/drive'
import type { LustreCapacityDetails } from '@/types/results'
import { DEFAULT_LUSTRE_OPTIONS, type LustreOptions, type Topology } from '@/types/topology'
import { validateUrlState } from '@/utils/schemas'
import { hasBlockingErrors, validateConfiguration } from '@/utils/validators'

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
  flrMirrors: 1,
  extraReservePercent: 0,
  status: 'ok',
  ostCount: 4,
  strandedDrives: 0,
  mdtCount: 1,
  realWidth: 10,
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
  const flr = (ostCount: number, flrMirrors: 1 | 2 = 2) =>
    find(
      run('lustre_raid6', { flrMirrors }, { lustreDetails: details({ ostCount }) }),
      'LUSTRE_FLR_MIN_OSTS',
    )
  it('warns when FLR x2 has fewer than 2 OSTs', () => {
    expect(flr(1)?.severity).toBe('warning')
  })
  it('is silent with 2 OSTs, without FLR, or without an engine result', () => {
    expect(flr(2)).toBeUndefined()
    expect(flr(1, 1)).toBeUndefined()
    expect(find(run('lustre_raid6', { flrMirrors: 2 }), 'LUSTRE_FLR_MIN_OSTS')).toBeUndefined()
  })
})

describe('LUSTRE_MDT_UNDER / LUSTRE_NO_MDT', () => {
  const at = (status: LustreCapacityDetails['status']) =>
    run('lustre_raid6', {}, { lustreDetails: details({ status }) })
  it('under is a warning', () => {
    expect(find(at('under'), 'LUSTRE_MDT_UNDER')?.severity).toBe('warning')
  })
  it('unconfigured (the default) is info only, never a warning', () => {
    const a = at('unconfigured')
    expect(find(a, 'LUSTRE_NO_MDT')?.severity).toBe('info')
    expect(find(a, 'LUSTRE_MDT_UNDER')).toBeUndefined()
    expect(a.some((x) => x.severity === 'warning' && x.code.includes('MDT'))).toBe(false)
  })
  it('ok or absent details raise nothing', () => {
    for (const a of [at('ok'), run('lustre_raid6', {})]) {
      expect(find(a, 'LUSTRE_MDT_UNDER')).toBeUndefined()
      expect(find(a, 'LUSTRE_NO_MDT')).toBeUndefined()
    }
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

describe('LUSTRE_OST_WIDTH on the real width (pool smaller than one OST)', () => {
  const at = (level: Parameters<typeof run>[0], realWidth: number) =>
    find(run(level, {}, { lustreDetails: details({ realWidth }) }), 'LUSTRE_OST_WIDTH')

  it('raid6/raidz2: error below 4 real drives, none at 4', () => {
    for (const level of ['lustre_raid6', 'lustre_raidz2'] as const) {
      expect(at(level, 3)?.severity).toBe('error')
      expect(at(level, 1)?.severity).toBe('error')
      expect(at(level, 4)).toBeUndefined()
    }
  })

  it('raid10: error at 1 real drive, none at 2; single never', () => {
    expect(at('lustre_raid10', 1)?.severity).toBe('error')
    expect(at('lustre_raid10', 2)).toBeUndefined()
    expect(at('lustre_single', 1)).toBeUndefined()
  })

  it('the error blocks the calculation', () => {
    const a = run('lustre_raid6', {}, { lustreDetails: details({ realWidth: 3 }) })
    expect(hasBlockingErrors(a)).toBe(true)
  })
})

describe('LUSTRE_STRANDED_DRIVES', () => {
  const at = (strandedDrives: number) =>
    find(
      run('lustre_raid6', {}, { lustreDetails: details({ strandedDrives }) }),
      'LUSTRE_STRANDED_DRIVES',
    )
  it('warns when drives are left over, silent at 0 or without an engine result', () => {
    expect(at(5)?.severity).toBe('warning')
    expect(at(0)).toBeUndefined()
    expect(find(run('lustre_raid6', {}), 'LUSTRE_STRANDED_DRIVES')).toBeUndefined()
  })
})
