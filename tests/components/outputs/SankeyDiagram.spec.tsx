import { act, render, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import '@/i18n'
import { SankeyDiagram } from '@/components/outputs/SankeyDiagram'
import { buildFlowGraph } from '@/components/outputs/sankeyModel'
import i18n from '@/i18n'
import type { VolumetryResult } from '@/types/results'
import { formatBytes } from '@/utils/units'

const TB = 1e12
const volumetry: VolumetryResult = {
  rawCapacity: 64 * TB,
  parityOverhead: 11 * TB,
  hotSpareOverhead: 4 * TB,
  slopOverhead: 0,
  filesystemOverhead: 7 * TB,
  usableCapacity: 42 * TB,
  effectiveCapacity: 63 * TB,
  efficiency: 66,
  breakdown: [],
}

beforeAll(() => {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  // jsdom has no canvas: the diagram falls back to a character-count estimate.
  HTMLCanvasElement.prototype.getContext = (() => null) as never
})

afterEach(async () => {
  document.documentElement.classList.remove('dark')
  await i18n.changeLanguage('en')
})

describe('SankeyDiagram', () => {
  it('uses translated node names', async () => {
    await i18n.changeLanguage('de')
    const { container } = render(<SankeyDiagram volumetry={volumetry} width={800} />)
    const text = container.textContent ?? ''
    expect(text).toContain('Parität')
    expect(text).toContain('Nutzbar')
    expect(text).not.toContain('Parity')
  })

  it('renders one gradient per link with unique ids across diagrams', () => {
    const { container } = render(
      <>
        <SankeyDiagram volumetry={volumetry} width={800} />
        <SankeyDiagram volumetry={volumetry} width={800} />
      </>,
    )
    const gradients = [...container.querySelectorAll('linearGradient')]
    const { links } = buildFlowGraph(volumetry)
    expect(gradients).toHaveLength(links.length * 2)
    expect(new Set(gradients.map((g) => g.id)).size).toBe(gradients.length)
  })

  it('renders a chip per node', () => {
    const { container } = render(<SankeyDiagram volumetry={volumetry} width={800} />)
    expect(container.querySelectorAll('.sankey-chip')).toHaveLength(
      buildFlowGraph(volumetry).nodes.length,
    )
  })

  it('exposes the flows as text', () => {
    const { container } = render(<SankeyDiagram volumetry={volumetry} width={800} />)
    const svg = container.querySelector('svg[role="img"]') as SVGElement
    const list = container.querySelector(`#${svg.getAttribute('aria-describedby')}`)
    expect(list).toHaveClass('sr-only')
    expect(list?.textContent).toContain(
      `Parity: ${formatBytes(volumetry.parityOverhead, 'binary')}`,
    )
  })

  it('shows the compression pill only when there is a gain', () => {
    const gain = render(<SankeyDiagram volumetry={volumetry} width={800} />)
    expect(gain.container.querySelector('[data-testid="compression-pill"]')).toHaveTextContent(
      '× 1.5 compression',
    )
    gain.unmount()
    const none = render(
      <SankeyDiagram
        volumetry={{ ...volumetry, effectiveCapacity: volumetry.usableCapacity }}
        width={800}
      />,
    )
    expect(none.container.querySelector('[data-testid="compression-pill"]')).toBeNull()
  })

  it('keeps chips inside the width with long German labels at 360px', async () => {
    await i18n.changeLanguage('de')
    const { container } = render(
      <SankeyDiagram volumetry={{ ...volumetry, slopOverhead: 2 * TB }} width={360} />,
    )
    for (const rect of container.querySelectorAll('.sankey-chip rect')) {
      const x = Number(rect.getAttribute('x'))
      expect(x).toBeGreaterThanOrEqual(4)
      expect(x + Number(rect.getAttribute('width'))).toBeLessThanOrEqual(356)
    }
  })

  it('keeps the compression pill inside the svg for a low-overhead gain', () => {
    const lowOverhead = {
      ...volumetry,
      parityOverhead: 0.5 * TB,
      hotSpareOverhead: 0,
      filesystemOverhead: 0.5 * TB,
      usableCapacity: 63 * TB,
      effectiveCapacity: 126 * TB,
    }
    const { container } = render(<SankeyDiagram volumetry={lowOverhead} width={800} />)
    const rect = container.querySelector('[data-testid="compression-pill"] rect') as Element
    const svgHeight = Number(container.querySelector('svg')?.getAttribute('height'))
    expect(
      Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')),
    ).toBeLessThanOrEqual(svgHeight)
  })

  it('sizes chips for monospace values', () => {
    const { container } = render(<SankeyDiagram volumetry={volumetry} width={800} />)
    const chips = [...container.querySelectorAll('.sankey-chip')]
    expect(chips.length).toBeGreaterThan(0)
    for (const chip of chips) {
      const value = chip.querySelector('.font-mono')?.textContent ?? ''
      const width = Number(chip.querySelector('rect')?.getAttribute('width'))
      expect(width).toBeGreaterThanOrEqual(value.length * 7.2 + 30)
    }
  })

  // html-to-image drops class-based SVG styling, so everything must be inline.
  const norm = (prop: 'fill' | 'stroke', v: string) => {
    const el = document.createElement('div')
    el.style.setProperty(prop, v)
    return el.style.getPropertyValue(prop)
  }
  const chipStyles = (container: HTMLElement) => {
    const chip = container.querySelector('.sankey-chip') as Element
    const rect = chip.querySelector('rect') as SVGElement
    const text = chip.querySelector('text') as SVGElement
    const mono = chip.querySelector('.font-mono, [data-mono]') as SVGElement
    return { rect, text, mono }
  }

  it('styles chips inline (fill, font size and family) in light and dark', async () => {
    const { container } = render(<SankeyDiagram volumetry={volumetry} width={800} />)
    let { rect, text, mono } = chipStyles(container)
    expect(rect.style.fill).toBe(norm('fill', '#FFFFFF'))
    expect(text.style.fontSize).toBe('12px')
    expect(text.style.fontFamily).toContain('system-ui')
    expect(mono.style.fontFamily).toContain('monospace')
    expect(mono.style.fill).not.toBe('')

    act(() => document.documentElement.classList.add('dark'))
    await waitFor(() => {
      ;({ rect, text, mono } = chipStyles(container))
      expect(rect.style.fill).toBe(norm('fill', '#272A3D'))
    })
    expect(text.style.fill).toBe(norm('fill', '#FFFFFF'))
  })

  it('styles ribbons inline (fill-opacity and seam stroke) in light and dark', async () => {
    const { container } = render(<SankeyDiagram volumetry={volumetry} width={800} />)
    const ribbon = () => container.querySelector('g > path') as SVGElement
    expect(ribbon().style.fillOpacity).toBe('0.45')
    expect(ribbon().style.stroke).toBe(norm('stroke', '#FFFFFF'))
    act(() => document.documentElement.classList.add('dark'))
    await waitFor(() => expect(ribbon().style.fillOpacity).toBe('0.55'))
    expect(ribbon().style.stroke).toBe(norm('stroke', '#1E2035'))
  })
})
