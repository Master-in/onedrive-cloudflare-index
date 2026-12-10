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
import { registerHooks } from 'node:module'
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
const { i18nClientConfig } = await import('../src/utils/i18nConfig.ts')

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

/** Init the client i18next the way next-i18next does with the page props it was given. */
const clientFor = async props => {
  const instance = i18next.createInstance()
  // The backend declared by the client config is the inlined no-op one, never a filesystem one.
  assert.equal(i18nClientConfig.use.length, 1)
  assert.equal(i18nClientConfig.use[0].type, 'backend')
  instance.use(i18nClientConfig.use[0])

  await instance.init({
    ...i18nClientConfig.i18n,
    lng: props._nextI18Next.initialLocale,
    ns: props._nextI18Next.ns,
    defaultNS: 'common',
    resources: props._nextI18Next.initialI18nStore,
    keySeparator: i18nClientConfig.keySeparator,
    namespaceSeparator: i18nClientConfig.namespaceSeparator,
    pluralSeparator: i18nClientConfig.pluralSeparator,
    contextSeparator: i18nClientConfig.contextSeparator,
    interpolation: { escapeValue: false },
  })

  return instance
}

test('the eight shipped locales are the ones the app configures', () => {
  assert.deepEqual([...LOCALES].sort(), [...i18nClientConfig.i18n.locales].sort())
  assert.equal(LOCALES.length, 8)
  assert.equal(defaultLocale, i18nClientConfig.i18n.defaultLocale)
})

for (const locale of LOCALES) {
  test(locale + ': the page props carry the shipped dictionary and every value reaches t()', async () => {
    const bundle = sourceBundle(locale)
    const props = await serverSideTranslations(locale, ['common'])

    assert.equal(props._nextI18Next.initialLocale, locale)
    assert.deepEqual(props._nextI18Next.ns, ['common'])
    const shipped = props._nextI18Next.initialI18nStore[locale]['common']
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
    assert.equal(props._nextI18Next.initialLocale, defaultLocale)
    assert.deepEqual(props._nextI18Next.initialI18nStore[defaultLocale]['common'], sourceBundle(defaultLocale))
  }
})
