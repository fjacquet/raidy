import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LustreCapacityDetails } from '@/components/outputs'
import type { LustreCapacityDetails as Details } from '@/types/results'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o ? `${key}:${JSON.stringify(o)}` : key),
    i18n: { language: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))

const details: Details = {
  mdtFloorBytes: 409.6e9,
  mdtFloorPerMdtBytes: 204.8e9,
  domPayloadBytes: 0,
  mdtUsableBytes: 0,
  status: 'unconfigured',
  ostCount: 4,
  realWidth: 10,
  strandedDrives: 2,
  mdtCount: 2,
  flrMirrors: 1,
  extraReservePercent: 0,
}

describe('LustreCapacityDetails', () => {
  it('shows the MDT floor in total and per MDT (100 M files = 381 GiB shown, 381.5 exact)', () => {
    render(<LustreCapacityDetails details={details} level="lustre_raid6" />)
    expect(screen.getByText('capacity.lustre.mdtFloor')).toBeInTheDocument()
    expect(screen.getByText('capacity.lustre.mdtFloorPerMdt')).toBeInTheDocument()
    expect(screen.getByText(/381 GiB/)).toBeInTheDocument()
    expect(screen.getByText(/191 GiB/)).toBeInTheDocument()
  })

  it('shows OST count, stranded drives and the ldiskfs reserve line', () => {
    render(<LustreCapacityDetails details={details} level="lustre_raid6" />)
    expect(screen.getByText('capacity.lustre.ostCount:')).toBeInTheDocument()
    expect(screen.getByText('capacity.lustre.strandedDrives:')).toBeInTheDocument()
    expect(screen.getByText('capacity.lustre.reserveLdiskfs:{"percent":5}')).toBeInTheDocument()
    expect(screen.queryByText('capacity.lustre.reserveZfs')).not.toBeInTheDocument()
  })

  it('shows the ZFS slop line on lustre_raidz2 and the FLR factor when mirrored', () => {
    render(<LustreCapacityDetails details={{ ...details, flrMirrors: 2 }} level="lustre_raidz2" />)
    expect(screen.getByText('capacity.lustre.reserveZfs')).toBeInTheDocument()
    expect(screen.getByText('capacity.lustre.flrOn')).toBeInTheDocument()
  })

  it('shows the DoM payload row only when DoM is on', () => {
    const { rerender } = render(<LustreCapacityDetails details={details} level="lustre_raid6" />)
    expect(screen.queryByText('capacity.lustre.domPayload')).not.toBeInTheDocument()
    rerender(
      <LustreCapacityDetails details={{ ...details, domPayloadBytes: 1e9 }} level="lustre_raid6" />,
    )
    expect(screen.getByText('capacity.lustre.domPayload')).toBeInTheDocument()
  })

  it('reflects the user extra reserve in the ldiskfs total (5% + extra)', () => {
    render(
      <LustreCapacityDetails
        details={{ ...details, extraReservePercent: 2 }}
        level="lustre_raid6"
      />,
    )
    expect(screen.getByText('capacity.lustre.reserveLdiskfs:{"percent":7}')).toBeInTheDocument()
  })

  it('shows the extra reserve as its own line on ZFS OSTs', () => {
    render(
      <LustreCapacityDetails
        details={{ ...details, extraReservePercent: 2 }}
        level="lustre_raidz2"
      />,
    )
    expect(screen.getByText('capacity.lustre.reserveExtra:{"percent":2}')).toBeInTheDocument()
  })
})
