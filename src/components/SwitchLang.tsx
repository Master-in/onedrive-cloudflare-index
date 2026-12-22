import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheck, faLanguage } from '@fortawesome/free-solid-svg-icons'
import { useTranslation } from 'react-i18next'
import Link from 'next/link'
import { useRouter } from 'next/router'

// next-i18next reads NEXT_LOCALE from a plain cookie. Writing it directly keeps react-cookie, a
// four-major-version-stale provider and context wrapper, out of the dependency list for one
// assignment. Module scope rather than the component body: mutating document.cookie from inside a
// component is flagged by react-hooks/immutability, and nothing here depends on props or state.
function rememberLocale(code: string) {
  document.cookie = `NEXT_LOCALE=${encodeURIComponent(code)}; path=/; max-age=31536000; samesite=lax`
}

const names: Record<string, string> = {
  'de-DE': 'Deutsch',
  en: 'English',
  es: 'Español',
  'zh-CN': '简体中文',
  hi: 'हिन्दी',
  id: 'Bahasa Indonesia',
  'tr-TR': 'Türkçe',
  'zh-TW': '繁體中文',
}

export default function SwitchLang() {
  const { locales, locale, pathname, query, asPath } = useRouter()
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
              <Link
                href={{ pathname, query }}
                as={asPath}
                locale={code}
                lang={code}
                data-active={focus}
                aria-current={locale === code ? 'true' : undefined}
                onClick={() => rememberLocale(code)}
              >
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
