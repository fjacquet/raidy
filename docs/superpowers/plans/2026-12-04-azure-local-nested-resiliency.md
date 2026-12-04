# Azure Local Nested Resiliency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add two 2-node S2D levels (`nested_mirror`, `nested_map`) and a MAP mirror-share input, and relabel S2D as "Azure Local / S2D".

**Architecture:** Extend the existing S2D volumetry strategy (`src/engines/volumetry/strategies/s2d.ts`) with two levels and one option; the reserve, infrastructure reserve and ReFS pipeline in `src/engines/volumetry/index.ts` stays untouched. Defaults keep every existing result and shared URL identical.

**Tech Stack:** TypeScript, React, Zustand, Zod v4, Vitest, i18next (en/fr/de/it), Biome, knip.

**Spec:** `docs/superpowers/specs/2026-12-04-azure-local-nested-resiliency-design.md`
Evidence: `docs/superpowers/research/2026-12-04-azure-local-capacity.md` (Microsoft Learn, fetched 2026-12-04).

## Global Constraints

- Nested levels valid only at exactly 2 fault domains ("only use nested resiliency if your cluster has exactly two servers").
- `nested_mirror` fraction = **0.25**. `nested_map` fraction = `1 / (2 * (m / 0.5 + (1 - m) / ((d - 1) / d)))`, `m = mapMirrorPercent / 100`, `d = clamp(floor(driveCount / faultDomains), 4, 7)`. **The cap at 7 is mandatory.**
- `mapMirrorPercent: 10 | 20 | 30`, default **20**. Default must not change any existing S2D result or shared URL.
- New option fields go in `src/utils/schemas.ts` in the same commit, and must not break parsing of URLs saved without them (nested `z.object` requires declared keys: use `.default(20)`).
- i18n: en, fr, de, it, full literal key paths at call sites (orphanKeys test).
- Docs updated in the same commit as the code they describe. Commit trailers: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_0148C11XFkiMQXNPGR14kRLN`; multi-line messages via `git commit -F <file>`.
- Type-check only with `npx tsc --noEmit -p tsconfig.app.json` and `-p tsconfig.test.json`. Gate: `npm run lint`, `npm run test:run`, `npm run check:dead`.
- No SAN-backed Azure Local, no scale-limit/cache-ratio/quorum validators (research section U, unverified).
- Branch: create `feat/azure-local-nested` from `main` (after the docs branch is merged, or from `docs/research-azure-local-gluster-lustre` if the owner has not merged it). Do not push without being asked.

## Review Focus

- 8+ capacity drives per server in nested MAP: must equal the "7+" row, not an uncapped formula (Task 1 test).
- Old shared URL without `mapMirrorPercent`: must parse and give today's MAP number (Task 1 tests).
- User switches `faultDomains` from 2 to 4 while a nested level is selected: engine must not silently return nested numbers for a cluster that cannot use them; validator shows an error (Task 2 test).
- Nested level with fewer than 4 capacity drives per server: warning, and engine clamps `d` to 4 rather than dividing oddly (Tasks 1 and 2 tests).
- `mapMirrorPercent` set while level is not MAP: ignored, no effect on other levels (Task 1 test).

## File Structure

- Modify `src/types/topology.ts`: `S2DTopology`, `S2DOptions`, `DEFAULT_S2D_OPTIONS`.
- Modify `src/utils/schemas.ts`: level enum and `S2DOptionsSchema`.
- Modify `src/engines/volumetry/strategies/s2d.ts`: strategy math (one exported helper `getNestedMapEfficiency`).
- Modify `src/engines/performance/strategies/s2d.ts`, `src/workers/resilienceWorker.ts`, `src/components/layout/OutputDashboard.tsx`: level handling elsewhere.
- Modify `src/utils/validators.ts` and `src/i18n/locales/*/validation.json`: alerts.
- Modify `src/components/inputs/topology-options/{topologyConstants.ts,S2dOptionsPanel.tsx}` and `src/i18n/locales/*/{topology,help,guide}.json`: UI and labels.
- Modify `tests/fixtures/s2d-vectors.ts`, `tests/engines/volumetry/vectors/s2d.spec.ts` (unchanged runner), plus new `tests/engines/volumetry/strategies/s2d-nested.spec.ts`.
- Docs: `docs/ENGINES.md`, `docs/USER-GUIDE.md`, `docs/vendor-specs/Spécification S2D.md`, `README.md`, `CHANGELOG.md`.

---

### Task 1: Engine, types, schema, vectors

**Files:**
- Modify: `src/types/topology.ts` (S2DTopology ~34-39, S2DOptions ~222-235, DEFAULT_S2D_OPTIONS ~711)
- Modify: `src/utils/schemas.ts` (level enum line ~50, `S2DOptionsSchema` ~167)
- Modify: `src/engines/volumetry/strategies/s2d.ts`
- Modify: `tests/fixtures/s2d-vectors.ts`
- Create: `tests/engines/volumetry/strategies/s2d-nested.spec.ts`

**Interfaces:**
- Produces: `S2DTopology` gains `'nested_mirror' | 'nested_map'`; `S2DOptions.mapMirrorPercent: 10 | 20 | 30`; `export function getNestedMapEfficiency(drivesPerServer: number, mirrorShare: number): number` in `strategies/s2d.ts` (returns fraction 0-1, applies the 4..7 clamp itself).
- Consumes: existing `s2dStrategy.calculateDataFraction(level, driveCount, options)` where `driveCount` is the total capacity drive count passed by `calculationHelpers.ts` and `options` is `S2DDataFractionOptions`.

- [ ] **Step 1: Write failing tests** in `tests/engines/volumetry/strategies/s2d-nested.spec.ts`:
  - `it.each` over every cell of Microsoft's table (source: nested-resiliency page): drives 4,5,6,7 and 10/20/30% expect `35.7, 34.1, 32.6 / 37.7, 35.7, 33.9 / 39.1, 36.8, 34.7 / 40.0, 37.5, 35.3` (percent, `toBeCloseTo(x / 100, 3)` on `getNestedMapEfficiency(d, m)`).
  - `getNestedMapEfficiency(8, 0.1)` and `(12, 0.1)` equal `getNestedMapEfficiency(7, 0.1)` (cap); `(3, 0.2)` equals `(4, 0.2)` (floor clamp).
  - Worked example: `1 / getNestedMapEfficiency(6, 0.1)` is `2.56` (256 GB for 100 GB) within 1e-9.
  - `s2dStrategy.calculateDataFraction('nested_mirror', 8, { ...DEFAULT_S2D_OPTIONS, faultDomains: 2 })` is `0.25`.
  - `calculateDataFraction('nested_map', 16, { ...DEFAULT_S2D_OPTIONS, faultDomains: 2, mapMirrorPercent: 20 })` (8 per server) equals `getNestedMapEfficiency(8, 0.2)` = `0.375` ±1e-3.
  - Regression: `calculateDataFraction('map', 16, { ...DEFAULT_S2D_OPTIONS, faultDomains: 7, isAllFlash: false })` equals `0.1 + 0.8 * 2 / 3` (today's value); with `mapMirrorPercent: 30` it equals `0.3 / 2 + 0.7 * 2 / 3`.
  - Level not map ignores share: `calculateDataFraction('mirror', 8, { ...DEFAULT_S2D_OPTIONS, mapMirrorPercent: 30 })` is `0.5`.
  - Monotonicity (fast-check or plain loops): efficiency non-decreasing in `d` over 4..7, non-increasing in mirror share over 0.1/0.2/0.3.
  - Schema: parsing an S2D options object **without** `mapMirrorPercent` succeeds and yields `20` (use the exported config schema entry point already used by `tests/utils/urlStorage.spec.ts`; read it for the exact function).
- [ ] **Step 2: Run** `npm run test:run -- tests/engines/volumetry/strategies/s2d-nested.spec.ts`. Expected: FAIL (missing export/levels).
- [ ] **Step 3: Implement** types, `DEFAULT_S2D_OPTIONS.mapMirrorPercent = 20`, schema (`z.union([z.literal(10), z.literal(20), z.literal(30)]).default(20)` in `S2DOptionsSchema`; add both levels to the enum), and in `strategies/s2d.ts`: `getNestedMapEfficiency` per Global Constraints, `case 'nested_mirror': return 0.25`, `case 'nested_map'` using `Math.floor(driveCount / faultDomains)`, and `map` replacing the literal `0.2`/`0.8` with `mapMirrorPercent`. Use `s2dOptions?.mapMirrorPercent ?? 20`. Update the file header comment to list the new levels and cite the Microsoft nested-resiliency page (rev. 2025-08-22).
- [ ] **Step 4: Add vectors** to `tests/fixtures/s2d-vectors.ts` for `nested_mirror` (2 servers, 8 drives, 25%) and `nested_map` (2 servers, 16 drives = 8 per server, 20% mirror, 37.5%), with `expectedUsable` computed through the same documented reserve pipeline as the neighbouring vectors (reserve = `min(2, 4) = 2` drives, 277 GB infra, 0.98 ReFS) and `source`/`url` citing `https://learn.microsoft.com/en-us/azure/azure-local/concepts/nested-resiliency`. Use `overrides: { s2dOptions: { ...DEFAULT_S2D_OPTIONS, faultDomains: 2 } }`. Recompute by hand; do not copy the engine output.
- [ ] **Step 5: Run** `npm run test:run -- tests/engines tests/utils`, then both `tsc -p` checks. Expected: PASS, no type errors (fix any exhaustive `switch`/`Record<S2DTopology, ...>` the compiler flags; those are the other level consumers, handled in Task 3).
- [ ] **Step 6: Commit** `feat(s2d): nested resiliency levels and MAP mirror share (engine)` including the spec reference.

### Task 2: Validators

**Files:**
- Modify: `src/utils/validators.ts` (`validateS2DResiliency`, ~262-300)
- Modify: `src/i18n/locales/{en,fr,de,it}/validation.json` (`s2d` block next to `mapMinNodes`)
- Test: `tests/utils/validators.spec.ts` (next to the S2D cases ~969; reuse `createS2DInput`)

**Interfaces:**
- Consumes: `createS2DInput(level, s2dOptionsOverrides)` test helper; `ValidationAlert { severity, code, message, recommendation }`; `tv('s2d.<key>', params)`.
- Produces: alert codes `S2D_NESTED_EXACT_NODES` (error), `S2D_NESTED_MIN_DRIVES` (warning), `S2D_MAP_TWO_WAY` (warning).

- [ ] **Step 1: Write failing tests** (in `validators.spec.ts`): `nested_mirror` and `nested_map` with `faultDomains: 3` and with `4` return an error with code `S2D_NESTED_EXACT_NODES`; with `faultDomains: 2` none. `nested_map` with 2 nodes and fewer than 8 total drives (below 4 per server) returns warning `S2D_NESTED_MIN_DRIVES` (read how the validator input exposes the drive count; add it to `createS2DInput` if missing). `map` with `mirrorCopies: 2` and 4+ nodes returns warning `S2D_MAP_TWO_WAY`; with `mirrorCopies: 3` none.
- [ ] **Step 2: Run** the spec file. Expected: FAIL.
- [ ] **Step 3: Implement** the three alerts in `validateS2DResiliency` following the existing alert shape, and add the message and recommendation keys in all four locales (`nestedExactNodes`, `nestedExactNodesRecommendation`, `nestedMinDrives`, `nestedMinDrivesRecommendation`, `mapTwoWay`, `mapTwoWayRecommendation`), written out as full literal `tv(...)` calls.
- [ ] **Step 4: Run** `npm run test:run -- tests/utils tests/i18n`. Expected: PASS (i18n parity and orphan-key tests included).
- [ ] **Step 5: Commit** `feat(s2d): validators for nested levels and two-way MAP`.

### Task 3: Other level consumers (performance, resilience, dashboard)

**Files:**
- Modify: `src/engines/performance/strategies/s2d.ts` (`getWritePenalty`)
- Modify: `src/workers/resilienceWorker.ts` (~264)
- Modify: `src/components/layout/OutputDashboard.tsx` (~61, `mirrorCopies` selection)
- Test: `tests/engines/s2d-performance.spec.ts`, `tests/workers/resilience.spec.ts`, `tests/engines/performance/strategies/perf-strategies.spec.ts` (add rows next to the existing S2D ones)

**Interfaces:**
- Consumes: existing `getWritePenalty(level, options?)` and the resilience level-to-tolerance mapping.

- [ ] **Step 1: Write failing tests**: write penalty `nested_mirror` = `4.0` (Microsoft: "writes four copies of everything"); `nested_map` = `4.5` (four-copy mirror portion plus the same 0.5 convention as `map`; this is our modelling choice, not a Microsoft figure); resilience mapping `nested_mirror` and `nested_map` tolerate `2` failures (Microsoft: two drives, or a server and a drive on the remaining server).
- [ ] **Step 2: Run** the three spec files. Expected: FAIL.
- [ ] **Step 3: Implement** the cases; in `OutputDashboard.tsx` return `4` copies for `nested_mirror` so the mirror-copies label matches. Add a one-line code comment on the penalty choice: `shortcut: nested write penalty not sourced from Microsoft, revisit if a vendor figure appears`.
- [ ] **Step 4: Run** `npm run test:run -- tests/engines tests/workers`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(s2d): performance and resilience handling for nested levels`.

### Task 4: UI, labels and naming

**Files:**
- Modify: `src/components/inputs/topology-options/topologyConstants.ts` (the `s2d` list ~151-181)
- Modify: `src/components/inputs/topology-options/S2dOptionsPanel.tsx`
- Modify: `src/i18n/locales/{en,fr,de,it}/topology.json` (top-level `"s2d": "S2D"` platform label and the `s2d` block), `help.json` (`s2d.map` text, new `s2d.mapMirrorPercent`), `guide.json` (`s2d.map` text ~127 plus nested levels)
- Test: `tests/components/inputs/` S2D panel test if one exists, otherwise a new `S2dOptionsPanel.spec.tsx` (stub `window.matchMedia`, per CLAUDE.md gotcha)

**Interfaces:**
- Consumes: `useConfigStore().setS2DOptions({ mapMirrorPercent })`, `s2dOptions.faultDomains`, the level-picker list in `topologyConstants.ts`.

- [ ] **Step 1: Write failing tests**: panel with `faultDomains = 2` offers nested levels in the level list; with `faultDomains = 4` it does not. A mirror-share segmented control (`10 / 20 / 30 %`) renders for `map` and `nested_map` and not for `mirror`; clicking `30` calls the store with `mapMirrorPercent: 30`. Platform label is "Azure Local / S2D" in en.
- [ ] **Step 2: Run** the spec. Expected: FAIL.
- [ ] **Step 3: Implement**: add the two level entries to `topologyConstants.ts` and make the picker hide them unless `faultDomains === 2` (read how the level list is rendered, filter at that point; when `faultDomains` changes away from 2 while a nested level is selected, keep the selection and let the Task 2 error show, per the spec). Add the segmented control to `S2dOptionsPanel.tsx` with `t('s2d.mapMirrorPercent')` literal. Update the four locales: platform label "Azure Local / S2D", level labels/descriptions for `nested_mirror` ("Nested two-way mirror", "four copies, 25%, exactly 2 nodes") and `nested_map`, MAP texts no longer saying a fixed ~20%.
- [ ] **Step 4: Run** `npm run test:run`, `npm run lint`, both `tsc -p` checks, `npm run check:dead`. Expected: all pass.
- [ ] **Step 5: Verify in the browser** (`/claude-in-chrome`, dev server): choose S2D, 2 nodes, 8 drives per node, nested MAP 20% shows 37.5% efficiency; switch to 4 nodes and confirm the nested options disappear and the error appears; copy URL, reload, state survives. Report what was observed.
- [ ] **Step 6: Commit** `feat(s2d): Azure Local labels, nested level picker and MAP mirror share`.

### Task 5: Docs and release notes

**Files:**
- Modify: `docs/ENGINES.md` (S2D section: levels, nested formula with the 7-drive cap, MAP share, sources)
- Modify: `docs/USER-GUIDE.md` (S2D resiliency options, the new inputs)
- Modify: `docs/vendor-specs/Spécification S2D.md` (pointer to `docs/superpowers/research/2026-12-04-azure-local-capacity.md`)
- Modify: `README.md` (platform feature line says Azure Local), `CHANGELOG.md` (new `4.1.0` entry; bump `package.json` version only when the owner says release)

- [ ] **Step 1: Update each doc** from the shipped behaviour (not from the spec), citing the Microsoft nested-resiliency page and stating that nested levels need exactly 2 nodes and the write penalty for nested levels is a modelling choice.
- [ ] **Step 2: Run** `npm run lint` and `npm run test:run`. Expected: PASS.
- [ ] **Step 3: Commit** `docs(s2d): nested resiliency and MAP mirror share`. Then stop and ask the owner before pushing, opening a PR or releasing.

---

## Self-Review

- **Spec coverage:** levels and formula (Task 1), mirror-share input and default (Tasks 1, 4), validators (Task 2), naming and i18n (Task 4), vectors citing Microsoft (Task 1), other level consumers left to the builder in the spec (Task 3), docs (Task 5). Scale limits, cache ratio, quorum, SAN are excluded by the spec.
- **Types:** `getNestedMapEfficiency(drivesPerServer, mirrorShare)` and `mapMirrorPercent` are used with the same names across Tasks 1 and 4; level names `nested_mirror` / `nested_map` consistent throughout.
- **Open point for the implementer:** `driveCount` reaching the strategy is the total drive count (confirm in `calculationHelpers.ts`); if it already excludes hot spares, per-server `d` follows that value.
- **Proportion:** the plan is about the size of the spec; bodies are left to the implementer except the formula and pinned values.
