import axios from 'axios'
import useSWR from 'swr'
import { useEffect, useRef, useState } from 'react'
import { DialogTitle } from '@headlessui/react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faFolder } from '@fortawesome/free-regular-svg-icons'
import { faSearch, faXmark } from '@fortawesome/free-solid-svg-icons'
import { useTranslation } from 'react-i18next'
import Link from 'next/link'

import siteConfig from '../../config/site.config'
import type { OdDriveItem, OdSearchResult } from '../types'
import { getFileIcon } from '../utils/getFileIcon'
import { LoadingIcon } from './Loading'
import ShellDialog from './ShellDialog'

function decodeSegment(segment: string) {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

// Graph gives an encoded parent path; names themselves are supplied as plain text.
function getResultPath(parent: string, name: string) {
  const marker = parent.indexOf('root:')
  const path = (marker < 0 ? parent : parent.slice(marker + 5)).split('/').filter(Boolean).map(decodeSegment)
  const base = siteConfig.baseDirectory.split('/').filter(Boolean)
  if (!base.every((segment, i) => segment.toLowerCase() === path[i]?.toLowerCase())) return null
  return '/' + [...path.slice(base.length), name].map(encodeURIComponent).join('/')
}

async function search(query: string) {
  return (await axios.get<OdSearchResult>('/api/search/', { params: { q: query } })).data
}

function SearchResult({ result, onClose }: { result: OdSearchResult[number]; onClose: () => void }) {
  const { t } = useTranslation()
  // Business/Education tenants may omit parentReference.path in search results.
  const parent = result.parentReference?.path
  const { data, error } = useSWR<OdDriveItem>(
    parent ? null : '/api/item/?id=' + encodeURIComponent(result.id),
    async url => (await axios.get(url)).data
  )
  const resolvedParent = parent || data?.parentReference?.path
  const href = resolvedParent ? getResultPath(resolvedParent, data?.name || result.name) : null
  const detail = href ? decodeURIComponent(href) : error || resolvedParent || data ? t('Unavailable') : t('Loading ...')
  const content = (
    <>
      <span className="mi-result-icon">
        <FontAwesomeIcon icon={result.file ? getFileIcon(result.name) : faFolder} />
      </span>
      <span className="mi-result-copy">
        <strong>{result.name}</strong>
        <small>{detail}</small>
      </span>
    </>
  )
  return href ? (
    <Link className="mi-search-result" href={href} onClick={onClose}>
      {content}
    </Link>
  ) : (
    <div className="mi-search-result" aria-disabled="true">
      {content}
    </div>
  )
}

export default function SearchModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [query, setQuery] = useState('')
  const trimmed = value.trim()
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(trimmed), 300)
    return () => window.clearTimeout(timer)
  }, [trimmed])
  const { data, error } = useSWR(
    query && query === trimmed ? ['drive-search', query] : null,
    ([, term]) => search(term),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  )
  const loading = Boolean(trimmed && (query !== trimmed || (!data && !error)))

  return (
    <ShellDialog open onClose={onClose} initialFocus={inputRef} wide>
      <div className="mi-panel-heading">
        <DialogTitle className="mi-dialog-title">{t('Search files')}</DialogTitle>
        <button type="button" className="mi-icon-button" aria-label={t('Cancel')} onClick={onClose}>
          <FontAwesomeIcon icon={faXmark} />
        </button>
      </div>
      <label className="mi-search-field">
        <FontAwesomeIcon icon={faSearch} />
        <input
          type="search"
          ref={inputRef}
          value={value}
          aria-label={t('Search files')}
          placeholder={t('Search ...')}
          onChange={e => setValue(e.target.value)}
        />
      </label>
      <div role="status" className="mi-search-status">
        {!trimmed ? (
          t('Search by file or folder name')
        ) : loading ? (
          <>
            <LoadingIcon className="mr-2 inline-block h-4 w-4 animate-spin" />
            {t('Loading ...')}
          </>
        ) : error ? (
          t('Error: {{message}}', { message: error.message })
        ) : !data?.length ? (
          t('Nothing here.')
        ) : null}
      </div>
      {!loading && !error && trimmed && data && data.length > 0 && (
        <ul className="mi-results">
          {data.map(item => (
            <li key={item.id}>
              <SearchResult result={item} onClose={onClose} />
            </li>
          ))}
        </ul>
      )}
    </ShellDialog>
  )
}
