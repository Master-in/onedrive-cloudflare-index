import { useRef, useState, useSyncExternalStore } from 'react'
import { Description, DialogTitle, Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faEllipsis, faKey, faSearch, faSignOutAlt } from '@fortawesome/free-solid-svg-icons'
import { faEnvelope } from '@fortawesome/free-regular-svg-icons'
import toast, { Toaster } from 'react-hot-toast'
import { useHotkeys } from 'react-hotkeys-hook'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useTranslation } from 'react-i18next'

import siteConfig from '../../config/site.config'
import { getBrandIcon } from '../utils/brandIcon'
import SearchModal from './SearchModal'
import ShellDialog from './ShellDialog'
import SwitchLang from './SwitchLang'
import ThemeToggle from './ThemeToggle'
import useDeviceOS from '../utils/useDeviceOS'

// localStorage is the external store here. Reading it as a snapshot instead of copying
// it into state from an effect keeps the first client render correct and avoids a
// cascading render on every navigation.
const hasProtectedToken = () => {
  try {
    return siteConfig.protectedRoutes.some(r => localStorage.getItem(r) !== null)
  } catch {
    return false
  }
}

const subscribeToTokenStorage = (onChange: () => void) => {
  window.addEventListener('storage', onChange)
  window.addEventListener('local-storage', onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener('local-storage', onChange)
  }
}

const noProtectedTokenOnServer = () => false

export default function Navbar() {
  const router = useRouter()
  const os = useDeviceOS()
  const { t } = useTranslation()
  const tokenPresent = useSyncExternalStore(subscribeToTokenStorage, hasProtectedToken, noProtectedTokenOnServer)
  const [dialog, setDialog] = useState<'search' | 'logout' | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useHotkeys(
    'ctrl+k, meta+k',
    e => {
      e.preventDefault()
      if (!dialog) setDialog('search')
    },
    [dialog]
  )

  const clearTokens = () => {
    siteConfig.protectedRoutes.forEach(r => localStorage.removeItem(r))
    setDialog(null)
    toast.success(t('Cleared all tokens'))
    setTimeout(() => router.reload(), 1000)
  }

  return (
    <header className="mi-appbar">
      <Toaster />
      <div className="mi-wrap mi-appbar-inner">
        <Link href="/" className="mi-brand">
          <Image src={siteConfig.icon} alt="" width={34} height={34} priority />
          <span>{siteConfig.title}</span>
        </Link>
        <div className="mi-app-actions">
          <button
            type="button"
            className="mi-search-trigger"
            aria-haspopup="dialog"
            onClick={() => setDialog('search')}
            aria-label={t('Search ...')}
          >
            <FontAwesomeIcon icon={faSearch} />
            <span>{t('Search ...')}</span>
            <kbd aria-hidden="true">{os === 'mac' ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <ThemeToggle />
          <SwitchLang />
          {Boolean(siteConfig.links.length || siteConfig.email || tokenPresent) && (
            <Menu as="div" className="mi-popover">
              <MenuButton className="mi-icon-button" title={t('Actions')} aria-label={t('Actions')}>
                <FontAwesomeIcon icon={faEllipsis} />
              </MenuButton>
              <MenuItems className="mi-menu">
                {siteConfig.links.map(link => (
                  <MenuItem key={link.link}>
                    {({ focus }) => (
                      <a data-active={focus} href={link.link} target="_blank" rel="noopener noreferrer">
                        <FontAwesomeIcon icon={getBrandIcon(link.name.toLowerCase())} />
                        {t(link.name)}
                      </a>
                    )}
                  </MenuItem>
                ))}
                {siteConfig.email && (
                  <MenuItem>
                    {({ focus }) => (
                      <a data-active={focus} href={siteConfig.email}>
                        <FontAwesomeIcon icon={faEnvelope} />
                        {t('Email')}
                      </a>
                    )}
                  </MenuItem>
                )}
                {tokenPresent && (
                  <MenuItem>
                    {({ focus }) => (
                      <button data-active={focus} type="button" onClick={() => setDialog('logout')}>
                        <FontAwesomeIcon icon={faSignOutAlt} />
                        {t('Logout')}
                      </button>
                    )}
                  </MenuItem>
                )}
              </MenuItems>
            </Menu>
          )}
        </div>
      </div>
      {dialog === 'search' && <SearchModal onClose={() => setDialog(null)} />}
      <ShellDialog open={dialog === 'logout'} onClose={() => setDialog(null)} initialFocus={cancelRef}>
        <DialogTitle className="mi-dialog-title">{t('Clear all tokens?')}</DialogTitle>
        <Description className="mi-description">
          {t('These tokens are used to authenticate yourself into password protected folders, ') +
            t('clearing them means that you will need to re-enter the passwords again.')}
        </Description>
        <ul className="mi-token-list">
          {siteConfig.protectedRoutes.map(route => (
            <li key={route}>
              <FontAwesomeIcon icon={faKey} />
              {route}
            </li>
          ))}
        </ul>
        <div className="mi-dialog-actions">
          <button type="button" className="mi-button" ref={cancelRef} onClick={() => setDialog(null)}>
            {t('Cancel')}
          </button>
          <button type="button" className="mi-button mi-danger" onClick={clearTokens}>
            {t('Clear all')}
          </button>
        </div>
      </ShellDialog>
    </header>
  )
}
