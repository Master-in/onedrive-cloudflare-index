/**
 * Tailwind 4 entrance guard.
 *
 * The project moved from Tailwind 3.2.4 (a PostCSS plugin configured through
 * `tailwind.config.js`) to Tailwind 4, where the stylesheet itself is the
 * configuration: `@import 'tailwindcss'` replaces the three `@tailwind`
 * directives and the legacy JS config is only read because globals.css points
 * `@config` at it. Both halves are easy to undo by accident -- a stray
 * `@tailwind base;` next to the import silently produces the doubled preflight
 * that v4 warns about -- so the shape is asserted here instead of being
 * remembered.
 *
 * Two behavioural deltas are pinned as well, because neither is a class rename
 * that a build would surface:
 *
 *   1. v4 preflight resets borders with `border: 0 solid`, so a bare `border`
 *      inherits currentColor. v3 gave it zinc-200 (#e4e4e7). globals.css
 *      restores the v3 value in the base layer.
 *   2. v4 `ring` is 1px; v3 `ring` was 3px. The setup page's focus ring asks
 *      for the old width explicitly.
 *
 * Run: node tests/tailwind-v4-entry.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const pkg = JSON.parse(read('package.json'))
const css = read('src/styles/globals.css')
const postcssConfig = read('postcss.config.js')

test('the stylesheet owns the configuration: an import plus an explicit @config', () => {
  assert.match(css, /^@import ['"]tailwindcss['"];$/m, 'globals.css must import the v4 entry stylesheet')
  assert.match(
    css,
    /^@config ['"]\.\.\/\.\.\/tailwind\.config\.js['"];$/m,
    'v4 no longer auto-detects a JS config, so globals.css must point @config at it'
  )
  assert.doesNotMatch(css, /@tailwind\s+\w+\s*;/, 'the three @tailwind directives are v3 syntax')
})

test('PostCSS runs the v4 plugin and nothing else', () => {
  assert.match(postcssConfig, /'@tailwindcss\/postcss'/)
  assert.doesNotMatch(postcssConfig, /tailwindcss:\s*\{\}/, 'the v3 plugin entry must be gone')
  assert.doesNotMatch(postcssConfig, /autoprefixer/, 'v4 handles vendor prefixing itself')
})

test('the installed toolchain is v4 and the v3-only packages are gone', () => {
  // Resolved by path, not by require.resolve: @tailwindcss/postcss does not export ./package.json.
  const installed = (name) => JSON.parse(read('node_modules/' + name + '/package.json')).version
  assert.match(installed('tailwindcss'), /^4\./)
  assert.match(installed('@tailwindcss/postcss'), /^4\./)
  // line-clamp and autoprefixer are built in; the direct dependencies must not linger.
  assert.equal(pkg.devDependencies.tailwindcss.includes('4.'), true)
  assert.equal(pkg.devDependencies['@tailwindcss/postcss'] !== undefined, true)
  assert.equal(pkg.devDependencies.autoprefixer, undefined, 'autoprefixer is no longer a dependency')
  assert.equal(pkg.dependencies['@tailwindcss/line-clamp'], undefined, 'line-clamp ships with v4')
})

test('a bare border keeps the zinc-200 hairline it had under v3', () => {
  assert.match(
    css,
    /@layer base\s*\{[\s\S]*?border-color:\s*#e4e4e7;/,
    'preflight in v4 makes border default to currentColor; the v3 colour is restored in the base layer'
  )
})

test('buttons keep the pointer cursor v3 preflight gave them', () => {
  assert.match(
    css,
    /button:not\(:disabled\)[\s\S]{0,80}cursor:\s*pointer/,
    'v4 preflight has no button cursor rule; the base layer restores it'
  )
})

test('the setup page asks for the v3 ring width, not the v4 default', () => {
  const page = read('src/pages/onedrive-cloudflare-index-oauth/step-2.tsx')
  assert.match(page, /focus:ring-3/, 'v4 ring is 1px; the setup field keeps the 3px focus ring')
  assert.doesNotMatch(page, /\bfocus:ring\b(?!-)/, 'the 1px v4 default would narrow the focus ring')
})
