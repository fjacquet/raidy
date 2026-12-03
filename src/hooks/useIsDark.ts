import { useSyncExternalStore } from 'react'

const isDark = () => document.documentElement.classList.contains('dark')

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => observer.disconnect()
}

/** Reactive `<html class="dark">` flag shared by every caller (unlike `useTheme`'s local state). */
export function useIsDark(): boolean {
  return useSyncExternalStore(subscribe, isDark, () => false)
}
