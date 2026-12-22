import { Dispatch, SetStateAction, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Description, Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheck, faCopy } from '@fortawesome/free-solid-svg-icons'
import { useCopyToClipboard } from '../utils/useCopyToClipboard'
import { getBaseUrl } from '../utils/getBaseUrl'
import { getStoredToken } from '../utils/protectedRouteHandler'
import { getReadablePath } from '../utils/getReadablePath'
import { getRawLink } from './fileBrowserLinks'
import styles from './FileBrowser.module.css'

function LinkContainer({ title, value }: { title: string; value: string }) {
  const { t } = useTranslation()
  const clipboard = useCopyToClipboard(1200)
  return (
    <div>
      <h4 className="mt-3 mb-1 text-sm font-semibold">{title}</h4>
      <div className={styles.linkBox}>
        <code>{value}</code>
        <button
          className={styles.iconButton}
          type="button"
          aria-label={t('Copy direct link') + ': ' + title}
          onClick={() => clipboard.copy(value)}
        >
          <FontAwesomeIcon icon={clipboard.copied ? faCheck : faCopy} />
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
      <DialogBackdrop className={styles.overlay} />
      <div className={styles.dialogBody}>
        <DialogPanel className={styles.dialog}>
          <DialogTitle className={styles.dialogTitle}>{t('Customise direct link')}</DialogTitle>
          <Description className="my-3 text-sm">
            {t('Change the raw file direct link to a URL ending with the extension of the file.')}{' '}
            <a href="https://ovi.swo.moe/docs/features/customise-direct-link" target="_blank" rel="noopener noreferrer">
              {t('What is this?')}
            </a>
          </Description>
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
          <button className={styles.button + ' mt-4 ml-auto'} type="button" onClick={() => setMenuOpen(false)}>
            {t('Cancel')}
          </button>
        </DialogPanel>
      </div>
    </Dialog>
  )
}
