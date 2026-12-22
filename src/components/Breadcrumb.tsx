import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faAngleRight, faHome } from '@fortawesome/free-solid-svg-icons'
import { useTranslation } from 'react-i18next'

export default function Breadcrumb({ segments }: { segments: string[] }) {
  const { t } = useTranslation()
  const trail = useRef<HTMLOListElement>(null)
  const path = segments.join('/')
  useEffect(() => {
    if (trail.current) trail.current.scrollLeft = trail.current.scrollWidth
  }, [path])

  return (
    <nav className="mi-crumbs" aria-label={t('Location')}>
      <ol ref={trail} className="no-scrollbar">
        <li>
          <Link href="/" aria-current={segments.length === 0 ? 'page' : undefined}>
            <FontAwesomeIcon icon={faHome} /> {t('Home')}
          </Link>
        </li>
        {segments.map((segment, i) => (
          <li key={i}>
            <FontAwesomeIcon className="mi-separator" icon={faAngleRight} />
            {i === segments.length - 1 ? (
              <span aria-current="page">{segment}</span>
            ) : (
              <Link
                href={
                  '/' +
                  segments
                    .slice(0, i + 1)
                    .map(encodeURIComponent)
                    .join('/')
                }
              >
                {segment}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}
