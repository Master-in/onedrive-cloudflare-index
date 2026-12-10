/**
 * The only i18next backend this app ever needs inside a Worker.
 *
 * Locale JSON is inlined at build time (see `i18nResources.ts`), so every page already ships
 * its dictionaries in props and a backend never has a file to read. next-i18next still imports
 * `i18next-fs-backend` at module scope from its node client, and that module reads locale files
 * with `node:fs` and carries an `eval` for `.js` locale files. Bundling it only produces an
 * esbuild "Use of eval" warning and dead weight on a runtime that cannot touch the filesystem.
 *
 * `next.config.js` aliases the package import onto this module. i18next calls
 * `init(services, backendOptions, options, callback)` and `read(lng, ns, callback)`; both
 * signatures are accepted loosely here, because the only thing that matters is invoking the
 * callback so i18next does not wait on a backend that has nothing to load.
 */
const noop = (...args: unknown[]) => {
  const callback = args.findLast(arg => typeof arg === 'function')
  if (typeof callback === 'function') (callback as (error: Error | null) => void)(null)
}

const inlinedBackend = { type: 'backend', init: noop, read: noop }

export { inlinedBackend }
export default inlinedBackend
