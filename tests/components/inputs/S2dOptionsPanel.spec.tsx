/**
 * S2dOptionsPanel: MAP mirror-share control (Azure Local nested resiliency).
 */

import { fireEvent, render, screen } from '@testing-library/react'
import type { Mock } from 'vitest'
import { describe, expect, it, vi } from 'vitest'
import { S2dOptionsPanel } from '@/components/inputs/topology-options/S2dOptionsPanel'
import { useConfigStore } from '@/store'
import { DEFAULT_S2D_OPTIONS } from '@/types'

// jsdom lacks matchMedia; InfoTooltip needs it.
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia

vi.mock('@/store', () => ({ useConfigStore: vi.fn() }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: vi.fn() },
}))

const mockStore = useConfigStore as unknown as Mock

function setup(level: 'mirror' | 'map' | 'nested_map' | 'nested_mirror') {
  const setS2DOptions = vi.fn()
  const setTopology = vi.fn()
  mockStore.mockReturnValue({
    s2dOptions: { ...DEFAULT_S2D_OPTIONS, faultDomains: 2 },
    serverCount: 2,
    setS2DOptions,
    setTopology,
  })
  render(<S2dOptionsPanel topology={{ type: 's2d', level }} />)
  return Object.assign(setS2DOptions, { setTopology })
}

describe('S2dOptionsPanel mirror share', () => {
  it.each(['map', 'nested_map'] as const)('renders 10/20/30 for %s and sets 30', (level) => {
    const set = setup(level)
    expect(screen.getByText('s2d.mapMirrorPercent')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '30%' }))
    expect(set).toHaveBeenCalledWith({ mapMirrorPercent: 30 })
    expect(screen.getByRole('button', { name: '10%' })).toBeInTheDocument()
  })

  it.each(['mirror', 'nested_mirror'] as const)('is absent for %s', (level) => {
    setup(level)
    expect(screen.queryByText('s2d.mapMirrorPercent')).not.toBeInTheDocument()
  })
})

describe('S2dOptionsPanel nested snap', () => {
  const setNodes = (v: string) =>
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: v } })

  it.each([
    ['nested_mirror', 'mirror'],
    ['nested_map', 'map'],
  ] as const)('%s snaps to %s when nodes leave 2', (level, snapped) => {
    const set = setup(level)
    setNodes('4')
    expect(set).toHaveBeenCalledWith({ faultDomains: 4 })
    expect(set.setTopology).toHaveBeenCalledWith({ type: 's2d', level: snapped })
  })

  it('does not snap when staying at 2 or on a non-nested level', () => {
    const nested = setup('nested_map')
    setNodes('2')
    expect(nested.setTopology).not.toHaveBeenCalled()
  })
})
