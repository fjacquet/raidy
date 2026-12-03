import { afterEach, describe, expect, it } from 'vitest'
import { captureBackground, EXPORT_DARK, EXPORT_LIGHT, exportPalette } from '@/utils/exportPalette'

afterEach(() => document.documentElement.classList.remove('dark'))

describe('exportPalette', () => {
  it('captureBackground follows the export palette', () => {
    document.documentElement.classList.add('dark')
    expect(captureBackground()).toBe('#1A1B2E')
    expect(exportPalette()).toBe(EXPORT_DARK)
    document.documentElement.classList.remove('dark')
    expect(captureBackground()).toBe('#FFFFFF')
    expect(exportPalette()).toBe(EXPORT_LIGHT)
  })

  it('captureBackground equals the PPTX slide background colour in both themes', () => {
    for (const dark of [true, false]) {
      document.documentElement.classList.toggle('dark', dark)
      expect(captureBackground()).toBe(`#${(dark ? EXPORT_DARK : EXPORT_LIGHT).bg}`)
    }
  })

  it('both palettes define every role', () => {
    expect(Object.keys(EXPORT_LIGHT)).toEqual(Object.keys(EXPORT_DARK))
    for (const p of [EXPORT_DARK, EXPORT_LIGHT])
      for (const v of Object.values(p)) expect(v).toMatch(/^[0-9A-F]{6}$/)
  })
})
