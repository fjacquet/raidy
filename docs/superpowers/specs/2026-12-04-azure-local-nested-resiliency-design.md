# Azure Local: nested resiliency and MAP mirror share (design)

Status: **approved by the owner (2026-12-04), implemented on feat/azure-local-nested**. Target release: 4.1.0 (not part of 4.0.0).
Evidence: [`../research/2026-12-04-azure-local-capacity.md`](../research/2026-12-04-azure-local-capacity.md)
(every figure re-read from Microsoft Learn on 2026-12-04 and compared with the engine).

## Intent and why

VMware's pricing changes push customers toward Azure Local, so the owner meets real two-node and
small-cluster designs that Raidy cannot model today. The existing S2D strategy already carries the
stepped dual-parity tables, the `min(servers, 4)` reserve and the infrastructure reserve, all matching
Microsoft. What it lacks is the resiliency Microsoft recommends for **exactly two servers**, plus a
configurable mirror share for mirror-accelerated parity. SAN-backed Azure Local is **not** part of
this work (owner decision).

## Goals

1. Two new S2D levels, valid only at exactly 2 fault domains:
   - `nested_mirror`: nested two-way mirror, four copies, **25%** efficiency.
   - `nested_map`: nested mirror-accelerated parity, **32.6% to 40%** by capacity drives per server and
     mirror share.
2. A mirror-share input (10 / 20 / 30%) for `nested_map` and for the existing `map`, defaulting to the
   current 20% so existing results and shared URLs do not change.
3. User-facing platform name "Azure Local" with "Storage Spaces Direct" kept as the technical name.
4. Validation vectors that cite Microsoft's published nested table and worked example.

## Non-goals and anti-goals

- No SAN / disaggregated Azure Local. No scale-limit validators (16 nodes, 4 PB), no cache-ratio rule,
  no quorum warning: those figures were not confirmed on a primary page (see research doc, section U).
- No change to the stepped dual-parity tables, the reserve rule or the 277 GB infrastructure reserve.
- Anti-goal: shifting any existing S2D result or invalidating an existing shared URL. Default values
  must keep today's numbers byte-for-byte.

## Approach (chosen: extend S2D, rename in labels)

Considered: (A) extend the S2D strategy with two levels and one option; (B) a separate "Azure Local"
platform entry reusing the strategy; (C) rename only. The owner picked A plus the label rename of C.
B would duplicate a panel for little real difference; C alone leaves the two-node need unserved.

## Design

### Model

- `S2DTopology` gains `'nested_mirror' | 'nested_map'`.
- `S2DOptions` gains `mapMirrorPercent: 10 | 20 | 30`, default `20` (omitted from the URL hash by the
  existing default-omission, so old links are unaffected). Add it to `src/utils/schemas.ts` in the same
  commit (required-field rule from CLAUDE.md gotchas).

### Strategy (`src/engines/volumetry/strategies/s2d.ts`)

- `nested_mirror`: fraction `0.25`.
- `nested_map`: capacity drives per server `d = clamp(floor(capacityDrives / faultDomains), 4, 7)`, mirror
  share `m = mapMirrorPercent / 100`:
  `fraction = 1 / (2 x (m / 0.5 + (1 - m) / ((d - 1) / d)))`.
  **The `d` cap at 7 is mandatory**: the published table is flat from 7 and an uncapped formula
  diverges from it at 8 drives (research doc, derivation section).
- `map`: replace the fixed `0.2` with `mapMirrorPercent / 100`; with the default the result is
  unchanged.
- The pipeline in `src/engines/volumetry/index.ts` (reserve, infrastructure reserve, ReFS overhead) is
  untouched. For two servers the reserve is two capacity drives, which the existing
  `min(faultDomains, 4)` already yields.

### UI and validation

- `S2dOptionsPanel`: nested levels appear in the level picker only when `faultDomains === 2`; a
  segmented control for the mirror share shows for `map` and `nested_map`.
- Validators: nested level with `faultDomains !== 2` is an error; nested level with fewer than 4
  capacity drives per server is a warning (Microsoft minimum, and the engine clamps `d` to 4);
  `map` / `dual_parity` below 4 fault domains stays handled as today. Suggested extra warning, the
  builder decides after reading the validators: `map` with `mirrorCopies = 2` (Microsoft describes
  mixed resiliency as three-way mirror plus dual parity).
- Changing `faultDomains` away from 2 while a nested level is selected must not leave an invalid
  state silently: either snap the level or surface the validator alert (builder picks the existing
  pattern).

### Naming and content

- Topology label `s2d` becomes "Azure Local / S2D" in the four locales; keep the "Azure Stack HCI"
  wording only where history matters. The guide text already says Azure Local.
- i18n in en, fr, de, it with full literal key paths (orphanKeys rule), including help text for the
  two levels and the mirror share, and the guide section on S2D resiliency.

### Tests (evidence-bearing)

- Vectors in `tests/fixtures/s2d-vectors.ts` citing Microsoft's nested-resiliency page:
  - nested two-way mirror = 25%;
  - nested MAP: every cell of the published table (4 to 7+ drives x 10 / 20 / 30%), including an
    8-drive case that must equal the 7+ row;
  - the worked example: 100 GB, 10% mirror, 6 drives gives a 256 GB footprint, 39.1%.
- `map` with default share equals today's value (regression guard); URL round trip with and without
  the new field.
- Property: nested fraction is non-decreasing in `d` up to 7, flat beyond; non-increasing in mirror share.

### Docs (same commit as the code)

`docs/ENGINES.md` (S2D formulas and sources), `docs/USER-GUIDE.md`, `CHANGELOG.md` ("4.1.0"),
`docs/vendor-specs/Spécification S2D.md` pointer to the research note, README feature line.

## Left to the builder

- Every place that switches on S2D level names besides the volumetry strategy: the performance engine
  (write amplification for four-copy nested mirror is **not researched**, decide whether to model it
  or leave performance unchanged and say so), the resilience worker level mapping, tiering,
  `outputRelevance`, the Sankey/labels. Grep the level names before writing the plan.
- Whether the mirror share should allow free values; the published table only covers 10 / 20 / 30.
- The exact validator placement and wording, following existing alert codes.

## Open questions for the owner

None blocking. Call made without asking: nested levels at exactly 2 fault domains only, as Microsoft
states ("only use nested resiliency if your cluster has exactly two servers").
