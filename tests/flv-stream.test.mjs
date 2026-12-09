/**
 * FLV lifecycle regression.
 *
 * FLV has no native <video> support: mpegts.js fetches the stream and feeds the same
 * element through Media Source Extensions. Everything that can go wrong there - an
 * unsupported browser, a player that throws mid-setup, a stream error after load, a
 * source switch, an unmount - has to end with the player torn down, otherwise a dead
 * player keeps buffering and keeps its listeners.
 *
 * These tests drive the real attachFlvStream with a fake engine, so the ordering and the
 * cleanup are the shipping ones. What they cannot cover is actual demuxing and decoding:
 * no MediaSource exists under Node, so "the frames render" stays a browser-only claim.
 *
 * Run: node tests/flv-stream.test.mjs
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

const { attachFlvStream, FLV_UNSUPPORTED } = await import('../src/components/previews/flvStream.ts')

/** Records every call so ordering and idempotence can be asserted. */
function fakeEngine({ supported = true, failAt, emitOnLoad } = {}) {
  const log = []
  const listeners = new Map()
  const player = {
    attachMediaElement(el) {
      log.push(['attach', el])
      if (failAt === 'attach') throw new Error('attachMediaElement blew up')
    },
    load() {
      log.push(['load'])
      if (failAt === 'load') throw new Error('load blew up')
      if (emitOnLoad) emitOnLoad(error => {
        for (const fn of listeners.get('error') ?? []) fn(...error)
      })
    },
    unload() {
      log.push(['unload'])
    },
    detachMediaElement() {
      log.push(['detach'])
    },
    destroy() {
      log.push(['destroy'])
    },
    on(event, fn) {
      log.push(['on', event])
      const set = listeners.get(event) ?? []
      set.push(fn)
      listeners.set(event, set)
    },
    off(event, fn) {
      log.push(['off', event])
      const set = listeners.get(event) ?? []
      listeners.set(event, set.filter(x => x !== fn))
    },
  }
  return {
    log,
    listeners,
    engine: {
      isSupported() {
        if (supported === 'throws') throw new Error('no MediaSource here')
        return supported
      },
      createPlayer(source) {
        log.push(['create', source])
        return player
      },
    },
  }
}

const element = { tagName: 'VIDEO' }

test('a supported browser gets the stream attached and loaded', () => {
  const { engine, log } = fakeEngine()
  const errors = []
  const handle = attachFlvStream({ engine, element, url: '/api/raw/?path=/dir/clip.flv', onError: r => errors.push(r) })

  assert.deepEqual(log, [
    ['create', { url: '/api/raw/?path=/dir/clip.flv', type: 'flv' }],
    ['on', 'error'],
    ['attach', element],
    ['load'],
  ])
  assert.deepEqual(errors, [])

  handle.detach()
  assert.deepEqual(log.slice(-4), [['off', 'error'], ['unload'], ['detach'], ['destroy']])
})

test('an unsupported browser reports it instead of building a player', () => {
  const { engine, log } = fakeEngine({ supported: false })
  const errors = []
  const handle = attachFlvStream({ engine, element, url: '/clip.flv', onError: r => errors.push(r) })

  assert.deepEqual(log, [], 'nothing may be created when the browser cannot play FLV')
  assert.deepEqual(errors, [FLV_UNSUPPORTED])
  assert.doesNotThrow(() => handle.detach())
})

test('an isSupported() that throws is treated as unsupported', () => {
  const { engine, log } = fakeEngine({ supported: 'throws' })
  const errors = []
  attachFlvStream({ engine, element, url: '/clip.flv', onError: r => errors.push(r) })

  assert.deepEqual(log, [])
  assert.deepEqual(errors, [FLV_UNSUPPORTED], 'a throwing probe must not escape the effect')
})

test('a player that throws while loading is destroyed, not left buffering', () => {
  const { engine, log } = fakeEngine({ failAt: 'load' })
  const errors = []
  attachFlvStream({ engine, element, url: '/clip.flv', onError: r => errors.push(r) })

  assert.match(errors[0], /load blew up/)
  assert.deepEqual(log.slice(-3), [['unload'], ['detach'], ['destroy']], 'a half-built player must be torn down')
})

test('a throw during attach still destroys the player', () => {
  const { engine, log } = fakeEngine({ failAt: 'attach' })
  const errors = []
  attachFlvStream({ engine, element, url: '/clip.flv', onError: r => errors.push(r) })

  assert.match(errors[0], /attachMediaElement blew up/)
  assert.ok(log.some(entry => entry[0] === 'destroy'))
})

test('a stream error after load tears the player down and reports the detail', () => {
  let player = null
  const { engine, log, listeners } = fakeEngine({
    emitOnLoad: emit => {
      // Deferred until after attach/load, the way mpegts emits network errors.
      setTimeout(() => emit([1, 2]), 0)
      player = true
    },
  })
  const errors = []
  attachFlvStream({ engine, element, url: '/clip.flv', onError: r => errors.push(r) })

  return new Promise(resolve =>
    setTimeout(() => {
      assert.deepEqual(errors, ['1: 2'], 'the error detail must reach the caller')
      assert.deepEqual(log.slice(-3), [['unload'], ['detach'], ['destroy']])
      assert.equal((listeners.get('error') ?? []).length, 0, 'the listener must be removed, not leaked')
      resolve()
    }, 10)
  )
})

test('detach is idempotent so StrictMode double-cleanup is safe', () => {
  const { engine, log } = fakeEngine()
  const handle = attachFlvStream({ engine, element, url: '/clip.flv' })
  const before = log.length

  handle.detach()
  handle.detach()
  handle.detach()
  assert.equal(log.length - before, 4, 'unload/detach/destroy must run exactly once')
})

test('a source switch tears down the old player before the new one attaches', () => {
  const first = fakeEngine()
  const second = fakeEngine()
  const one = attachFlvStream({ engine: first.engine, element, url: '/a.flv' })
  one.detach()
  attachFlvStream({ engine: second.engine, element, url: '/b.flv' })

  assert.deepEqual(first.log.slice(-3), [['unload'], ['detach'], ['destroy']])
  assert.deepEqual(second.log.slice(0, 4), [
    ['create', { url: '/b.flv', type: 'flv' }],
    ['on', 'error'],
    ['attach', element],
    ['load'],
  ])
})
