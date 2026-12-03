# Raidy 4.0.0 — Soft Elevation Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Raidy 4.0.0: PDF export removed, the whole UI restyled in the "Soft elevation" look, the capacity Sankey rebuilt as a showpiece with floating label chips, and the PPTX export matched to the new look.

**Architecture:** Design tokens first. Elevation, surfaces and six metric tints live once in `src/index.css` (`@theme` plus `@layer components`). Components move onto shared classes (`.panel`, `.metric-card`, `.chip`). The Sankey's geometry moves out of the component into pure, tested helpers (`sankeyModel.ts`), and the component only renders them. One `exportPalette.ts` gives the same colours to chart capture and to PPTX.

**Tech Stack:** React 19, Tailwind v4 (`@tailwindcss/vite`), d3-sankey, pptxgenjs-plus 4.1.x, html-to-image, Vitest + Testing Library (jsdom), Biome.

**Spec:** `docs/superpowers/specs/2026-12-03-soft-elevation-redesign-design.md`

## Global Constraints

- One branch `feat/v4-soft-elevation`, one PR, one release `v4.0.0`. No 4.x.y intermediates.
- Build order: PDF removal → tokens/frame/cards → Sankey → PPTX.
- Node `^22.22.2 || ^24.15.0 || >=26.0.0`. Type-check with `npm run typecheck`, never `tsc` against the root `tsconfig.json`.
- Biome: 2-space indent, 100-char lines, single quotes, semicolons as needed. Run `npm run lint:fix` before each commit.
- Mix neutrals `in oklab` (never `in oklch`: Chromium tints low-chroma colours pink). Generate tints with `color-mix(in oklab, …)`, not by editing oklch lightness.
- Contrast: text ≥ 4.5:1 against every gradient stop under it; component boundaries ≥ 3:1.
- Forced Colors: every card, chip and metric card keeps a `CanvasText` border under `@media (forced-colors: active)`. Shadows and gradients must never be the only cue.
- Motion: new transitions only inside `@media (prefers-reduced-motion: no-preference)`.
- No store default changes (shared URLs must keep their meaning).
- Docs in the same commit as the behaviour they describe (README, `docs/*`, CHANGELOG).
- i18n: full key paths at call sites (no template keys). New keys go into all four locales (`en`, `fr`, `de`, `it`).
- Component tests that render input panels stub `window.matchMedia`. Tests that render the Sankey stub `ResizeObserver` (see `tests/components/outputs/CapacityAct.spec.tsx:7`).
- Security bumps: if any dependency needs a security bump, bump ALL dependencies in the repo, not only the flagged one.

## Review Focus

1. **Tiny flows.** ZFS slop or hot spares can be under 1% of raw. Their chip must not overlap a neighbour's chip, and the node bar stays at least 1px tall. Owner: Task 4, test `placeChips separates colliding chips`.
2. **No compression.** When `effectiveCapacity <= usableCapacity` the Usable→Effective link carries `usableCapacity` and the "× ratio" pill is hidden, never "× 1.0". Owner: Task 4, test `hides the compression pill when there is no gain`.
3. **Narrow desktop (1024–1280px with sidebar).** At `MIN_WIDTH` 360 the rightmost chip must stay inside the SVG and never be clipped. Owner: Task 4, test `keeps right-column chips inside the width`.
4. **Long labels in German/French.** Chips size from their text, not a fixed width, and the Sankey uses translated names. It currently hard-codes English names. Owner: Task 4, test `uses translated node names`.
5. **Dark-mode export.** The captured PNG background must equal the dark card surface (`#1E2035`), not the old page colour, or the chips sit on a visible rectangle in the deck. Owner: Task 5, test `captureBackground follows the export palette`.

---

### Task 0: Branch and security pre-check

**Files:** none (git and GitHub only)

- [ ] **Step 1: Create the branch from the spec branch so the spec travels with the code**

Run: `git switch docs/soft-elevation-design && git switch -c feat/v4-soft-elevation`
Expected: on `feat/v4-soft-elevation`, with commits `4ea37a0` and `367be95` in `git log`.

- [ ] **Step 2: Check for pending security work**

Run: `gh api repos/fjacquet/raidy/dependabot/alerts --jq '[.[]|select(.state=="open")]|length'`, then `gh pr list --author app/dependabot --state open`, then `npm audit --omit=dev` and `npm audit`.
Expected: 0 open alerts, no open Dependabot PRs, audit clean. If any are found: run `npm outdated`, bump every dependency (`npm update`, plus explicit majors where a Dependabot PR exists), run `npm run build && npm run test:run`, and commit `chore(deps): bump all dependencies` before Task 1. Write the findings into the PR description later.

---

### Task 1: Remove the PDF export

**Files:**
- Delete: `src/utils/exportPdf.ts`, `tests/utils/exportPdf.spec.ts`, `src/i18n/locales/{en,fr,de,it}/pdf.json`
- Modify: `src/utils/index.ts:5`, `src/components/layout/OutputDashboard.tsx:23,128-140,232`, `src/components/outputs/acts/TakeawayAct.tsx:16,26,40-72`, `src/i18n/config.ts:33`, `src/i18n/locales/*/output.json` (`export.pdf`, `export.pdfDesc`), `tests/i18n/orphanKeys.spec.ts:57`, `tests/components/outputs/TakeawayAct.spec.tsx:25`, `tests/utils/powerscaleExportContent.spec.ts:16,270-320`, `vite.config.ts:29-30,42-45`, `scripts/check-bundle-size.mjs:11-16,31`, `package.json`, `package-lock.json`
- Modify (comments): `src/utils/formatBottleneck.ts:1-11`, `src/utils/pptxContent.ts:65`, `src/utils/powerscaleExportContent.ts:10`, `src/utils/captureChart.ts:2`
- Docs: `README.md:43`, `docs/ARCHITECTURE.md:19-20,364,510-528`, `docs/SECURITY.md:11,124-136,163`, `docs/USER-GUIDE.md:153`, `docs/CONFIGURATION.md:65`, `docs/DEVELOPMENT.md:23`, `CHANGELOG.md`

**Interfaces:**
- Produces: `TakeawayAct` props without `onExportPdf`. The `pdf` i18n namespace no longer exists.

- [ ] **Step 1: Write the failing test.** In `tests/components/outputs/TakeawayAct.spec.tsx` add `it('offers only the PowerPoint export')`: render without `onExportPdf`, then `expect(screen.queryByText(/PDF/i)).toBeNull()` and `expect(screen.getByText('PowerPoint')).toBeInTheDocument()` (use the actual `export.pptx` English string from `output.json`).
- [ ] **Step 2: Run it.** `npm test -- tests/components/outputs/TakeawayAct.spec.tsx --run`. Expected: FAIL (the PDF button is still rendered).
- [ ] **Step 3: Remove the code.** Delete the PDF button and the `onExportPdf` prop from `TakeawayAct`, `handleExportPdf` and its import from `OutputDashboard`, and the `exportToPdf` re-export. Delete `exportPdf.ts`, its spec, and the PDF cases in `powerscaleExportContent.spec.ts` (the `exportToPdf` import, the `afterAll` .pdf cleanup, and the `it` blocks that call `exportToPdf`). Keep every PPTX case.
- [ ] **Step 4: Remove i18n.** Delete the four `pdf.json` files, `'pdf'` from `NAMESPACES`, the `pdf` line in `orphanKeys.spec.ts`, and `export.pdf` / `export.pdfDesc` in all four `output.json`.
- [ ] **Step 5: Remove dependencies.** `npm uninstall jspdf jspdf-autotable dompurify`. Then `npm ls html2canvas canvg core-js`. Expected: empty (all three were transitive through jspdf).
- [ ] **Step 6: Remove build plumbing.** In `vite.config.ts`, delete the `vendor-pdf` branch and its comment, and drop `chunkSizeWarningLimit` back to Vite's default (delete the line and its comment). In `check-bundle-size.mjs`, delete the `vendor-pdf` budget and the html2canvas comment block. The `index` budget stays at 420 KiB.
- [ ] **Step 7: Fix comments and docs.** Update the comments that name the PDF path, and update every doc line listed above. CHANGELOG gets a new `## [4.0.0] - Unreleased` section with `### Removed` → "**BREAKING:** PDF export. PowerPoint is the only export." SECURITY.md: remove the PDF sanitization section and checklist line.
- [ ] **Step 8: Verify.** `npm run test:run && npm run build && npm run check:bundle-size`, then `git grep -n -i -E "jspdf|exportPdf|exportToPdf|dompurify|vendor-pdf|'pdf'"`. Expected: tests and build pass, the bundle check lists only the `index` chunk, and the grep finds hits only in `CHANGELOG.md` and under `docs/superpowers/`.
- [ ] **Step 9: Commit.** `git commit -m "feat!: remove PDF export"`, with body "BREAKING CHANGE: the PDF export, jspdf, jspdf-autotable and dompurify are removed."

---

### Task 2: Design tokens, shared classes and tinted MetricCard

**Files:**
- Modify: `src/index.css` (`@theme`, `@layer components`)
- Modify: `src/components/outputs/MetricCard.tsx`, its callers in `src/components/outputs/acts/CapacityAct.tsx:89-110` and `src/components/outputs/acts/CostAct.tsx:27-36`
- Test: `tests/components/outputs/MetricCard.spec.tsx`

**Interfaces:**
- Produces, CSS: utilities `shadow-elev-1` … `shadow-elev-4`; classes `.panel` (elevation 2), `.panel-sunken`, `.metric-card` (reads `--tint`), `.chip`, `.chip-dot`; custom property `--color-limit` (cyan).
- Produces, TS: `export type MetricTint = 'primary' | 'capacity' | 'limit' | 'safe' | 'overhead' | 'parity' | 'neutral'`, and `MetricCard({ label, children, subvalue, tint = 'neutral' })`. The `color` prop is removed.

- [ ] **Step 1: Write the failing test.** `it('applies the tint as a CSS variable and class')`: render `<MetricCard label="Usable" tint="capacity">42</MetricCard>`. Then `expect(card).toHaveClass('metric-card')` and `expect(card.style.getPropertyValue('--tint')).toBe('var(--color-capacity)')`. Add `it('neutral tint draws no accent')`: with no `tint` prop, `--tint` is `var(--color-slate-400)`.
- [ ] **Step 2: Run it.** `npm test -- tests/components/outputs/MetricCard.spec.tsx --run`. Expected: FAIL.
- [ ] **Step 3: Add the tokens to `@theme` in `src/index.css`.**
  - `--color-limit: oklch(72% 0.13 210);`
  - Page surface `--color-page: oklch(97.5% 0.005 250);` and sunken `--color-sunken: oklch(98.5% 0.004 250);`
  - Four shadows. Use `--shadow-tint: oklch(30% 0.03 260)` and write each as a stack:
    - `--shadow-elev-1: 0 1px 2px color-mix(in oklab, var(--shadow-tint) 6%, transparent), 0 2px 6px color-mix(in oklab, var(--shadow-tint) 5%, transparent);`
    - `--shadow-elev-2: 0 1px 2px …6%, 0 4px 12px …6%, 0 12px 32px …5%;`
    - `--shadow-elev-3: 0 2px 4px …8%, 0 8px 20px …8%, 0 20px 48px …6%;`
    - `--shadow-elev-4: 0 4px 8px …10%, 0 16px 32px …10%, 0 32px 64px …8%;`
- [ ] **Step 4: Add the shared classes to `@layer components`.**
  - `.panel`: white background, `rounded-xl` (12px), a `color-mix(in oklab, var(--color-slate-300) 70%, white)` border (check ≥ 3:1 against the page), `shadow-elev-2`.
  - Dark `.panel`: `bg-surface-800`, `border-surface-700`, `box-shadow: inset 0 1px 0 oklch(100% 0 0 / .06)`.
  - `.panel-sunken`: background `--color-sunken`; dark `bg-surface-900`.
  - `.metric-card`: `rounded-[10px] p-3 text-center`, `border-top: 3px solid var(--tint)`, `background: linear-gradient(in oklab, color-mix(in oklab, var(--tint) 10%, white), white 60%)`, `shadow-elev-1`. Dark: gradient from `color-mix(in oklab, var(--tint) 14%, var(--color-surface-800))` to `surface-800`.
  - `.chip`: white, `rounded-[10px]`, `shadow-elev-1`, a 1px border at 3:1; dark `bg-surface-700`.
  - `@media (forced-colors: active) { .panel, .metric-card, .chip { border: 1px solid CanvasText; } }`.
  - `@media (prefers-reduced-motion: no-preference)`: `.panel` and `.metric-card` transition `box-shadow .2s`; `.panel:hover` → `shadow-elev-3`, `.metric-card:hover` → `shadow-elev-2` (spec: hover lifts one level).
  - Body background becomes `--color-page`.
- [ ] **Step 5: Implement the tinted `MetricCard`** in `MetricCard.tsx`. Map the tint to the variable as `{ primary: 'var(--color-primary-500)', capacity: 'var(--color-capacity)', limit: 'var(--color-limit)', safe: 'var(--color-safe)', overhead: 'var(--color-overhead)', parity: 'var(--color-parity)', neutral: 'var(--color-slate-400)' }`. The value text stays `text-slate-900 dark:text-white`, because the colour now lives in the stripe and tint, not the number.
- [ ] **Step 6: Migrate the callers.** In CapacityAct: Raw → `primary`, Usable → `capacity`, Operational limit → `limit`, Effective → `safe`. In CostAct: power → `overhead`, energy → `overhead`.
- [ ] **Step 7: Run the tests and build.** `npm run test:run && npm run typecheck`. Expected: PASS. Then fix any `CapacityAct.spec`/`CostAct.spec` assertion that looked for `text-primary-400`: change it to the tint.
- [ ] **Step 8: Commit.** `git commit -m "feat(ui): soft-elevation tokens and tinted metric cards"`

---

### Task 3: Frame, cards, inputs and small charts

**Files:**
- Modify: `src/components/layout/Header.tsx`, `src/components/layout/InputSidebar.tsx`, `src/components/layout/Cockpit.tsx:61` (mobile nav), `src/components/common/AccordionItem.tsx`, `src/index.css` (`.accordion-trigger`, `.gauge-track`), `src/components/common/FormControls.tsx:85,190`, `src/components/common/Slider.tsx`, `src/components/common/SegmentedControl.tsx`, `src/components/common/ThemeToggle.tsx:81`, `src/components/common/InfoTooltip.tsx:75`, `src/components/inputs/topology-options/PowerScaleTierRow.tsx:239`, `src/components/outputs/HeadlineBand.tsx`, `src/components/outputs/DonutChart.tsx`, `src/components/outputs/Speedometer.tsx`
- Test: `tests/components/outputs/HeadlineBand.spec.tsx`, `tests/components/layout/InputSidebar.spec.tsx`

**Interfaces:**
- Consumes: Task 2's classes and `MetricCard`'s `tint`.

Note: the spec's "7 ad-hoc `border border-slate-200` blocks move to `.panel`" is wrong. Six of the seven are inputs, the tooltip and the theme toggle, not cards. Only `PowerScaleTierRow.tsx:239` (a fieldset) becomes `.panel-sunken`. The others get the input treatment below.

- [ ] **Step 1: Write the failing tests.**
  - In HeadlineBand.spec, `it('renders each headline metric as a tinted metric card')`: `container.querySelectorAll('.metric-card').length` equals the number of rendered metrics (5 without a resilience result, 6 with one).
  - In InputSidebar.spec, `it('renders the sidebar on a sunken surface')`: the sidebar root has class `panel-sunken`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: HeadlineBand.** Each metric becomes `<MetricCard>`: usable → `capacity`, effective → `safe`, efficiency → `primary`, peak IOPS → `primary`, survival → `safe`, energy → `overhead`. Keep the existing "run" button inside the survival card when there is no result. The band itself keeps `.panel`.
- [ ] **Step 4: Frame.**
  - Header and mobile nav: white/`surface-800` background, `shadow-elev-1`, bottom/top hairline.
  - InputSidebar root: `panel-sunken`.
  - `.accordion-trigger`: each item a small raised card (`bg-white dark:bg-surface-800 rounded-[10px] shadow-elev-1`), hover lifts to `shadow-elev-2` inside the reduced-motion media query.
- [ ] **Step 5: Inputs.** Text inputs and selects (`FormControls.tsx:85,190`): white/`surface-700` background, `rounded-[10px]`, inset `0 1px 2px` shadow, focus ring unchanged. Slider thumb and SegmentedControl's active segment: `shadow-elev-1`. ThemeToggle and InfoTooltip: `shadow-elev-1` (tooltip `shadow-elev-3`). PowerScaleTierRow fieldset: `panel-sunken rounded-[10px]`. Each keeps a visible border ≥ 3:1.
- [ ] **Step 6: Small charts.** DonutChart, Speedometer and the gauge arcs get `style={{ filter: 'drop-shadow(0 2px 4px rgb(15 23 42 / .15))' }}` on the arc group (not `box-shadow`). Track and fill colours are unchanged.
- [ ] **Step 7: Run all tests.** `npm run test:run && npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 8: Look at it.** `npm run dev`, and check light and dark mode at 1440px and 390px against `docs/superpowers/specs/assets/2026-12-03-soft-elevation/visual-direction.html` (option B). In Chrome DevTools → Rendering, emulate `forced-colors: active` and check that every card still has an edge.
- [ ] **Step 9: Commit.** `git commit -m "feat(ui): soft-elevation frame, cards and inputs"`

---

### Task 4: Sankey showpiece

**Files:**
- Create: `src/components/outputs/sankeyModel.ts`, `tests/components/outputs/sankeyModel.spec.ts`
- Modify: `src/components/outputs/SankeyDiagram.tsx` (rewrite the render), `src/components/outputs/acts/CapacityAct.tsx:82`, `src/index.css` (delete the unused `.sankey-node` / `.sankey-link` rules), `src/i18n/locales/*/output.json` (new key)
- Test: `tests/components/outputs/SankeyDiagram.spec.tsx` (new), `tests/components/outputs/CapacityAct.spec.tsx`

**Interfaces:**
- Produces, in `sankeyModel.ts`:
  - `export type SankeyRole = 'raw' | 'parity' | 'hotSpares' | 'zfsSlop' | 'fsOverhead' | 'usable' | 'effective'`
  - `export interface FlowNode { role: SankeyRole; value: number }`
  - `export interface FlowLink { source: number; target: number; value: number }`
  - `export function buildFlowGraph(v: VolumetryResult): { nodes: FlowNode[]; links: FlowLink[]; compressionRatio: number | null }`: same node and link rules as today's `useMemo`. `compressionRatio` is `effective / usable` when `effectiveCapacity > usableCapacity`, else `null`.
  - `export interface ChipBox { index: number; x: number; y: number; width: number; height: number; compact: boolean; leader: { x1: number; y1: number; x2: number; y2: number } | null }`
  - `export function placeChips(nodes: { x0: number; x1: number; y0: number; y1: number }[], textWidths: number[], bounds: { width: number; height: number }, gap?: number): ChipBox[]`
  - `export const ROLE_COLOR: Record<SankeyRole, string>`: CSS variable references. raw → `var(--color-primary-500)`, parity → `var(--color-parity)`, hotSpares → `var(--color-overhead)`, zfsSlop → `oklch(65% 0.15 300)`, fsOverhead → `oklch(66% 0.17 350)`, usable → `var(--color-capacity)`, effective → `var(--color-safe)`.
- Produces: `SankeyDiagram({ volumetry, width?, height = 420 })`, keeping `id="sankey-diagram"`.

`placeChips` algorithm:
- A chip sits just right of its node (`x = node.x1 + 10`), except right-column nodes, which sit left (`x = node.x0 - 10 - width`). It is vertically centred on the node.
- A two-line chip (height 40) is used when the node is ≥ 44px tall, otherwise a one-line pill (height 24, `compact: true`). Width = `textWidth + 30` (dot + padding).
- Within each column, sort chips by `y` and push each down so `y >= prev.y + prev.height + gap` (default `gap = 6`).
- If a chip then ends past `bounds.height`, push the whole column back up from the bottom.
- A chip moved more than 8px off its node centre gets a `leader` from the node edge to the chip.
- Clamp `x` to `[4, bounds.width - width - 4]`.

- [ ] **Step 1: Write the failing model tests** in `sankeyModel.spec.ts`, with a `VolumetryResult` fixture of raw 64 TB, parity 11, hot spares 4, slop 0, fs 7, usable 42, effective 63:
  - `buildFlowGraph omits zero-value overheads`: no `zfsSlop` node.
  - `buildFlowGraph reports the compression ratio`: `compressionRatio` ≈ 1.5 (`toBeCloseTo(1.5, 2)`).
  - `hides the compression pill when there is no gain`: with effective = usable, `compressionRatio` is `null` and the usable→effective link value equals usable.
  - `placeChips separates colliding chips`: two nodes 2px tall at y 100 and 103 in the same column → chips don't overlap (`b.y >= a.y + a.height + 6`), both `compact`, the lower one has a `leader`.
  - `keeps right-column chips inside the width`: a node at `x0 = 346`, bounds width 360, text width 120 → `x + width <= 356`.
  - `places a two-line chip on a tall node`: node height 200 → `compact === false`, `height === 40`.
- [ ] **Step 2: Run them.** `npm test -- tests/components/outputs/sankeyModel.spec.ts --run`. Expected: FAIL (the module doesn't exist yet).
- [ ] **Step 3: Implement `sankeyModel.ts`** as specified. Run the tests. Expected: PASS.
- [ ] **Step 4: Write the failing component tests** in `SankeyDiagram.spec.tsx` (stub `ResizeObserver`; wrap in the i18n test provider used by `CapacityAct.spec.tsx`):
  - `uses translated node names`: with the language set to `de`, the text "Parität" and "Nutzbar" is present, "Parity" is absent.
  - `renders one gradient per link with unique ids`: `container.querySelectorAll('linearGradient').length === links.length`, and every id is distinct across two rendered diagrams.
  - `renders a chip per node`: `.sankey-chip` count === node count.
  - `exposes the flows as text`: an element with `role="img"` has an `aria-describedby` pointing to a visually hidden list that contains "Parity" / "11 TB" style lines (use the actual `formatBytes` output).
  - `hides the compression pill when there is no gain`: no element matches `[data-testid="compression-pill"]` when effective === usable.
- [ ] **Step 5: Run them.** Expected: FAIL.
- [ ] **Step 6: Implement the `SankeyDiagram` render.**
  - Layout: the existing d3-sankey generator with `nodeWidth(14)`, `nodePadding(18)`, extent `[[10, 10], [renderWidth - 10, height - 10]]`.
  - Links: filled ribbons. Build the area path from `sankeyLinkHorizontal` geometry: `y0 ± width/2` to `y1 ± width/2` with cubic midpoints, as in the mockup. Fill `url(#<useId()>-g<i>)`, a `linearGradient` in `userSpaceOnUse` from `source.x1` to `target.x0`, with stops at the two role colours. Fill opacity `.45` (dark `.55`). A 1.5px seam stroke: `stroke="white"` (dark: `var(--color-surface-800)`).
  - Nodes: `rx={4}` bars with `filter: drop-shadow(0 2px 4px rgb(15 23 42 / .25))`.
  - Chips: `<g className="sankey-chip">` with a rect, a dot, the name and the value. Measure the text width with a canvas `measureText` in a `useMemo`, keyed on labels and font (12px system-ui). Use an SVG `<filter>` drop shadow defined once in `<defs>`, not a CSS filter, so html-to-image rasterises it. Draw the leader line (`stroke` slate-400, 1px) when present.
  - Names: `t('output:capacity.raw')` for raw, `t('output:capacity.segments.<role>')` for overheads and usable, `t('output:capacity.effective')` for effective. Write each key literally; no template keys.
  - Compression pill: centred between the usable and effective columns, `data-testid="compression-pill"`, text `t('output:capacity.compressionGain', { ratio })` where `ratio` is formatted to 1 decimal. Add the key `capacity.compressionGain` to all four `output.json`: en "× {{ratio}} compression", fr "× {{ratio}} compression", de "× {{ratio}} Komprimierung", it "× {{ratio}} compressione".
  - Hover: `onMouseEnter`/`onMouseLeave` per ribbon sets the hovered index in state. The hovered ribbon gets opacity `.8`, the others `.2`. Transition only under `@media (prefers-reduced-motion: no-preference)`.
  - Value animation: ribbons and nodes get `transition: d .4s, y .4s, height .4s` (`d` is CSS-animatable in Chromium; other browsers snap, which is acceptable), again only in that media query.
  - Accessibility: the `svg` gets `role="img"`, the existing `aria-label`, and `aria-describedby` pointing to a `<ul className="sr-only">` of "name: value" lines.
- [ ] **Step 7: Pass the height from CapacityAct.** `CapacityAct.tsx:82`: `height={420}`. Delete the old `.sankey-node`/`.sankey-link` CSS rules (unused).
- [ ] **Step 8: Run all tests.** `npm run test:run && npm run typecheck && npm run lint`. Expected: PASS. `tests/i18n/orphanKeys.spec.ts` passes with the new key.
- [ ] **Step 9: Look at it.** `npm run dev` at 1440px and 1024px, light and dark, with the ZFS (slop visible), RAID 6 and no-compression presets. Compare with `docs/superpowers/specs/assets/2026-12-03-soft-elevation/sankey-hero.html` (option 2). Tune the final height (420 is the default) so the smallest chip stays readable. Record the value in the commit body.
- [ ] **Step 10: Commit.** `git commit -m "feat(ui): Sankey showpiece with gradient ribbons and floating chips"`

---

### Task 5: Shared export palette and chart capture

**Files:**
- Create: `src/utils/exportPalette.ts`, `tests/utils/exportPalette.spec.ts`
- Modify: `src/utils/captureChart.ts:7-11`, `src/utils/exportPptx.ts:48-73` (move `BRAND` / `BRAND_LIGHT` out)

**Interfaces:**
- Produces:
  - `export const EXPORT_DARK` and `export const EXPORT_LIGHT`, both typed `ExportPalette = { bg, panel, border, accent, textWhite, textMuted, capacity, overhead, parity, limit, safe }`, as 6-char hex without `#`.
  - `export function exportPalette(): ExportPalette` (picks by `<html class="dark">`).
  - `export function captureBackground(): string` (returns `#` + `panel` for dark, `#FFFFFF` for light).
- Values: DARK keeps today's `BRAND` (`bg 1A1B2E`, `panel 1E2035`, `border 272A3D`, `accent 3D6FCC`, `capacity 4CAF82`, `overhead D4A843`, `parity E05C3A`, `textWhite FFFFFF`, `textMuted 94A3B8`) plus `limit 22B8CF`, `safe 2BB59A`. LIGHT keeps today's `BRAND_LIGHT` overrides plus the same `limit`/`safe`.

- [ ] **Step 1: Write the failing tests.**
  - `captureBackground follows the export palette`: with `document.documentElement.classList.add('dark')` → `'#1E2035'`; removed → `'#FFFFFF'`.
  - `both palettes define every role`: `Object.keys(EXPORT_LIGHT)` equals `Object.keys(EXPORT_DARK)`, and every value matches `/^[0-9A-F]{6}$/`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement it.** Create `exportPalette.ts`, have `captureChart.ts` import `captureBackground` from it (delete the local one), and have `exportPptx.ts` import the palettes (delete the local `BRAND`/`BRAND_LIGHT`; `type Brand = ExportPalette`).
- [ ] **Step 4: Run the tests and build.** `npm run test:run && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Check the capture.** `npm run dev`, export a deck in light mode and in dark mode, open each. The Sankey image shows the chips with their shadows and no visible background rectangle. If the chip shadows are missing, they are a CSS filter instead of the SVG `<filter>` from Task 4; fix it there.
- [ ] **Step 6: Commit.** `git commit -m "refactor(export): shared export palette drives chart capture"`

---

### Task 6: PPTX restyle

**Files:**
- Modify: `src/utils/exportPptx.ts` (`roleColor` 76-92, new card helper, summary slide 326-380), `src/utils/pptxContent.ts:22` (role union)
- Test: `tests/utils/exportPptx.spec.ts` (new), `tests/utils/pptxContent.spec.ts`

**Interfaces:**
- Consumes: `ExportPalette` (Task 5).
- Produces:
  - `PptxStat['role']` gains `'limit' | 'safe'`.
  - `export function metricCardShapes(stat: PptxStat, box: { x: number; y: number; w: number; h: number }, palette: ExportPalette): { card: pptxgen.ShapeProps; stripe: pptxgen.ShapeProps }`: a pure function, so it can be tested without a slide.

- [ ] **Step 1: Write the failing tests** in `exportPptx.spec.ts`:
  - `metricCardShapes builds a rounded, shadowed, tinted card`: for `{ label: 'Usable', value: '42 TB', role: 'capacity' }` with `EXPORT_LIGHT`:
    - `card.rectRadius > 0`
    - `card.shadow` → `{ type: 'outer', blur: 8, offset: 2, angle: 90, opacity: 0.18 }` (`toMatchObject`)
    - `card.fill.type === 'linearGradient'`, angle 90, first stop colour = the capacity tint mixed 12% into the panel colour, last stop = `palette.panel`
    - `stripe.fill.color === EXPORT_LIGHT.capacity`, `stripe.h === 0.05`
  - `roleColor maps limit and safe`: `roleColor('limit', EXPORT_DARK) === '22B8CF'` (export `roleColor` for the test).
  - In `pptxContent.spec.ts`, `volumetry headline roles`: Usable has role `capacity`, Effective has role `safe`, and the operational-limit stat (when present) has role `limit`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement it.**
  - Add `export function mixHex(a: string, b: string, t: number): string` (linear per channel, which is fine for a 12% tint), used by `metricCardShapes`.
  - `metricCardShapes`: a `prs.ShapeType.roundRect` card with `rectRadius: 0.08`, the fill and shadow above, and a 1pt `line` in `palette.border`. The stripe is a `rect` across the card's top edge.
  - `roleColor`: add the `limit` and `safe` cases. In `pptxContent.ts`, switch the effective stat to `safe` and the operational-limit stat to `limit`.
- [ ] **Step 4: Replace the first volumetry stat line with a card row** on the summary slide.
  - Draw each stat of `content.volumetryLines[0]` with `metricCardShapes` plus two text boxes (label muted 9pt, value bold 16pt in `roleColor`). The cards share `statW` evenly with 0.12" gaps, height 0.62.
  - To make room, reduce `chartH` by 0.3: the values become `resilience ? 2.4 : showPerfChart ? 2.9 : 4.3`. Then `nl1 = nl0 + 0.72`.
  - The performance stat lines stay text, at `nl0` / `nl0 + 0.36` as before.
- [ ] **Step 5: Run the tests.** `npm run test:run && npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 6: Check the decks.** Export RAID 6, ZFS and PowerScale (multi-tier) decks in light and dark mode. Open them in PowerPoint and Keynote. Gradients, shadows and rounded corners render, nothing overlaps the footnote at y 7.02, and the shapes stay editable.
- [ ] **Step 7: Commit.** `git commit -m "feat(export): PPTX metric cards match the soft-elevation look"`

---

### Task 7: Docs, version 4.0.0 and release gate

**Files:**
- Modify: `package.json` (`version`), `package-lock.json`, `CHANGELOG.md`, `README.md` (features and screenshots, if any), `docs/ARCHITECTURE.md` (Sankey model, export palette, tokens), `docs/USER-GUIDE.md` (Sankey chips, PowerPoint only), `CLAUDE.md` (only if a gotcha was learned)

- [ ] **Step 1: Write the docs.**
  - CHANGELOG `## [4.0.0] - 2026-MM-DD`: `### Removed` (PDF, from Task 1), `### Changed` (soft-elevation UI, Sankey showpiece, tinted metric cards, PPTX restyle), `### Added` (compression pill, Sankey text alternative).
  - ARCHITECTURE: `sankeyModel.ts` and `exportPalette.ts` in the utils/components tables, plus a tokens paragraph pointing at `src/index.css`.
- [ ] **Step 2: Bump the version.** `npm version 4.0.0 --no-git-tag-version`. Expected: `package.json` and the lock both show 4.0.0.
- [ ] **Step 3: Run the full local gate.** `npm run lint && npm run typecheck && npm run test:coverage && npm run build && npm run check:bundle-size`. Expected: all green, coverage ≥ 75% on engines/workers/utils.
- [ ] **Step 4: Commit.** `git commit -m "chore(release): 4.0.0"`
- [ ] **Step 5: Re-check security.** Repeat Task 0 Step 2. Expected: still 0 alerts, 0 open Dependabot PRs, audit clean. If not, bump ALL dependencies, rerun Step 3, and commit.
- [ ] **Step 6: Code review.** Run `/code-review` on the branch diff against `main`. Fix every finding or answer it in the PR, and commit the fixes.
- [ ] **Step 7: Security review.** Run `/security-review` on the branch. Pay particular attention to the removal of dompurify (no remaining HTML injection path for the project name in PPTX), and to i18n interpolation in chips (React escapes; confirm there is no `dangerouslySetInnerHTML`). Fix every finding or answer it, and commit.
- [ ] **Step 8: Polish evidence.** Take screenshots of the dashboard in light and dark at 1440px and 390px, plus one exported slide. Record the Forced Colors and contrast checks (pass/fail per component) for the PR body.
- [ ] **Step 9: Open the PR.** `git push -u origin feat/v4-soft-elevation`, then `gh pr create` with the title "Raidy 4.0.0: soft-elevation redesign, Sankey showpiece, PDF export removed". The body has a summary, the BREAKING note, the security pre-check result, the review outcomes, the screenshots and the checks.
- [ ] **Step 10: CI green before merge.** `gh pr checks --watch`. Expected: ci and security all pass. On a failure, fix, push and re-watch.
- [ ] **Step 11: Merge and confirm main.** Ask the owner before merging. After the merge, `gh run list --branch main --limit 3` until the merge commit's runs pass (ci, security, deploy).
- [ ] **Step 12: Tag and release.** `git switch main && git pull && git tag v4.0.0 && git push origin v4.0.0`, then `gh release create v4.0.0 --title "4.0.0" --notes-file <CHANGELOG 4.0.0 section>`. Expected: `release.yml` runs green and the release is published.
