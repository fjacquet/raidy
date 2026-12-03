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
      x0: n.x0,
    }
  })

  const columns = new Map<number, typeof chips>()
  for (const c of chips) {
    const key = c.x0
    columns.set(key, [...(columns.get(key) ?? []), c])
  }
  for (const col of columns.values()) {
    col.sort((a, b) => a.y - b.y)
    let prev: (typeof col)[number] | undefined
    for (const c of col) {
      if (prev) c.y = Math.max(c.y, prev.y + prev.height + gap)
      prev = c
    }
    // Overflowing the bottom: anchor the last chip to the bottom and push the rest up.
    if (prev && prev.y + prev.height > bounds.height) {
      let next: (typeof col)[number] | undefined
      for (const c of [...col].reverse()) {
        c.y = next ? Math.min(c.y, next.y - gap - c.height) : bounds.height - c.height
        next = c
      }
    }
  }

  return chips.map(({ left, x0: _x0, ...c }) => {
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
