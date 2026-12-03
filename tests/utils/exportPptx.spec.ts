import { describe, expect, it } from 'vitest'
import { EXPORT_DARK, EXPORT_LIGHT } from '@/utils/exportPalette'
import { metricCardShapes, mixHex, roleColor } from '@/utils/exportPptx'

describe('metricCardShapes', () => {
  const { card, stripe } = metricCardShapes(
    { label: 'Usable', value: '42 TB', role: 'capacity' },
    { x: 1, y: 2, w: 3, h: 0.62 },
    EXPORT_LIGHT,
  )

  it('builds a rounded, shadowed, tinted card', () => {
    expect(card.rectRadius).toBeGreaterThan(0)
    expect(card.shadow).toMatchObject({
      type: 'outer',
      blur: 8,
      offset: 2,
      angle: 90,
      opacity: 0.18,
    })
    const fill = card.fill as { type: string; angle: number; stops: { color: string }[] }
    expect(fill.type).toBe('linearGradient')
    expect(fill.angle).toBe(90)
    expect(fill.stops[0]?.color).toBe(mixHex(EXPORT_LIGHT.panel, EXPORT_LIGHT.capacity, 0.12))
    expect(fill.stops.at(-1)?.color).toBe(EXPORT_LIGHT.panel)
    expect(card.line).toMatchObject({ color: EXPORT_LIGHT.border, width: 1 })
  })

  it('draws a role-coloured stripe across the top edge', () => {
    expect((stripe.fill as { color: string }).color).toBe(EXPORT_LIGHT.capacity)
    expect(stripe.h).toBe(0.05)
    // inset by the card rectRadius so corners stay inside the rounded card
    expect(stripe).toMatchObject({
      x: 1 + (card.rectRadius ?? 0),
      y: 2,
      w: 3 - 2 * (card.rectRadius ?? 0),
    })
  })
})

describe('mixHex', () => {
  it('mixes per channel', () => {
    expect(mixHex('000000', 'FFFFFF', 0.5)).toBe('808080')
    expect(mixHex('102030', 'FFFFFF', 0)).toBe('102030')
  })
})

describe('roleColor', () => {
  it('maps limit and safe', () => {
    expect(roleColor('limit', EXPORT_DARK)).toBe('22B8CF')
    expect(roleColor('safe', EXPORT_DARK)).toBe('2BB59A')
  })
})
