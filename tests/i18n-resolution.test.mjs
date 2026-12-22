/**
 * i18n behaviour that must survive the i18next 22 -> 27 upgrade.
 *
 * This project configures two non-default separators in next-i18next.config.js:
 *
 *   pluralSeparator: '——'
 *   contextSeparator: '——'
 *
 * and stores its 159-170 keys per locale accordingly - `{{count}} item(s)——one`,
 * `of {{count}} file(s) -——loaded——other`. i18next 23 rewrote the plural resolver and 24+
 * reworked how context and plural suffixes combine, so the exact resolution of those keys is
 * what the upgrade can silently break: the page would print `{{count}} item(s)——other`
 * verbatim instead of "3 items", and every locale would look untranslated at once.
 *
 * The test drives a real i18next instance with the project's own config and dictionaries, so it
 * fails on a resolution change rather than on a string comparison of the JSON files.
 *
 * Run: node tests/i18n-resolution.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const readJson = rel => JSON.parse(readFileSync(fileURLToPath(new URL(rel, root)), 'utf8'))
// import() takes a URL string; fileURLToPath would hand it a Windows path and fail.
const config = (await import(new URL('next-i18next.config.js', root).href)).default
const i18next = (await import('i18next')).default

const LOCALES = ['de-DE', 'en', 'es', 'hi', 'id', 'tr-TR', 'zh-CN', 'zh-TW']

/** Build an instance with the project's separators and one locale's dictionary. */
async function instance(locale) {
  const store = readJson(`public/locales/${locale}/common.json`)
  const create = i18next.createInstance ?? i18next.default?.createInstance ?? i18next
  const i18n = create()
  await i18n.init({
    lng: locale,
    fallbackLng: 'en',
    defaultNS: 'common',
    ns: ['common'],
    resources: { [locale]: { common: store } },
    keySeparator: config.keySeparator,
    nsSeparator: config.namespaceSeparator,
    pluralSeparator: config.pluralSeparator,
    contextSeparator: config.contextSeparator,
    interpolation: { escapeValue: false },
    initImmediate: false,
  })
  return i18n
}

test('a plural key resolves to the matching form in every locale', { timeout: 60000 }, async () => {
  for (const locale of LOCALES) {
    const i18n = await instance(locale)
    const many = i18n.t('{{count}} item(s)', { count: 3 })
    const one = i18n.t('{{count}} item(s)', { count: 1 })
    assert.doesNotMatch(many, /——|\{\{count\}\}/, `${locale} plural(many) leaked the key: ${many}`)
    assert.doesNotMatch(one, /——|\{\{count\}\}/, `${locale} plural(one) leaked the key: ${one}`)
    assert.match(many, /3/, `${locale} plural(many) lost the count: ${many}`)
    assert.match(one, /1/, `${locale} plural(one) lost the count: ${one}`)
    // Chinese has no plural distinction and stores only the "other" form; English must differ.
    if (locale === 'en') assert.notEqual(one, many, 'English distinguishes one from many')
    i18n.removeResourceBundle?.(locale, 'common')
  }
})

test('a plural key with a context resolves the context AND the plural', { timeout: 60000 }, async () => {
  for (const locale of LOCALES) {
    const i18n = await instance(locale)
    for (const context of ['loading', 'loaded']) {
      const value = i18n.t('of {{count}} file(s) -', { count: 3, context })
      assert.doesNotMatch(value, /——|\{\{count\}\}/, `${locale}/${context} leaked the key: ${value}`)
    }
    i18n.removeResourceBundle?.(locale, 'common')
  }
})

test('the page-count plural resolves without leaking its key', { timeout: 60000 }, async () => {
  for (const locale of LOCALES) {
    const i18n = await instance(locale)
    const value = i18n.t('- showing {{count}} page(s) ', { count: 4 })
    assert.doesNotMatch(value, /——|\{\{count\}\}/, `${locale} leaked the key: ${value}`)
    assert.match(value, /4/)
    i18n.removeResourceBundle?.(locale, 'common')
  }
})

test('every locale carries the same key set as English, allowing for plural forms', { timeout: 30000 }, () => {
  // A locale that lost a key during the upgrade would fall back to English silently in some
  // builds and show the raw key in others; comparing the key sets catches that statically.
  const en = Object.keys(readJson('public/locales/en/common.json'))
  const strip = key => key.replace(/——(one|other|zero|two|few|many|loading|loaded)$/g, '')
  const enBase = new Set(en.map(strip))
  for (const locale of LOCALES) {
    const keys = new Set(Object.keys(readJson(`public/locales/${locale}/common.json`)).map(strip))
    const missing = [...enBase].filter(k => !keys.has(k))
    assert.deepEqual(missing, [], `${locale} is missing ${missing.length} key(s): ${missing.slice(0, 5).join(', ')}`)
  }
})
