import { bundlesFor, resolveLocale } from './i18nConfig'
import type { NamespaceBundle } from './i18nResources'

/**
 * The pageProps i18n handoff.
 *
 * Every page that renders translated text returns this from `getServerSideProps`. The shape
 * is deliberately plain - the locale plus its dictionaries - so `_app` can arm the i18next
 * instance without a library in between, and the dictionaries travel in the page's own props
 * instead of being fetched again by the browser.
 */
export interface I18nPageProps {
  i18n: {
    locale: string
    bundles: Record<string, NamespaceBundle>
  }
}

/**
 * Resolve the locale for a request and package its dictionaries.
 *
 * Replaces next-i18next's `serverSideTranslations`, which read public/locales from disk - a
 * Worker cannot do that. This reads the bundles inlined at build time, so it runs in workerd
 * and needs no backend.
 */
export async function serverSideTranslations(
  initialLocale?: string | null,
  _namespacesRequired: string[] = ['common']
): Promise<I18nPageProps> {
  const locale = resolveLocale(initialLocale)
  return { i18n: { locale, bundles: bundlesFor(locale) } }
}
