/**
 * Cross-layer regression: what a visitor actually sees when a directory request fails.
 *
 * The two existing suites test the halves in isolation: tests/api-errors.test.mjs checks the
 * JSON body a route returns, and tests/directory-error-state.test.mjs checks the classifier and
 * the rendered surface given a hand-built error. Neither proves the halves fit together, so this
 * suite runs the real chain:
 *
 *   /api handler (real code, fake Redis + fake Graph)  ->  fetchWithSWR.fetcher
 *     ->  classifyDirectoryError  ->  DirectoryErrorState render
 *
 * Offline only: no network, no credentials, no production endpoints.
 * Run: node --test tests/directory-fetch-to-render.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const swc = await import('next/dist/build/swc/index.js')

const site = {
  baseDirectory: '/Shared root',
  maxItems: 100,
  kvPrefix: 'test:',
  protectedRoutes: ['/private'],
  userPrincipalName: 'owner@example.invalid',
  title: 'Fixture',
}
const config = {
  driveApi: 'https://graph.invalid/v1.0/me/drive',
  authApi: 'https://login.invalid/common/oauth2/v2.0/token',
  cacheControlHeader: 'max-age=0, s-maxage=60',
  listingCacheControlHeader: 'max-age=0, s-maxage=300',
  lyricsCacheControlHeader: 'max-age=0, s-maxage=86400',
  clientId: 'fixture',
  redirectUri: 'http://localhost',
  scope: 'User.Read Files.Read offline_access',
}

// One object serves as both the route's and the client fetcher's axios double.
const http = {}
const db = new Map()
const counters = { reads: 0, writes: 0, graphs: 0 }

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
globalThis.__siteConfig = site
globalThis.__apiConfig = config

const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
const STUBS = {
  axios: 'export default globalThis.graphFixtures.http',
  ioredis: 'export default class Redis { constructor(...a) { return new globalThis.graphFixtures.FakeRedis(...a) } }',
  cors: 'export default () => (_req, _res, next) => next()',
  'crypto-js/sha256': 'export default x => String(x)',
  'swr/infinite': 'export default function useSWRInfinite() { return { data: undefined, error: undefined, size: 0, setSize() {}, mutate() {} } }',
  'next/link': 'export default function Link(p){const {href,children,...r}=p;return globalThis.React.createElement("a",{href:typeof href==="string"?href:"#",...r},children)}',
  'next/router': 'export const useRouter=()=>({asPath:"/",pathname:"/",query:{},push(){},reload(){}});export default {useRouter}',
  'react-i18next': 'export const useTranslation=()=>({t:(k)=>k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  '@fortawesome/react-fontawesome': 'export const FontAwesomeIcon=()=>null',
}

registerHooks({
  resolve(id, ctx, next) {
    if (STUBS[id]) return stub(STUBS[id])
    if (id.endsWith('/site.config')) return stub('export default globalThis.__siteConfig')
    if (id.endsWith('/api.config')) return stub('export default globalThis.__apiConfig; export const {driveApi, cacheControlHeader, listingCacheControlHeader, lyricsCacheControlHeader}=globalThis.__apiConfig')
    if (id.endsWith('.css')) return stub('export default new Proxy({},{get:(_,k)=>String(k)})')
    if (id === '.') return next('./index.ts', ctx)
    if (id.startsWith('.') && !/\.[a-z]+$/i.test(id)) {
      const base = fileURLToPath(new URL(id, ctx.parentURL))
      for (const ext of ['.ts', '.tsx', '.js', '.json']) {
        try { readFileSync(base + ext); return next(id + ext, ctx) } catch {}
      }
    }
    return next(id, ctx)
  },
  load(url, ctx, next) {
    if (url.startsWith('file:') && /\.(tsx|ts)$/.test(url)) {
      const path = fileURLToPath(url)
      const out = swc.transformSync(readFileSync(path, 'utf8'), {
        filename: path,
        jsc: {
          parser: { syntax: 'typescript', tsx: path.endsWith('.tsx') },
          transform: { react: { runtime: 'automatic' } },
          target: 'es2022',
        },
        module: { type: 'es6' },
      })
      return { format: 'module', source: out.code, shortCircuit: true }
    }
    return next(url, ctx)
  },
})

const React = (await import('react')).default
globalThis.React = React
const { renderToStaticMarkup } = await import('react-dom/server')

// The real production modules under test.
const route = await import('../src/pages/api/index.ts')
const { fetcher } = await import('../src/utils/fetchWithSWR.ts')
const { classifyDirectoryError } = await import('../src/utils/requestError.ts')
const DirectoryErrorState = (await import('../src/components/DirectoryErrorState.tsx')).default

function makeRes() {
  return {
    headers: {}, code: 200, sent: false, headersSent: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v },
    status(n) { this.code = n; return this },
    json(x) { this.body = x; this.sent = true; this.headersSent = true; return this },
    send(x) { this.body = x; this.sent = true; this.headersSent = true; return this },
    end() { this.sent = true; this.headersSent = true },
    redirect(code, url) { this.location = url ?? code; this.code = url ? code : 307; this.sent = true; this.headersSent = true },
  }
}

function reset() {
  db.clear(); counters.reads = counters.writes = counters.graphs = 0
  globalThis.graphFixtures.mode = 'ok'
  process.env.REDIS_URL = 'redis://unused.invalid'
  process.env.MS_CLIENT_SECRET = 'test-only'
  process.env.NEXT_PUBLIC_USER_PRINCIPLE_NAME = site.userPrincipalName
  http.get = async () => { counters.graphs++; return { data: { value: [] } } }
  http.post = async () => { return { data: { value: [] } } }
}

/** Run the real handler and report what it wrote. */
async function requestDirectory(query) {
  const res = makeRes()
  const escaped = await route.default({ method: 'GET', query, headers: {}, cookies: {} }, res).then(() => null, e => e)
  return { res, escaped }
}

/**
 * Stand in for the browser: axios rejects with response.{status,data}, and the real
 * fetcher converts exactly that into the value SWR hands to the component.
 */
async function throughFetcher(response) {
  if (response.code >= 400) {
    http.get = async () => { throw { response: { status: response.code, data: response.body } } }
  } else {
    http.get = async () => ({ data: response.body })
  }
  return fetcher(['/api/?path=/']).then(data => ({ data, error: null }), error => ({ data: null, error }))
}

function renderFor(error) {
  return renderToStaticMarkup(React.createElement(DirectoryErrorState, { error, onRetry: () => {} }))
}

const BAD_IN_RENDER = ['<!DOCTYPE', '<html', '<h1>', 'Internal Server Error', 'four-oh-four', '[object Object]', 'tenant-id', 'ECONNREFUSED']

function assertCleanSurface(html, label) {
  for (const needle of BAD_IN_RENDER) {
    assert.equal(html.includes(needle), false, label + ' must not render ' + needle)
  }
  assert.equal(html.includes('undefined'), false, label + ' must not render undefined')
}

test('a Redis outage reaches the visitor as a server fault, never as a 404 or raw HTML', async () => {
  reset()
  globalThis.graphFixtures.mode = 'unreachable'
  const { res, escaped } = await requestDirectory({ path: '/' })
  assert.equal(escaped, null, 'the handler must not throw: Next would answer with its HTML 500 page')
  assert.equal(res.code, 503)
  assert.equal(typeof res.body, 'object', 'the failure body must be JSON, not an HTML error page')
  assert.deepEqual(Object.keys(res.body).sort(), ['code', 'error'])
  assert.equal(res.body.code, 'storage-unavailable')
  assert.equal(res.headers['cache-control'], 'private, no-store', 'a failure must never be cached')
  assert.equal(counters.graphs, 0, 'a storage fault must not be retried against Graph')

  const { error } = await throughFetcher(res)
  const classified = classifyDirectoryError(error)
  // storage-unavailable is a setup state now: the deployment is pointing at a Redis it cannot reach,
  // and retrying the same request cannot fix that. It is reported as setup so the UI sends the
  // visitor to the checklist instead of offering a retry.
  assert.equal(classified.kind, 'setup')
  assert.equal(classified.status, 503)
  assert.equal(classified.retryable, false)
  assert.equal(classified.apiCode, 'storage-unavailable')
  const html = renderFor(classified)
  assert.match(html, /data-error-kind="setup"/)
  assertCleanSurface(html, 'a storage outage')
})

test('a missing REDIS_URL is the setup state, not a directory fault', async () => {
  reset()
  delete process.env.REDIS_URL
  const { res, escaped } = await requestDirectory({ path: '/' })
  assert.equal(escaped, null)
  assert.equal(res.code, 503)
  assert.equal(res.body.code, 'setup-incomplete')
  const { error } = await throughFetcher(res)
  const classified = classifyDirectoryError(error)
  // setup, not server: the code separates "this deployment is missing REDIS_URL" from a genuine
  // upstream fault, which is what lets the UI offer the setup guide instead of a pointless retry.
  assert.equal(classified.kind, 'setup', 'a missing configuration is the setup state')
  assert.equal(classified.retryable, false)
  assertCleanSurface(renderFor(classified), 'a setup fault')
})

test('a Graph 500 becomes a server fault and its body is never shown', async () => {
  reset()
  db.set('test:access_token', 'tok')
  http.get = async () => {
    counters.graphs++
    throw Object.assign(new Error('boom'), { response: { status: 500, data: { leaked: 'tenant-id' } } })
  }
  const { res, escaped } = await requestDirectory({ path: '/' })
  assert.equal(escaped, null)
  assert.equal(res.code, 502)
  assert.equal(res.body.code, 'upstream-unavailable')
  assert.equal(JSON.stringify(res.body).includes('tenant-id'), false)

  const { error } = await throughFetcher(res)
  const classified = classifyDirectoryError(error)
  assert.equal(classified.kind, 'server')
  assertCleanSurface(renderFor(classified), 'an upstream 500')
})

test('a genuine 404 stays a 404 and is the only case shown as not-found', async () => {
  reset()
  db.set('test:access_token', 'tok')
  http.get = async () => { counters.graphs++; throw Object.assign(new Error('nf'), { response: { status: 404, data: { error: { code: 'itemNotFound' } } } }) }
  const { res } = await requestDirectory({ path: '/missing' })
  assert.equal(res.code, 404)
  assert.equal(res.body.code, 'not-found')

  const { error } = await throughFetcher(res)
  const classified = classifyDirectoryError(error)
  assert.equal(classified.kind, 'not-found')
  assert.equal(classified.retryable, false, 'a missing folder must not be offered a retry loop')
  const html = renderFor(classified)
  assert.match(html, /data-error-kind="not-found"/)
  assertCleanSurface(html, 'a real 404')
})

test('401 keeps the password prompt and 403 keeps the setup redirect', async () => {
  reset()
  db.set('test:access_token', 'tok')
  const protectedRes = (await requestDirectory({ path: '/private' })).res
  assert.equal(protectedRes.code, 401, 'a protected folder without a token must not be a 404')
  const passwordError = classifyDirectoryError((await throughFetcher(protectedRes)).error)
  assert.equal(passwordError.kind, 'unauthorized', 'the Auth prompt must still recognise this')

  reset()
  const setupRes = (await requestDirectory({ path: '/' })).res
  assert.equal(setupRes.code, 403)
  assert.equal(setupRes.body.code, 'authorization-required')
  const setupError = classifyDirectoryError((await throughFetcher(setupRes)).error)
  assert.equal(setupError.kind, 'forbidden', 'the wizard redirect must still recognise this')
})

test('a healthy directory is unchanged end to end', async () => {
  reset()
  db.set('test:access_token', 'tok')
  // A real child of a children collection carries a facet: a file has 'file', a folder has
  // 'folder'. An item with neither is what Graph sends for Personal Vault, which the API hides.
  const body = { value: [{ name: 'notes.txt', size: 12, file: { mimeType: 'text/plain' } }], '@odata.nextLink': 'https://graph.invalid/next?$skiptoken=abc' }
  http.get = async () => { counters.graphs++; return { data: body } }
  const { res, escaped } = await requestDirectory({ path: '/' })
  assert.equal(escaped, null)
  assert.equal(res.code, 200)
  assert.equal(res.body.code, undefined, 'a success must not carry an error code')
  assert.equal(res.body.folder.value[0].name, 'notes.txt')
  assert.equal(res.body.next, encodeURIComponent('abc'), 'the client only ever sees a query-safe token')
  // The listing route carries its own, longer freshness window.
  assert.equal(res.headers['cache-control'], config.listingCacheControlHeader)

  const { data, error } = await throughFetcher(res)
  assert.equal(error, null)
  assert.deepEqual(data, res.body, 'the fetcher must hand the listing straight through')
  assert.equal(classifyDirectoryError(undefined).kind, 'unknown', 'unreachable, but the classifier stays total')
})

test('every data route answers JSON for a storage outage, never an HTML 500', async () => {
  reset()
  const modules = [
    ['index', route, { path: '/' }],
    ['raw', await import('../src/pages/api/raw.ts'), { path: '/f' }],
    ['item', await import('../src/pages/api/item.ts'), { id: 'x' }],
    ['search', await import('../src/pages/api/search.ts'), { q: 'doc' }],
    ['thumbnail', await import('../src/pages/api/thumbnail.ts'), { path: '/f' }],
  ]
  for (const [name, mod, query] of modules) {
    globalThis.graphFixtures.mode = 'unreachable'
    const res = makeRes()
    const escaped = await mod.default({ method: 'GET', query, headers: {}, cookies: {} }, res).then(() => null, e => e)
    assert.equal(escaped, null, name + ' must not throw')
    assert.equal(res.code, 503, name + ' must report a server-side outage')
    assert.equal(typeof res.body, 'object', name + ' must answer JSON')
    assert.equal(res.body.code, 'storage-unavailable')
    const html = renderFor(classifyDirectoryError({ status: res.code, message: res.body }))
    assertCleanSurface(html, name)
  }
})
