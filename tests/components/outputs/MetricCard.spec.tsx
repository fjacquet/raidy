import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MetricCard, ProgressBar } from '@/components/outputs'

describe('MetricCard', () => {
  it('renders label, value and optional subvalue', () => {
    render(
      <MetricCard label="Usable" subvalue="after compression">
        42 TB
      </MetricCard>,
    )
    expect(screen.getByText('Usable')).toBeInTheDocument()
    expect(screen.getByText('42 TB')).toBeInTheDocument()
    expect(screen.getByText('after compression')).toBeInTheDocument()
  })

  it('applies the tint as a CSS variable and class', () => {
    const { container } = render(
      <MetricCard label="Usable" tint="capacity">
        42
      </MetricCard>,
    )
    const card = container.firstElementChild as HTMLElement
    expect(card).toHaveClass('metric-card')
    expect(card.style.getPropertyValue('--tint')).toBe('var(--color-capacity)')
  })

  it('neutral tint draws no accent', () => {
    const { container } = render(<MetricCard label="Raw">1</MetricCard>)
    const card = container.firstElementChild as HTMLElement
    expect(card.style.getPropertyValue('--tint')).toBe('var(--color-slate-400)')
  })
})

describe('ProgressBar', () => {
  it('renders label and rounded value when showValue', () => {
    render(<ProgressBar label="Drives" value={123.6} max={200} />)
    expect(screen.getByText('Drives')).toBeInTheDocument()
    expect(screen.getByText('124')).toBeInTheDocument()
  })
})
