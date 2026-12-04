import { render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ResilienceAct } from '@/components/outputs'

beforeAll(() => {
  // jsdom does not implement matchMedia; InfoTooltip's useIsTouchDevice hook needs it.
  window.matchMedia =
    window.matchMedia ||
    ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }))
})

describe('ResilienceAct', () => {
  it('renders the run affordance when no result yet', () => {
    render(
      <ResilienceAct
        result={null}
        progress={{ completed: 0, total: 0, percent: 0, isRunning: false }}
        isRunning={false}
        runSimulation={vi.fn()}
        isMobile={false}
      />,
    )
    expect(screen.getByRole('button', { name: /run simulation/i })).toBeInTheDocument()
  })

  const oddResult = {
    survivalRate: 0.99,
    survivalPercent: '99.00',
    nines: 2,
    avgRebuildTimeHours: 10,
    ureProbability: 0.01,
    dualFailureProbability: 0.001,
    riskLevel: 'low',
    oddTargetCountNoBuddyCredit: true,
    recommendations: [],
  } as never

  function renderOdd(topologyType?: 'beegfs' | 'lustre') {
    render(
      <ResilienceAct
        result={oddResult}
        progress={{ completed: 0, total: 0, percent: 0, isRunning: false }}
        isRunning={false}
        runSimulation={vi.fn()}
        isMobile={false}
        topologyType={topologyType}
      />,
    )
  }

  it('words the odd-count note for OSTs and FLR on Lustre, not buddy mirroring', () => {
    renderOdd('lustre')
    expect(screen.getByText(/OST/)).toBeInTheDocument()
    expect(screen.queryByText(/buddy/i)).not.toBeInTheDocument()
  })

  it('keeps the BeeGFS buddy wording on BeeGFS', () => {
    renderOdd('beegfs')
    expect(screen.getByText(/buddy/i)).toBeInTheDocument()
  })
})
