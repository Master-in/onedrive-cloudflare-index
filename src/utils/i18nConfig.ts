import i18next, { type i18n as I18nInstance, type InitOptions } from 'i18next'
import { initReactI18next } from 'react-i18next'

// Explicit .js: this module is also loaded by node's own ESM resolver in tests, which does
// not infer an extension the way the Next bundler does.
import i18nConfig from '../../next-i18next.config.js'
import { defaultLocale as fallbackLocale, localeResources, resolveLocale, type NamespaceBundle } from './i18nResources'

export { resolveLocale }

/**
 * The i18next instance this app uses, created here instead of by next-i18next.
 *
 * next-i18next 16 became an App Router package: it only exports `defineConfig` and path
 * helpers, and its client entry (`next-i18next/client`) is built around React Server
 * Components. This project is a Pages Router app with `i18n` routing in next.config.js, so
 * none of that fits. What the app actually needed from it was always small - one i18next
 * instance carrying the dictionaries `getServerSideProps` already inlined into pageProps -
 * so that part is written out here against i18next and react-i18next directly.
 *
 * Dictionaries still come from `i18nResources`, which imports the JSON at build time.
 * Nothing reads public/locales at runtime: a Worker has no filesystem.
 */

export const locales: string[] = i18nConfig.i18n.locales
export const defaultLocale: string = fallbackLocale

/**
 * The separators live in one place because the locale files are keyed with them. Typed as
 * InitOptions rather than `as const`: with const assertions `keySeparator: false` widens to
 * `boolean`, which i18next's own option type rejects.
 */
const sharedOptions: InitOptions = {
  // Declared as `false` in the CommonJS config, which TypeScript widens to `boolean`; the
  // assertion restores the literal type i18next's options require.
  keySeparator: i18nConfig.keySeparator as false | string | undefined,
  nsSeparator: i18nConfig.namespaceSeparator as false | string | undefined,
  pluralSeparator: i18nConfig.pluralSeparator,
  contextSeparator: i18nConfig.contextSeparator,
  defaultNS: 'common',
  ns: ['common'],
  fallbackLng: fallbackLocale,
  returnNull: false,
  interpolation: { escapeValue: false },
}

let instance: I18nInstance | null = null

/**
 * The singleton instance, created on first use and reused afterwards. i18next keeps plural
 * rules and formatter caches on the instance, and react-i18next reads the active language
 * from it, so a per-render instance would both leak and flicker between locales.
 */
export function getI18n(): I18nInstance {
  if (!instance) {
    const created = i18next.createInstance()
    // Synchronous init: the resources are already in memory and a promise would leave the
    // first render without a `t` on the server.
    // initAsync: false keeps init synchronous. i18next 23 renamed initImmediate to initAsync;
    // with it true, the first server render would run before the language was set.
    created.use(initReactI18next).init({ ...sharedOptions, lng: fallbackLocale, initAsync: false })
    instance = created
  }
  return instance
}

/** The dictionaries for one locale, in the shape i18next arms with `addResourceBundle`. */
export function bundlesFor(locale?: string | null): Record<string, NamespaceBundle> {
  const resolved = resolveLocale(locale)
  return { ...(localeResources[resolved] ?? {}) }
}

/**
 * Point the instance at one locale and load that locale's dictionaries.
 *
 * Called from `_app` on the client and from `getServerSideProps` on the server. Idempotent:
 * the same locale twice does no work, which matters because React may render the tree more
 * than once per navigation.
 */
export function activateLocale(locale: string | undefined | null): string {
  const resolved = resolveLocale(locale)
  const i18n = getI18n()

  for (const [namespace, bundle] of Object.entries(bundlesFor(resolved))) {
    if (!i18n.hasResourceBundle(resolved, namespace)) i18n.addResourceBundle(resolved, namespace, bundle, true, true)
  }

  if (i18n.language !== resolved) void i18n.changeLanguage(resolved)

  return resolved
}
