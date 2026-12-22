/**
 * Vendored stylesheet regression.
 *
 * The Video.js skin cannot be imported from src: it is written for cascade layers and this
 * project's PostCSS pipeline runs Tailwind 3, which fails the build on a bare `@layer base`
 * with "no matching `@tailwind base` directive is present". The stylesheet is therefore
 * copied into public/vendor and linked from the document instead.
 *
 * That copy is only safe if it stays byte-identical to the pinned package and keeps nothing
 * the browser cannot fetch from our own origin. Both are checked here, so a package bump
 * that forgets `node scripts/vendor-assets.mjs` fails in CI rather than silently shipping a
 * stale skin.
 *
 * Run: node tests/vendor-assets.test.mjs
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const at = (rel) => fileURLToPath(new URL('../' + rel, import.meta.url))
const digest = (rel) => createHash('sha256').update(readFileSync(at(rel))).digest('hex')

const PKG_CSS = 'node_modules/@videojs/react/dist/default/presets/video/skin.css'
const VENDOR_CSS = 'public/vendor/videojs/react-10.10.0/skin.css'
const PKG_LICENSE = 'node_modules/@videojs/react/LICENSE'
const VENDOR_LICENSE = 'public/vendor/videojs/react-10.10.0/LICENSE'

test('the vendored stylesheet is the pinned package file, byte for byte', () => {
  assert.ok(existsSync(at(VENDOR_CSS)), 'expected ' + VENDOR_CSS + ' to be checked in')
  assert.equal(
    digest(VENDOR_CSS),
    digest(PKG_CSS),
    'the copy drifted from @videojs/react; run: node scripts/vendor-assets.mjs'
  )
})

test('the copy keeps its licence next to it', () => {
  assert.equal(digest(VENDOR_LICENSE), digest(PKG_LICENSE), 'the Apache-2.0 notice must travel with the file')
  assert.match(readFileSync(at(VENDOR_LICENSE), 'utf8'), /Apache License/i)
})

test('the stylesheet is self contained, so serving it needs no other request', () => {
  // A url() or @import would resolve against /vendor/... and 404 on our origin.
  const css = readFileSync(at(VENDOR_CSS), 'utf8')
  assert.doesNotMatch(css, /url\(/, 'the skin must not reference external assets')
  assert.doesNotMatch(css, /@import/, 'the skin must not import another stylesheet')
})

test('the stylesheet still uses cascade layers, which is why it cannot go through PostCSS', () => {
  // The guard for the workaround itself: if a future version drops @layer, this whole
  // vendoring step could be revisited, and the test should be the thing that says so.
  const css = readFileSync(at(VENDOR_CSS), 'utf8')
  assert.match(css, /^@layer base \{/, 'expected a leading @layer base block')
})

test('the skin still carries its theme tokens and responsive rules', () => {
  // The skin does not branch on prefers-color-scheme; it takes its colours from CSS
  // variables selected by data-theme, and sizes itself through container/pointer queries.
  // Both are what the player markup relies on, so a stripped-down copy would show up here.
  const css = readFileSync(at(VENDOR_CSS), 'utf8')
  assert.match(css, /\[data-theme="default"\]/, 'the default theme selector must survive')
  assert.match(css, /--media-/, 'the skin is driven by custom properties')
  assert.match(css, /@media \(pointer: coarse\)/, 'touch and mouse layouts must both be present')
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'motion preferences must be respected')
})

test('the page links the vendored file from our own origin', () => {
  const source = readFileSync(at('src/components/previews/VideoPreview.tsx'), 'utf8')
  const href = source.match(/const SKIN_HREF = '([^']+)'/)?.[1]
  assert.ok(href, 'expected VideoPreview to declare the stylesheet href')
  assert.equal(href, '/vendor/videojs/react-10.10.0/skin.css')
  assert.ok(href.startsWith('/vendor/'), 'the stylesheet must not come from a third-party CDN')

  const headers = readFileSync(at('public/_headers'), 'utf8')
  assert.match(headers, /\/vendor\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/)
})
