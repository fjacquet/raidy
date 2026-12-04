# Lustre Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Lustre as a BeeGFS-shaped platform: usable capacity from the local layout of each OST, FLR mirror multiplier, MDT sizing advisory.

**Architecture:** A new `lustre` topology type cloned from the BeeGFS wiring (strategy, options, panel, tiering reuse for MDT, advisory details), with Lustre-specific formulas. File-level erasure coding is not modelled (not released in 2.16/2.17).

**Tech Stack:** TypeScript, React, Zustand, Zod v4, Vitest, i18next (en/fr/de/it), Biome, knip.

**Spec:** `docs/superpowers/specs/2026-12-04-lustre-platform-design.md`
Evidence: `docs/superpowers/research/2026-12-04-lustre-capacity.md` (secondary sources until Task 0 upgrades them).
Wiring map (every BeeGFS hook, with file:line and what to clone): `/Users/fjacquet/Projects/raidy/.superpowers/lustre-touchpoints.md` (git-ignored, read it before Task 1; if missing, regenerate by grepping `beegfs` -i across `src tests docs`).

## Rulings that revise the spec (made while planning)

- **No `backend` option.** The level already says it: `lustre_raidz2` is ZFS OSD, the other levels are ldiskfs. `LustreOptions` has no `backend` field.
- **`flrMirrors` is `1 | 2`** (not 3): the resilience worker pairs copies like BeeGFS buddy groups, and three-way pairing is unsupported. State this in the panel help.
- Commits 1 and 2 of the decomposition fold together if the capabilities probe needs the strategy registered (the map flags this as unknown): Task 1 includes registering the volumetry strategy.

## Global Constraints

- Levels: `lustre_raid6`, `lustre_raid10`, `lustre_raidz2`, `lustre_single`. Type `'lustre'` in the `TopologyType` union and `Topology` discriminated union.
- `LustreOptions` (defaults in `DEFAULT_LUSTRE_OPTIONS`): `drivesPerOst: number` (10), `flrMirrors: 1 | 2` (1), `expectedFiles: number` (100_000_000), `mdtCount: number` (1), `domKiB: number` (0), `fsOverheadPercent: number` (0, informational reserve beyond the modelled ones), `metadataTargets: boolean` (false, opt-in gate for MDT tiering exactly as BeeGFS), `tiering?: TieringConfig` (fastTier = MDT, capacityTier = OST).
- Local fraction `localFraction(level, p = drivesPerOst)`: raid6 `(p-2)/p`, raidz2 `(p-2)/p`, raid10 `0.5`, single `1`. Data fraction = `localFraction / flrMirrors`.
- ldiskfs levels (raid6, raid10, single) subtract the **5%** reserved-block default from usable. `lustre_raidz2` subtracts ZFS slop per OST: `clamp(ostPoolBytes / 32, 128 MiB, 128 GiB)`; do not also apply Lustre's "about 3%" ZFS note (double count).
- MDT advisory (never part of usable): floor per object = `2 KiB` (ldiskfs) or `4 KiB` (ZFS, before mirroring), times a growth factor `2`, times `expectedFiles`, plus DoM payload `expectedFiles x domKiB x 1024`, divided across `mdtCount`; shown per MDT. The "1 to 2% of OST" figure is not a formula (at most a displayed sanity note).
- No file-level erasure coding, no PFL, no quota model.
- Options added to `src/utils/schemas.ts` in the same commit as the type; new option fields must not break parsing of URLs saved without them (`.default(...)`).
- Changing a store default rewrites old shared URLs: new platform defaults must be omitted from the hash by the existing default-omission.
- i18n en, fr, de, it, full literal key paths at call sites (orphanKeys test). Docs in the same commit as code. Commit trailers: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_0148C11XFkiMQXNPGR14kRLN`; `git commit -F <file>` for multi-line messages. Type-check only via `npx tsc --noEmit -p tsconfig.app.json` and `-p tsconfig.test.json`. Gate per task: `npm run lint`, `npm run test:run`, `npm run check:dead`.
- Branch `feat/lustre`. Do not push or open a PR without the owner's request.

## Review Focus

- `expectedFiles` very large (billions) or 0: MDT floor finite and non-negative, no NaN in the card (Task 2).
- `drivesPerOst` below 4 or above 24, or equal to 2 (RAID6 efficiency 0): validator error, engine never returns negative or NaN usable (Tasks 1, 5).
- `flrMirrors = 2` with fewer than 2 OSTs: validator warning, capacity still computed (Task 5).
- `lustre_raidz2` with tiering on (MDT) changes the drive source as for BeeGFS: the opt-in `metadataTargets` gate must prevent silent drive switching (Task 2).
- Old shared URLs and defaults: existing platforms unchanged, new platform round-trips through the URL (Task 1).

## File Structure

Follow the wiring map. Key new files: `src/engines/volumetry/strategies/lustre.ts`, `src/engines/performance/strategies/lustre.ts`, `src/components/inputs/topology-options/{LustreOptionsPanel.tsx,lustrePanelHelpers.ts}`, `src/components/outputs/LustreCapacityDetails.tsx`, fixtures `tests/fixtures/lustre-vectors.ts`, specs cloned from the BeeGFS ones.

---

### Task 0: Verify the research against primary sources

**Files:**
- Modify: `docs/superpowers/research/2026-12-04-lustre-capacity.md`

- [ ] **Step 1: Fetch** the Lustre Operations Manual sections on MDT sizing / ldiskfs reserved blocks and inode ratio, ZFS OSD and FLR (doc.lustre.org), and the OpenZFS `spa_slop_shift` module parameter text, using the web-fetch capability; never recall values from memory.
- [ ] **Step 2: Update** every **L**/**Z** tagged figure in the research doc as **M** (quoted, with URL and page date) or correct it; list what could not be fetched. Keep the Validation section accurate (primary sources now fetched, date, what remains open).
- [ ] **Step 3: Gate**: if any constant in the plan's Global Constraints is contradicted (5% reserve, 2/4 KiB per inode, growth factor 2, slop bounds 128 MiB to 128 GiB, recordsize), stop and report the correction instead of editing the plan.
- [ ] **Step 4: Commit** `docs(research): verify Lustre figures against the manual`.

### Task 1: Types, schema, store, capabilities and volumetry strategy

**Files:** per touchpoints sections "types+schema+store" and "volumetry strategy": `src/types/topology.ts`, `src/types/index.ts`, `src/utils/schemas.ts`, `src/store/slices/topologySlice.ts`, `src/engines/capabilities.ts`, `src/data/workloadProfiles.ts` (only if the map shows BeeGFS has an entry), `src/engines/volumetry/strategies/lustre.ts` (+ registration in the strategy index and the `VALID_TOPOLOGY_TYPES` list), `src/engines/volumetry/overhead/filesystem-overhead.ts`; tests `tests/engines/volumetry/lustre.spec.ts`, `tests/fixtures/lustre-vectors.ts`, `tests/engines/volumetry/vectors/lustre.spec.ts`, plus the guard tests the map names for this layer.

**Interfaces:**
- Produces: `LustreTopology`, `LustreOptions`, `DEFAULT_LUSTRE_OPTIONS`, `lustreStrategy` (`calculateDataFraction(level, driveCount, options)` returning `localFraction / flrMirrors`), and `getLustreUsableAdjustments` or equivalent for the 5% reserve and ZFS slop (name and placement per the BeeGFS equivalent in the map). Controller rule: raid6/raid10 => `'raid'`, raidz2 => `'hba'`, single => `'either'` (as BeeGFS Decision 6).
- Consumes: BeeGFS structures cloned as listed in the map.

- [ ] **Step 1: Write failing tests**: `lustreStrategy.calculateDataFraction` for each level at `drivesPerOst` 10 (0.8, 0.5, 0.8, 1.0) and with `flrMirrors: 2` (0.4, 0.25, 0.4, 0.5); the 100 TiB protected example (RAIDZ2 8+2 with 2 mirrors needs 250 TiB raw, `100 / (0.8 / 2) = 250`); ldiskfs 5% reserve on usable; ZFS slop clamp for a small pool (128 MiB floor) and a huge pool (128 GiB ceiling); controller rule per level; a URL round trip for `{ type: 'lustre', level: 'lustre_raid6' }` with non-default options, and an old-URL-without-options case; vectors in `lustre-vectors.ts` hand-computed from the formulas (not copied from output), `source` citing the verified Task 0 pages.
- [ ] **Step 2: Run** the new specs. Expected: FAIL.
- [ ] **Step 3: Implement** types, defaults, schema (`.default(...)` for every option), slice setter `setLustreOptions`, capability entry, strategy and registration, filesystem-overhead case, controller rule. Signatures as in Interfaces; arithmetic as in Global Constraints.
- [ ] **Step 4: Run** `npm run test:run`, both `tsc -p`, lint, `check:dead`. Expected: PASS; fix any guard test the map lists (`optionFieldsConsumed` and similar) by consuming the new fields, not by allow-listing, unless the field is genuinely informational (`fsOverheadPercent` only if consumed in Task 2).
- [ ] **Step 5: Commit** `feat(lustre): types, schema, store and volumetry strategy`.

### Task 2: MDT advisory, breakdown and tiering

**Files:** `src/engines/volumetry/index.ts` (add `lustreDetails`, mirroring `beeGfsDetails`), `src/engines/volumetry/breakdown/buildBreakdown.ts`, `src/engines/shared/tiering.ts`, the tiering hooks named in the map, `src/types/results.ts`; test `tests/engines/volumetry/lustreDetails.spec.ts`.

**Interfaces:** Produces `lustreDetails: { mdtFloorBytes: number, mdtFloorPerMdtBytes: number, domPayloadBytes: number, mdtUsableBytes: number, status: 'under' | 'ok' | 'unconfigured' }` (exact shape follows the BeeGFS details type in the map). Consumes Task 1 options and `resolveTiering`.

- [ ] **Step 1: Write failing tests**: 100 M files, `domKiB 0`, ldiskfs: floor `100e6 x 2 x 2 KiB` = 409.6 GB (about 381 GiB); ZFS level doubles the per-inode term (4 KiB); `domKiB 64` adds `100e6 x 64 KiB` payload; `mdtCount 2` halves the per-MDT floor; MDT `status` is `under` when configured MDT usable is below the floor, `unconfigured` when `metadataTargets` is false; `expectedFiles 0` gives 0 and no NaN; multi-billion files finite. Capacity breakdown shows the 5% reserve (ldiskfs) or slop (ZFS) and the FLR overhead as separate lines.
- [ ] **Step 2: Run** the spec. Expected: FAIL.
- [ ] **Step 3: Implement** `lustreDetails` and the breakdown lines; tiering: `metadataTargets` gate exactly as BeeGFS (MDT = fastTier counts toward raw, never usable).
- [ ] **Step 4: Run** tests, tsc, lint, `check:dead`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(lustre): MDT sizing advisory, breakdown and tiering`.

### Task 3: Performance

**Files:** `src/engines/performance/strategies/lustre.ts` (+ registry), `src/engines/performance/index.ts`, `src/engines/performance/utils.ts` (latency), `src/engines/performance/utils/bottleneck-chain.ts` (network model), `src/hooks/usePerformanceCalc.ts`, `src/engines/performance/utils/fast-tier-models.ts` if the map lists a BeeGFS case; test clones `tests/engines/performance/beegfs-controller.spec.ts` and the strategy rows in `perf-strategies.spec.ts`.

- [ ] **Step 1: Write failing tests**: write penalty `getWritePenalty(level, options)` = `(6 for raid6 and raidz2, 2 for raid10, 1 for single) x flrMirrors`; controller class handling mirrors the BeeGFS controller spec; latency case between `standard` and Ceph as BeeGFS.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the strategy and hooks per the map; reuse BeeGFS network handling without adding a Lustre network option (not in the options).
- [ ] **Step 4: Run** tests, tsc, lint, `check:dead`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(lustre): performance strategy`.

### Task 4: Resilience

**Files:** `src/workers/resilienceWorker.ts` (`isGroupTopology`, `getParityDrives`, raid10 layout, FLR as buddy-like pairs when `flrMirrors = 2`), `src/hooks/useResilience.ts`, `src/components/layout/OutputDashboard.tsx` (mirrorCopies block); tests cloned from `tests/workers/resilience-group-modelling.spec.ts` and `useResilienceScope.spec.ts`.

- [ ] **Step 1: Write failing tests**: tolerance per level (raid6 and raidz2 2 per group, raid10 1 per pair, single 0); `flrMirrors 2` adds pair-level tolerance as BeeGFS `storageBuddyMirror` does; `flrMirrors 1` unchanged; worker tests must never `vi.spyOn(Math,'random')`; assert effective tolerance with a statistical test only if the band is several standard deviations wide (see the Task 3 test of the nested S2D branch for the pattern: survival bands far outside binomial noise).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the cases per the map.
- [ ] **Step 4: Run** tests, tsc, lint, `check:dead`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(lustre): resilience modelling`.

### Task 5: Validators

**Files:** `src/utils/validators.ts` (`validateLustre`, controller-class error as BeeGFS), `src/i18n/locales/{en,fr,de,it}/validation.json`; test `tests/utils/validators.spec.ts` (new describe) and `tests/utils/lustreControllerValidation.spec.ts` cloned from the BeeGFS one.

**Interfaces:** alert codes `LUSTRE_CONTROLLER_CLASS` (error, as BeeGFS), `LUSTRE_OST_WIDTH` (error when `drivesPerOst < 4` for raid6/raidz2, warning above 24), `LUSTRE_FLR_MIN_OSTS` (warning when `flrMirrors 2` and fewer than 2 OSTs), `LUSTRE_MDT_UNDER` (warning when `status === 'under'` or unconfigured).

- [ ] **Step 1: Write failing tests** for each code, including boundaries (width 3, 4, 24, 25).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** with literal `tv(...)` keys in all four locales.
- [ ] **Step 4: Run** tests (including `tests/i18n`), tsc, lint, `check:dead`. Expected: PASS. Note: validation alerts are not rendered in the UI today (pre-existing), so do not rely on them as the only guard: the engine must stay finite.
- [ ] **Step 5: Commit** `feat(lustre): validators`.

### Task 6: UI and labels

**Files:** `LustreOptionsPanel.tsx`, `lustrePanelHelpers.ts`, `topologyConstants.ts`, `TopologyPanel.tsx`, `TieringPanel.tsx`, `AdvancedPanel.tsx`, `FormControls.tsx` if the map lists BeeGFS, `LustreCapacityDetails.tsx`, `CapacityRow.tsx`, `CapacityAct.tsx`, `PerformanceAct.tsx`, `ResilienceAct.tsx`, `outputs/index.ts`, `engines/outputRelevance.ts`, locales `{en,fr,de,it}/{topology,output,help,guide,workload}.json`; tests cloned from `BeeGfsOptionsPanel.spec.tsx`, `beegfsConstants.spec.ts`, `beegfsPanelHelpers.spec.ts`, `beegfsControllerSnap.spec.ts`; stub `window.matchMedia` in component tests.

- [ ] **Step 1: Write failing tests**: panel renders inputs for `drivesPerOst`, `flrMirrors` (1 / 2), `expectedFiles`, `mdtCount`, `domKiB` and the MDT tiering toggle; changing a field calls `setLustreOptions`; the platform appears in the topology picker with its four levels; the capacity card shows the MDT floor (with a "per MDT" figure), the OST reserve line and the FLR factor; assumptions visible in the panel (5% reserve, ZFS slop bounds, no erasure coding).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by cloning the BeeGFS panel and helpers, removing buddy mirror and network fields, adding the Lustre fields; all four locales with full literal keys; add a short "File-level erasure coding is not modelled (not released in 2.16/2.17)" note in help.
- [ ] **Step 4: Run** tests, `tests/i18n`, tsc, lint, `check:dead`. Expected: PASS.
- [ ] **Step 5: Verify in the browser** (`/claude-in-chrome`): Lustre appears, RAID6 10-drive OSTs show 80% before the 5% reserve, FLR 2 halves it, MDT card shows about 381 GiB for 100 M files; copy URL, reload keeps state. Report what was seen; if the browser tools are unavailable say so.
- [ ] **Step 6: Commit** `feat(lustre): options panel, labels and capacity card`.

### Task 7: Docs and cleanup

**Files:** `docs/ENGINES.md` (Lustre formulas with sources and what is not modelled), `docs/ARCHITECTURE.md`, `docs/USER-GUIDE.md`, `README.md` (platform list), `CHANGELOG.md` (bullet under the 4.1.0 heading), `CLAUDE.md` (platform list in Project Overview), spec status line, `docs/BACKLOG.md` if it lists Lustre.

- [ ] **Step 1: Update** each doc from the shipped behaviour, citing the verified manual pages; state the open items (primary-source gaps from Task 0, FLR limited to 2 copies, no erasure coding, validator alerts not rendered in the UI).
- [ ] **Step 2: Remove** any temporary allow-list entries added during Tasks 1 to 6; run `npm run lint`, `npm run test:run`, both `tsc -p`, `npm run check:dead`.
- [ ] **Step 3: Commit** `docs(lustre): platform documentation`, then stop and ask the owner before pushing or opening a PR.

---

## Self-Review

- **Spec coverage:** levels, options and formulas (Task 1), MDT advisory with DoM (Task 2), performance, resilience and validators (Tasks 3 to 5), UI (Task 6), docs (Task 7), verification of sources (Task 0). Spec deviations (no `backend`, FLR 1 or 2) are listed in Rulings.
- **Types:** `LustreOptions` field names are used identically across tasks; level and alert-code names are consistent.
- **Open points for the implementer:** the exact shape of `lustreDetails` and the usable-adjustment helper follow the BeeGFS equivalents named in the wiring map; the capabilities probe may force Task 1 to register the strategy (already included).
- **Proportion:** the plan is about 1.3 times the spec, justified by the number of integration hooks (the map lists about 175 sites).
