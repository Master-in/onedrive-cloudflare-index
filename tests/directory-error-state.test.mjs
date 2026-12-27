/**
 * Regression: a directory request that fails with a 5xx/HTML body must NOT be
 * rendered as "four-oh-four", and the upstream payload must never be echoed back.
 *
 * Run: node tests/directory-error-state.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const swc = await import('next/dist/build/swc/index.js')
globalThis.__siteConfig = {
  baseDirectory: '/Public',
  maxItems: 100,
  kvPrefix: '',
  protectedRoutes: ['/private'],
  userPrincipalName: 'owner@example.invalid',
  title: 'Test',
}
globalThis.__apiConfig = {
  driveApi: 'https://graph.invalid/v1.0/me/drive',
  authApi: 'https://login.invalid/token',
  cacheControlHeader: 's-maxage=60',
  clientId: 'fixture',
  redirectUri: 'http://localhost',
  scope: 'User.Read',
}
const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
const STUBS = {
  'next/link':
    'export default function Link(p){const {href,children,...r}=p;return globalThis.React.createElement("a",{href:typeof href==="string"?href:"#",...r},children)}',
  'next/router':
    'export const useRouter=()=>({asPath:"/",pathname:"/",query:{},push(){},reload(){}});export default {useRouter}',
  'react-i18next':
    'export const useTranslation=()=>({t:(k)=>k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  '@fortawesome/react-fontawesome': 'export const FontAwesomeIcon=()=>null',
  'crypto-js/sha256': 'export default x=>String(x)',
}

registerHooks({
  resolve(id, ctx, next) {
    if (STUBS[id]) return stub(STUBS[id])
    if (id.endsWith('/site.config')) return stub('export default globalThis.__siteConfig')
    if (id.endsWith('/api.config')) return stub('export default globalThis.__apiConfig')
    if (id.endsWith('.css')) return stub('export default new Proxy({},{get:(_,k)=>String(k)})')
    if (id.startsWith('.') && !/\.[a-z]+$/i.test(id)) {
      const p = fileURLToPath(new URL(id, ctx.parentURL))
      for (const ext of ['.ts', '.tsx', '.js', '.json']) {
        try {
          readFileSync(p + ext)
          id += ext
          break
        } catch {}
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

const { classifyDirectoryError } = await import('../src/utils/requestError.ts')
const DirectoryErrorState = (await import('../src/components/DirectoryErrorState.tsx')).default

// The exact shape a Next/Vercel gateway returns when the function itself blows up.
const HTML_500 =
  '<!DOCTYPE html><html><head><title>500: Internal Server Error</title></head>' +
  '<body><h1>Internal Server Error</h1><p>An internal server error occurred.</p></body></html>'

const render = err => renderToStaticMarkup(React.createElement(DirectoryErrorState, { error: err, onRetry: () => {} }))

test('an HTML 500 is classified as a server failure, not as not-found', () => {
  const err = classifyDirectoryError({ status: 500, message: HTML_500 })
  assert.equal(err.kind, 'server')
  assert.equal(err.status, 500)
  assert.equal(err.retryable, true)
})

test('the classified error never carries the upstream payload', () => {
  const err = classifyDirectoryError({ status: 503, message: HTML_500 })
  const serialized = JSON.stringify(err)
  assert.ok(!serialized.includes('<'), 'no markup may survive into the error model')
  assert.ok(!serialized.includes('Internal Server Error'), 'no upstream wording may survive')
})

test('rendering an HTML 500 never echoes markup or the word four-oh-four', () => {
  const html = render(classifyDirectoryError({ status: 500, message: HTML_500 }))
  assert.ok(!html.includes('<h1>'), 'upstream HTML must not reach the DOM')
  assert.ok(!html.includes('Internal Server Error'), 'upstream HTML must not reach the DOM')
  assert.ok(!html.includes('four-oh-four'), 'a 500 is not a 404')
  assert.ok(!html.includes('[object Object]'))
})

test('a genuine 404 is the only case shown as not-found', () => {
  const err = classifyDirectoryError({ status: 404, message: { error: { code: 'itemNotFound' } } })
  assert.equal(err.kind, 'not-found')
  assert.equal(err.retryable, false)
  const html = render(err)
  assert.match(html, /data-error-kind="not-found"/, 'the 404 copy should be used')
})

test('a transport failure (no response) is network, retryable, and safe', () => {
  const err = classifyDirectoryError({ status: undefined, message: undefined, code: 'ERR_NETWORK', request: {} })
  assert.equal(err.kind, 'network')
  assert.equal(err.retryable, true)
  const html = render(err)
  assert.ok(!html.includes('undefined'), 'no "undefined" may leak into the UI')
  assert.ok(!html.includes('null'))
})

test('401 and 403 keep their own kinds so auth and setup flows survive', () => {
  assert.equal(classifyDirectoryError({ status: 401 }).kind, 'unauthorized')
  assert.equal(classifyDirectoryError({ status: 403 }).kind, 'forbidden')
})

test('the API setup codes are their own kind, not a generic server failure', () => {
  // Both answer 503, so the status ladder alone would flatten them into 'server' - retryable and
  // blaming the wrong thing. The stable code carried up from the response body is what separates
  // "this deployment is missing a secret or REDIS_URL" from "something broke".
  for (const apiCode of ['setup-incomplete', 'storage-unavailable']) {
    const err = classifyDirectoryError({ status: 503, apiCode })
    assert.equal(err.kind, 'setup', apiCode + ' must be setup')
    assert.equal(err.retryable, false, apiCode + ' is not fixed by retrying')
    assert.equal(err.apiCode, apiCode)
  }
})

test('a setup failure renders setup copy and offers the setup guide, not a retry', () => {
  const html = render(classifyDirectoryError({ status: 503, apiCode: 'setup-incomplete' }))
  assert.match(html, /data-error-kind="setup"/)
  assert.match(html, /setup guide/i, 'the visitor needs a way to reach the checklist')
  assert.doesNotMatch(html, /Try again/, 'retrying cannot supply a missing variable')
})

test('a plain 503 without a setup code is still a retryable server failure', () => {
  // The distinction must not swallow a genuine upstream 503 that never claimed to be a setup state.
  const err = classifyDirectoryError({ status: 503, message: HTML_500 })
  assert.equal(err.kind, 'server')
  assert.equal(err.retryable, true)
})

test('nonsense errors degrade to unknown instead of throwing', () => {
  for (const value of [undefined, null, 'boom', 42, new Error('x')]) {
    const err = classifyDirectoryError(value)
    assert.equal(err.kind, 'unknown')
    assert.equal(err.retryable, true)
  }
})

test('FileListing routes every non-auth failure through the classifier', () => {
  const source = readFileSync(fileURLToPath(new URL('../src/components/FileListing.tsx', import.meta.url)), 'utf8')
  // The old bug: every non-401/403 failure was a 404 with the raw payload printed.
  assert.doesNotMatch(
    source,
    /JSON\.stringify\(error\.message\)/,
    'the upstream payload must never be stringified into the UI'
  )
  assert.doesNotMatch(source, /error\.status === 401/, 'status handling must go through classifyDirectoryError')
  assert.match(
    source,
    /classifyDirectoryError\(error\)/,
    'FileListing must classify the error before choosing a surface'
  )
  assert.match(source, /<DirectoryErrorState/, 'FileListing must render the dedicated error surface')
  assert.match(source, /<Auth redirect=\{path\} \/>/, 'the password flow must survive')
})

test('retry is offered only for retryable failures', () => {
  const serverHtml = render(classifyDirectoryError({ status: 500, message: HTML_500 }))
  assert.ok(serverHtml.includes('Try again'), 'server failures must offer a retry')
  const notFound = render(classifyDirectoryError({ status: 404 }))
  assert.ok(!notFound.includes('Try again'), 'a 404 must not pretend a retry helps')
})
