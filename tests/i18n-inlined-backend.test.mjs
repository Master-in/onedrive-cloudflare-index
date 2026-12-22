/**
 * The i18next runtime this app builds for itself.
 *
 * next-i18next used to supply one, and its node client imported `i18next-fs-backend` at module
 * scope: that package reads public/locales with `node:fs` and carries an `eval` for `.js`
 * locale files, neither of which works in a Worker. The old test guarded the no-op backend and
 * the webpack alias that redirected it.
 *
 * Dropping next-i18next removed both, so this suite now checks the replacement instead: the
 * instance is created from build-time dictionaries only, nothing reaches for a filesystem
 * backend, no locale files are read at runtime, and the pageProps handoff still carries the
 * requested locale's bundle.
 *
 * Run: node tests/i18n-inlined-backend.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import './helpers/typescriptLoader.mjs'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The app's own modules are written for a bundler, which infers an extension; node's ESM
// resolver does not. Resolve the extensionless relative imports the same way the bundler would,
// so the module under test can be imported directly without editing production sources.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && context.parentURL) {
      const base = fileURLToPath(new URL(specifier, context.parentURL))
      for (const ext of ['.ts', '.tsx', '.js', '.mjs', '.json']) {
        if (existsSync(base + ext)) return nextResolve(specifier + ext, context)
        if (existsSync(base + '/index' + ext)) return nextResolve(specifier + '/index' + ext, context)
      }
    }
    return nextResolve(specifier, context)
  },
})

// i18nResources imports the locale JSON directly, the way the bundler allows. node requires an
// import attribute for JSON, which the source does not carry, so serve it as a module here.
registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith('file:') && url.endsWith('.json')) {
      const data = readFileSync(fileURLToPath(url), 'utf8')
      return { format: 'module', source: 'export default ' + data, shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const { getI18n, activateLocale, bundlesFor, locales, defaultLocale } = await import('../src/utils/i18nConfig.ts')
const { serverSideTranslations } = await import('../src/utils/i18nServer.ts')

test('the instance is built from inlined dictionaries and resolves a real string', () => {
  const i18n = getI18n()
  activateLocale('en')
  assert.equal(i18n.language, 'en')
  // A key every locale carries; the value proves a bundle was loaded, not just a namespace name.
  assert.equal(i18n.t('Files'), 'Files')
})

test('switching locale changes the language and serves that locale its own strings', () => {
  activateLocale('zh-CN')
  const i18n = getI18n()
  assert.equal(i18n.language, 'zh-CN')
  assert.equal(i18n.t('Files'), '文件')
  // Restore so a later test is not order-dependent.
  activateLocale('en')
})

test('an unknown locale falls back to the default instead of throwing', () => {
  const resolved = activateLocale('xx-YY')
  assert.equal(resolved, defaultLocale)
  assert.equal(getI18n().language, defaultLocale)
})

test('the pageProps handoff carries the requested locale and its bundle', async () => {
  const props = await serverSideTranslations('zh-TW', ['common'])
  assert.equal(props.i18n.locale, 'zh-TW')
  assert.ok(props.i18n.bundles.common, 'the bundle for that namespace travels in props')
  assert.equal(props.i18n.bundles.common.Files, '檔案')
})

test('an unsupported locale in the handoff resolves to the default', async () => {
  const props = await serverSideTranslations('nope', ['common'])
  assert.equal(props.i18n.locale, defaultLocale)
})

test('every configured locale has a bundle, so the handoff can never be empty', () => {
  assert.equal(locales.length, 8)
  for (const locale of locales) {
    const bundles = bundlesFor(locale)
    assert.ok(bundles.common && Object.keys(bundles.common).length > 100, locale + ' has a usable bundle')
  }
})

test('nothing in the runtime reaches for a filesystem backend', () => {
  // The whole reason the alias existed. Both would fail in a Worker: node:fs cannot be opened
  // and an eval inside the bundle trips esbuild.
  const config = read('src/utils/i18nConfig.ts')
  const server = read('src/utils/i18nServer.ts')
  for (const source of [config, server]) {
    assert.doesNotMatch(source, /i18next-fs-backend/, 'no filesystem backend')
    assert.doesNotMatch(source, /from 'node:fs'|require\('node:fs'\)/, 'no direct file reads')
  }
  // And the alias that made the old import harmless is gone, not just unused. Comments still
  // name both packages to explain their absence, so only the executable lines are checked.
  const configLines = read('next.config.js')
    .split('\n')
    .filter(line => !line.trim().startsWith('//'))
    .join('\n')
  assert.doesNotMatch(configLines, /i18next-fs-backend/)
  assert.doesNotMatch(configLines, /i18nNoopBackend/)
})

test('next-i18next is no longer imported by any source file', () => {
  const files = ['src/utils/i18nConfig.ts', 'src/utils/i18nServer.ts', 'src/pages/_app.tsx']
  for (const file of files) {
    assert.doesNotMatch(read(file), /from 'next-i18next'/, file + ' must not import next-i18next')
  }
})
