import { useSyncExternalStore } from 'react'

const DARK_QUERY = '(prefers-color-scheme: dark)'

export type SystemTheme = 'dark' | 'light'

/**
 * The colour-scheme media query is the external store: subscribing to it and reading its
 * matches flag as the snapshot keeps the theme in sync with the OS without mirroring it
 * into component state, and lets the server pick the documented default below.
 */
function darkQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  return window.matchMedia(DARK_QUERY)
}

function subscribe(onChange: () => void) {
  const query = darkQuery()
  if (!query) return () => {}
  // Safari < 14 only exposes the deprecated listener API; whichever API added the
  // listener is the one removed again, so unmounting never leaks a subscription.
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }
  query.addListener(onChange)
  return () => query.removeListener(onChange)
}

function getSnapshot() {
  return darkQuery()?.matches ?? false
}

// A server cannot evaluate a media query, so it always renders the app default (dark).
// React also uses this snapshot for the hydration pass, which keeps the first client render
// identical to the server markup before switching to the real preference.
function getServerSnapshot() {
  return true
}

export default function useSystemTheme(): SystemTheme {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot) ? 'dark' : 'light'
}
