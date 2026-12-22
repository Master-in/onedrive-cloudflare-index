import deDE from '../../public/locales/de-DE/common.json'
import en from '../../public/locales/en/common.json'
import es from '../../public/locales/es/common.json'
import hi from '../../public/locales/hi/common.json'
import id from '../../public/locales/id/common.json'
import trTR from '../../public/locales/tr-TR/common.json'
import zhCN from '../../public/locales/zh-CN/common.json'
import zhTW from '../../public/locales/zh-TW/common.json'

export type NamespaceBundle = Record<string, string>
export type LocaleResources = Record<string, Record<string, NamespaceBundle>>

/**
 * Dictionaries inlined at build time. next-i18next normally reads public/locales with
 * i18next-fs-backend during SSR, which cannot work inside a worker, so the server side
 * imports the JSON directly instead. Only getServerSideProps touches this module, so it
 * stays out of the client bundle.
 */
export const localeResources: LocaleResources = {
  'de-DE': { common: deDE as NamespaceBundle },
  en: { common: en as NamespaceBundle },
  es: { common: es as NamespaceBundle },
  hi: { common: hi as NamespaceBundle },
  id: { common: id as NamespaceBundle },
  'tr-TR': { common: trTR as NamespaceBundle },
  'zh-CN': { common: zhCN as NamespaceBundle },
  'zh-TW': { common: zhTW as NamespaceBundle },
}

// Declared here rather than read from next-i18next.config: i18nConfig imports this module,
// and importing it back would create a cycle that ESM resolves by leaving one side partly
// initialised.
export const defaultLocale = 'en'

/** Map a requested locale onto a bundled dictionary, falling back to the default locale. */
export function resolveLocale(locale?: string | null): string {
  return locale && localeResources[locale] ? locale : defaultLocale
}
