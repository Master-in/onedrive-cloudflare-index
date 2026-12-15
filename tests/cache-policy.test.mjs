/**
 * Cache policy for the two hottest data routes.
 *
 * Both were measured at 1.2s (a directory listing) and 4-7s (a lyric read) on the live
 * Worker, almost all of it waiting on Microsoft Graph. Neither response can change without
 * the underlying file changing, so the CDN can serve both far longer than the original
 * 60-second window without ever showing stale data the user would notice.
 *
 * This test pins the three properties that make the longer windows safe:
 *
 *   1. a public response asks for edge caching, with a stale-while-revalidate tail so a
 *      revalidation never reaches the user as a slow request;
 *   2. a protected route is never cached, no matter which header constant is in play;
 *   3. the routes actually reference the new constants rather than the old shared one.
 *
 * Run: node tests/cache-policy.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const read = name => readFileSync(fileURLToPath(new URL('../' + name, import.meta.url)), 'utf8')
const require = createRequire(new URL('../config/api.config.js', import.meta.url))
const config = require('../config/api.config.js')

/** Parse a Cache-Control value into its directives. */
const directives = value => Object.fromEntries(value.split(',').map(part => part.trim().split('=')).map(([k, v]) => [k, v ?? true]))

test('a directory listing is cacheable at the edge for five minutes', () => {
  const d = directives(config.listingCacheControlHeader)
  assert.equal(d.private, undefined, 'a public listing must not be marked private')
  assert.equal(d['no-store'], undefined, 'a public listing must be storable')
  assert.equal(Number(d['s-maxage']), 300)
  assert.ok(Number(d['stale-while-revalidate']) >= 300, 'a revalidation must not reach the user as a slow request')
})

test('lyrics are cacheable at the edge for a day', () => {
  const d = directives(config.lyricsCacheControlHeader)
  assert.equal(d.private, undefined)
  assert.equal(d['no-store'], undefined)
  assert.equal(Number(d['s-maxage']), 86400)
  assert.ok(Number(d['stale-while-revalidate']) >= 86400)
})

test('the longer windows still defer to the browser cache being revalidated', () => {
  // max-age=0 keeps a browser from serving a stale listing to its own user after an upload.
  for (const header of [config.listingCacheControlHeader, config.lyricsCacheControlHeader]) {
    assert.equal(Number(directives(header)['max-age']), 0, 'the browser revalidates; only the edge holds it: ' + header)
  }
})

test('the listing route uses the listing policy', () => {
  const source = read('src/pages/api/index.ts')
  assert.match(source, /listingCacheControlHeader/, 'the listing route must use its own longer window')
  // The protected-route branch must still refuse caching outright.
  assert.match(source, /message === ''[^\n]*listingCacheControlHeader[^\n]*'private, no-store'/, 'a protected listing is never cached')
})

test('the lyrics route uses the lyrics policy, only for public files', () => {
  const source = read('src/pages/api/lyrics.ts')
  assert.match(source, /lyricsCacheControlHeader/)
  // It must be set conditionally, after checkAuthRoute has answered.
  assert.match(source, /if \(message === ''\) res\.setHeader\('Cache-Control', apiConfig\.lyricsCacheControlHeader\)/)
  const authAt = source.indexOf('checkAuthRoute')
  const cacheAt = source.indexOf('lyricsCacheControlHeader')
  assert.ok(authAt >= 0 && cacheAt > authAt, 'the cache decision comes after the protection check')
  // And the no-store default must still be set first, so an early return is uncacheable.
  assert.ok(source.indexOf("'private, no-store'") < cacheAt, 'no-store is the default until proven public')
})

test('no route silently inherits the old 60-second window for listings', () => {
  // cacheControlHeader stays for the thumbnail/raw paths; the listing must not use it.
  const listing = read('src/pages/api/index.ts')
  assert.doesNotMatch(listing, /apiConfig\.cacheControlHeader/, 'the listing route moved to its own constant')
})
