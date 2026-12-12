/**
 * Real-artifact SSR guard.
 *
 * The source-level test proves the import graph is clean, but a stale or wrongly-wired
 * webpack output can still evaluate a browser-only module while Next collects page data,
 * which is what "Failed to collect page data for /" reports. This test exercises the actual
 * build output, so run it AFTER next build.
 *
 * The check is behavioural, not textual: a production server chunk declares one factory per
 * module, and a factory such as
 *   { 9737: a => { a.exports = require("mpegts.js") } }
 * is inert until something instantiates it. Grepping for that string therefore proves nothing
 * either way - the page is required with node:module's loader patched, and every player
 * package the require actually reaches is recorded.
 *
 * Three things keep that recording honest:
 *   - every observed load starts from a cold require cache. A page required once is served
 *     from cache afterwards, and a cached module body never runs, so the loader sees nothing
 *     at all. The cache is purged under .next/ before each observed load, and a test asserts
 *     that a warm require is blind and a purge fixes it - otherwise "nothing was loaded"
 *     could just mean "nothing ran".
 *   - a negative control page that really requires the player must be caught, and must fail
 *     the way a genuine SSR break fails.
 *   - the client side is checked separately, through the loadable manifest and the ssr:false
 *     chunk, because the loader only sees what the server graph evaluates through
 *     Module._load: an external CommonJS package. A module webpack inlined into a chunk and
 *     never exported to require() is invisible to it, so this file does not claim to observe
 *     bundle internals.
 *
 * Run: node tests/build-artifact-ssr.test.mjs
 */
import { existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import Module from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)

const NEXT_DIR = fileURLToPath(new URL('../.next/', import.meta.url))
const serverPage = (rel) => new URL('../.next/server/pages/' + rel, import.meta.url)
const hasBuild = existsSync(serverPage('index.js'))
const skip = hasBuild ? false : 'run next build first'

/** Packages that read a browser global (or mount DOM-only hooks) on import. */
const PLAYER_PACKAGES = ['@videojs/react', 'mpegts.js', 'plyr', 'plyr-react']

const isPlayer = (request) => PLAYER_PACKAGES.some((pkg) => request === pkg || request.startsWith(pkg + '/'))

/**
 * Drop every module the build contributed from the require cache. Without this a page that
 * was already required is returned from cache and its body - and therefore every player
 * require inside it - never runs while the loader is being watched.
 */
function purgeBuildCache() {
  let removed = 0
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(NEXT_DIR)) {
      delete require.cache[key]
      removed += 1
    }
  }
  return removed
}

/**
 * Require a built page from a cold cache with the loader patched. Reports every player
 * package the require reached, how many module requests were seen in total (so a silent
 * cache hit cannot be mistaken for a clean graph), and any error the page threw.
 */
function requirePageWatchingPlayers(rel) {
  const purged = purgeBuildCache()
  const players = []
  const requests = []
  let error = null
  const original = Module._load
  Module._load = function patched(request, parent, isMain) {
    requests.push(request)
    if (isPlayer(request)) players.push(request)
    return original.apply(this, arguments)
  }
  try {
    const req = createRequire(serverPage(rel))
    req(fileURLToPath(serverPage(rel)))
  } catch (thrown) {
    // A page that really evaluates a player usually dies here ("window is not defined").
    // The load was already recorded, and that recording is what the assertions are about.
    error = thrown
  } finally {
    Module._load = original
  }
  // The page path is requested either way - that single entry is the cache lookup. A page whose
  // body actually runs pulls in its webpack runtime, its chunks and the Next server runtime,
  // so a genuinely executed page is orders of magnitude larger than a cached one. It is not
  // filtered by prefix: the chunks are requested relatively (`../webpack-runtime.js`) and only
  // resolve to a .next path later.
  return { players, requests, error, purged }
}

test('a production build exists to inspect', { skip }, () => {
  assert.ok(hasBuild)
})

test('the built index page module loads under Node', { skip }, () => {
  // This is the exact check that reproduces "Failed to collect page data for /".
  purgeBuildCache()
  const req = createRequire(serverPage('index.js'))
  assert.doesNotThrow(() => {
    req(fileURLToPath(serverPage('index.js')))
  }, 'requiring .next/server/pages/index.js must not evaluate browser-only code')
})

test('loading a built page never evaluates the player', { skip }, () => {
  const pages = ['index.js', '[...path].js', '_app.js'].filter((rel) => existsSync(serverPage(rel)))
  assert.ok(pages.length >= 2, 'expected the built page set to be present')
  for (const rel of pages) {
    const { players, error, purged, requests } = requirePageWatchingPlayers(rel)
    assert.ok(purged > 0, rel + ' must be loaded from a cold cache, otherwise its body never runs')
    assert.ok(
      requests.length > 1,
      rel + ' must re-execute its body, otherwise the empty player list only means "nothing ran"'
    )
    assert.deepEqual(players, [], rel + ' evaluated ' + players.join(', ') + ' while collecting page data')
    assert.equal(error, null, rel + ' threw while collecting page data: ' + error)
  }
})

test('the require cache is purged, or a clean result would mean nothing', { skip }, () => {
  // A cached page is answered without running its body, so nothing it imports is requested.
  // That is the state the old version of this file was in: it required the page once, then
  // watched a version of it that no longer executes, and reported an empty list either way.
  purgeBuildCache()
  const pagePath = fileURLToPath(serverPage('index.js'))

  const watched = []
  const original = Module._load
  Module._load = function patched(request) {
    watched.push(request)
    return original.apply(this, arguments)
  }
  try {
    createRequire(serverPage('index.js'))(pagePath)
  } finally {
    Module._load = original
  }
  const coldBuild = watched.filter((request) => request.startsWith(NEXT_DIR))
  assert.ok(coldBuild.length > 0, 'a purged page must re-execute its own module body')

  const warm = []
  Module._load = function patched(request) {
    warm.push(request)
    return original.apply(this, arguments)
  }
  try {
    createRequire(serverPage('index.js'))(pagePath)
  } finally {
    Module._load = original
  }
  // The loader is still entered for the page path itself - that is how the cache is hit - but
  // the body does not run, so none of its dependencies are requested.
  assert.deepEqual(
    warm.filter((request) => request !== pagePath),
    [],
    'a cached page runs no body at all, which is why every check purges first'
  )
  assert.equal(warm.length, 1, 'a warm require stops at the cache lookup')

  // And the purge really is what changes that: the same helper, cold again, sees the page's
  // whole dependency tree instead of a single cache lookup.
  const after = requirePageWatchingPlayers('index.js')
  assert.ok(after.purged > 0, 'the purge must find the previously loaded build modules')
  assert.ok(
    after.requests.length > coldBuild.length,
    'a purged load must reach more modules than a cached one (' + after.requests.length + ' vs ' + warm.length + ')'
  )
})

test('a page that really loads the player is caught, so the guard is not vacuous', { skip }, () => {
  // The control is a page module shaped like the ones above but with a synchronous player
  // require - the mistake this file exists to catch.
  const controlPath = fileURLToPath(serverPage('zz-ssr-negative-control.js'))
  writeFileSync(controlPath, "module.exports = require('mpegts.js')\n")
  try {
    const cold = requirePageWatchingPlayers('zz-ssr-negative-control.js')
    assert.ok(cold.players.includes('mpegts.js'), 'the loader must record a player required by the page itself')
    // mpegts.js is the reason this guard exists: evaluated on the server it dies on a browser
    // global. Which one moved between versions - 1.7.2 hit `window`, 1.8.2 reaches `self`
    // first - so the assertion names the class of failure, not one spelling of it.
    assert.match(
      String(cold.error),
      /(window|self) is not defined/,
      'the control must fail the way a real SSR break does'
    )

    const again = requirePageWatchingPlayers('zz-ssr-negative-control.js')
    assert.ok(again.players.includes('mpegts.js'), 'the purge keeps the control observable on every run')
  } finally {
    purgeBuildCache()
    try {
      unlinkSync(controlPath)
    } catch {}
  }
})

test('the player still ships to the browser as a lazy chunk', { skip }, () => {
  // The server must not evaluate the player; the browser still has to receive it. The
  // loadable manifest says which chunks back the dynamic() import, so the client bundles
  // are checked by identity rather than by guessing at fingerprints.
  const manifest = JSON.parse(readFileSync(new URL('../.next/react-loadable-manifest.json', import.meta.url), 'utf8'))
  const entry = Object.entries(manifest).find(([key]) => key.includes('./previews/VideoPreview'))
  assert.ok(entry, 'expected the loadable manifest to list the VideoPreview chunk group')
  const files = entry[1].files
  assert.ok(files.length > 0, 'the player chunk group must not be empty')
  const text = files
    .map((rel) => new URL('../.next/' + rel, import.meta.url))
    .filter((url) => existsSync(url))
    .map((url) => readFileSync(url, 'utf8'))
    .join('\n')
  // Bundled output has no bare package names left; the skin's class names and the
  // "Video player not working?" fallback link are what the preset actually emits.
  assert.match(text, /media-skin|media-container|videojs\.org/, 'the preset must reach the client bundle')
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
