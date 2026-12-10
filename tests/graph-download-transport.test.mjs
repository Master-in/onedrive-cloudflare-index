import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { createServer } from 'node:http'

import './helpers/typescriptLoader.mjs'

// The resolver's transport behaviour, observed on a real socket instead of a Response
// double: the resolver must not follow the redirect it receives, the body of that answer
// must not be streamed into this runtime, and the bearer token must only ever reach the
// configured Graph origin.
//
// The single substitution is a transport wrapper: the configured (https) Graph origin and
// the preauthenticated download host are mapped onto a loopback server at the fetch call
// site. Production code still sees the https URLs it validates; every other part of the
// request (method, redirect mode, headers, signal) reaches the platform fetch unchanged.
//
// The redirect control below deliberately bypasses that wrapper: it has to be followed by
// the platform's own fetch for the comparison to mean anything.

const config = { driveApi: 'https://graph.invalid/v1.0/me/drive', cacheControlHeader: 's-maxage=60' }
Object.assign(globalThis, { graphFixtures: { config } })
registerHooks({
  resolve(id, ctx, next) {
    if (id.endsWith('/api.config')) {
      return {
        url:
          'data:text/javascript,' +
          encodeURIComponent(
            'export default globalThis.graphFixtures.config; export const {driveApi, cacheControlHeader}=globalThis.graphFixtures.config'
          ),
        shortCircuit: true,
      }
    }
    // Source files are TypeScript with extensionless relative imports.
    if (id === '.') id = './index.ts'
    else if (id.startsWith('.') && !id.endsWith('.ts')) id += '.ts'
    return next(id, ctx)
  },
})

const { resolveDownloadUrl } = await import('../src/utils/graphDownload.ts')

const PREAUTH = 'https://download.invalid/preauth/abc?tempauth=1'
const CHUNK = Buffer.alloc(64 * 1024, 0x61)
const BIG_CHUNKS = 256 // 16 MiB: an item that must never be pulled into this runtime

let requests = []
let downloadHostHits = 0
let bytesWritten = 0
let bigClosedEarly = null
let origin = ''

const server = createServer((req, res) => {
  const url = req.url ?? ''
  requests.push({ method: req.method, url, authorization: req.headers.authorization })
  const path = url.split('?')[0]

  if (path.startsWith('/media/')) {
    downloadHostHits++
    res.writeHead(200, { 'content-type': 'application/octet-stream' })
    res.end('media body')
    return
  }
  if (path.endsWith('/missing.bin:/content')) {
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":{"code":"itemNotFound"}}')
    return
  }
  if (path.endsWith('/loop.bin:/content')) {
    // An absolute, reachable target: only the redirect mode decides whether it is used.
    res.writeHead(302, { Location: origin + '/media/loop' })
    res.end()
    return
  }
  if (path.endsWith('/expired.bin:/content')) {
    res.writeHead(401)
    res.end()
    return
  }
  if (path.endsWith('/big.mp4:/content')) {
    // A redirect that also carries a body: a follower would download all of it.
    let written = 0
    bigClosedEarly = false
    res.writeHead(302, { Location: PREAUTH, 'content-type': 'application/octet-stream' })
    res.flushHeaders()
    res.on('close', () => {
      bigClosedEarly = written < CHUNK.length * BIG_CHUNKS
    })
    void (async () => {
      try {
        for (let i = 0; i < BIG_CHUNKS; i++) {
          if (res.destroyed || res.writableEnded) return
          written += CHUNK.length
          bytesWritten = written
          if (!res.write(CHUNK)) {
            await new Promise((resolve) => {
              res.once('drain', resolve)
              res.once('close', resolve)
            })
          }
        }
        if (!res.destroyed) res.end()
      } catch {
        // A peer that goes away mid-write is the expected outcome of this fixture.
      } finally {
        if (!res.writableEnded && !res.destroyed) res.destroy()
      }
    })()
    return
  }
  res.writeHead(302, { Location: PREAUTH })
  res.end()
})

const realFetch = globalThis.fetch
// Set to a dead loopback origin by the refusal test; otherwise the fixture server is used.
let mapOrigin = null
// Test-only transport: same request, different socket.
function toLoopback(url) {
  const parsed = new URL(String(url))
  if (parsed.hostname === 'graph.invalid' || parsed.hostname === 'download.invalid') {
    return (mapOrigin ?? origin) + parsed.pathname + parsed.search
  }
  return String(url)
}

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = 'http://127.0.0.1:' + server.address().port
  globalThis.fetch = (url, init) => realFetch(toLoopback(url), init)
})

after(async () => {
  try {
    globalThis.fetch = realFetch
    mapOrigin = null
  } finally {
    server.closeAllConnections?.()
    await new Promise((resolve) => server.close(resolve))
  }
})

const reset = () => {
  requests = []
  downloadHostHits = 0
  bytesWritten = 0
  bigClosedEarly = null
}

// A port the kernel has just released, so a connect() to it is refused for real.
async function closedPort() {
  const probe = createServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  return port
}

// undici reports the connect() errno on the cause, directly or inside an AggregateError.
function errnoOf(error) {
  const cause = error?.cause
  return cause?.code ?? cause?.errors?.[0]?.code ?? null
}

test('a real 302 is read without being followed and never reaches the download host', async () => {
  reset()
  const url = await resolveDownloadUrl(
    'https://graph.invalid/v1.0/me/drive/root:/Shared root/movie.mp4',
    'test-access',
    undefined
  )
  assert.equal(url, PREAUTH)
  assert.equal(requests.length, 1, 'exactly one request left this runtime')
  assert.equal(requests[0].method, 'GET')
  assert.equal(requests[0].url, '/v1.0/me/drive/root:/Shared%20root/movie.mp4:/content')
  assert.equal(requests[0].authorization, 'Bearer test-access')
  assert.equal(downloadHostHits, 0, 'the redirect target was never contacted')
})

test('the same reachable 302 is refused by the resolver and followed by the platform', async () => {
  // One fixture, two redirect modes. The only difference between the two halves is the
  // resolver's redirect handling, so the comparison does not rest on two fixtures.
  reset()
  await assert.rejects(
    () => resolveDownloadUrl('https://graph.invalid/v1.0/me/drive/root:/loop.bin', 'test-access', undefined),
    (error) => error.code === 'upstream-unavailable',
    'an http redirect target is not a usable download URL'
  )
  assert.equal(requests.length, 1, 'the resolver read the 302 and stopped there')
  assert.equal(requests[0].url, '/v1.0/me/drive/root:/loop.bin:/content')
  assert.equal(downloadHostHits, 0, 'the redirect target was never contacted')

  reset()
  const followed = await realFetch(origin + '/v1.0/me/drive/root:/loop.bin:/content', {
    method: 'GET',
    redirect: 'follow',
  })
  assert.equal(followed.status, 200)
  assert.equal(await followed.text(), 'media body')
  assert.equal(requests.length, 2, 'the platform followed the same 302')
  assert.equal(requests[1].url, '/media/loop')
  assert.equal(downloadHostHits, 1)
})

test('a redirect carrying 16 MiB of body is cancelled instead of streamed', async () => {
  reset()
  const url = await resolveDownloadUrl(
    'https://graph.invalid/v1.0/me/drive/root:/big.mp4',
    'test-access',
    undefined
  )
  assert.equal(url, PREAUTH)
  // Give the server a moment to observe the socket teardown.
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(bigClosedEarly, true, 'the response body was closed before it finished')
  assert.ok(
    bytesWritten < CHUNK.length * BIG_CHUNKS,
    'the whole body must not be written: wrote ' + bytesWritten
  )
  assert.equal(downloadHostHits, 0)
})

test('a real 404 is "no content", a real 401 is an authorization failure', async () => {
  reset()
  assert.equal(
    await resolveDownloadUrl('https://graph.invalid/v1.0/me/drive/root:/missing.bin', 'test-access', undefined),
    null
  )
  const failure = await resolveDownloadUrl(
    'https://graph.invalid/v1.0/me/drive/root:/expired.bin',
    'test-access',
    undefined
  ).then(
    () => null,
    (error) => error
  )
  assert.equal(failure?.code, 'authorization-required')
  assert.equal(requests.length, 2)
  assert.equal(requests[0].authorization, 'Bearer test-access')
  assert.equal(requests[1].authorization, 'Bearer test-access')
  assert.equal(downloadHostHits, 0)
})

test('a refused connection is an upstream fault, and the kernel really refused it', async () => {
  const port = await closedPort()
  const refusedOrigin = 'http://127.0.0.1:' + port
  // The failure under test has to be a real refusal, not a fetch-level rejection: the
  // platform error carries the connect() errno for this same dead port.
  const direct = await realFetch(refusedOrigin + '/v1.0/me/drive/root:/closed.bin:/content').then(
    () => null,
    (error) => error
  )
  assert.equal(errnoOf(direct), 'ECONNREFUSED', 'the kernel refused the connect')

  reset()
  mapOrigin = refusedOrigin
  try {
    const failure = await resolveDownloadUrl(
      'https://graph.invalid/v1.0/me/drive/root:/closed.bin',
      'test-access',
      undefined
    ).then(
      () => null,
      (error) => error
    )
    assert.equal(failure?.code, 'upstream-unavailable')
  } finally {
    mapOrigin = null
  }
  assert.equal(requests.length, 0, 'the fixture server never saw a request')
})

test('the socket, not a mock, is what the resolver observed', () => {
  assert.ok(origin.startsWith('http://127.0.0.1:'), 'a loopback server handled every request')
  assert.equal(globalThis.fetch === realFetch, false, 'the wrapper is still installed for this file only')
})
