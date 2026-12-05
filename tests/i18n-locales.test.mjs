import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createInstance } from 'i18next'

import nextI18nextConfig from '../next-i18next.config.js'

// The app sets keySeparator/namespaceSeparator to false and the plural separator to '——'.
// This harness reuses the shippable resources, so a missing key surfaces exactly as in the app.
const locales = nextI18nextConfig.i18n.locales
const load = locale => JSON.parse(readFileSync(new URL('../public/locales/' + locale + '/common.json', import.meta.url), 'utf8'))
const resources = Object.fromEntries(locales.map(locale => [locale, { common: load(locale) }]))

async function translate(locale) {
  const instance = createInstance()
  await instance.init({
    lng: locale,
    fallbackLng: false,
    defaultNS: 'common',
    ns: ['common'],
    resources,
    keySeparator: false,
    namespaceSeparator: false,
    pluralSeparator: '——',
    contextSeparator: '——',
    interpolation: { escapeValue: false },
  })
  return instance.getFixedT(locale, 'common')
}

const SHELL_KEYS = ['Files', 'Folders', 'All files', 'Skip to content', 'Location', 'View']
const WIZARD_KEYS = [
  'Step 2/3: Authorise with Microsoft',
  'Step 3/3: Setup complete',
  'Finish setup',
  'Authorising',
  'Return home',
  'Setup was not completed.',
]
// Emitted by src/utils/oauthSetup.ts; step 2 renders them through t(message).
const ERROR_KEYS = [
  'Paste the complete address your browser was redirected to.',
  'That address is not this site. Copy the address from the redirect, including the query string.',
  'That address has no authorisation code. Finish signing in with Microsoft first.',
  'That address has no state value. Start again from step 2 so the flow cookie is fresh.',
  'That authorisation was rejected or has expired. Start again from step 2.',
  'This account is not the configured owner. Sign in with the owner account.',
  'Setup is not configured on the server yet. Set NEXT_PUBLIC_MS_CLIENT_ID, MS_CLIENT_SECRET and NEXT_PUBLIC_USER_PRINCIPLE_NAME, then redeploy.',
  'Microsoft sign-in failed. Try again.',
  'This browser cannot reach the server.',
  'Could not reach the server. Check the deployment and try again.',
]
const ALL_KEYS = [...SHELL_KEYS, ...WIZARD_KEYS, ...ERROR_KEYS]

test('every locale ships the shell and wizard strings', async () => {
  for (const locale of locales) {
    const t = await translate(locale)
    for (const key of ALL_KEYS) {
      assert.ok(key in resources[locale].common, locale + ' is missing key: ' + key)
      const value = t(key)
      // English uses the key itself as its value; every other locale must translate it.
      if (locale !== 'en') assert.notEqual(value, key, locale + ' falls back to the key for: ' + key)
      assert.ok(value && value.trim().length > 0, locale + ' has an empty value for: ' + key)
    }
  }
})

test('Chinese locales read as Chinese, not echoed English', async () => {
  const expectations = {
    'zh-CN': { Files: '文件', Folders: '文件夹', 'Finish setup': '完成设置', 'Return home': '返回首页' },
    'zh-TW': { Files: '檔案', Folders: '資料夾', 'Finish setup': '完成設定', 'Return home': '返回首頁' },
  }
  for (const [locale, pairs] of Object.entries(expectations)) {
    const t = await translate(locale)
    for (const [key, expected] of Object.entries(pairs)) {
      assert.equal(t(key), expected, locale + ' should translate: ' + key)
      assert.notEqual(t(key), resources.en.common[key], locale + ' echoed the English source for: ' + key)
    }
  }
})

test('the plural keys resolve for one and other counts', async () => {
  for (const locale of locales) {
    const t = await translate(locale)
    const one = t('{{count}} item(s)', { count: 1 })
    const many = t('{{count}} item(s)', { count: 5 })
    assert.notEqual(one, '{{count}} item(s)', locale + ' does not resolve the item(s) key')
    assert.ok(one.includes('1'), locale + ' keeps the count in the singular: ' + one)
    assert.ok(many.includes('5'), locale + ' keeps the count in the plural: ' + many)
    assert.ok(!many.includes('{{count}}'), locale + ' left the interpolation unexpanded')
    if (!['zh-CN', 'zh-TW', 'id'].includes(locale)) {
      assert.notEqual(one, many, locale + ' should distinguish 1 from 5')
    }
  }
})

test('non-English locales never fall back to the English string', async () => {
  for (const locale of locales) {
    if (locale === 'en') continue
    const t = await translate(locale)
    for (const key of ALL_KEYS) {
      assert.notEqual(t(key), resources.en.common[key], locale + ' echoed the English source for: ' + key)
    }
  }
})

test('interpolation keeps its placeholders in every locale', async () => {
  for (const locale of locales) {
    const t = await translate(locale)
    const step2 = t('OAuth Step 2 - {{title}}', { title: 'Unit' })
    assert.ok(step2.includes('Unit'), locale + ' kept the title placeholder')
    assert.ok(!step2.includes('{{'), locale + ' left a raw placeholder in the title')
    const page = t('- showing {{count}} page(s) ', { count: 2 })
    assert.ok(page.includes('2'), locale + ' kept the page count')
  }
})

test('every key used by the application exists in every locale', () => {
  const base = Object.keys(resources.en.common)
  for (const locale of locales) {
    const missing = base.filter(key => !(key in resources[locale].common))
    // Languages without a one/few/many category legitimately omit those plural forms.
    const unexpected = missing.filter(key => !/——(one|few|many)$/.test(key))
    assert.deepEqual(unexpected, [], locale + ' is missing: ' + unexpected.join(', '))
  }
})
