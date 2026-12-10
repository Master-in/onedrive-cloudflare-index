import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

import './helpers/typescriptLoader.mjs'

// Imported after the loader so the module arrives through an explicit module format; a static
// .ts import would be linked before any hook exists and make Node guess the package type.
const { checkCallbackUrl, describeOAuthStatus, submitRedirectUrl, OAUTH_ENDPOINT } = await import(
  '../src/utils/oauthSetup.ts'
)

// The same fake surface the backend suite uses, so the wizard's client helpers and the
// real /api/oauth handler are exercised against one protocol with no sockets.
const http = {}, counters = {}, db = new Map()
const config = { driveApi: 'https://graph.invalid/v1.0/me/drive', authApi: 'https://login.invalid/common/oauth2/v2.0/token',
  cacheControlHeader: 's-maxage=60', clientId: 'fixture', redirectUri: 'http://localhost:3000/api/callback', scope: 'User.Read Files.Read offline_access' }
const site = { baseDirectory: '/Shared root', maxItems: 100, kvPrefix: 'test:', protectedRoutes: [], userPrincipalName: 'owner@example.invalid' }
class FakeRedis {
  async mget(...keys) { counters.reads++; return keys.map(k => db.get(k) ?? null) }
  multi() { return this }
  set(k, v) { db.set(k, v); return this }
  async exec() { counters.writes++; return [[null, 'OK'], [null, 'OK']] }
}
Object.assign(globalThis, { graphFixtures: { http, FakeRedis, config, site } })
const modules = {
  axios: 'export default globalThis.graphFixtures.http', ioredis: 'export default globalThis.graphFixtures.FakeRedis',
  cors: 'export default () => (_req, _res, next) => next()',
}
registerHooks({ resolve(id, ctx, next) {
  let code = modules[id]
  if (id.endsWith('/api.config')) code = 'export default globalThis.graphFixtures.config; export const {driveApi, cacheControlHeader}=globalThis.graphFixtures.config'
  if (id.endsWith('/site.config')) code = 'export default globalThis.graphFixtures.site'
  if (code) return { url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true }
  if (id.startsWith('.') && !id.endsWith('.ts')) id += '.ts'
  return next(id, ctx)
} })
const oauth = await import('../src/pages/api/oauth.ts')

let calls, replies
function reset() {
  calls = []; replies = []; db.clear(); counters.reads = counters.writes = 0
  process.env.REDIS_URL = 'redis://unused.invalid'
  process.env.MS_CLIENT_SECRET = 'test-only'
  process.env.NEXT_PUBLIC_USER_PRINCIPLE_NAME = site.userPrincipalName
  for (const method of ['get', 'post']) {
    http[method] = async (...args) => {
      calls.push([method, ...args])
      assert.ok(replies.length, 'Unexpected HTTP call')
      const reply = replies.shift()
      if (reply instanceof Error) throw reply
      return { data: typeof reply === 'function' ? reply(...args) : reply }
    }
  }
}

async function startFlow() {
  const res = { headers: {}, code: 200, setHeader(k, v) { this.headers[k.toLowerCase()] = v },
    status(n) { this.code = n; return this }, json(x) { this.body = x }, send(x) { this.body = x },
    end() {}, redirect(code, url) { this.location = url ?? code; this.code = url ? code : 307 } }
  await oauth.default({ method: 'GET', query: {}, headers: {}, cookies: {} }, res)
  const [name, value] = res.headers['set-cookie'].split(';')[0].split('=')
  return { code: res.code, location: res.location, cookie: { [name]: value }, state: new URL(res.location).searchParams.get('state') }
}

/** The wizard does exactly this: paste the redirect, validate it, POST it to the same endpoint. */
async function wizardFetch(cookie, callbackUrl) {
  return async (input, init) => {
    assert.equal(input, OAUTH_ENDPOINT)
    assert.equal(init.method, 'POST')
    assert.equal(init.credentials, 'same-origin')
    const res = { headers: {}, code: 200, setHeader(k, v) { this.headers[k.toLowerCase()] = v },
      status(n) { this.code = n; return this }, json(x) { this.body = x }, send(x) { this.body = x },
      end() {}, redirect(code, url) { this.code = url ? code : 307 } }
    const body = JSON.parse(init.body)
    await oauth.default({ method: 'POST', query: {}, headers: {}, cookies: cookie, body }, res)
    return { status: res.code, ok: res.code < 400 }
  }
}

test('step 2 accepts only an address this deployment could have received', () => {
  const redirect = config.redirectUri
  assert.equal(checkCallbackUrl(`${redirect}?code=abc&state=xyz`, redirect).ok, true)
  for (const [input, problem] of [
    ['', 'malformed'],
    ['not a url', 'malformed'],
    ['https://evil.invalid/api/callback?code=abc&state=xyz', 'origin'],
    [`${redirect}/elsewhere?code=abc&state=xyz`, 'origin'],
    [`${redirect}?state=xyz`, 'code'],
    [`${redirect}?code=abc`, 'state'],
  ]) {
    const result = checkCallbackUrl(input, redirect)
    assert.equal(result.ok, false, input)
    assert.equal(result.problem, problem, input)
  }
})

test('GET starts the flow, and the wizard POST completes it through the very same handler', async () => {
  reset()
  const start = await startFlow()
  assert.equal(start.code, 302)
  assert.match(start.location, /login\.invalid\/common\/oauth2\/v2\.0\/authorize/)
  assert.equal(calls.length, 0, 'starting the flow must not contact Microsoft')

  const callback = `${config.redirectUri}?code=fixture&state=${start.state}`
  assert.equal(checkCallbackUrl(callback, config.redirectUri).ok, true)

  replies.push({ expires_in: 3600, access_token: 'access-fixture', refresh_token: 'refresh-fixture' })
  replies.push({ userPrincipalName: 'owner@example.invalid' })
  const outcome = await submitRedirectUrl(callback, await wizardFetch(start.cookie, callback))
  assert.equal(outcome.ok, true)
  assert.equal(calls.length, 2, 'one token request and one owner check')
  assert.equal(db.get('test:access_token'), 'access-fixture')
  assert.equal(outcome.message, null, 'success must not echo any value')
})

test('the wizard distinguishes refusal kinds without leaking the reason payload', async () => {
  reset()
  const start = await startFlow()
  const callback = `${config.redirectUri}?code=fixture&state=${start.state}`

  // A different owner: 403, one token call, one owner call, nothing stored.
  replies.push({ expires_in: 3600, access_token: 'a', refresh_token: 'r' })
  replies.push({ userPrincipalName: 'someone-else@example.invalid' })
  const foreign = await submitRedirectUrl(callback, await wizardFetch(start.cookie, callback))
  assert.equal(foreign.ok, false); assert.equal(foreign.status, 403)
  assert.equal(counters.writes, 0)
  assert.equal(describeOAuthStatus(403).message.match(/owner/) !== null, true)

  // A callback whose state does not match this flow: 400, and Microsoft is never contacted.
  calls.length = 0
  const wrongState = `${config.redirectUri}?code=fixture&state=not-the-issued-state`
  const mismatched = await submitRedirectUrl(wrongState, await wizardFetch(start.cookie, wrongState))
  assert.equal(mismatched.ok, false); assert.equal(mismatched.status, 400); assert.equal(calls.length, 0)

  // Missing server configuration is reported as its own state, not as success.
  delete process.env.MS_CLIENT_SECRET
  const misconfigured = await submitRedirectUrl(callback, await wizardFetch(start.cookie, callback))
  assert.equal(misconfigured.ok, false); assert.equal(misconfigured.status, 503)
  assert.match(String(misconfigured.message), /not configured/)
})

test('the wizard never calls the retired browser flow: POST /api is not on its path', async () => {
  reset()
  const start = await startFlow()
  const callback = `${config.redirectUri}?code=fixture&state=${start.state}`
  const seen = []
  replies.push({ expires_in: 3600, access_token: 'a', refresh_token: 'r' })
  replies.push({ userPrincipalName: 'owner@example.invalid' })
  const fetchImpl = await wizardFetch(start.cookie, callback)
  await submitRedirectUrl(callback, async (input, init) => { seen.push(String(input)); return fetchImpl(input, init) })
  assert.deepEqual(seen, [OAUTH_ENDPOINT])
  assert.equal(seen.includes('/api'), false)
  assert.equal(OAUTH_ENDPOINT, '/api/oauth')
})

test('a network failure is surfaced to the installer instead of a silent success', async () => {
  const outcome = await submitRedirectUrl('http://localhost:3000/api/callback?code=c&state=s', async () => { throw new Error('offline') })
  assert.equal(outcome.ok, false); assert.equal(outcome.status, 0)
  assert.match(String(outcome.message), /Could not reach the server/)
})
