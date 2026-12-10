import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheck, faLanguage } from '@fortawesome/free-solid-svg-icons'
import { useTranslation } from 'next-i18next'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useCookies } from 'react-cookie'

const names: Record<string, string> = {
  'de-DE': 'Deutsch', en: 'English', es: 'Español', 'zh-CN': '简体中文',
  hi: 'हिन्दी', id: 'Bahasa Indonesia', 'tr-TR': 'Türkçe', 'zh-TW': '繁體中文',
}

export default function SwitchLang() {
  const { locales, locale, pathname, query, asPath } = useRouter()
  const [, setCookie] = useCookies(['NEXT_LOCALE'])
  const { t } = useTranslation()

  return (
    <Menu as="div" className="mi-popover">
      <MenuButton className="mi-icon-button" aria-label={t('Language')} title={t('Language')}>
        <FontAwesomeIcon icon={faLanguage} />
      </MenuButton>
      <MenuItems className="mi-menu">
        {locales?.map(code => (
          <MenuItem key={code}>
            {({ focus }) => (
              <Link href={{ pathname, query }} as={asPath} locale={code} lang={code} data-active={focus}
                aria-current={locale === code ? 'true' : undefined}
                onClick={() => setCookie('NEXT_LOCALE', code, { path: '/' })}>
                <span>{names[code] || code}</span>
                {locale === code && <FontAwesomeIcon className="ml-auto" icon={faCheck} />}
              </Link>
            )}
          </MenuItem>
        ))}
      </MenuItems>
    </Menu>
  )
}
