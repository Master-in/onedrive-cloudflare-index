/**
 * The lyric reader's two halves that can fail silently.
 *
 * Worth spelling out, because the route kept answering 200 with an empty list and looked
 * healthy: axios returns a Node Buffer for responseType 'arraybuffer' on Node and Workers,
 * never a real ArrayBuffer. A `body instanceof ArrayBuffer` test was therefore false on
 * every request this route ever served, readHeader returned null, and the player showed no
 * lyrics for a song whose 530 lines had arrived in full.
 *
 * Run: node tests/api-lyrics.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const swc = await import('next/dist/build/swc/index.js')
const { registerHooks } = await import('node:module')

registerHooks({
  load(url, ctx, next) {
    if (url.startsWith('file:') && /\.ts$/.test(url)) {
      const path = fileURLToPath(url)
      const out = swc.transformSync(readFileSync(path, 'utf8'), {
        filename: path,
        jsc: { parser: { syntax: 'typescript', tsx: path.endsWith('.tsx') }, target: 'es2022' },
        module: { type: 'es6' },
      })
      return { format: 'module', source: out.code, shortCircuit: true }
    }
    return next(url, ctx)
  },
})

const { toBytes } = await import('../src/utils/lyricBytes.ts')
const { readEmbeddedLyrics } = await import('../src/utils/embeddedLyrics.ts')

const bytes = text => new TextEncoder().encode(text)

// --- toBytes ---------------------------------------------------------------------------

test('a Node Buffer is accepted, not rejected for not being an ArrayBuffer', () => {
  // This is exactly what axios hands back on this runtime - and the case that broke.
  const buffer = Buffer.from('hello')
  assert.equal(buffer instanceof ArrayBuffer, false, 'a Buffer really is not an ArrayBuffer')
  const out = toBytes(buffer)
  assert.ok(out instanceof Uint8Array)
  assert.deepEqual(Array.from(out), Array.from(bytes('hello')))
})

test('a plain ArrayBuffer is accepted', () => {
  const out = toBytes(bytes('abc').buffer)
  assert.deepEqual(Array.from(out), [97, 98, 99])
})

test('a typed-array view is read over its own window, not the whole backing store', () => {
  const backing = bytes('0123456789')
  const view = new Uint8Array(backing.buffer, 3, 4)
  assert.deepEqual(Array.from(toBytes(view)), Array.from(bytes('3456')))
})

test('anything else, or an empty body, is null rather than a crash', () => {
  assert.equal(toBytes(null), null)
  assert.equal(toBytes(undefined), null)
  assert.equal(toBytes('a string'), null)
  assert.equal(toBytes({}), null)
  assert.equal(toBytes(new Uint8Array(0)), null)
  assert.equal(toBytes(new ArrayBuffer(0)), null)
})

test('a body longer than the cap is sliced to the cap', () => {
  // 3MB of zeros: the route may only ever hand 2MB to the parser.
  const huge = Buffer.alloc(3 * 1024 * 1024)
  const out = toBytes(huge)
  assert.equal(out.byteLength, 2 * 1024 * 1024)
})

// --- the route's reader contract -------------------------------------------------------

test('a Buffer carrying real lyrics parses end to end', () => {
  // The same composition the route performs: bytes out of axios -> toBytes -> parser.
  const body = Buffer.from(LRC_SONG)
  const parsed = readEmbeddedLyrics(toBytes(body))
  assert.equal(parsed.timed, true)
  assert.deepEqual(parsed.lines.map(l => l.text), ['first line', 'second line'])
})

// --- fixture ---------------------------------------------------------------------------

const concat = (...parts) => {
  const total = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(total)
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}
const be32 = n => new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff])
const latin1 = text => {
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0xff
  return out
}
const atom = (type, body) => concat(be32(8 + body.length), latin1(type), body)
const COPY = String.fromCharCode(0x00a9)
const LRC_SONG = (() => {
  const data = atom('data', concat(be32(1), be32(0), bytes('[00:01.00]first line\n[00:02.50]second line')))
  const ilst = atom('ilst', atom(COPY + 'lyr', data))
  const meta = atom('meta', concat(be32(0), ilst))
  const moov = atom('moov', atom('udta', meta))
  const ftyp = atom('ftyp', concat(bytes('M4A '), be32(512)))
  return concat(ftyp, moov)
})()
