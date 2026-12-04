/**
 * LustreOptionsPanel component tests. Every control must call setLustreOptions with the right
 * partial, and the stated modelling assumptions must be visible (the panel is the only place a
 * user learns what the capacity figure leaves out).
 */

import { fireEvent, render, screen } from '@testing-library/react'
import type { Mock } from 'vitest'
import { describe, expect, it, vi } from 'vitest'
import { LustreOptionsPanel } from '@/components/inputs/topology-options/LustreOptionsPanel'
import { useConfigStore } from '@/store'
import { DEFAULT_LUSTRE_OPTIONS } from '@/types'

// jsdom does not implement matchMedia; InfoTooltip's touch-device detection needs it.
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

vi.mock('@/store', () => ({
  useConfigStore: vi.fn(),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}:${JSON.stringify(options)}` : key,
  }),
  initReactI18next: { type: '3rdParty', init: vi.fn() },
}))

const mockUseConfigStore = useConfigStore as unknown as Mock

function setStore(overrides: Partial<typeof DEFAULT_LUSTRE_OPTIONS> = {}) {
  const setLustreOptions = vi.fn()
  mockUseConfigStore.mockReturnValue({
    lustreOptions: { ...DEFAULT_LUSTRE_OPTIONS, ...overrides },
    driveCount: 24,
    serverCount: 2,
    hotSpares: 0,
    setLustreOptions,
  })
  return setLustreOptions
}

describe('LustreOptionsPanel', () => {
  it('drives per OST slider calls setLustreOptions', () => {
    const set = setStore()
    render(<LustreOptionsPanel />)
    fireEvent.change(screen.getByRole('slider', { name: 'lustre.drivesPerOst' }), {
      target: { value: '8' },
    })
    expect(set).toHaveBeenCalledWith({ drivesPerOst: 8 })
  })

  it('shows the derived OST and stranded-drive counts', () => {
    setStore({ drivesPerOst: 10 })
    render(<LustreOptionsPanel />)
    // 48 drives, 0 spares -> 4 OSTs, 8 stranded
    expect(screen.getByText(/lustre\.drivesPerOstDerived.*"osts":4.*"stranded":8/)).toBeTruthy()
  })

  it('shows a value above the slider range (URL accepts up to 64) without breaking', () => {
    setStore({ drivesPerOst: 40, mdtCount: 32 })
    render(<LustreOptionsPanel />)
    expect(screen.getByText('40')).toBeTruthy()
    expect(screen.getByText('32')).toBeTruthy()
  })

  it('FLR segmented control offers 1 and 2 and sets flrMirrors as a number', () => {
    const set = setStore()
    render(<LustreOptionsPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'lustre.flrTwo' }))
    expect(set).toHaveBeenCalledWith({ flrMirrors: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'lustre.flrNone' }))
    expect(set).toHaveBeenCalledWith({ flrMirrors: 1 })
  })

  it('expected files, MDT count and DoM size call setLustreOptions', () => {
    const set = setStore()
    render(<LustreOptionsPanel />)
    fireEvent.change(screen.getByLabelText('lustre.expectedFiles'), { target: { value: '5000' } })
    expect(set).toHaveBeenCalledWith({ expectedFiles: 5000 })
    fireEvent.change(screen.getByRole('slider', { name: 'lustre.mdtCount' }), {
      target: { value: '4' },
    })
    expect(set).toHaveBeenCalledWith({ mdtCount: 4 })
    fireEvent.change(screen.getByRole('slider', { name: 'lustre.domKiB' }), {
      target: { value: '64' },
    })
    expect(set).toHaveBeenCalledWith({ domKiB: 64 })
  })

  it('filesystem overhead slider calls setLustreOptions', () => {
    const set = setStore()
    render(<LustreOptionsPanel />)
    fireEvent.change(screen.getByRole('slider', { name: 'lustre.fsOverhead' }), {
      target: { value: '2' },
    })
    expect(set).toHaveBeenCalledWith({ fsOverheadPercent: 2 })
  })

  it('MDT tiering toggle sets metadataTargets and reveals the tiering picker', () => {
    const set = setStore()
    const { rerender } = render(<LustreOptionsPanel />)
    expect(screen.queryByText('lustre.metadataTargets')).toBeNull()
    fireEvent.click(screen.getByLabelText('lustre.metadataTargetsToggle'))
    expect(set).toHaveBeenCalledWith({ metadataTargets: true })

    setStore({ metadataTargets: true })
    rerender(<LustreOptionsPanel />)
    expect(screen.getByText('lustre.metadataTargets')).toBeTruthy()
  })

  it('states the modelling assumptions', () => {
    setStore()
    render(<LustreOptionsPanel />)
    expect(screen.getByText('lustre.assumptions.ldiskfs')).toBeTruthy()
    expect(screen.getByText('lustre.assumptions.zfsSlop')).toBeTruthy()
    expect(screen.getByText('lustre.assumptions.noErasureCoding')).toBeTruthy()
    expect(screen.getByText('lustre.assumptions.flrResilience')).toBeTruthy()
  })
})
