/**
 * Real-artifact SSR guard.
 *
 * The source-level test proves the import graph is clean, but a stale or
 * wrongly-wired webpack output can still ship a static plyr require into
 * .next/server/pages/index.js and break "Collecting page data".
 * This test exercises the actual build output, so run it AFTER next build.
 *
 * Run: node tests/build-artifact-ssr.test.mjs
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'

const serverPage = (rel) => new URL('../.next/server/pages/' + rel, import.meta.url)
const hasBuild = existsSync(serverPage('index.js'))
const skip = hasBuild ? false : 'run next build first'

test('a production build exists to inspect', { skip }, () => {
  assert.ok(hasBuild)
})

test('the built index page module loads under Node', { skip }, () => {
  // This is the exact check that reproduces "Failed to collect page data for /".
  const req = createRequire(serverPage('index.js'))
  assert.doesNotThrow(() => {
    req(fileURLToPath(serverPage('index.js')))
  }, 'requiring .next/server/pages/index.js must not evaluate browser-only code')
})

test('the index server page only references plyr through a lazy import thunk', { skip }, () => {
  // Webpack may inline the async loader map (a.exports = import("plyr-react")) into the page
  // module. That is not evaluated during page-data collection; only a synchronous require is.
  const text = readFileSync(serverPage('index.js'), 'utf8')
  assert.doesNotMatch(text, /require\("plyr(?:-react)?"\)/, 'plyr must never be required synchronously')
  const withoutDynamicImports = text.replace(/import\("(?:[^"\\]|\\.)*"\)/g, 'import()')
  assert.doesNotMatch(
    withoutDynamicImports,
    /plyr/,
    'every plyr reference must sit inside a dynamic import()'
  )
})

test('no built server page statically requires plyr', { skip }, () => {
  for (const rel of ['index.js', '[...path].js', '_app.js']) {
    const file = serverPage(rel)
    if (!existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    assert.doesNotMatch(text, /require\("plyr-react"\)|require\("plyr"\)/, rel + ' must not synchronously require plyr')
  }
})

test('the video preview stays behind a dynamic ssr:false boundary', { skip }, () => {
  const chunkDir = new URL('../.next/server/chunks/', import.meta.url)
  assert.ok(existsSync(chunkDir), 'expected server chunks to exist')
  const chunks = readdirSync(chunkDir).filter((f) => f.endsWith('.js'))
  const wired = chunks
    .map((f) => readFileSync(new URL(f, chunkDir), 'utf8'))
    .filter((text) => text.includes('./previews/VideoPreview'))
  assert.ok(wired.length > 0, 'expected a chunk that lazily loads ./previews/VideoPreview')
  for (const text of wired) {
    const at = text.indexOf('./previews/VideoPreview')
    const window = text.slice(at, at + 300)
    // The build is minified, so ssr: false is emitted as ssr:!1.
    assert.match(window, /ssr:\s*(?:false|!1)/, 'the VideoPreview dynamic() call must keep ssr:false in the build')
  }
})
