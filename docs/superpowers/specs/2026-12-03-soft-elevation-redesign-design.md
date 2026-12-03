# Soft-elevation redesign (and PDF export removal) — design

Date: 2026-12-03 · Status: draft for review

## Intent

Raidy looks flat: white/dark cards with a 1px border, `rounded-lg`, four shadow uses in the
whole component tree, no gradients. The owner wants a more modern UI with real depth
("shading"), with the capacity **Sankey as the showpiece** on large screens. Exported decks
should look like the app. The PDF export is dropped: it is the export that cannot match
(jsPDF has no shadows), and it carries the heaviest dependency tree in the project.

## Goals

- One coherent "Soft elevation" look across the app, light and dark.
- The Sankey becomes the hero of the Capacity act on screens ≥ 1024px.
- PPTX export matches the new look (tinted elevated metric cards, the new Sankey image).
- Remove PDF export and everything only it needed.

## Non-goals

- No layout change to the Cockpit (sidebar left, dashboard right, mobile tab bar stays).
- No new charts, no new data shown, no engine or store changes.
- No component library. House components (`Slider`, `Select`, `AccordionItem`,
  `SegmentedControl`, `InfoTooltip`, …) are restyled, not replaced.
- No glassmorphism (frosted/translucent surfaces) — considered and rejected (direction A).

## Anti-goals (failure even if it "works")

- Shading that carries meaning: in Forced Colors Mode shadows and gradients vanish, so every
  component edge and every state must still be a border/outline or text.
- Text or chips that fail contrast: 4.5:1 for text against every gradient stop, 3:1 for
  boundaries of interactive controls (non-interactive panels and chips rely on the shadow).
- A pink/red tint in dark surfaces from mixing neutrals in `oklch` (Chromium bug). Mix
  neutrals `in oklab`.
- Motion for users who asked for less: all new transitions sit behind
  `prefers-reduced-motion: no-preference`.
- Shared URLs changing meaning: no store defaults change.

## Approaches considered

1. **Design tokens first — chosen.** Elevation levels, surface colours (light + dark) and
   metric tints are defined once in `src/index.css` (`@theme` + `@layer components`);
   components move onto a few shared classes; a small palette module feeds the same colours to
   the PPTX exporter. Dark mode lives in one place; later tweaks are one-line.
2. **Adopt a component library (shadcn/Radix).** Rejected: adds dependencies and replaces the
   house components — a rewrite, not a restyle.
3. **Restyle in place with per-component Tailwind utilities.** Rejected: shadows/tints get
   copied, dark mode doubles every line, the export palette drifts again.

Visual direction was picked from mockups: **B · Soft elevation** (over A · Glass and
C · Console). Sankey style picked: **floating label chips** (over plain gradient ribbons).

## Delivery order

**One branch, one PR, one release: 4.0.0** (major: the PDF export is removed). The four parts
below are built in this order inside that branch, one or more commits each, so nothing is
restyled that is about to be deleted:

0. **Remove PDF export.**
1. **Tokens, frame and cards.**
2. **Sankey showpiece.**
3. **PPTX export restyle.**

### Release gate (all must hold before tagging 4.0.0)

1. **No pending security bumps**: no open Dependabot alerts and no open Dependabot PRs on the
   repo; `npm audit` clean. Any found are fixed in this branch first (all deps bumped, per
   the owner's security rule).
2. **Code review** of the full branch diff, findings fixed or explicitly answered.
3. **Security review** of the full branch diff, findings fixed or explicitly answered.
4. **Polish pass**: light + dark screenshots, Forced Colors check, contrast check, PPTX opened
   in PowerPoint and Keynote.
5. **CI green** on the PR (ci + security workflows) — checked before merge, and the `main` run
   checked green again after merge, before the tag.
6. Then: version bump to 4.0.0, CHANGELOG, tag `v4.0.0`, GitHub release.

---

## Change 0 — Remove PDF export

Remove:

- `src/utils/exportPdf.ts`, its re-export in `src/utils/index.ts`, `tests/utils/exportPdf.spec.ts`.
- The PDF button and its handler: `TakeawayAct.tsx` (`export.pdf`, `export.pdfDesc`),
  `OutputDashboard.tsx` (`handleExportPdf`, `onExportPdf` prop). Update
  `tests/components/outputs/TakeawayAct.spec.tsx`.
- The whole `pdf` i18n namespace: `src/i18n/locales/{en,fr,de,it}/pdf.json`, `'pdf'` in
  `src/i18n/config.ts` `NAMESPACES`, the `pdf` entry in `tests/i18n/orphanKeys.spec.ts`, and the
  PDF-only keys under `output:export.*` in all four locales. PPTX reads `output:pptx.*` only —
  verified, nothing to rename.
- Dependencies `jspdf`, `jspdf-autotable`, and `dompurify` (only `exportPdf.ts` imports it).
  This also drops the transitive `html2canvas`, `canvg`, `core-js`.
- Build plumbing: the `vendor-pdf` `manualChunks` rule in `vite.config.ts`; the `vendor-pdf`
  budget and html2canvas guard in `scripts/check-bundle-size.mjs`.
- Stale comments that name the PDF path (e.g. `formatBottleneck.ts` header, `captureChart.ts`
  "PPTX/PDF").

Docs in the same commit: `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`,
`docs/USER-GUIDE.md` if it mentions PDF, `CHANGELOG.md` (BREAKING: PDF export removed).
Historical plans/specs under `docs/superpowers/` stay as written.

Check: `npm run build` (runs `check:dead` + supply-chain), `npm run test:run`,
`npm run check:bundle-size`, `grep -ri pdf src` returns only unrelated hits.

---

## Change 1 — Tokens, frame and cards

### Tokens (`src/index.css`)

- **Elevation**, 4 levels, each a stack of 2–3 soft shadows tinted with the surface hue
  (`oklch(30% 0.03 260 / α)`), e.g. level 2 =
  `0 1px 2px …/.06, 0 4px 12px …/.06, 0 12px 32px …/.05`. Exposed as `--shadow-elev-1…4`
  (Tailwind v4 `@theme` → `shadow-elev-2` utilities).
- **Surfaces**: page `oklch(97.5% 0.005 250)`, card white, sunken `oklch(98.5% 0.004 250)`.
  Dark: page `surface-900`, cards one step lighter per elevation level (dark mode shows depth
  by lightness, not shadow), plus a faint top highlight `inset 0 1px 0 oklch(100% 0 0 / .06)`.
- **Metric tints**: per semantic colour (`capacity`, `overhead`, `parity`, `safe`, `primary`),
  a tinted top-to-white gradient `linear-gradient(in oklab, <tint>, white 60%)` and a 3px
  accent stripe. Tints are generated with `color-mix(in oklab, …)` from the existing semantic
  tokens, not by editing oklch lightness.
- **Radius**: cards 12px, inner elements 10px, chips/pills fully rounded.
- Forced colors: `@media (forced-colors: active)` keeps a `CanvasText` border on cards, chips
  and metric cards.

### Shared classes (`@layer components`)

- `.panel` → elevated card (level 2, 12px radius, softened border; the shadow carries the edge. Interactive controls — inputs, toggles, segmented controls — keep a border meeting 3:1).
  Existing `.panel` users pick this up for free.
- `.metric-card` (tinted, stripe; colour via a `--tint` custom property).
- `.chip` (white/dark pill on level-1 shadow) — reused by the Sankey and legends.

### Components

- **Frame**: `Header` and the mobile bottom nav get a level-1 surface with a hairline; the
  `InputSidebar` becomes a sunken surface; accordion items become small raised cards (the
  mockup's sidebar).
- **Cards**: every act and the 7 ad-hoc `border border-slate-200` blocks move to `.panel`.
- **MetricCard**: gains the tinted `.metric-card` treatment; its `color` prop maps to a tint.
  `HeadlineBand` metrics use the same card.
- **Inputs**: `Slider`, `Select`, `SegmentedControl` get the new radius, level-1 shadow on
  thumbs/active segments, visible focus rings unchanged in strength.
- **Gauges / Speedometer / Donut**: `filter: drop-shadow()` (not `box-shadow`) on the SVG
  shapes; arcs keep their colours.
- **Motion**: card hover lifts one elevation level; accordion and value transitions keep their
  current timings; all gated by `prefers-reduced-motion`.

---

## Change 2 — Sankey showpiece

Applies to the `isDesktop` (≥ 1024px) branch of `CapacityAct.tsx`; below that the donut +
`CapacityBreakdownList` stay, restyled by Change 1.

- **Size**: full card width (as today), height 280 → ~420px (exact value: builder's call,
  tuned so the smallest flow still gets a readable chip).
- **Ribbons**: each link filled with a `linearGradient` from source-node colour to target-node
  colour (gradient in user space per link, ids made unique with `useId()`), opacity ~.45,
  1.5px white seams between adjacent ribbons (dark mode: surface-coloured seams).
- **Nodes**: 14px bars, 4px radius, soft drop shadow.
- **Chips**: each node gets a floating chip — colour dot, name, value. Two-line chip for large
  nodes; one-line pill ("Hot spare · 4 TB") for small ones. If two chips still collide, the
  smaller moves outside the ribbon with a short leader line. The compression ratio sits on a
  muted pill between the Usable and Effective columns.
- **Hover**: hovering a ribbon raises its opacity and dims the others; chips stay readable.
- **Animation**: ribbons tween when values change, reduced-motion respected.
- **Accessibility**: the SVG keeps (or gains) a text alternative listing each flow and value;
  colour is never the only cue (chips carry names).
- **Export capture**: the element keeps `id="sankey-diagram"`. Verify that `html-to-image`
  renders the chip drop shadows; if it doesn't, chips fall back to an SVG `<filter>` shadow,
  which rasterises reliably.
- The four metric cards under the Sankey use `.metric-card` tints (Raw = primary,
  Usable = capacity, Operational limit = cyan, Effective = safe).

---

## Change 3 — PPTX export restyle

- New `src/utils/exportPalette.ts` (or extend the existing `Brand` palette in `exportPptx.ts`)
  as the single source of hex colours derived from the CSS tokens.
- Metric boxes become rounded rectangles with a tinted `linearGradient` fill, a top accent
  stripe and an outer soft shadow (pptxgenjs-plus `fill.type: 'linearGradient'`,
  `shadow: { type: 'outer', blur, offset, angle, opacity }`).
- Slide background and section labels follow the light surface palette; the accent bar stays.
- Charts keep coming from `captureChart.ts`, so the new Sankey and gauges arrive as images
  automatically.
- Shapes stay native (editable in PowerPoint), not images.

Check: export a deck in light and dark mode, open in PowerPoint and Keynote; shadows and
gradients render in both.

---

## Constraints

- Tailwind v4, React, Vite; Biome style; Node 22.22.2+/24.15+/26+.
- Baseline-widely-available CSS only, or a graceful fallback (`color-mix`, `in oklab`
  gradients, `@media (forced-colors)` are all fine).
- Bundle budgets in `scripts/check-bundle-size.mjs` must still pass (Change 0 frees room).
- Docs updated in the same commit as each change (repo rule).

## Decisions settled after the builder check (designer's calls, owner may override)

- **Sankey below 1024px / in exports from narrow windows**: unchanged. The Sankey is only
  mounted on desktop, so a deck exported from a narrow window keeps today's
  "chart unavailable" fallback. No offscreen render path.
- **PPTX image box**: re-fit the Sankey image box to the new (taller) aspect ratio; the slide
  layout around it may move. `captureBackground()` reads its two colours from the shared
  export palette (light card white / dark `surface-800`) instead of hard-coded hex.
- **Dark surfaces**: reuse the existing three tokens — no new ones. Page `surface-900`;
  elevation 1–2 cards `surface-800`; elevation 3–4 (hover, chips, popovers) `surface-700`;
  plus the inset top highlight. The PPTX `BRAND` dark values (`1A1B2E`, `1E2035`, `272A3D`)
  already match these and stay the source of truth for hex.
- **Tints**: six, not five — `primary` (raw), `capacity` (usable), `limit` (cyan, operational
  limit), `safe` (effective / survival), `overhead` (energy, warnings), `parity`. `MetricCard`
  today takes a free Tailwind class string (`text-primary-400`, `text-cyan-400`, …); it moves to
  a `tint` enum of these six. PPTX `roleColor` gains `limit` and `safe`.
- **Release shape**: superseded by the owner — one PR, one 4.0.0 release (see Delivery order).
- **Visual reference & acceptance**: the picked mockups are committed under
  `docs/superpowers/specs/assets/2026-12-03-soft-elevation/` (open in a browser; they use the
  companion's frame classes but the inline styles carry the look). Acceptance per PR: light +
  dark screenshots of the dashboard in the PR description, a manual Forced Colors check, and a
  contrast check of text against each tint/gradient stop (manual, with DevTools). No automated
  visual-regression suite is added.
- **Bundle budget**: Change 0 frees the PDF chunk entirely; the CSS/SVG additions are small.
  If a budget still trips, trim before raising it, and justify any raise in the PR.

## Left to the builder

- Exact shadow alphas/blur radii and the final Sankey height, tuned in the browser against
  the mockups in `.superpowers/brainstorm/` (gitignored, local only).
- Chip collision algorithm details.
- Whether `.metric-card` tint is driven by a prop enum or a `--tint` custom property.
- Splitting each change into commits.
