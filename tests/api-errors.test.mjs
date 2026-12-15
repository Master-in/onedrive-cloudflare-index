import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

import './helpers/typescriptLoader.mjs'

// Offline reproduction of the reported symptom: a directory request whose token store is
// missing or unreachable used to throw out of the handler, so Next answered with its own
// HTML error page (statusCode 500) instead of JSON. Every data route must now answer JSON.
const http = {}, counters = {}, db = new Map()
const config = { driveApi: 'https://graph.invalid/v1.0/me/drive', authApi: 'https://login.invalid/common/oauth2/v2.0/token',
  cacheControlHeader: 's-maxage=60', listingCacheControlHeader: 's-maxage=300', lyricsCacheControlHeader: 's-maxage=86400', clientId: 'fixture', redirectUri: 'http://localhost', scope: 'User.Read Files.Read offline_access' }
const site = { baseDirectory: '/Shared root', maxItems: 100, kvPrefix: 'test:', protectedRoutes: [], userPrincipalName: 'owner@example.invalid' }

class FakeRedis {
  get mode() { return globalThis.graphFixtures.mode }
  async mget(...keys) {
    counters.reads++
    if (this.mode === 'unreachable') throw new Error('connect ECONNREFUSED 10.0.0.1:6379')
    return keys.map(k => db.get(k) ?? null)
  }
  multi() { if (this.mode === 'unreachable') throw new Error('connect ECONNREFUSED 10.0.0.1:6379'); return this }
  set(k, v) { db.set(k, v); return this }
  async exec() { counters.writes++; return [[null, 'OK'], [null, 'OK']] }
  on() { return this }
}

Object.assign(globalThis, { graphFixtures: { http, FakeRedis, config, site, mode: 'ok' } })
registerHooks({
  resolve(id, ctx, next) {
    if (id === 'ioredis')
      return { url: 'data:text/javascript,' + encodeURIComponent('export default class Redis { constructor(...a) { return new globalThis.graphFixtures.FakeRedis(...a) } }'), shortCircuit: true }
    if (id === 'axios') return { url: 'data:text/javascript,export default globalThis.graphFixtures.http', shortCircuit: true }
    if (id === 'cors') return { url: 'data:text/javascript,export default () => (_req,_res,next) => next()', shortCircuit: true }
    if (id === 'crypto-js/sha256') return { url: 'data:text/javascript,export default x => x', shortCircuit: true }
    if (id.endsWith('/api.config')) return { url: 'data:text/javascript,' + encodeURIComponent('export default globalThis.graphFixtures.config; export const {driveApi, cacheControlHeader, listingCacheControlHeader, lyricsCacheControlHeader}=globalThis.graphFixtures.config'), shortCircuit: true }
    if (id.endsWith('/site.config')) return { url: 'data:text/javascript,' + encodeURIComponent('export default globalThis.graphFixtures.site'), shortCircuit: true }
    if (id === '.') id = './index.ts'
    else if (id.startsWith('.') && !id.endsWith('.ts')) id += '.ts'
    return next(id, ctx)
  },
})

const index = await import('../src/pages/api/index.ts')
const raw = await import('../src/pages/api/raw.ts')
const item = await import('../src/pages/api/item.ts')
const search = await import('../src/pages/api/search.ts')
const thumb = await import('../src/pages/api/thumbnail.ts')

let calls = []
function makeRes() {
  return { headers: {}, code: 200, sent: false, headersSent: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v },
    status(n) { this.code = n; return this },
    json(x) { this.body = x; this.sent = true; this.headersSent = true; return this },
    send(x) { this.body = x; this.sent = true; this.headersSent = true; return this },
    end() { this.sent = true; this.headersSent = true },
    redirect(code, url) { this.location = url ?? code; this.code = url ? code : 307; this.sent = true; this.headersSent = true } }
}
async function call(module, query = {}, headers = {}) {
  const res = makeRes()
  const escaped = await module.default({ method: 'GET', query, headers, cookies: {} }, res).then(() => null, e => e)
  return { res, escaped }
}
function assertJsonFailure(res, status, code) {
  assert.equal(res.code, status)
  assert.equal(typeof res.body, 'object', 'a JSON object body is required')
  assert.equal(res.body?.code, code)
  assert.equal(typeof res.body?.error, 'string')
  assert.equal(res.headers['cache-control'], 'private, no-store', 'failures must never be cached')
}

beforeEach(() => {
  calls = []; db.clear(); counters.reads = counters.writes = 0
  globalThis.graphFixtures.mode = 'ok'
  process.env.REDIS_URL = 'redis://unused.invalid'
  process.env.MS_CLIENT_SECRET = 'test-only'
  process.env.NEXT_PUBLIC_USER_PRINCIPLE_NAME = site.userPrincipalName
  http.get = async (...args) => { calls.push(['get', ...args]); return { data: { value: [] } } }
  http.post = async (...args) => { calls.push(['post', ...args]); return { data: { value: [] } } }
})

test('missing REDIS_URL answers 503 setup-incomplete JSON for a directory request', async () => {
  delete process.env.REDIS_URL
  const { res, escaped } = await call(index, { path: '/' })
  assert.equal(escaped, null, 'handler must not throw: Next would render its HTML 500 page')
  assertJsonFailure(res, 503, 'setup-incomplete')
  assert.equal(calls.length, 0, 'no Graph request without a token')
})

test('unreachable storage answers 503 storage-unavailable on every data route', async () => {
  for (const [name, module, query] of [['index', index, { path: '/' }], ['raw', raw, { path: '/f' }],
    ['item', item, { id: 'x' }], ['search', search, { q: 'doc' }], ['thumbnail', thumb, { path: '/f' }]]) {
    globalThis.graphFixtures.mode = 'unreachable'
    const { res, escaped } = await call(module, query)
    assert.equal(escaped, null, name + ' must not throw')
    assertJsonFailure(res, 503, 'storage-unavailable')
  }
  assert.equal(calls.length, 0, 'a storage fault must not be retried against Graph')
})

test('an empty store is the setup state (403), not a server fault (503)', async () => {
  const { res, escaped } = await call(index, { path: '/' })
  assert.equal(escaped, null)
  assertJsonFailure(res, 403, 'authorization-required')
})

test('a rejected refresh grant is 403 token-refresh-rejected, never a retry loop', async () => {
  db.set('test:refresh_token', 'rotate-me')
  http.post = async () => { throw Object.assign(new Error('invalid'), { response: { data: { error: 'invalid_grant' } } }) }
  const { res, escaped } = await call(index, { path: '/' })
  assert.equal(escaped, null)
  assertJsonFailure(res, 403, 'token-refresh-rejected')
  assert.equal(counters.writes, 0)
})

test('a healthy directory request is unchanged: one Graph call, public cache, no code field', async () => {
  db.set('test:access_token', 'tok')
  // A real child carries a facet; a bare name is the shape Personal Vault arrives in, and the
  // API hides that, so a fixture without 'file' or 'folder' describes something Graph never sends.
  const listing = { value: [{ name: 'a.txt', size: 1, file: { mimeType: 'text/plain' } }] }
  http.get = async (...args) => { calls.push(['get', ...args]); return { data: listing } }
  const { res, escaped } = await call(index, { path: '/' })
  assert.equal(escaped, null)
  assert.equal(res.code, 200)
  assert.deepEqual(res.body, { folder: listing })
  assert.equal(res.body.code, undefined, 'success must not carry an error code')
  // Listings get their own, longer freshness window; see config/api.config.js.
  assert.equal(res.headers['cache-control'], config.listingCacheControlHeader)
  assert.equal(calls.length, 1)
})

test('Graph upstream faults are classified without echoing its body', async () => {
  db.set('test:access_token', 'tok')
  http.get = async (...args) => { calls.push(['get', ...args]); throw Object.assign(new Error('boom'), { response: { status: 500, data: { leaked: 'tenant-id' } } }) }
  const { res } = await call(index, { path: '/' })
  assertJsonFailure(res, 502, 'upstream-unavailable')
  assert.equal(JSON.stringify(res.body).includes('tenant-id'), false, 'upstream body must not be echoed')
})

test('a 404 from Graph stays a 404 and a 401 becomes authorization-required', async () => {
  db.set('test:access_token', 'tok')
  http.get = async (...args) => { calls.push(['get', ...args]); throw Object.assign(new Error('nf'), { response: { status: 404, data: {} } }) }
  let r = await call(index, { path: '/missing' })
  assertJsonFailure(r.res, 404, 'not-found')
  db.set('test:access_token', 'tok')
  http.get = async (...args) => { calls.push(['get', ...args]); throw Object.assign(new Error('unauth'), { response: { status: 401, data: {} } }) }
  r = await call(index, { path: '/' })
  assertJsonFailure(r.res, 403, 'authorization-required')
})
