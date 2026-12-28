/**
 * Theme (light / dark) control.
 *
 * The site used to follow the OS preference only, via the `prefers-color-scheme` media query, with
 * no way to override it. This adds an explicit choice: the `dark` class on <html> is now the single
 * source of truth (see the `@custom-variant` in globals.css), and this module reads and writes it.
 *
 * Stored choice wins; with nothing stored the OS preference decides, so a first visit still matches
 * the system. The inline script in _document applies the result before the first paint, so the page
 * never flashes the wrong theme.
 */

export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'od-theme'
const THEME_EVENT = 'od-theme-change'
const DARK_QUERY = '(prefers-color-scheme: dark)'

const isBrowser = () => typeof window !== 'undefined' && typeof document !== 'undefined'

/** The OS preference. Server-safe: returns 'light' when there is no window. */
export function systemTheme(): Theme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light'
  return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light'
}

/** The stored choice, or null when the visitor has never picked one. */
export function readStoredTheme(): Theme | null {
  if (!isBrowser()) return null
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY)
    return value === 'dark' || value === 'light' ? value : null
  } catch {
    return null
  }
}

/** Pure: stored choice if any, otherwise the OS preference. Unit-tested directly. */
export function resolveTheme(stored: Theme | null, system: Theme): Theme {
  return stored ?? system
}

/** The theme currently applied to the document. */
export function getTheme(): Theme {
  if (!isBrowser()) return 'light'
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

/**
 * Apply a theme: flip the class, set `color-scheme` so native controls follow, persist it, and tell
 * subscribers. `persist: false` is for the boot script, which should not write on every load.
 */
export function applyTheme(theme: Theme, persist = true): void {
  if (!isBrowser()) return
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.documentElement.style.colorScheme = theme
  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // Private mode or a blocked store: the in-memory class still works for this page view.
    }
  }
  window.dispatchEvent(new Event(THEME_EVENT))
}

export function setTheme(theme: Theme): Theme {
  applyTheme(theme)
  return theme
}

export function toggleTheme(): Theme {
  return setTheme(getTheme() === 'dark' ? 'light' : 'dark')
}

/** Re-render subscribers on toggle and on cross-tab storage changes. */
export function subscribeTheme(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = () => onChange()
  window.addEventListener(THEME_EVENT, handler)
  window.addEventListener('storage', handler)
  return () => {
    window.removeEventListener(THEME_EVENT, handler)
    window.removeEventListener('storage', handler)
  }
}

/**
 * The inline boot script for <head>. Runs before first paint so the correct theme is on <html>
 * before any pixel is drawn. Written as a string because it has to be inline; kept tiny and
 * dependency-free on purpose.
 */
export const THEME_INIT_SCRIPT =
  "(function(){try{var k='od-theme',s=localStorage.getItem(k)," +
  "m=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches," +
  "d=s?s==='dark':m;" +
  "document.documentElement.classList.toggle('dark',d);" +
  "document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}})();"
