/**
 * Subtitle lifecycle regression.
 *
 * A <track> cannot follow the raw API's redirect to OneDrive, so the .vtt is fetched and
 * handed to the player as a blob URL. That makes two things load-bearing and easy to get
 * wrong: the request has to be cancellable, and the blob URL has to be revoked exactly
 * once - a response that lands after the component is gone must not allocate one at all.
 *
 * These tests drive the real module with a fake transport, so the success, 404, late
 * response, cancellation and double-release paths all run the shipping code.
 *
 * Run: node tests/subtitle-track.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const swc = await import('next/dist/build/swc/index.js')

registerHooks({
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

const { loadSubtitleTrack } = await import('../src/components/previews/subtitleTrack.ts')

/** A transport whose promises settle only when the test says so. */
function deferredTransport() {
  const calls = []
  const urls = []
  const revoked = []
  return {
    calls,
    urls,
    revoked,
    get(url, config) {
      let settle
      let fail
      const promise = new Promise((resolve, reject) => {
        settle = resolve
        fail = reject
      })
      calls.push({ url, config, settle, fail })
      return promise
    },
    createObjectURL: (data) => {
      const url = 'blob:' + urls.length + ':' + String(data)
      urls.push(url)
      return url
    },
    revokeObjectURL: (url) => revoked.push(url),
  }
}

test('a .vtt that loads becomes a blob URL the player can use', async () => {
  const transport = deferredTransport()
  const handle = loadSubtitleTrack('/api/raw/?path=/dir/movie.vtt', transport)

  assert.equal(transport.calls.length, 1, 'the track must be fetched from the raw API')
  assert.equal(transport.calls[0].config.responseType, 'blob', 'axios must be asked for a Blob')
  assert.ok(transport.calls[0].config.signal, 'the request must carry an abort signal')

  transport.calls[0].settle({ data: 'WEBVTT blob' })
  assert.equal(await handle.result, 'blob:0:WEBVTT blob')
  assert.deepEqual(transport.revoked, [], 'a live blob URL must stay valid for the player')

  handle.release()
  assert.deepEqual(transport.revoked, ['blob:0:WEBVTT blob'], 'release must revoke exactly once')
})

test('a missing .vtt is not an error, it just means no captions', async () => {
  const transport = deferredTransport()
  const handle = loadSubtitleTrack('/api/raw/?path=/dir/missing.vtt', transport)

  transport.calls[0].fail(Object.assign(new Error('Request failed with status code 404'), { code: 'ERR_BAD_REQUEST' }))
  assert.equal(await handle.result, null)
  assert.deepEqual(transport.urls, [], 'no blob URL may be created for a failed fetch')
  handle.release()
  assert.deepEqual(transport.revoked, [])
})

test('a response that arrives after unmount is dropped, not allocated', async () => {
  const transport = deferredTransport()
  const handle = loadSubtitleTrack('/api/raw/?path=/dir/slow.vtt', transport)

  // The user switched files before the browser finished the request.
  handle.release()
  transport.calls[0].settle({ data: 'WEBVTT late' })

  assert.equal(await handle.result, null, 'a late response resolves to no track')
  assert.deepEqual(transport.urls, [], 'creating a URL here would leak it - nothing could revoke it')
  assert.deepEqual(transport.revoked, [])
})

test('release aborts the request so the browser stops downloading', () => {
  const transport = deferredTransport()
  const handle = loadSubtitleTrack('/api/raw/?path=/dir/movie.vtt', transport)
  const { signal } = transport.calls[0].config

  assert.equal(signal.aborted, false)
  handle.release()
  assert.equal(signal.aborted, true, 'unmount must abort the in-flight subtitle request')
})

test('release is idempotent, so a double cleanup cannot revoke twice', async () => {
  const transport = deferredTransport()
  const handle = loadSubtitleTrack('/api/raw/?path=/dir/movie.vtt', transport)
  transport.calls[0].settle({ data: 'WEBVTT' })
  await handle.result

  handle.release()
  handle.release()
  handle.release()
  assert.deepEqual(transport.revoked, ['blob:0:WEBVTT'], 'the blob URL is revoked exactly once')
})

test('a caller-supplied controller is the one that gets aborted', () => {
  const transport = deferredTransport()
  const controller = new AbortController()
  const handle = loadSubtitleTrack('/api/raw/?path=/dir/movie.vtt', { ...transport, controller })

  assert.equal(transport.calls[0].config.signal, controller.signal)
  controller.abort()
  assert.equal(controller.signal.aborted, true)
  handle.release()
})
