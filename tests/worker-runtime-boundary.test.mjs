import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

import './helpers/typescriptLoader.mjs'

// A workers isolate evaluates the bundle once, before the first request and before the
// deployment's secrets exist: the Cloudflare process shim reports an empty env object at
// that point. So importing a data route has to stay a pure module definition - no socket,
// no token read, no throw - and an unconfigured deployment has to answer 503 setup-incomplete
// from a request instead of crashing while the module graph loads.
//
// The other half of the boundary is the lifetime of the socket itself: an I/O object created by
// one invocation cannot be used by another, so no client may outlive the operation that opened
// it. These tests assert that each storage operation opens and closes its own connection.
const http = {}, db = new Map()
const counters = { reads: 0, writes: 0, connections: 0, releases: 0 }
const instances = []
const config = { driveApi: 'https://graph.invalid/v1.0/me/drive', authApi: 'https://login.invalid/common/oauth2/v2.0/token',
  cacheControlHeader: 's-maxage=60', clientId: 'fixture', redirectUri: 'http://localhost', scope: 'User.Read Files.Read offline_access' }
const site = { baseDirectory: '/Shared root', maxItems: 100, kvPrefix: 'test:', protectedRoutes: [], userPrincipalName: 'owner@example.invalid' }
let storeMode = 'ok'

/** A connection that records who used it and when it was closed. */
class FakeRedis {
  constructor() {
    counters.connections++
    this.handlers = {}
    this.id = instances.length
    this.users = []
    this.closed = false
    instances.push(this)
  }
  on(event, handler) { (this.handlers[event] ||= []).push(handler); return this }
  emit(event) { for (const handler of this.handlers[event] || []) handler() }
  async mget(...keys) {
    this.users.push('mget'); counters.reads++
    if (storeMode === 'unreachable') throw new Error('connect ECONNREFUSED 10.0.0.1:6379')
    return keys.map(k => db.get(k) ?? null)
  }
  multi() {
    this.users.push('multi')
    if (storeMode === 'unreachable') throw new Error('connect ECONNREFUSED 10.0.0.1:6379')
    return this
  }
  set(key, value) { db.set(key, value); return this }
  async exec() {
    counters.writes++
    if (storeMode === 'unreachable') return [[new Error('connect ECONNREFUSED 10.0.0.1:6379'), null]]
    return [[null, 'OK'], [null, 'OK']]
  }
  disconnect() { this.closed = true; counters.releases++ }
}

Object.assign(globalThis, { graphFixtures: { http, FakeRedis, config, site } })
const stubs = {
  axios: 'export default globalThis.graphFixtures.http',
  ioredis: 'export default globalThis.graphFixtures.FakeRedis',
  cors: 'export default () => (_req, _res, next) => next()',
  'crypto-js/sha256': 'export default x => x',
}
registerHooks({ resolve(id, ctx, next) {
  let code = stubs[id]
  if (id.endsWith('/api.config')) code = 'export default globalThis.graphFixtures.config; export const {driveApi, cacheControlHeader}=globalThis.graphFixtures.config'
  if (id.endsWith('/site.config')) code = 'export default globalThis.graphFixtures.site'
  if (code) return { url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true }
  if (id === '.') id = './index.ts'
  else if (id.startsWith('.') && !id.endsWith('.ts')) id += '.ts'
  return next(id, ctx)
} })

// The isolate starts without any deployment configuration at all.
for (const name of ['REDIS_URL', 'MS_CLIENT_SECRET', 'NEXT_PUBLIC_USER_PRINCIPLE_NAME', 'KV_PREFIX']) delete process.env[name]

const routes = {
  index: await import('../src/pages/api/index.ts'),
  raw: await import('../src/pages/api/raw.ts'),
  item: await import('../src/pages/api/item.ts'),
  search: await import('../src/pages/api/search.ts'),
  thumbnail: await import('../src/pages/api/thumbnail.ts'),
  oauth: await import('../src/pages/api/oauth.ts'),
  name: await import('../src/pages/api/name/[name].ts'),
}

function makeRes() {
  return { headers: {}, code: 200, headersSent: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v },
    status(n) { this.code = n; return this },
    json(x) { this.body = x; this.headersSent = true; return this },
    send(x) { this.body = x; this.headersSent = true; return this },
    end() { this.headersSent = true; return this },
    redirect(code, url) { this.location = url ?? code; this.code = url ? code : 307; this.headersSent = true } }
}

async function call(route, query = {}, headers = {}, method = 'GET', extra = {}) {
  const res = makeRes()
  const req = { method, query, headers, cookies: {}, ...extra }
  const escaped = await route.default(req, res).then(() => null, e => e)
  return { res, escaped }
}

function configure({ redis = true, secret = true } = {}) {
  if (redis) process.env.REDIS_URL = 'redis://unused.invalid'
  else delete process.env.REDIS_URL
  if (secret) {
    process.env.MS_CLIENT_SECRET = 'test-only'
    process.env.NEXT_PUBLIC_USER_PRINCIPLE_NAME = site.userPrincipalName
  } else {
    delete process.env.MS_CLIENT_SECRET
    delete process.env.NEXT_PUBLIC_USER_PRINCIPLE_NAME
  }
}

test('loading every data route with no configuration opens no connection and throws nothing', () => {
  assert.equal(counters.connections, 0, 'a module-scope socket would belong to no request')
  assert.equal(counters.reads + counters.writes, 0, 'the token store must not be read at import time')
  for (const [name, route] of Object.entries(routes)) assert.equal(typeof route.default, 'function', name + ' must export a handler')
})

test('an unconfigured worker answers 503 setup-incomplete on every data route', async () => {
  const cases = [['index', routes.index, { path: '/' }], ['raw', routes.raw, { path: '/f' }],
    ['item', routes.item, { id: 'x' }], ['search', routes.search, { q: 'doc' }],
    ['thumbnail', routes.thumbnail, { path: '/f', size: 'large' }], ['name', routes.name, { name: 'f' }]]
  for (const [name, route, query] of cases) {
    const { res, escaped } = await call(route, query)
    assert.equal(escaped, null, name + ' must not throw while the deployment is unconfigured')
    assert.equal(res.code, 503, name)
    assert.equal(res.body?.code, 'setup-incomplete', name)
    assert.equal(res.headers['cache-control'], 'private, no-store', name)
  }
  assert.equal(counters.connections, 0, 'no storage connection without REDIS_URL')
})

test('the OAuth route refuses an unconfigured deployment without starting a flow', async () => {
  const { res, escaped } = await call(routes.oauth, {}, {}, 'GET')
  assert.equal(escaped, null)
  assert.equal(res.code, 503)
  assert.equal(res.body?.code, 'setup-incomplete')
  assert.equal(res.headers['set-cookie'], undefined, 'no flow cookie without a usable configuration')
  assert.equal(res.location, undefined, 'Microsoft must not be contacted')
})

test('each request opens its own connection and closes it again', async () => {
  configure()
  const before = { connections: counters.connections, releases: counters.releases }
  const first = await call(routes.index, { path: '/' })
  const second = await call(routes.index, { path: '/' })
  assert.equal(first.res.code, 403, 'an empty store is the setup state')
  assert.equal(second.res.code, 403)
  assert.equal(counters.connections - before.connections, 2, 'a socket must not be carried from one request to the next')
  assert.equal(counters.releases - before.releases, 2, 'the success path releases the connection it opened')
  assert.deepEqual(instances.slice(-2).map(i => i.closed), [true, true])
  assert.deepEqual(instances.slice(-2).map(i => i.users.length), [1, 1], 'no connection served two operations')
})

test('concurrent requests never share one socket', async () => {
  configure()
  const before = instances.length
  const [a, b] = await Promise.all([call(routes.index, { path: '/' }), call(routes.index, { path: '/' })])
  assert.equal(a.res.code, 403)
  assert.equal(b.res.code, 403)
  const opened = instances.slice(before)
  assert.equal(opened.length, 2, 'two in-flight requests need two connections, not one shared client')
  assert.notEqual(opened[0], opened[1])
  for (const client of opened) {
    assert.equal(client.users.length, 1, 'the socket belongs to exactly one request')
    assert.equal(client.closed, true)
  }
})

test('a failed storage operation still releases its connection', async () => {
  configure()
  const before = counters.releases
  storeMode = 'unreachable'
  try {
    const { res, escaped } = await call(routes.index, { path: '/' })
    assert.equal(escaped, null)
    assert.equal(res.code, 503)
    assert.equal(res.body?.code, 'storage-unavailable')
  } finally {
    storeMode = 'ok'
  }
  assert.equal(counters.releases - before, 1, 'the error path must not leak the socket')
  assert.equal(instances[instances.length - 1].closed, true)
})

test('the flow cookie is Secure even when the callback is a loopback http address', async () => {
  configure()
  // A worker bundle inlines NODE_ENV at build time; the redirect URI is a third-party
  // app-registration value. Neither may strip Secure from the cookie the HTTPS site serves.
  process.env.NODE_ENV = 'production'
  const issuance = []
  for (const redirect of ['http://localhost', 'http://127.0.0.1:3000/callback', 'https://index.example.invalid/api/oauth']) {
    config.redirectUri = redirect
    const { res } = await call(routes.oauth, {}, {}, 'GET')
    assert.equal(res.code, 302, redirect)
    const cookie = String(res.headers['set-cookie'])
    assert.match(cookie, /; Max-Age=600; Path=\/api\/oauth; HttpOnly; SameSite=Strict; Secure$/, redirect)
    issuance.push(cookie)
  }
  config.redirectUri = 'http://localhost'
  assert.equal(new Set(issuance.map(c => c.slice(c.indexOf(';')))).size, 1, 'the attribute set does not depend on the redirect URI')

  // The clearing cookie must carry the same attributes, or the browser keeps the live one.
  const cleared = await call(routes.oauth, {}, {}, 'POST', { cookies: { 'od-oauth-flow': 'state.verifier' }, body: {} })
  assert.equal(cleared.res.code, 400, 'the body is rejected, but the cookie is cleared first')
  assert.match(String(cleared.res.headers['set-cookie']), /; Max-Age=0; Path=\/api\/oauth; HttpOnly; SameSite=Strict; Secure$/)
  delete process.env.NODE_ENV
})

test('a stored refresh token with no app secret is a setup state, not a Graph fault', async () => {
  configure({ secret: false })
  db.set('test:refresh_token', 'stored-grant')
  const { res, escaped } = await call(routes.index, { path: '/' })
  assert.equal(escaped, null)
  assert.equal(res.code, 503)
  assert.equal(res.body?.code, 'setup-incomplete', 'a missing secret must not be reported as upstream-unavailable')
  assert.equal(counters.writes, 0)
  assert.equal(counters.reads > 0, true, 'the token lookup itself is fine')
})
