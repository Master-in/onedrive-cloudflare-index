import { useSyncExternalStore } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faMoon, faSun } from '@fortawesome/free-solid-svg-icons'
import { useTranslation } from 'react-i18next'

import { getTheme, subscribeTheme, toggleTheme, type Theme } from '../utils/theme'

/**
 * Light / dark switch. The icon shows the theme currently in effect: a sun in light mode, a moon in
 * dark mode. Clicking it flips between the two and remembers the choice.
 */
export default function ThemeToggle() {
  const { t } = useTranslation()
  const theme = useSyncExternalStore(subscribeTheme, getTheme, () => 'light' as Theme)
  const dark = theme === 'dark'
  const label = dark ? t('Switch to light mode') : t('Switch to dark mode')

  return (
    <button type="button" className="mi-icon-button" aria-label={label} title={label} onClick={() => toggleTheme()}>
      <FontAwesomeIcon icon={dark ? faMoon : faSun} />
    </button>
  )
}
