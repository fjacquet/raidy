/**
 * Sankey diagram for capacity waterfall visualization.
 * Shows how raw capacity flows through overhead factors to usable capacity,
 * as gradient ribbons with a floating label chip per node.
 */

import { sankey } from 'd3-sankey'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormatBytes, useIsDark } from '@/hooks'
import type { VolumetryResult } from '@/types/results'
import {
  buildFlowGraph,
  type FlowLink,
  type FlowNode,
  isCompactNode,
  placeChips,
  ROLE_COLOR,
  type SankeyRole,
} from './sankeyModel'

interface SankeyDiagramProps {
  volumetry: VolumetryResult
  /** Fixed width in px. When omitted, the diagram fills its container width. */
  width?: number
  height?: number
}

/** Floor so the diagram stays legible on narrow desktops (parent allows h-scroll below this). */
const MIN_WIDTH = 360
/** Width used on first paint before the container is measured. */
const FALLBACK_WIDTH = 600
const PILL_HEIGHT = 24
const FONT_SIZE = 12
const FONT_FAMILY = {
  text: 'system-ui, -apple-system, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
}
const FONTS = {
  text: `${FONT_SIZE}px ${FONT_FAMILY.text}`,
  mono: `${FONT_SIZE}px ${FONT_FAMILY.mono}`,
}

/**
 * Literal hex per theme. html-to-image drops class-based SVG styling, so everything that must
 * survive the PPTX capture is applied inline from these (slate/surface tokens resolved).
 */
const INK = {
  light: {
    chip: '#FFFFFF',
    name: '#334155',
    value: '#64748B',
    pill: '#F1F5F9',
    pillText: '#475569',
  },
  dark: {
    chip: '#272A3D',
    name: '#FFFFFF',
    value: '#CBD5E1',
    pill: '#1E2035',
    pillText: '#CBD5E1',
  },
}
const SEAM = { light: '#FFFFFF', dark: '#1E2035' }
const LEADER = '#94A3B8'
const RIBBON_OPACITY = { light: 0.45, dark: 0.55 }
/** Per-character estimates for hosts without canvas (jsdom). */
const FALLBACK_CHAR = { text: 6.5, mono: 7.5 }

const measureCtx: Partial<Record<'text' | 'mono', CanvasRenderingContext2D | null>> = {}

/** Text width in px in the font it is rendered in; canvas-less hosts use a per-character estimate. */
function measureText(text: string, kind: 'text' | 'mono' = 'text'): number {
  if (measureCtx[kind] === undefined) {
    try {
      const ctx = document.createElement('canvas').getContext('2d')
      if (ctx) ctx.font = FONTS[kind]
      measureCtx[kind] = ctx
    } catch {
      measureCtx[kind] = null
    }
  }
  const ctx = measureCtx[kind]
  return ctx ? ctx.measureText(text).width : text.length * FALLBACK_CHAR[kind]
}

export function SankeyDiagram({ volumetry, width, height = 420 }: SankeyDiagramProps) {
  const { t } = useTranslation('output')
  const formatBytes = useFormatBytes()
  const uid = useId().replace(/:/g, '')
  const containerRef = useRef<HTMLDivElement>(null)
  const [measuredWidth, setMeasuredWidth] = useState(width ?? FALLBACK_WIDTH)
  const theme = useIsDark() ? 'dark' : 'light'
  const ink = INK[theme]
  const textStyle = { fontSize: FONT_SIZE, fontFamily: FONT_FAMILY.text }
  const monoStyle = { fontSize: FONT_SIZE, fontFamily: FONT_FAMILY.mono }
  const [hovered, setHovered] = useState<number | null>(null)

  // When no explicit width is given, track the container width so the diagram fills it.
  useLayoutEffect(() => {
    if (width != null) return
    const el = containerRef.current
    if (!el) return
    const update = () => setMeasuredWidth(el.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [width])

  const renderWidth = Math.max(width ?? measuredWidth, MIN_WIDTH)

  const roleName = (role: SankeyRole): string => {
    switch (role) {
      case 'raw':
        return t('output:capacity.raw')
      case 'parity':
        return t('output:capacity.segments.parity')
      case 'hotSpares':
        return t('output:capacity.segments.hotSpares')
      case 'zfsSlop':
        return t('output:capacity.segments.zfsSlop')
      case 'fsOverhead':
        return t('output:capacity.segments.fsOverhead')
      case 'usable':
        return t('output:capacity.segments.usable')
      case 'effective':
        return t('output:capacity.effective')
    }
  }

  const graph = useMemo(() => buildFlowGraph(volumetry), [volumetry])
  const layout = useMemo(
    () =>
      sankey<FlowNode, FlowLink>()
        .nodeWidth(14)
        .nodePadding(18)
        .extent([
          [10, 10],
          [renderWidth - 10, height - 10],
        ])({
        nodes: graph.nodes.map((n) => ({ ...n })),
        links: graph.links.map((l) => ({ ...l })),
      }),
    [graph, renderWidth, height],
  )

  const boxes = layout.nodes.map((n) => ({
    x0: n.x0 ?? 0,
    x1: n.x1 ?? 0,
    y0: n.y0 ?? 0,
    y1: n.y1 ?? 0,
  }))
  const labels = graph.nodes.map((n) => ({
    role: n.role,
    name: roleName(n.role),
    value: formatBytes(n.value),
  }))
  // Measuring is cheap but keyed on the strings and widths so it only reruns when they change.
  const labelKey = labels.map((l) => `${l.name}|${l.value}`).join('/')
  const compactKey = boxes.map((b) => isCompactNode(b)).join()
  // biome-ignore lint/correctness/useExhaustiveDependencies: labelKey/compactKey stand in for labels/boxes
  const textWidths = useMemo(
    () =>
      labels.map((l, i) =>
        boxes[i] && isCompactNode(boxes[i])
          ? measureText(`${l.name} · `) + measureText(l.value, 'mono')
          : Math.max(measureText(l.name), measureText(l.value, 'mono')),
      ),
    [labelKey, compactKey],
  )
  const chips = placeChips(boxes, textWidths, { width: renderWidth, height })

  // graph.links and layout.links share order; layout.links carry geometry, graph.links the indices.
  const ribbons = graph.links.flatMap((gl, i) => {
    const link = layout.links[i]
    const from = boxes[gl.source]
    const to = boxes[gl.target]
    const fromRole = graph.nodes[gl.source]?.role
    const toRole = graph.nodes[gl.target]?.role
    if (!link || !from || !to || !fromRole || !toRole) return []
    const sx = from.x1
    const tx = to.x0
    const mx = (sx + tx) / 2
    const half = Math.max(link.width ?? 1, 1) / 2
    const y0 = link.y0 ?? 0
    const y1 = link.y1 ?? 0
    const d =
      `M${sx},${y0 - half} C${mx},${y0 - half} ${mx},${y1 - half} ${tx},${y1 - half} ` +
      `L${tx},${y1 + half} C${mx},${y1 + half} ${mx},${y0 + half} ${sx},${y0 + half} Z`
    return [{ key: `${gl.source}-${gl.target}`, i, d, sx, tx, fromRole, toRole, y0, half }]
  })

  const pillText = graph.compressionRatio
    ? t('output:capacity.compressionGain', { ratio: graph.compressionRatio.toFixed(1) })
    : null
  const pillWidth = pillText ? measureText(pillText) + 20 : 0
  const gain = ribbons[ribbons.length - 1]
  const pillX = gain ? (gain.sx + gain.tx) / 2 : 0
  // Below the ribbon if it fits and is free of chips, else above it; always inside the svg.
  const overlapsChip = (y: number) =>
    chips.some(
      (c) =>
        pillX - pillWidth / 2 < c.x + c.width &&
        pillX + pillWidth / 2 > c.x &&
        y < c.y + c.height &&
        y + PILL_HEIGHT > c.y,
    )
  const pillY = (() => {
    if (!gain) return 0
    const clamp = (y: number) => Math.max(0, Math.min(y, height - PILL_HEIGHT - 4))
    const below = clamp(gain.y0 + gain.half + 8)
    const above = clamp(gain.y0 - gain.half - 8 - PILL_HEIGHT)
    return overlapsChip(below) && !overlapsChip(above) ? above : below
  })()

  const listId = `${uid}-flows`
  const reveal = 'motion-safe:[transition:d_.4s,y_.4s,height_.4s,fill-opacity_.2s]'

  return (
    <div ref={containerRef} id="sankey-diagram" className="w-full">
      <svg
        width={renderWidth}
        height={height}
        className="overflow-visible"
        role="img"
        aria-label={t('output:capacity.title')}
        aria-describedby={listId}
      >
        <defs>
          <filter id={`${uid}-chip`} x="-20%" y="-30%" width="140%" height="180%">
            <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#0f172a" floodOpacity="0.14" />
          </filter>
          {ribbons.map((r) => (
            <linearGradient
              key={r.key}
              id={`${uid}-g${r.i}`}
              gradientUnits="userSpaceOnUse"
              x1={r.sx}
              x2={r.tx}
            >
              <stop offset="0" style={{ stopColor: ROLE_COLOR[r.fromRole] }} />
              <stop offset="1" style={{ stopColor: ROLE_COLOR[r.toRole] }} />
            </linearGradient>
          ))}
        </defs>

        <g>
          {ribbons.map((r) => (
            // biome-ignore lint/a11y/noStaticElementInteractions: hover highlight only; flows are exposed via the sr-only list
            <path
              key={r.key}
              d={r.d}
              fill={`url(#${uid}-g${r.i})`}
              strokeWidth={1.5}
              className={reveal}
              style={{
                stroke: SEAM[theme],
                fillOpacity: hovered === null ? RIBBON_OPACITY[theme] : hovered === r.i ? 0.8 : 0.2,
              }}
              onMouseEnter={() => setHovered(r.i)}
              onMouseLeave={() => setHovered(null)}
            />
          ))}
        </g>

        <g>
          {boxes.map((b, i) => (
            <rect
              key={labels[i]?.role}
              x={b.x0}
              y={b.y0}
              width={b.x1 - b.x0}
              height={Math.max(b.y1 - b.y0, 2)}
              rx={4}
              className={reveal}
              style={{
                fill: ROLE_COLOR[labels[i]?.role ?? 'raw'],
                filter: 'drop-shadow(0 2px 4px rgb(15 23 42 / .25))',
              }}
            />
          ))}
        </g>

        <g>
          {chips.map((c) => {
            const label = labels[c.index]
            if (!label) return null
            const { name, value, role } = label
            return (
              <g key={`${uid}-c${c.index}`} className="sankey-chip">
                {c.leader && <line {...c.leader} strokeWidth={1} style={{ stroke: LEADER }} />}
                <rect
                  x={c.x}
                  y={c.y}
                  width={c.width}
                  height={c.height}
                  rx={c.compact ? 12 : 10}
                  filter={`url(#${uid}-chip)`}
                  style={{ fill: ink.chip }}
                />
                <circle
                  cx={c.x + 12}
                  cy={c.y + c.height / 2}
                  r={4}
                  style={{ fill: ROLE_COLOR[role] }}
                />
                {c.compact ? (
                  <text
                    x={c.x + 22}
                    y={c.y + c.height / 2}
                    dy="0.35em"
                    style={{ ...textStyle, fill: ink.name }}
                  >
                    {name} ·{' '}
                    <tspan className="font-mono" style={{ ...monoStyle, fill: ink.value }}>
                      {value}
                    </tspan>
                  </text>
                ) : (
                  <>
                    <text
                      x={c.x + 22}
                      y={c.y + 16}
                      style={{ ...textStyle, fontWeight: 500, fill: ink.name }}
                    >
                      {name}
                    </text>
                    <text
                      x={c.x + 22}
                      y={c.y + 31}
                      className="font-mono"
                      style={{ ...monoStyle, fill: ink.value }}
                    >
                      {value}
                    </text>
                  </>
                )}
              </g>
            )
          })}
        </g>

        {pillText && (
          <g data-testid="compression-pill">
            <rect
              x={pillX - pillWidth / 2}
              y={pillY}
              width={pillWidth}
              height={PILL_HEIGHT}
              rx={12}
              style={{ fill: ink.pill }}
            />
            <text
              x={pillX}
              y={pillY + 12}
              dy="0.35em"
              textAnchor="middle"
              style={{ ...textStyle, fill: ink.pillText }}
            >
              {pillText}
            </text>
          </g>
        )}
      </svg>
      <ul id={listId} className="sr-only">
        {labels.map((l) => (
          <li key={l.role}>{`${l.name}: ${l.value}`}</li>
        ))}
      </ul>
    </div>
  )
}
