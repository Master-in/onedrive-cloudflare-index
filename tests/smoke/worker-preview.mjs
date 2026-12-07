#!/usr/bin/env node
/**
 * Native Workers smoke test for the local preview.
 *
 * Runs against `wrangler dev` serving this repo's own wrangler.jsonc on loopback.
 * No private environment variables, no custom proxy, no replacement ASSETS layer:
 * the point is to prove what the committed configuration actually serves.
 *
 * Asserted contract (see src/utils/apiErrors.ts):
 *   - `/` and `/zh-CN/` answer 200 with an HTML document whose lang matches the locale;
 *   - the JS bundle the homepage itself references is served with a non-empty body;
 *   - `/api/?path=/` answers with the setup-incomplete JSON: 503, error + code, no credentials.
 *
 * Exit code 0 only when every assertion holds. Diagnostics go to stderr and the
 * wrangler log is captured by the caller.
 */

import process from 'node:process'

const BASE = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:8787'
const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS || 5000)
const RETRIES = Number(process.env.SMOKE_RETRIES || 40)
const RETRY_DELAY_MS = Number(process.env.SMOKE_RETRY_DELAY_MS || 1500)

const failures = []
let checked = 0

function fail(message) {
  failures.push(message)
  process.stderr.write(`FAIL ${message}\n`)
}

function pass(message) {
  checked += 1
  process.stdout.write(`ok   ${message}\n`)
}

async function get(pathname) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetch(new URL(pathname, BASE), {
      redirect: 'manual',
      signal: controller.signal,
      headers: { accept: '*/*' },
    })
    const body = await response.text()
    return {
      status: response.status,
      contentType: response.headers.get('content-type') || '',
      body,
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Wait for the dev server: a page request that is not a connection error. */
async function waitForServer() {
  for (let attempt = 1; attempt <= RETRIES; attempt += 1) {
    try {
      await get('/')
      return true
    } catch (error) {
      if (attempt === RETRIES) {
        fail(`dev server never answered on ${BASE}: ${error && error.message}`)
        return false
      }
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS))
    }
  }
  return false
}

function assertHtml(label, result, lang) {
  if (result.status !== 200) return fail(`${label}: expected 200, got ${result.status}`)
  if (!/text\/html/i.test(result.contentType))
    return fail(`${label}: expected an HTML content-type, got "${result.contentType}"`)
  if (!/<html[^>]*lang="/i.test(result.body))
    return fail(`${label}: HTML document has no lang attribute`)
  const actual = (result.body.match(/<html[^>]*lang="([^"]*)"/i) || [])[1]
  if (lang && actual !== lang)
    return fail(`${label}: expected lang="${lang}", got "${actual}"`)
  pass(`${label}: 200 ${result.contentType} lang=${actual || 'n/a'}`)
}

/** Collect same-origin script URLs that the served document itself asks for. */
function scriptSources(html) {
  const found = []
  const pattern = /<script[^>]+src="([^"]+)"/gi
  let match
  while ((match = pattern.exec(html)) !== null) {
    const src = match[1]
    if (src.startsWith('/_next/static/')) found.push(src)
  }
  return found
}

async function main() {
  if (!(await waitForServer())) return finish()

  const root = await get('/')
  assertHtml('/', root, null)

  const zh = await get('/zh-CN/')
  assertHtml('/zh-CN/', zh, 'zh-CN')

  const bundles = scriptSources(zh.body || root.body)
  if (bundles.length === 0) {
    fail('homepage references no /_next/static/ script at all')
  } else {
    const bundle = await get(bundles[0])
    const bytes = Buffer.byteLength(bundle.body, 'utf8')
    if (bundle.status !== 200) fail(`${bundles[0]}: expected 200, got ${bundle.status}`)
    else if (bytes === 0) fail(`${bundles[0]}: empty body`)
    // A JS chunk must not fall back to the HTML shell: that is exactly the failure this
    // smoke test exists to catch. octet-stream is tolerated because asset servers differ on
    // whether they derive a script MIME; HTML, JSON or an image here is a bug.
    else if (!/javascript|ecmascript|octet-stream/i.test(bundle.contentType))
      fail(`${bundles[0]}: unexpected content-type "${bundle.contentType || 'none'}" for a JS chunk`)
    else pass(`${bundles[0]}: 200 ${bundle.contentType} ${bytes} bytes`)
  }

  const api = await get('/api/?path=/')
  if (api.status !== 503) {
    fail(`/api/?path=/: expected 503 setup-incomplete, got ${api.status}`)
  } else {
    let payload
    try {
      payload = JSON.parse(api.body)
    } catch {
      payload = null
    }
    if (!payload || payload.code !== 'setup-incomplete')
      fail(`/api/?path=/: expected JSON {"code":"setup-incomplete"}, got ${api.body.slice(0, 160)}`)
    else if (typeof payload.error !== 'string' || payload.error.length === 0)
      fail('/api/?path=/: JSON payload has no error message')
    else if (/access_token|refresh_token|client_secret|redis:\/\//i.test(api.body))
      fail('/api/?path=/: JSON payload leaks configuration or credentials')
    else pass(`/api/?path=/: 503 setup-incomplete "${payload.error}"`)
  }

  finish()
}

function finish() {
  if (failures.length > 0) {
    process.stderr.write(`\n${failures.length} assertion(s) failed, ${checked} passed\n`)
    process.exitCode = 1
    return
  }
  process.stdout.write(`\n${checked} assertion(s) passed\n`)
  process.exitCode = 0
}

await main()
