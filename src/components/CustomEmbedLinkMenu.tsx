import { Dispatch, SetStateAction, useRef, useState } from 'react'
import { useTranslation } from 'next-i18next'
import { Dialog } from '@headlessui/react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { useClipboard } from 'use-clipboard-copy'
import { getBaseUrl } from '../utils/getBaseUrl'
import { getStoredToken } from '../utils/protectedRouteHandler'
import { getReadablePath } from '../utils/getReadablePath'
import { getRawLink } from './fileBrowserLinks'
import styles from './FileBrowser.module.css'

function LinkContainer({ title, value }: { title: string; value: string }) {
  const { t } = useTranslation()
  const clipboard = useClipboard({ copiedTimeout: 1200 })
  return (
    <div>
      <h4 className="mb-1 mt-3 text-sm font-semibold">{title}</h4>
      <div className={styles.linkBox}>
        <code>{value}</code>
        <button
          className={styles.iconButton}
          type="button"
          aria-label={t('Copy direct link') + ': ' + title}
          onClick={() => clipboard.copy(value)}
        >
          <FontAwesomeIcon icon={clipboard.copied ? 'check' : 'copy'} />
          <span className="sr-only" role="status">
            {clipboard.copied && t('Copied direct link to clipboard.')}
          </span>
        </button>
      </div>
    </div>
  )
}

export default function CustomEmbedLinkMenu({
  path,
  menuOpen,
  setMenuOpen,
}: {
  path: string
  menuOpen: boolean
  setMenuOpen: Dispatch<SetStateAction<boolean>>
}) {
  const { t } = useTranslation()
  const token = getStoredToken(path)
  const origin = getBaseUrl()
  const focusInputRef = useRef<HTMLInputElement>(null)
  const readablePath = getReadablePath(path)
  const [name, setName] = useState(decodeURIComponent(path.substring(path.lastIndexOf('/') + 1)))
  const encodedName = encodeURIComponent(name)
  const custom = origin + '/api/name/'
  const suffix = token ? '&odpt=' + token : ''
  return (
    <Dialog
      open={menuOpen}
      onClose={setMenuOpen}
      initialFocus={focusInputRef}
      className="fixed inset-0 z-50 overflow-y-auto"
    >
      <div className={styles.overlay} aria-hidden="true" />
      <div className={styles.dialogBody}>
        <Dialog.Panel className={styles.dialog}>
          <Dialog.Title className={styles.dialogTitle}>{t('Customise direct link')}</Dialog.Title>
          <Dialog.Description className="my-3 text-sm">
            {t('Change the raw file direct link to a URL ending with the extension of the file.')}{' '}
            <a href="https://ovi.swo.moe/docs/features/customise-direct-link" target="_blank" rel="noopener noreferrer">
              {t('What is this?')}
            </a>
          </Dialog.Description>
          <label className="mb-1 block text-sm font-semibold" htmlFor="custom-link-name">
            {t('Filename')}
          </label>
          <input
            id="custom-link-name"
            className={styles.input}
            ref={focusInputRef}
            value={name}
            onChange={event => setName(event.target.value)}
          />
          <LinkContainer title={t('Default')} value={getRawLink(readablePath, token, origin)} />
          <LinkContainer title={t('URL encoded')} value={getRawLink(path, token, origin)} />
          <LinkContainer
            title={t('Customised')}
            value={custom + getReadablePath(encodedName) + '?path=' + readablePath + suffix}
          />
          <LinkContainer title={t('Customised and encoded')} value={custom + encodedName + '?path=' + path + suffix} />
          <button className={styles.button + ' ml-auto mt-4'} type="button" onClick={() => setMenuOpen(false)}>
            {t('Cancel')}
          </button>
        </Dialog.Panel>
      </div>
    </Dialog>
  )
}
