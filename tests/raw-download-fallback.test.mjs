import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// The reported symptom: a driveItem whose metadata is served normally but which omits
// @microsoft.graph.downloadUrl (observed with a 2.16 GB Chinese/ó-titled video) made both
// download entry points answer 404 "No download url found." even though the file exists.
// Graph's documented equivalent is GET <item>/content, which answers 302 with the same
// preauthenticated URL in Location. These tests pin that fallback without ever letting a
// file body or a bearer token reach the download host.

const http = {}, counters = {}, db = new Map()
const config = {
  driveApi: 'https://graph.invalid/v1.0/me/drive',
  authApi: 'https://login.invalid/token',
  cacheControlHeader: 's-maxage=60',
  clientId: 'fixture',
  redirectUri: 'http://localhost',
  scope: 'User.Read Files.Read offline_access',
}
const site = { baseDirectory: '/Shared root', maxItems: 100, kvPrefix: 'test:', protectedRoutes: ['/private'], userPrincipalName: 'owner@example.invalid' }

class FakeRedis {
  async mget(...keys) { counters.reads++; return keys.map(k => db.get(k) ?? null) }
  multi() { return this }
  set(k, v) { db.set(k, v); return this }
  async exec() { counters.writes++; return [[null, 'OK'], [null, 'OK']] }
  on() { return this }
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

const index = await import('../src/pages/api/index.ts')
const raw = await import('../src/pages/api/raw.ts')
const downloads = await import('../src/utils/graphDownload.ts')

const realFetch = globalThis.fetch
let fetchCalls = []

// A Response double: only what the resolver may touch, plus a flag proving the body was
// never read and always released.
function contentResponse(status, location) {
  const state = { cancelled: 0 }
  return {
    state,
    response: {
      status,
      headers: { get: (name) => (String(name).toLowerCase() === 'location' ? location ?? null : null) },
      body: { cancel: async () => { state.cancelled++ } },
    },
  }
}

function installFetch(reply) {
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), init })
    const next = typeof reply === 'function' ? reply(String(url), init) : reply
    if (next instanceof Error) throw next
    return next
  }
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

async function call(route, query = {}, headers = {}) {
  const res = makeRes()
  const escaped = await route.default({ method: 'GET', query, headers, cookies: {} }, res).then(() => null, e => e)
  assert.equal(escaped, null, 'the handler must answer, not throw')
  return res
}

let calls, replies
beforeEach(() => {
  calls = []; replies = []; fetchCalls = []; db.clear()
  counters.reads = counters.writes = 0
  db.set('test:access_token', 'test-access')
  process.env.REDIS_URL = 'redis://unused.invalid'
  process.env.MS_CLIENT_SECRET = 'test-only'
  process.env.NEXT_PUBLIC_USER_PRINCIPLE_NAME = site.userPrincipalName
  for (const method of ['get', 'post']) http[method] = async (...args) => {
    calls.push([method, ...args])
    assert.ok(replies.length, 'unexpected Graph call')
    const reply = replies.shift()
    if (reply instanceof Error) throw reply
    return typeof reply === 'function' ? reply(...args) : { data: reply }
  }
})
afterEach(() => { globalThis.fetch = realFetch; fetchCalls = [] })

const PREAUTH = 'https://download.invalid/preauth/token?tempauth=x'

test('both entry points resolve a missing downloadUrl through the /content redirect', async () => {
  for (const route of [raw, index]) {
    calls = []; replies = []; fetchCalls = []
    const { response, state } = contentResponse(302, PREAUTH)
    installFetch(response)
    replies.push({ id: 'f', size: 2157376526, file: { mimeType: 'video/mp4' } })

    const res = await call(route, route === raw ? { path: '/movie.mp4' } : { path: '/movie.mp4', raw: 'true' })

    assert.equal(res.code, 307)
    assert.equal(res.location, PREAUTH)
    assert.equal(res.headers['cache-control'], 'private, no-store')
    assert.equal(calls.length, 1, 'the metadata call is still the only Graph request')
    assert.equal(fetchCalls.length, 1)
    assert.equal(fetchCalls[0].url, 'https://graph.invalid/v1.0/me/drive/root:/Shared%20root/movie.mp4:/content',
    'the content endpoint keeps the path-addressing colon')
    assert.equal(fetchCalls[0].init.redirect, 'manual', 'a Workers/Node redirect must never be followed')
    assert.equal(fetchCalls[0].init.headers.Authorization, 'Bearer test-access')
    assert.equal(state.cancelled, 1, 'the unused response body is released')
    assert.ok(!JSON.stringify(res.body ?? {}).includes('download.invalid'), 'no URL leaks into a JSON body')
  }
})

test('a present downloadUrl still costs exactly one Graph call and no content request', async () => {
  for (const route of [raw, index]) {
    calls = []; replies = []; fetchCalls = []
    installFetch(() => { throw new Error('content must not be requested') })
    replies.push({ id: 'f', '@microsoft.graph.downloadUrl': 'https://download.invalid/direct' })
    const res = await call(route, route === raw ? { path: '/a.txt' } : { path: '/a.txt', raw: 'true' })
    assert.equal(res.code, 307)
    assert.equal(res.location, 'https://download.invalid/direct')
    assert.equal(calls.length, 1)
    assert.equal(fetchCalls.length, 0)
  }
})

test('a 2.16 GB item is never downloaded: the body is cancelled and only Location is read', async () => {
  const { response, state } = contentResponse(302, PREAUTH)
  let seenSignal = null
  installFetch((url, init) => { seenSignal = init.signal; assert.ok(init.signal, 'the request must be abortable'); return response })
  replies.push({ id: 'f', size: 2157376526, video: { duration: 60000 } })
  const res = await call(raw, { path: '/big.mp4' })
  assert.equal(res.code, 307)
  assert.equal(state.cancelled, 1)
  assert.ok(seenSignal instanceof AbortSignal)
  assert.equal(fetchCalls.length, 1, 'no follow-up request to the download host')
  assert.equal(fetchCalls.filter((c) => c.url.includes('download.invalid')).length, 0)
})

test('unicode, ó, # and spaces keep their own path segments before /content', async () => {
  const { response } = contentResponse(302, PREAUTH)
  installFetch(response)
  replies.push({ id: 'f' })
  const res = await call(raw, { path: '/中文/ó/clip #1.mp4' })
  assert.equal(res.code, 307)
  const url = fetchCalls[0].url
  assert.ok(url.endsWith('/content'))
  assert.ok(url.includes('%E4%B8%AD%E6%96%87'))
  assert.ok(url.includes('%C3%B3'))
  assert.ok(url.includes('%23'))
  assert.ok(url.includes('%20'))
  assert.equal(url.includes('#'), false, 'a fragment must never reach the request line')
})

test('a protected path without a password answers 401 before any Graph or content request', async () => {
  installFetch(() => { throw new Error('unreachable') })
  for (const route of [raw, index]) {
    const res = await call(route, route === raw ? { path: '/private/a.bin' } : { path: '/private/a.bin', raw: 'true' })
    assert.equal(res.code, 401)
    assert.equal(res.headers['cache-control'], 'private, no-store')
  }
  assert.equal(calls.length, 0)
  assert.equal(fetchCalls.length, 0)
})

test('the small-file proxy uses the resolved URL and still refuses upstream cache directives', async () => {
  const { response } = contentResponse(302, PREAUTH)
  installFetch(response)
  replies.push({ id: 'f', size: 5 })
  replies.push(() => ({ headers: { 'cache-control': 'public', 'cdn-cache-control': 'public', 'content-type': 'text/plain' }, data: { pipe() {} } }))
  const res = await call(raw, { path: '/public.txt', proxy: 'true' })
  assert.equal(res.code, 200)
  assert.equal(res.headers['cache-control'], config.cacheControlHeader)
  assert.equal(res.headers['cdn-cache-control'], undefined)
  assert.equal(calls[1][1], PREAUTH, 'the proxy reads the resolved URL, not a guessed one')
})

test('a folder or stream-less item stays a 404 from /content, not an upstream fault', async () => {
  const { response, state } = contentResponse(404, null)
  installFetch(response)
  replies.push({ id: 'd', folder: { childCount: 2 } })
  const res = await call(raw, { path: '/folder' })
  assert.equal(res.code, 404)
  assert.equal(res.body.error, 'No download url found.')
  assert.equal(state.cancelled, 1)
})

test('a malformed, insecure or credential-bearing Location is refused instead of redirected', async () => {
  const bad = ['http://download.invalid/x', 'javascript:alert(1)', 'https://user:pass@download.invalid/x',
    'https://', '', 'not a url']
  for (const location of bad) {
    replies = []; fetchCalls = []
    const { response } = contentResponse(302, location)
    installFetch(response)
    replies.push({ id: 'f' })
    const res = await call(raw, { path: '/x.bin' })
    assert.equal(res.code, 502, 'Location: ' + location)
    assert.equal(res.body.code, 'upstream-unavailable')
    assert.equal(res.location, undefined, 'nothing may be redirected to an untrusted URL')
    assert.equal(res.headers['cache-control'], 'private, no-store')
  }
  // The same rule applies to a direct property value, so the fallback is not a bypass.
  for (const value of ['http://download.invalid/x', 'https://a:b@download.invalid/x', '  ']) {
    assert.equal(downloads.trustedHttpsUrl(value), null)
  }
  assert.equal(downloads.trustedHttpsUrl(PREAUTH), PREAUTH)
})

test('only the two path-addressed forms become a /content URL', () => {
  const drive = 'https://graph.invalid/v1.0/me/drive'
  // The two shapes this code actually builds, each keeping its addressing colon.
  assert.equal(downloads.contentEndpoint(drive + '/root'), drive + '/root/content')
  assert.equal(downloads.contentEndpoint(drive + '/root:/a/b.bin'), drive + '/root:/a/b.bin:/content')
})

test('an item-id URL or any other shape is refused before any request', async () => {
  const drive = 'https://graph.invalid/v1.0/me/drive'
  for (const url of [
    drive + '/items/0123456789ABCDEF!123',
    drive + '/items/1/content',
    drive + '/root/children',
    'https://evil.invalid/v1.0/me/drive/root:/a.bin',
    '',
  ]) {
    assert.throws(() => downloads.contentEndpoint(url), (error) => error.code === 'upstream-unavailable', JSON.stringify(url))
  }
  // The refusal happens before the transport, so a request count of 0 is the evidence.
  replies = []; fetchCalls = []
  installFetch(contentResponse(302, PREAUTH).response)
  await assert.rejects(
    () => downloads.resolveDownloadUrl(drive + '/items/0123456789ABCDEF!123', 'tok', ''),
    (error) => error.code === 'upstream-unavailable'
  )
  assert.equal(fetchCalls.length, 0, 'a refused address never leaves the runtime')
})

test('an unexpected 200 body, a rate limit or a server fault is an upstream fault', async () => {
  for (const status of [200, 204, 206, 429, 500, 502, 503]) {
    replies = []; fetchCalls = []
    const { response, state } = contentResponse(status, null)
    installFetch(response)
    replies.push({ id: 'f' })
    const res = await call(raw, { path: '/x.bin' })
    assert.equal(res.code, 502, 'status ' + status)
    assert.equal(res.body.code, 'upstream-unavailable')
    assert.equal(state.cancelled, 1, 'status ' + status + ' must release the body')
  }
})

test('an expired grant on /content answers 403, never a 404 or a redirect', async () => {
  for (const status of [401, 403]) {
    replies = []; fetchCalls = []
    const { response } = contentResponse(status, null)
    installFetch(response)
    replies.push({ id: 'f' })
    const res = await call(raw, { path: '/x.bin' })
    assert.equal(res.code, 403)
    assert.equal(res.body.code, 'authorization-required')
  }
})

test('an empty or null downloadUrl still falls back on both entry points', async () => {
  for (const provided of ['', '   ', null, undefined]) {
    for (const route of [raw, index]) {
      calls = []; replies = []; fetchCalls = []
      const { response } = contentResponse(302, PREAUTH)
      installFetch(response)
      replies.push({ id: 'f', '@microsoft.graph.downloadUrl': provided })
      const res = await call(route, route === raw ? { path: '/a.bin' } : { path: '/a.bin', raw: 'true' })
      assert.equal(res.code, 307, 'provided=' + JSON.stringify(provided))
      assert.equal(res.location, PREAUTH)
      assert.equal(calls.length, 1)
      assert.equal(fetchCalls.length, 1, 'an unusable value must not be redirected to')
    }
  }
})

test('the legacy raw branch maps Graph failures instead of a blanket 502', async () => {
  const cases = [
    { status: 403, code: 403, body: 'authorization-required' },
    { status: 401, code: 403, body: 'authorization-required' },
    { status: 500, code: 502, body: 'upstream-unavailable' },
    { status: 429, code: 502, body: 'upstream-unavailable' },
  ]
  for (const c of cases) {
    calls = []; replies = []; fetchCalls = []
    installFetch(() => { throw new Error('no content request expected') })
    replies.push(Object.assign(new Error('graph error'), { response: { status: c.status } }))
    const res = await call(index, { path: '/a.bin', raw: 'true' })
    assert.equal(res.code, c.code, 'status ' + c.status)
    assert.equal(res.body.code, c.body, 'status ' + c.status)
    assert.equal(res.headers['cache-control'], 'private, no-store')
    assert.equal(fetchCalls.length, 0)
  }
})

test('an AbortError is classified as an upstream fault (classification, not the 10 s expiry)', async () => {
  const faults = [
    Object.assign(new TypeError('fetch failed'), { name: 'TypeError' }),
    Object.assign(new Error('aborted'), { name: 'AbortError' }),
  ]
  for (const fault of faults) {
    replies = []; fetchCalls = []
    installFetch(fault)
    replies.push({ id: 'f' })
    const res = await call(raw, { path: '/x.bin' })
    assert.equal(res.code, 502)
    assert.equal(res.body.code, 'upstream-unavailable')
    assert.equal(res.location, undefined)
  }
  // A drive endpoint that is not HTTPS could carry the bearer token in clear text.
  const before = fetchCalls.length
  assert.equal(await downloads.resolveDownloadUrl('http://graph.invalid/v1.0/me/drive/root:/f', 'tok', undefined).then(() => null, (e) => e.code), 'upstream-unavailable')
  assert.equal(fetchCalls.length, before, 'an untrusted endpoint is rejected before any request')
})

test('the fetch double is removed after every test', () => {
  assert.equal(globalThis.fetch, realFetch)
})
