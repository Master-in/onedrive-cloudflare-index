import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowAltCircleDown, faCopy, faFolder } from '@fortawesome/free-regular-svg-icons'
import emojiRegex from 'emoji-regex'
import { useTranslation } from 'react-i18next'
import { ReactNode, useEffect, useRef } from 'react'
import toast from 'react-hot-toast'
import { useCopyToClipboard } from '../utils/useCopyToClipboard'

import type { OdFolderChildren } from '../types'
import { getBaseUrl } from '../utils/getBaseUrl'
import { getFileIcon } from '../utils/getFileIcon'
import { getItemPath, getRawLink } from './fileBrowserLinks'
import { LoadingIcon } from './Loading'
import styles from './FileBrowser.module.css'

export type FolderLayoutProps = {
  path: string
  token: string | null
  folderChildren: OdFolderChildren[]
  selected: Record<string, boolean>
  toggleItemSelected: (id: string) => void
  totalSelected: 0 | 1 | 2
  toggleTotalSelected: () => void
  totalGenerating: boolean
  handleSelectedDownload: () => void
  folderGenerating: Record<string, boolean>
  handleSelectedPermalink: (origin: string) => string
  handleFolderDownload: (path: string, id: string, name: string) => () => void
}

// emoji-regex() builds a fresh RegExp every call, and both ItemIcon and ItemName called it once
// per row on every render: a 200-file directory compiled the pattern 400 times per pass. The
// pattern is constant, so one instance serves every row, and the last result is memoised because
// the two components ask about the same name back to back.
const emojiPattern = emojiRegex()
const emojiCache = new Map<string, RegExpExecArray | null>()

function leadingEmoji(name: string): RegExpExecArray | null {
  if (emojiCache.has(name)) return emojiCache.get(name) ?? null
  emojiPattern.lastIndex = 0
  const match = emojiPattern.exec(name)
  const found = match && match.index === 0 ? match : null
  if (emojiCache.size > 500) emojiCache.clear()
  emojiCache.set(name, found)
  return found
}

export function ItemIcon({ item }: { item: OdFolderChildren }) {
  const emoji = leadingEmoji(item.name)
  return emoji ? (
    <>{emoji[0]}</>
  ) : (
    <FontAwesomeIcon icon={item.folder ? faFolder : getFileIcon(item.name, { video: !!item.video })} />
  )
}

export function ItemName({ item }: { item: OdFolderChildren }) {
  const emoji = leadingEmoji(item.name)
  const name = emoji ? item.name.slice(emoji[0].length).trim() || item.name : item.name
  const dot = item.folder ? -1 : name.lastIndexOf('.')
  return dot <= 0 ? (
    <span className={styles.name}>{name}</span>
  ) : (
    <span className={styles.fileName}>
      <span className={styles.stem}>{name.slice(0, dot)}</span>
      <span className={styles.extension}>{name.slice(dot)}</span>
    </span>
  )
}

function Checkbox({ state, title, onChange }: { state: 0 | 1 | 2; title: string; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 1
  }, [state])
  return (
    <label className={styles.iconButton} title={title}>
      <input type="checkbox" ref={ref} checked={state === 2} onChange={onChange} aria-label={title} />
    </label>
  )
}

function Busy({ title }: { title: string }) {
  return (
    <span role="status" className={styles.iconButton} title={title}>
      <LoadingIcon className={styles.spinner} />
      <span className="sr-only">{title}</span>
    </span>
  )
}

function ItemActions({
  item,
  path,
  model,
  grid,
}: {
  item: OdFolderChildren
  path: string
  model: FolderLayoutProps
  grid: boolean
}) {
  const { t } = useTranslation()
  const clipboard = useCopyToClipboard()
  const copyLabel = item.folder ? t('Copy folder permalink') : t('Copy raw file permalink')
  const downloadLabel = item.folder ? t('Download folder') : t('Download file')
  const downloadIcon = <FontAwesomeIcon icon={faArrowAltCircleDown} />
  return (
    <div className={styles.actions} role="group" aria-label={t('Actions') + ': ' + item.name}>
      {!item.folder && item.name !== '.password' && (
        <Checkbox
          state={model.selected[item.id] ? 2 : 0}
          title={t('Select file') + ': ' + item.name}
          onChange={() => model.toggleItemSelected(item.id)}
        />
      )}
      <button
        type="button"
        className={styles.iconButton}
        title={copyLabel}
        aria-label={copyLabel + ': ' + item.name}
        onClick={() => {
          clipboard.copy(item.folder ? getBaseUrl() + path : getRawLink(path, model.token, getBaseUrl()))
          toast.success(item.folder ? t('Copied folder permalink.') : t('Copied raw file permalink.'))
        }}
      >
        <FontAwesomeIcon icon={faCopy} />
      </button>
      {item.folder ? (
        model.folderGenerating[item.id] ? (
          <Busy title={t('Downloading folder, refresh page to cancel')} />
        ) : (
          <button
            type="button"
            className={styles.iconButton}
            title={downloadLabel}
            aria-label={downloadLabel + ': ' + item.name}
            onClick={model.handleFolderDownload(path, item.id, item.name)}
          >
            {downloadIcon}
          </button>
        )
      ) : (
        <a
          className={styles.iconButton}
          title={downloadLabel}
          aria-label={downloadLabel + ': ' + item.name}
          href={getRawLink(path, model.token, grid ? getBaseUrl() : '')}
        >
          {downloadIcon}
        </a>
      )}
    </div>
  )
}

function SelectionToolbar({ model }: { model: FolderLayoutProps }) {
  const { t } = useTranslation()
  const clipboard = useCopyToClipboard()
  return (
    <div className={styles.toolbar}>
      <span>{t('{{count}} item(s)', { count: model.folderChildren.length })}</span>
      {model.folderChildren.some(item => !item.folder && item.name !== '.password') && (
        <div className={styles.actions} role="group" aria-label={t('Select files')}>
          <Checkbox state={model.totalSelected} onChange={model.toggleTotalSelected} title={t('Select all files')} />
          <button
            type="button"
            className={styles.iconButton}
            aria-label={t('Copy selected files permalink')}
            title={t('Copy selected files permalink')}
            disabled={!model.totalSelected}
            onClick={() => {
              clipboard.copy(model.handleSelectedPermalink(getBaseUrl()))
              toast.success(t('Copied selected files permalink.'))
            }}
          >
            <FontAwesomeIcon icon={faCopy} />
          </button>
          {model.totalGenerating ? (
            <Busy title={t('Downloading selected files, refresh page to cancel')} />
          ) : (
            <button
              type="button"
              className={styles.iconButton}
              aria-label={t('Download selected files')}
              title={t('Download selected files')}
              disabled={!model.totalSelected}
              onClick={model.handleSelectedDownload}
            >
              <FontAwesomeIcon icon={faArrowAltCircleDown} />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function FolderBrowser({
  model,
  grid = false,
  renderLink,
}: {
  model: FolderLayoutProps
  grid?: boolean
  renderLink: (item: OdFolderChildren, path: string) => ReactNode
}) {
  const { t } = useTranslation()
  if (!model.folderChildren.length)
    return (
      <div className={styles.empty} role="status">
        <span className={styles.stateIcon}>
          <FontAwesomeIcon icon={faFolder} />
        </span>
        <p>{t('Nothing here.')}</p>
      </div>
    )
  const groups = [
    { title: t('Folders'), items: model.folderChildren.filter(item => item.folder) },
    { title: t('Files'), items: model.folderChildren.filter(item => !item.folder) },
  ]
  return (
    <div className={styles.browser}>
      <SelectionToolbar model={model} />
      {groups
        .filter(group => group.items.length)
        .map(group => (
          <section className={styles.group} key={group.title}>
            <h2 className={styles.heading}>
              {group.title}
              <span>{group.items.length}</span>
            </h2>
            <ul className={grid ? styles.grid : styles.list}>
              {group.items.map(item => {
                const path = getItemPath(model.path, item.name)
                return (
                  <li
                    key={item.id}
                    className={grid ? styles.tile : styles.row}
                    data-selected={!!model.selected[item.id]}
                  >
                    {renderLink(item, path)}
                    <ItemActions item={item} model={model} path={path} grid={grid} />
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
    </div>
  )
}
