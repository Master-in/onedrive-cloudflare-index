/**
 * Internationalisation chain, end to end: locale request -> serverSideTranslations ->
 * what a page ships in props -> i18next client init -> react-i18next t() -> rendered markup.
 *
 * The dictionaries are inlined at build time (src/utils/i18nResources.ts), not read from disk,
 * because the app also runs in a worker. That path is what has to be proved: a test that only
 * counts `locales.length` or reads public/locales/*.json itself never touches the code the app
 * actually runs, and a test that feeds a hand-written `en` dictionary cannot tell a real
 * translation from a fallback.
 *
 * For each of the eight shipped locales this checks:
 *   - the server helper resolves the locale and ships the same dictionary keys as the source;
 *   - every single value reaches t() unchanged (placeholders interpolated, nothing replaced by
 *     the key or by English), and non-English dictionaries are actually translated;
 *   - react-i18next renders those values through a provider seeded with the page props;
 * and separately that unknown or missing locales fall back to the default locale.
 *
 * Run: node tests/i18n-locale-chain.test.mjs
 */
import { readFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const swc = await import('next/dist/build/swc/index.js')

const read = specifier => {
  try {
    return readFileSync(specifier)
  } catch {
    return null
  }
}

registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('.')) {
      const base = fileURLToPath(new URL(id, ctx.parentURL))
      for (const candidate of [base, base + '.ts', base + '.tsx', base + '.js', base + '.json']) {
        if (!read(candidate)) continue
        const url = new URL('file://' + candidate.replace(/\\/g, '/')).href
        // Node requires an explicit assertion for JSON ESM imports; stating it here is what the
        // bundler does implicitly for the app.
        if (candidate.endsWith('.json')) return { url, importAttributes: { type: 'json' }, shortCircuit: true }
        return { url, shortCircuit: true }
      }
    }
    return next(id, ctx)
  },
  load(url, ctx, next) {
    if (url.startsWith('file:') && /\.(tsx|ts)$/.test(url)) {
      const path = fileURLToPath(url)
      const { code } = swc.transformSync(readFileSync(path, 'utf8'), {
        filename: path,
        jsc: {
          parser: { syntax: 'typescript', tsx: path.endsWith('.tsx') },
          transform: { react: { runtime: 'automatic' } },
          target: 'es2022',
        },
        module: { type: 'es6' },
      })
      return { format: 'module', source: code, shortCircuit: true }
    }
    return next(url, ctx)
  },
})

const React = (await import('react')).default
const { renderToStaticMarkup } = await import('react-dom/server')
const i18next = await import('i18next')
const { I18nextProvider, useTranslation } = await import('react-i18next')

const { serverSideTranslations } = await import('../src/utils/i18nServer.ts')
const { localeResources, resolveLocale, defaultLocale } = await import('../src/utils/i18nResources.ts')
const { getI18n, activateLocale, bundlesFor, locales } = await import('../src/utils/i18nConfig.ts')

const require = createRequire(import.meta.url)

const LOCALES = Object.keys(localeResources)
const sourceBundle = locale =>
  JSON.parse(readFileSync(new URL('../public/locales/' + locale + '/common.json', import.meta.url), 'utf8'))

/** Interpolate the shipped placeholders the way the UI calls them. */
const expectedValue = (value, values) => {
  let out = value
  for (const [name, replacement] of Object.entries(values)) out = out.split('{{' + name + '}}').join(replacement)
  return out
}

const VALUES = { url: 'URL-VALUE', path: 'PATH-VALUE' }

/**
 * Arm an i18next instance from page props, exactly the way _app does it.
 *
 * A fresh instance per call rather than the app's singleton keeps these cases independent; the
 * point is to prove the props are sufficient to translate, which is what the real provider
 * relies on.
 */
const clientFor = async props => {
  const instance = i18next.createInstance()
  await instance.init({
    lng: props.i18n.locale,
    fallbackLng: defaultLocale,
    defaultNS: 'common',
    ns: ['common'],
    resources: { [props.i18n.locale]: props.i18n.bundles },
    keySeparator: false,
    nsSeparator: false,
    pluralSeparator: '——',
    contextSeparator: '——',
    returnNull: false,
    interpolation: { escapeValue: false },
    initAsync: false,
  })
  return instance
}

test('the eight shipped locales are the ones the app configures', () => {
  assert.deepEqual([...LOCALES].sort(), [...locales].sort())
  assert.equal(LOCALES.length, 8)
})

for (const locale of LOCALES) {
  test(locale + ': the page props carry the shipped dictionary and every value reaches t()', async () => {
    const bundle = sourceBundle(locale)
    const props = await serverSideTranslations(locale, ['common'])

    assert.equal(props.i18n.locale, locale)
    const shipped = props.i18n.bundles['common']
    assert.deepEqual(Object.keys(shipped).sort(), Object.keys(bundle).sort(), 'every shipped key is in page props')
    assert.deepEqual(shipped, bundle, 'page props carry the dictionary verbatim')

    const instance = await clientFor(props)
    assert.equal(instance.language, locale, 'the client starts in the requested locale')

    const wrong = []
    for (const [key, value] of Object.entries(bundle)) {
      const actual = instance.t(key, VALUES)
      const expected = expectedValue(value, VALUES)
      if (actual !== expected) wrong.push({ key, expected, actual })
    }
    assert.deepEqual(wrong, [], locale + ': every key must resolve to its own translation')

    // A dictionary that silently answered with English would pass a key check but not this.
    if (locale !== defaultLocale) {
      for (const key of ['Files', 'Folders', 'Download']) {
        if (!(key in bundle)) continue
        assert.notEqual(bundle[key], sourceBundle(defaultLocale)[key], locale + ': ' + key + ' is translated')
      }
    }
  })
}


/**
 * The shared-instance regression that replaced next-i18next's clone handling.
 *
 * This app keeps ONE i18next instance per process (getI18n) and switches its language per
 * request, instead of next-i18next's clone-per-request scheme whose resource loss needed a
 * patch. The risk that remains is the mirror image: if arming a second locale overwrote the
 * first, a later request for the first locale would render the wrong language. Each locale in
 * each order is therefore re-checked after the switch, and its bundle must still be present in
 * the shared store.
 */
test('switching between locales keeps every bundle in the shared instance', () => {
  const orders = [
    ['de-DE', 'zh-CN'],
    ['es', 'tr-TR'],
    ['zh-CN', 'de-DE', 'zh-CN'],
  ]
  const i18n = getI18n()
  for (const order of orders) {
    for (const locale of order) {
      const bundle = sourceBundle(locale)
      const resolved = activateLocale(locale)
      const label = locale + ' after ' + order.join(' -> ')
      assert.equal(resolved, locale)
      assert.equal(i18n.language, locale)
      assert.equal(i18n.t('Files'), bundle.Files, label)
      assert.equal(i18n.t('Skip to content'), bundle['Skip to content'], label)
      assert.ok(i18n.hasResourceBundle(locale, 'common'), label + ': bundle must stay in the shared store')
      assert.deepEqual(Object.keys(bundlesFor(locale)), ['common'], label + ': one namespace')
    }
  }
  // Leave the shared instance in the default locale for any later suite.
  activateLocale(defaultLocale)
})

for (const locale of LOCALES) {
  test(locale + ': react-i18next renders the translated values from page props', async () => {
    const bundle = sourceBundle(locale)
    const props = await serverSideTranslations(locale, ['common'])
    const instance = await clientFor(props)

    const Probe = () => {
      const { t } = useTranslation('common')
      return React.createElement('p', { 'data-probe': locale }, t('Files') + '|' + t('Folders'))
    }

    const markup = renderToStaticMarkup(
      React.createElement(I18nextProvider, { i18n: instance }, React.createElement(Probe))
    )
    assert.equal(markup, '<p data-probe="' + locale + '">' + bundle.Files + '|' + bundle.Folders + '</p>')
  })
}

test('an unknown or missing locale falls back to the default locale', async () => {
  assert.equal(resolveLocale('zh-CN'), 'zh-CN')
  assert.equal(resolveLocale('zh'), defaultLocale, 'a language subtag is not a bundled locale')
  assert.equal(resolveLocale('fr-FR'), defaultLocale)
  assert.equal(resolveLocale(null), defaultLocale)
  assert.equal(resolveLocale(undefined), defaultLocale)
  assert.equal(resolveLocale(''), defaultLocale)

  for (const requested of [null, 'fr-FR']) {
    const props = await serverSideTranslations(requested, ['common'])
    assert.equal(props.i18n.locale, defaultLocale)
    assert.deepEqual(props.i18n.bundles['common'], sourceBundle(defaultLocale))
  }
})
