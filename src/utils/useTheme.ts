import { useSyncExternalStore } from 'react'

import { getTheme, subscribeTheme, type Theme } from './theme'

/**
 * The active theme as React state.
 *
 * getServerSnapshot returns 'light' so the server and the first client render agree; useSyncExternalStore
 * then re-renders with the real value from the DOM (which the boot script already set), so the icon can
 * be right one frame later without a hydration mismatch.
 */
export default function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, getTheme, () => 'light' as Theme)
}
