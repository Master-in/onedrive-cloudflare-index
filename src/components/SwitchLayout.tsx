import type { IconProp } from '@fortawesome/fontawesome-svg-core'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faTh, faThList } from '@fortawesome/free-solid-svg-icons'
import { useTranslation } from 'react-i18next'
import useLocalStorage from '../utils/useLocalStorage'

// Keep the stored object shape compatible with existing layout preferences and FileListing.
export const layouts: Array<{ id: number; name: 'Grid' | 'List'; icon: IconProp }> = [
  { id: 1, name: 'List', icon: faThList },
  { id: 2, name: 'Grid', icon: faTh },
]

export default function SwitchLayout() {
  const [preferred, setPreferred] = useLocalStorage('preferredLayout', layouts[0])
  // useLocalStorage renders the server snapshot first and re-reads localStorage once
  // hydrated, so the pressed state is correct without a mounted flag or an effect.
  const selected = preferred?.name ?? layouts[0].name
  const { t } = useTranslation()

  return (
    <div className="mi-segments" role="group" aria-label={t('View')}>
      {layouts.map(layout => (
        <button
          type="button"
          key={layout.id}
          aria-pressed={selected === layout.name}
          title={t(layout.name)}
          aria-label={t(layout.name)}
          onClick={() => setPreferred(layout)}
        >
          <FontAwesomeIcon icon={layout.icon} />
          <span>{t(layout.name)}</span>
        </button>
      ))}
    </div>
  )
}
