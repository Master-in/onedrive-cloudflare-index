/**
 * No Vercel Analytics on a Worker deployment.
 *
 * _app used to render <Analytics /> from @vercel/analytics, which injects
 * /_vercel/insights/script.js into the document. That endpoint only exists when the
 * site is served by Vercel itself. This site is a Cloudflare Worker (responds with
 * `x-opennext: 1`, `Server: cloudflare`), so nothing answers the path: the request
 * falls through to the catch-all route /[...path] and comes back as a 200 with the
 * app's HTML. The browser parses that HTML as JavaScript and throws
 *
 *   Uncaught SyntaxError: Unexpected token '<'
 *   at https://<host>/_vercel/insights/script.js
 *
 * on every page load - a real console error for no data in return. The fix is to
 * drop the component and the dependency; this test keeps them gone.
 *
 * Run: node tests/no-vercel-analytics.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const pkg = JSON.parse(read('package.json'))
const app = read('src/pages/_app.tsx')

test('_app renders no Vercel Analytics component', () => {
  assert.doesNotMatch(app, /@vercel\/analytics/, 'the import would re-inject /_vercel/insights/script.js')
  assert.doesNotMatch(app, /<Analytics\s*\/>/, 'the component must not be rendered')
})

test('the dependency is gone from the manifest and from node_modules', () => {
  assert.equal(pkg.dependencies['@vercel/analytics'], undefined, 'it must not be a direct dependency')
  assert.equal(pkg.devDependencies['@vercel/analytics'], undefined, 'nor a dev dependency')
  const installed = new URL('../node_modules/@vercel/analytics', import.meta.url)
  assert.equal(existsSync(installed), false, 'the package should not be installed after pnpm install')
})

test('nothing in the app still points at the Vercel-only path', () => {
  // A hand-written script tag or a fetch would reintroduce the same console error.
  assert.doesNotMatch(app, /_vercel\/insights/, 'no direct reference to the Vercel insights script')
})

test('the lockfile no longer resolves the package', () => {
  assert.doesNotMatch(read('pnpm-lock.yaml'), /@vercel\/analytics/, 'a stale lockfile entry would reinstall it')
})
