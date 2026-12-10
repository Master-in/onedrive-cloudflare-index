/**
 * Guards the i18next backend that replaced `i18next-fs-backend` in the bundle.
 *
 * `next-i18next`'s node client imports that package at module scope; it reads locale files with
 * `node:fs` and carries an `eval` for `.js` locale files. Neither works in a Worker, and the module
 * only contributed an esbuild "Use of eval" warning. `next.config.js` aliases the import onto
 * `src/utils/i18nNoopBackend.ts`, and `src/utils/i18nConfig.ts` hands it to `appWithTranslation` so
 * next-i18next skips its on-disk locale probe. Dictionaries travel in page props instead.
 *
 * Node 24 strips the TypeScript annotations, so the test imports the shipped module directly.
 *
 * Run: node tests/i18n-inlined-backend.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'
import { createInstance } from 'i18next'

import './helpers/typescriptLoader.mjs'

// Imported after the loader so the module arrives through an explicit module format; a static
// .ts import would be linked before any hook exists and make Node guess the package type.
const { default: inlinedBackend } = await import('../src/utils/i18nNoopBackend.ts')
import nextI18nextConfig from '../next-i18next.config.js'

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')

test('the backend answers init and read callbacks without touching the filesystem', () => {
  const calls = []
  inlinedBackend.init({}, {}, {}, (error) => calls.push(error))
  inlinedBackend.read('en', 'common', (error) => calls.push(error))
  assert.equal(inlinedBackend.type, 'backend')
  assert.deepEqual(calls, [null, null])
})

test('an i18next instance using the backend resolves inlined resources', async () => {
  const instance = createInstance()
  instance.use(inlinedBackend)
  await instance.init({
    lng: 'en',
    fallbackLng: false,
    defaultNS: 'common',
    ns: ['common'],
    resources: { en: { common: { Files: 'Files' } } },
    keySeparator: false,
    namespaceSeparator: false,
    initImmediate: false,
  })
  assert.equal(instance.getFixedT('en', 'common')('Files'), 'Files')
})

test('the shipped config and the webpack alias point at the same backend', () => {
  const config = read('src/utils/i18nConfig.ts')
  assert.match(config, /import \{ inlinedBackend \} from '\.\/i18nNoopBackend'/)
  assert.match(config, /use: \[inlinedBackend\]/)
  assert.match(
    read('next.config.js'),
    /'i18next-fs-backend': path\.resolve\(__dirname, 'src\/utils\/i18nNoopBackend\.ts'\)/,
  )
})

test('next-i18next no longer requires i18next-fs-backend at module scope', () => {
  const fsBackendRequire = createRequire(import.meta.url)
  const packageDir = dirname(fsBackendRequire.resolve('next-i18next/package.json'))
  const cjs = readFileSync(join(packageDir, 'dist/commonjs/createClient/node.js'), 'utf8')
  assert.doesNotMatch(cjs, /require\("i18next-fs-backend"\)/)
  assert.match(cjs, /fallback backend a no-op/)
})

test('the config keeps next-i18next locales out of a backend file reader', () => {
  assert.deepEqual(nextI18nextConfig.i18n.defaultLocale, 'en')
  assert.equal(nextI18nextConfig.i18n.locales.length, 8)
  assert.ok(nextI18nextConfig.i18n.locales.includes('zh-CN'))
})
