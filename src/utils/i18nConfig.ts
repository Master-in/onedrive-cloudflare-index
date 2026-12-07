import type { UserConfig } from 'next-i18next'

import nextI18nextConfig from '../../next-i18next.config'

/**
 * next-i18next validates its configuration by probing public/locales on disk. A worker
 * runtime has no working filesystem (node:fs exists, but every lookup fails), so that
 * validation throws. Declaring a custom backend makes next-i18next skip the probe; the
 * backend is never asked for a file because every page ships its dictionaries in page
 * props (`_nextI18Next.initialI18nStore`).
 *
 * i18next calls `init(services, backendOptions, options, callback)` and `read(lng, ns, callback)`;
 * both signatures are accepted loosely here, because the only thing that matters is invoking
 * the callback so i18next does not wait on a backend that has nothing to load.
 */
const noop = (...args: unknown[]) => {
  const callback = args.findLast(arg => typeof arg === 'function')
  if (typeof callback === 'function') (callback as (error: Error | null) => void)(null)
}

const inlinedBackend = { type: 'backend', init: noop, read: noop }

/**
 * Explicit config for appWithTranslation. Deliberately carries no `resources`: the client
 * reuses the dictionaries serialized into page props, so the locale JSON files never enter
 * the browser bundle.
 */
export const i18nClientConfig = {
  ...nextI18nextConfig,
  use: [inlinedBackend],
} as unknown as UserConfig
