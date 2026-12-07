import { localeResources, resolveLocale, type NamespaceBundle } from './i18nResources'

export interface NextI18NextProps {
  _nextI18Next: {
    initialI18nStore: Record<string, Record<string, NamespaceBundle>>
    initialLocale: string
    ns: string[]
  }
}

/**
 * Drop-in replacement for next-i18next's serverSideTranslations that never touches the
 * filesystem, so it also runs inside workerd. Returns the same pageProps shape that
 * appWithTranslation consumes.
 */
export async function serverSideTranslations(
  initialLocale?: string | null,
  namespacesRequired: string[] = ['common']
): Promise<NextI18NextProps> {
  const locale = resolveLocale(initialLocale)
  const bundles: Record<string, NamespaceBundle> = {}

  for (const namespace of namespacesRequired) {
    const bundle = localeResources[locale]?.[namespace]
    if (bundle) bundles[namespace] = bundle
  }

  return {
    _nextI18Next: {
      initialI18nStore: { [locale]: bundles },
      initialLocale: locale,
      ns: namespacesRequired,
    },
  }
}
