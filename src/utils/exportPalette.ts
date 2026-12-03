/** Export palette shared by chart capture and the PPTX deck (6-char hex, no '#', as pptxgenjs-plus requires). */
export type ExportPalette = {
  bg: string
  panel: string
  border: string
  accent: string
  textWhite: string
  textMuted: string
  capacity: string
  overhead: string
  parity: string
  limit: string
  safe: string
}

export const EXPORT_DARK: ExportPalette = {
  bg: '1A1B2E', // surface-900 — slide background
  panel: '1E2035', // surface-800 — card/panel fills
  border: '272A3D', // surface-700 — subtle borders
  accent: '3D6FCC', // primary-500 — accent blue
  textWhite: 'FFFFFF',
  textMuted: '94A3B8',
  capacity: '4CAF82', // green
  overhead: 'D4A843', // amber
  parity: 'E05C3A', // orange-red
  limit: '22B8CF', // cyan
  safe: '2BB59A', // teal
}

/** Light theme: white paper + ink text; accent and semantic colors read on both. */
export const EXPORT_LIGHT: ExportPalette = {
  ...EXPORT_DARK,
  bg: 'FFFFFF',
  panel: 'F1F5F9',
  border: 'E2E8F0',
  textWhite: '0F172A', // ink — primary text on light
  textMuted: '475569', // slate-600
}

/** Palette matching the active app theme (`<html class="dark">`). */
export function exportPalette(): ExportPalette {
  return document.documentElement.classList.contains('dark') ? EXPORT_DARK : EXPORT_LIGHT
}

/** Capture background: panel colour in dark so chip shadows read, white in light. */
export function captureBackground(): string {
  const p = exportPalette()
  return p === EXPORT_DARK ? `#${p.panel}` : '#FFFFFF'
}
