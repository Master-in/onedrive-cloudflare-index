import type { UserConfig } from 'next-i18next'

import nextI18nextConfig from '../../next-i18next.config'
import { inlinedBackend } from './i18nNoopBackend'

/**
 * Explicit config for appWithTranslation.
 *
 * next-i18next validates its configuration by probing public/locales on disk, which throws in a
 * worker runtime that cannot read files. Declaring a custom backend makes next-i18next skip that
 * probe; the backend is never asked for a file because every page ships its dictionaries in page
 * props (`_nextI18Next.initialI18nStore`).
 *
 * Deliberately carries no `resources`: the client reuses the dictionaries serialized into page
 * props, so the locale JSON files never enter the browser bundle.
 */
export const i18nClientConfig = {
  ...nextI18nextConfig,
  use: [inlinedBackend],
} as unknown as UserConfig
