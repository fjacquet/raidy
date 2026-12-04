/**
 * Task 9 — platform options must survive "Copy URL to Share".
 *
 * These tests exercise the real Zustand store + persist middleware (not just the
 * schema/urlHashStorage layer) to prove the end-to-end backward-compatibility
 * guarantee: a link shared before this fix (or before some future platform's
 * options existed) must rehydrate to the slice's full DEFAULT_*_OPTIONS object,
 * never a partially-populated one, and gating booleans must read as `false`
 * rather than `undefined`.
 */

import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useConfigStore } from '@/store'
import { DEFAULT_BEEGFS_OPTIONS, DEFAULT_LUSTRE_OPTIONS } from '@/types'

describe('Config store URL persistence — platform options backward compatibility', () => {
  beforeEach(() => {
    window.location.hash = ''
    useConfigStore.getState().resetToDefaults()
  })

  it('falls back to full DEFAULT_*_OPTIONS objects when a legacy link omits every new platform option', async () => {
    // Seed the ONE options object the legacy payload below actually carries, to a value the
    // payload contradicts. Without a discriminating seed somewhere this whole test would pass
    // with `getItem` stubbed to return null, since `beforeEach` already leaves the store at
    // its defaults.
    //
    // Deliberately NOT seeding the omitted objects: zustand's default merge is
    // `{ ...currentState, ...persistedState }`, so a key absent from the link keeps whatever
    // the live store holds. On the production path — one `rehydrate()` at store creation,
    // over the initial state — that IS the defaults, which is exactly what the assertions
    // below describe. Seeding them would test a rehydrate-over-a-dirty-store scenario the app
    // never performs, and would fail for a reason that is not a defect. The real regression
    // risk for the omitted objects (a loosened schema installing a *partial* object) is
    // covered by the rejection test that follows.
    useConfigStore.setState({
      s2dOptions: {
        ...useConfigStore.getState().s2dOptions,
        faultDomains: 2,
        reserveStrategy: 'drive_failure',
        storageTiers: false,
      },
    })
    expect(useConfigStore.getState().s2dOptions.faultDomains).toBe(2)

    // Simulates a link generated before this fix: no vsanOptions, cephOptions,
    // longhornOptions, beeGfsOptions, powerFlexOptions and no s2dOptions.tieringConfig.
    const legacyPayload = {
      driveId: 'ent-hdd-7k2-sata-24tb-cmr',
      driveCount: 12,
      topology: { type: 'beegfs', level: 'beegfs_raid6' },
      hotSpares: 1,
      s2dOptions: {
        faultDomains: 4,
        mirrorCopies: 2,
        rebuildReserve: true,
        reserveStrategy: 'node_failure',
        storageTiers: true, // gating boolean present but no tieringConfig payload
      },
    }
    // The store's persist middleware wraps partialized state in a
    // `{ state, version }` envelope (zustand's `createJSONStorage` contract)
    // before urlHashStorage ever sees it — a real shared link has this shape,
    // not the bare config object.
    const compressed = compressToEncodedURIComponent(
      JSON.stringify({ state: legacyPayload, version: 1 }),
    )
    window.location.hash = `#raidy=${compressed}`

    await useConfigStore.persist.rehydrate()

    const state = useConfigStore.getState()

    // Gating booleans must read false, never undefined/truthy, when their whole
    // options object was never in the link.
    expect(state.beeGfsOptions.metadataTargets).toBe(false)
    expect(state.cephOptions.walDbOffload).toBe(false)

    // Every field of each omitted options object is present (full default),
    // never a partially-populated object.
    expect(state.vsanOptions).toEqual({
      diskGroupMode: 'all-flash',
      compression: true,
      compressionRatio: 1.5,
      dedup: false,
      dedupRatio: 1.0,
    })
    expect(state.longhornOptions).toEqual({
      diskMode: 'dedicated',
      minimalAvailablePercent: 10,
      snapshotHeadroom: 1.2,
      growthHeadroom: 1.2,
    })
    expect(state.powerFlexOptions.granularity).toBe('medium')
    expect(state.powerFlexOptions.protectionMode).toBe('mirror')

    // s2dOptions itself WAS in the link (fully valid, no tieringConfig) — it must
    // be honored as-is, overwriting the seeded values above, and the optional
    // tieringConfig field must not resurrect stale data from the previous store state.
    expect(state.s2dOptions.storageTiers).toBe(true)
    expect(state.s2dOptions.faultDomains).toBe(4)
    expect(state.s2dOptions.reserveStrategy).toBe('node_failure')
    expect(state.s2dOptions.tieringConfig).toBeUndefined()

    // Fields the legacy link DID carry are still honored.
    expect(state.driveCount).toBe(12)
    expect(state.topology).toEqual({ type: 'beegfs', level: 'beegfs_raid6' })
  })

  it('rejects a link carrying a PARTIAL options object rather than installing it', async () => {
    // The failure mode the full-default assertions above cannot see: a schema loosened to
    // `.partial()` would let a half-populated options object through, and zustand's shallow
    // merge replaces the whole key, leaving the store holding an object with missing fields
    // that every engine then reads as `undefined`. Seed non-defaults so a green run proves
    // the payload was rejected wholesale and the live state survived untouched.
    const seeded = {
      ...useConfigStore.getState().longhornOptions,
      diskMode: 'root' as const,
      minimalAvailablePercent: 25,
    }
    useConfigStore.setState({ longhornOptions: seeded })

    const partialPayload = {
      driveCount: 30,
      // Missing snapshotHeadroom / growthHeadroom / overProvisioningPercent.
      longhornOptions: { diskMode: 'dedicated', minimalAvailablePercent: 10 },
    }
    window.location.hash = `#raidy=${compressToEncodedURIComponent(
      JSON.stringify({ state: partialPayload, version: 1 }),
    )}`

    await useConfigStore.persist.rehydrate()

    const state = useConfigStore.getState()
    expect(state.longhornOptions).toEqual(seeded)
    // The whole payload is rejected, so the valid sibling field does not land either.
    expect(state.driveCount).not.toBe(30)
  })

  it('round-trips a fully populated set of platform options through the real store', async () => {
    useConfigStore.setState({
      beeGfsOptions: {
        drivesPerTarget: 10,
        storageBuddyMirror: true,
        metadataBuddyMirror: false,
        fsOverheadPercent: 3,
        metadataTargets: true,
        tiering: {
          enabled: true,
          fastTier: { driveId: 'mdt-drive', driveCount: 2 },
          capacityTier: { driveId: 'ost-drive', driveCount: 40 },
          workingSetPercent: 10,
        },
      },
    })

    // Simulate what the persist middleware writes to the URL, then rehydrate a
    // fresh read from it (round trip through compression + validation).
    const persistedHash = window.location.hash
    expect(persistedHash).toContain('raidy=')

    // Blow away the in-memory store (this also re-persists the defaults to the
    // URL) then restore the captured hash to simulate opening a fresh tab on
    // the previously shared link.
    useConfigStore.getState().resetToDefaults()
    // Assert the WHOLE object was wiped, not just the gating boolean: every field asserted
    // after rehydration must therefore have come from the URL, not from surviving state.
    expect(useConfigStore.getState().beeGfsOptions).toEqual(DEFAULT_BEEGFS_OPTIONS)
    window.location.hash = persistedHash

    await useConfigStore.persist.rehydrate()

    const state = useConfigStore.getState()
    expect(state.beeGfsOptions).toEqual({
      drivesPerTarget: 10,
      storageBuddyMirror: true,
      metadataBuddyMirror: false,
      fsOverheadPercent: 3,
      metadataTargets: true,
      tiering: {
        enabled: true,
        fastTier: { driveId: 'mdt-drive', driveCount: 2 },
        capacityTier: { driveId: 'ost-drive', driveCount: 40 },
        workingSetPercent: 10,
      },
    })
  })

  it('keeps a realistic fully-customized single-platform link well under the ~2000-char budget', () => {
    // Realistic worst case: a user configures ONE platform's options panel in
    // full (every field pushed away from default) plus hardware/workload/
    // advanced settings — the other ~14 unused *Options objects stay at their
    // defaults and are omitted from the URL entirely (see `omitDefaults` in
    // src/store/configStore.ts).
    useConfigStore.setState({
      driveId: 'ent-nvme-tlc-u2-15tb',
      driveCount: 60,
      serverCount: 16,
      serverPowerWatts: 650,
      topology: { type: 'beegfs', level: 'beegfs_raid6' },
      hotSpares: 4,
      beeGfsOptions: {
        drivesPerTarget: 10,
        storageBuddyMirror: true,
        metadataBuddyMirror: false,
        fsOverheadPercent: 3,
        metadataTargets: true,
        tiering: {
          enabled: true,
          fastTier: { driveId: 'mdt-drive', driveCount: 2 },
          capacityTier: { driveId: 'ost-drive', driveCount: 40 },
          workingSetPercent: 10,
        },
      },
      readPercent: 80,
      blockSize: '1M',
      randomPercent: 20,
      dailyWriteVolume: 5 * 1024 * 1024 * 1024 * 1024,
      compressionRatio: 1.0,
      dedupRatio: 1.0,
      networkSpeed: '100GbE',
      pcieGen: 'gen5',
      pcieLanes: 'x16',
      pue: 1.3,
      carbonRegion: 'usa_average',
      projectYears: 7,
      electricityCostPerKwh: 0.18,
      unitSystem: 'decimal',
    })

    const hash = window.location.hash
    console.info(`[Task 9] realistic single-platform link length: ${hash.length} chars`)
    // Tight bound on purpose: deterministic payload, measures 822 chars on every run. The
    // previous `< 2000` had 2.4x slack, so an entire extra platform options object could
    // leak into a realistic link without failing anything.
    expect(hash.length).toBeLessThan(870)
  })

  it('omits every default-valued *Options object from a genuinely fresh store — not just after resetToDefaults()', () => {
    // Regression guard: getDefaultState() previously restated the platform
    // options as hand-typed literals instead of importing the canonical
    // DEFAULT_*_OPTIONS constants, and drifted on 5 fields (s2dOptions.
    // reserveStrategy, netAppOptions.snapshotReserve/dataReductionRatio/dedup,
    // synologyOptions.cacheMode). Because omitDefaults() compares live state
    // against getDefaultState(), that drift meant s2dOptions, netAppOptions
    // and synologyOptions were NEVER considered default-equal — even on a
    // completely untouched store — and were serialized into every link
    // regardless of topology. This does not call resetToDefaults() first;
    // beforeEach already leaves the store at its true initial state.
    useConfigStore.getState().setDriveCount(24)

    const hash = window.location.hash
    console.info(`[Task 9] fresh store, driveCount-only change: ${hash.length} chars`)
    // A single changed primitive field compresses to well under 100 chars;
    // if any of the ~15 *Options objects were wrongly considered non-default
    // this would balloon past several hundred chars (523 was measured with
    // the pre-fix drift on s2dOptions/netAppOptions/synologyOptions alone).
    expect(hash.length).toBeLessThan(200)
  })
})

describe('Config store URL persistence — hostile links are rejected at the production boundary', () => {
  // These tests deliberately go through the SAME path a real shared link takes:
  // window.location.hash -> useConfigStore.persist.rehydrate() -> store state.
  // They do NOT call validateUrlState/urlHashStorage directly with a bare object
  // — that shape mismatch (persist's `{state, version}` envelope vs a flat
  // object) is exactly what let malformed data bypass validation in production
  // while the direct-call SEC-01/02/10 tests kept passing.

  function setHostileHash(state: Record<string, unknown>): void {
    const compressed = compressToEncodedURIComponent(JSON.stringify({ state, version: 1 }))
    window.location.hash = `#raidy=${compressed}`
  }

  beforeEach(() => {
    window.location.hash = ''
    useConfigStore.getState().resetToDefaults()
  })

  it('rejects an out-of-range numeric field wrapped in the real persist envelope', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const before = useConfigStore.getState().driveCount
    expect(before).not.toBe(999999999)

    setHostileHash({
      driveId: 'ent-hdd-7k2-sata-24tb-cmr',
      driveCount: 999999999, // schema max is 1000
      topology: { type: 'standard', level: 'RAID6' },
    })

    await useConfigStore.persist.rehydrate()

    // The whole link must be rejected — the hostile value must never reach
    // the store, and the store must fall back to its own default, not adopt
    // a partially-valid object.
    expect(useConfigStore.getState().driveCount).toBe(before)
    expect(consoleErrorSpy).toHaveBeenCalled()
    consoleErrorSpy.mockRestore()
  })

  it('rejects a wrong-typed field wrapped in the real persist envelope', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const before = useConfigStore.getState().hotSpares

    setHostileHash({
      driveId: 'ent-hdd-7k2-sata-24tb-cmr',
      driveCount: 12,
      topology: { type: 'standard', level: 'RAID6' },
      hotSpares: 'not-a-number',
    })

    await useConfigStore.persist.rehydrate()

    expect(useConfigStore.getState().hotSpares).toBe(before)
    expect(useConfigStore.getState().hotSpares).not.toBe('not-a-number')
    expect(consoleErrorSpy).toHaveBeenCalled()
    consoleErrorSpy.mockRestore()
  })

  it('does not crash and does not adopt an injected unknown field, while still applying the legitimate change', async () => {
    setHostileHash({
      driveId: 'ent-hdd-7k2-sata-24tb-cmr',
      driveCount: 24,
      topology: { type: 'standard', level: 'RAID6' },
      maliciousInjectedField: '<script>alert(1)</script>',
    })

    await expect(useConfigStore.persist.rehydrate()).resolves.not.toThrow()

    // ConfigStateSchema strips unknown keys at the root (Zod's default, no
    // .passthrough()): nested platform schemas are already strict, and an
    // unknown top-level key is read by nobody yet would be re-persisted on
    // the next link, growing the URL indefinitely. So the injected field
    // must not survive hydration, while the legitimate field still applies.
    expect(
      (useConfigStore.getState() as unknown as Record<string, unknown>).maliciousInjectedField,
    ).toBeUndefined()
    expect(useConfigStore.getState().driveCount).toBe(24)
  })

  it('rejects an out-of-range field nested inside a platform options object', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const before = useConfigStore.getState().cephOptions.safeCapacityThreshold

    setHostileHash({
      driveId: 'ent-hdd-7k2-sata-24tb-cmr',
      driveCount: 12,
      topology: { type: 'ceph', level: 'ceph_ec_4_2' },
      cephOptions: {
        poolType: 'replicated',
        replicationFactor: 3,
        ecK: 4,
        ecM: 2,
        compression: false,
        compressionAlgorithm: 'none',
        walDbOffload: false,
        safeCapacityThreshold: 5, // schema bounds this to [0, 1]
      },
    })

    await useConfigStore.persist.rehydrate()

    expect(useConfigStore.getState().cephOptions.safeCapacityThreshold).toBe(before)
    expect(consoleErrorSpy).toHaveBeenCalled()
    consoleErrorSpy.mockRestore()
  })

  describe('S2D mapMirrorPercent', () => {
    const persistedState = () => {
      const raw = new URLSearchParams(window.location.hash.slice(1)).get('raidy') ?? ''
      return JSON.parse(decompressFromEncodedURIComponent(raw) ?? '{}').state ?? {}
    }

    it('default config does not persist s2dOptions (so the default 20 is never in the hash)', () => {
      useConfigStore.setState({ topology: { type: 's2d', level: 'nested_map' } })
      useConfigStore.getState().setS2DOptions({ faultDomains: 2 })
      useConfigStore.getState().setS2DOptions({ faultDomains: 4 }) // back to the default object
      expect(persistedState().topology).toEqual({ type: 's2d', level: 'nested_map' }) // not vacuous
      expect(persistedState().s2dOptions).toBeUndefined()
    })

    it('a non-default share (30) round-trips', async () => {
      useConfigStore.getState().setS2DOptions({ faultDomains: 2, mapMirrorPercent: 30 })
      expect(persistedState().s2dOptions.mapMirrorPercent).toBe(30)
      const shared = window.location.hash
      useConfigStore.getState().resetToDefaults()
      window.location.hash = shared
      await useConfigStore.persist.rehydrate()
      expect(useConfigStore.getState().s2dOptions.mapMirrorPercent).toBe(30)
    })

    it('an old URL saved without the field loads with 20', async () => {
      const old = {
        s2dOptions: {
          faultDomains: 2,
          mirrorCopies: 2,
          rebuildReserve: true,
          reserveStrategy: 'node_failure',
          storageTiers: false,
        },
      }
      window.location.hash = `#raidy=${compressToEncodedURIComponent(
        JSON.stringify({ state: old, version: 1 }),
      )}`
      await useConfigStore.persist.rehydrate()
      expect(useConfigStore.getState().s2dOptions.faultDomains).toBe(2)
      expect(useConfigStore.getState().s2dOptions.mapMirrorPercent).toBe(20)
    })
  })

  describe('Lustre', () => {
    const custom = {
      drivesPerOst: 12,
      flrMirrors: 2 as const,
      expectedFiles: 250_000_000,
      mdtCount: 2,
      domKiB: 64,
      fsOverheadPercent: 1,
      metadataTargets: false,
    }

    it('round-trips a lustre topology with non-default options through the URL', async () => {
      useConfigStore.setState({
        topology: { type: 'lustre', level: 'lustre_raid6' },
        lustreOptions: custom,
      })
      const persistedHash = window.location.hash
      expect(persistedHash).toContain('raidy=')

      useConfigStore.getState().resetToDefaults()
      expect(useConfigStore.getState().lustreOptions).toEqual(DEFAULT_LUSTRE_OPTIONS)
      window.location.hash = persistedHash
      await useConfigStore.persist.rehydrate()

      const state = useConfigStore.getState()
      expect(state.topology).toEqual({ type: 'lustre', level: 'lustre_raid6' })
      expect(state.lustreOptions).toEqual(custom)
    })

    it('omits default lustre options from the hash', () => {
      useConfigStore.setState({ topology: { type: 'lustre', level: 'lustre_raid6' } })
      const raw = window.location.hash.replace('#raidy=', '')
      const json = decompressFromEncodedURIComponent(raw) ?? ''
      expect(json).not.toContain('lustreOptions')
    })

    it('keeps full lustre defaults when an older link carries a lustre topology but no options', async () => {
      const payload = { topology: { type: 'lustre', level: 'lustre_raidz2' }, driveCount: 12 }
      window.location.hash = `#raidy=${compressToEncodedURIComponent(JSON.stringify({ state: payload, version: 1 }))}`
      await useConfigStore.persist.rehydrate()

      const state = useConfigStore.getState()
      expect(state.topology).toEqual({ type: 'lustre', level: 'lustre_raidz2' })
      expect(state.lustreOptions).toEqual(DEFAULT_LUSTRE_OPTIONS)
    })
  })
})
