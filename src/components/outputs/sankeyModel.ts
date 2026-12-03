/**
 * Pure model for the capacity Sankey: the flow graph built from a VolumetryResult,
 * and the label-chip placement that keeps chips apart and inside the diagram.
 */

import type { VolumetryResult } from '@/types/results'

export type SankeyRole =
  | 'raw'
  | 'parity'
  | 'hotSpares'
  | 'zfsSlop'
  | 'fsOverhead'
  | 'usable'
  | 'effective'

export interface FlowNode {
  role: SankeyRole
  value: number
}

export interface FlowLink {
  source: number
  target: number
  value: number
}

export const ROLE_COLOR: Record<SankeyRole, string> = {
  raw: 'var(--color-primary-500)',
  parity: 'var(--color-parity)',
  hotSpares: 'var(--color-overhead)',
  zfsSlop: 'oklch(65% 0.15 300)',
  fsOverhead: 'oklch(66% 0.17 350)',
  usable: 'var(--color-capacity)',
  effective: 'var(--color-safe)',
}

export function buildFlowGraph(v: VolumetryResult): {
  nodes: FlowNode[]
  links: FlowLink[]
  compressionRatio: number | null
} {
  const overheads: FlowNode[] = [
    { role: 'parity', value: v.parityOverhead },
    { role: 'hotSpares', value: v.hotSpareOverhead },
    { role: 'zfsSlop', value: v.slopOverhead },
    { role: 'fsOverhead', value: v.filesystemOverhead },
  ].filter((n) => n.value > 0) as FlowNode[]

  const nodes: FlowNode[] = [
    { role: 'raw', value: v.rawCapacity },
    ...overheads,
    { role: 'usable', value: v.usableCapacity },
    { role: 'effective', value: v.effectiveCapacity },
  ]
  const usableIdx = nodes.length - 2
  const effectiveIdx = nodes.length - 1

  const gain = v.effectiveCapacity > v.usableCapacity
  const links: FlowLink[] = [
    ...overheads.map((o, i) => ({ source: 0, target: i + 1, value: o.value })),
    { source: 0, target: usableIdx, value: v.usableCapacity },
    {
      source: usableIdx,
      target: effectiveIdx,
      value: gain ? v.effectiveCapacity : v.usableCapacity,
    },
  ]

  return {
    nodes,
    links,
    compressionRatio: gain ? v.effectiveCapacity / v.usableCapacity : null,
  }
}

export interface ChipBox {
  index: number
  x: number
  y: number
  width: number
  height: number
  compact: boolean
  leader: { x1: number; y1: number; x2: number; y2: number } | null
}

/** Nodes at least this tall get a two-line chip; shorter ones get a one-line pill. */
const TALL_NODE = 44
const TWO_LINE_HEIGHT = 40
const PILL_HEIGHT = 24
const LEADER_THRESHOLD = 8
const EDGE = 4

export const isCompactNode = (n: { y0: number; y1: number }) => n.y1 - n.y0 < TALL_NODE

export function placeChips(
  nodes: { x0: number; x1: number; y0: number; y1: number }[],
  textWidths: number[],
  bounds: { width: number; height: number },
  gap = 6,
): ChipBox[] {
  const lastX0 = Math.max(...nodes.map((n) => n.x0))
  const multiColumn = nodes.some((n) => n.x0 !== lastX0)

  const chips = nodes.map((n, index) => {
    const compact = isCompactNode(n)
    const width = (textWidths[index] ?? 0) + 30
    const height = compact ? PILL_HEIGHT : TWO_LINE_HEIGHT
    const left = multiColumn && n.x0 === lastX0
    const x = left ? n.x0 - 10 - width : n.x1 + 10
    return {
      index,
      x: Math.max(EDGE, Math.min(x, bounds.width - width - EDGE)),
      y: (n.y0 + n.y1) / 2 - height / 2,
      width,
      height,
      compact,
      leader: null as ChipBox['leader'],
      left,
    }
  })

  // Vertical de-overlap among every pair of chips whose x ranges intersect (any column).
  const sharesX = (a: (typeof chips)[number], b: (typeof chips)[number]) =>
    a.x < b.x + b.width && b.x < a.x + a.width
  const byY = [...chips].sort((a, b) => a.y - b.y || a.index - b.index)
  byY.forEach((c, i) => {
    c.y = Math.max(c.y, EDGE)
    for (const p of byY.slice(0, i)) {
      if (sharesX(c, p)) c.y = Math.max(c.y, p.y + p.height + gap)
    }
  })
  // Overflowing the bottom: anchor from the bottom and push the rest up.
  for (const [i, c] of [...byY].reverse().entries()) {
    c.y = Math.min(c.y, bounds.height - c.height)
    for (const q of byY.slice(byY.length - i)) {
      if (sharesX(c, q)) c.y = Math.min(c.y, q.y - gap - c.height)
    }
  }
  for (const c of chips) c.y = Math.max(c.y, EDGE)

  return chips.map(({ left, ...c }) => {
    const n = nodes[c.index] as (typeof nodes)[number]
    const nodeMid = (n.y0 + n.y1) / 2
    const chipMid = c.y + c.height / 2
    const leader =
      Math.abs(chipMid - nodeMid) > LEADER_THRESHOLD
        ? left
          ? { x1: n.x0, y1: nodeMid, x2: c.x + c.width, y2: chipMid }
          : { x1: n.x1, y1: nodeMid, x2: c.x, y2: chipMid }
        : null
    return { ...c, leader }
  })
}
