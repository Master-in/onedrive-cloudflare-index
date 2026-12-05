import { useEffect, useRef, useState } from 'react'
import { Dialog, Menu } from '@headlessui/react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import type { IconName } from '@fortawesome/fontawesome-svg-core'
import { faEllipsis } from '@fortawesome/free-solid-svg-icons'
import toast, { Toaster } from 'react-hot-toast'
import { useHotkeys } from 'react-hotkeys-hook'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useTranslation } from 'next-i18next'

import siteConfig from '../../config/site.config'
import SearchModal from './SearchModal'
import ShellDialog from './ShellDialog'
import SwitchLang from './SwitchLang'
import useDeviceOS from '../utils/useDeviceOS'

export default function Navbar() {
  const router = useRouter()
  const os = useDeviceOS()
  const { t } = useTranslation()
  const [tokenPresent, setTokenPresent] = useState(false)
  const [dialog, setDialog] = useState<'search' | 'logout' | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useHotkeys('ctrl+k, meta+k', e => {
    e.preventDefault()
    if (!dialog) setDialog('search')
  }, [dialog])

  useEffect(() => {
    setTokenPresent(siteConfig.protectedRoutes.some(r => localStorage.getItem(r) !== null))
  }, [router.asPath])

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
          <button type="button" className="mi-search-trigger" aria-haspopup="dialog" onClick={() => setDialog('search')} aria-label={t('Search ...')}>
            <FontAwesomeIcon icon="search" /><span>{t('Search ...')}</span>
            <kbd aria-hidden="true">{os === 'mac' ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <SwitchLang />
          {Boolean(siteConfig.links.length || siteConfig.email || tokenPresent) && (
            <Menu as="div" className="mi-popover">
              <Menu.Button className="mi-icon-button" title={t('Actions')} aria-label={t('Actions')}>
                <FontAwesomeIcon icon={faEllipsis} />
              </Menu.Button>
              <Menu.Items className="mi-menu">
                {siteConfig.links.map(link => (
                  <Menu.Item key={link.link}>
                    {({ active }) => <a data-active={active} href={link.link} target="_blank" rel="noopener noreferrer">
                      <FontAwesomeIcon icon={['fab', link.name.toLowerCase() as IconName]} />{t(link.name)}
                    </a>}
                  </Menu.Item>
                ))}
                {siteConfig.email && <Menu.Item>{({ active }) => <a data-active={active} href={siteConfig.email}>
                  <FontAwesomeIcon icon={['far', 'envelope']} />{t('Email')}
                </a>}</Menu.Item>}
                {tokenPresent && <Menu.Item>{({ active }) => <button data-active={active} type="button" onClick={() => setDialog('logout')}>
                  <FontAwesomeIcon icon="sign-out-alt" />{t('Logout')}
                </button>}</Menu.Item>}
              </Menu.Items>
            </Menu>
          )}
        </div>
      </div>
      {dialog === 'search' && <SearchModal onClose={() => setDialog(null)} />}
      <ShellDialog open={dialog === 'logout'} onClose={() => setDialog(null)} initialFocus={cancelRef}>
        <Dialog.Title className="mi-dialog-title">{t('Clear all tokens?')}</Dialog.Title>
        <Dialog.Description className="mi-description">
          {t('These tokens are used to authenticate yourself into password protected folders, ') +
            t('clearing them means that you will need to re-enter the passwords again.')}
        </Dialog.Description>
        <ul className="mi-token-list">
          {siteConfig.protectedRoutes.map(route => <li key={route}><FontAwesomeIcon icon="key" />{route}</li>)}
        </ul>
        <div className="mi-dialog-actions">
          <button type="button" className="mi-button" ref={cancelRef} onClick={() => setDialog(null)}>{t('Cancel')}</button>
          <button type="button" className="mi-button mi-danger" onClick={clearTokens}>{t('Clear all')}</button>
        </div>
      </ShellDialog>
    </header>
  )
}
