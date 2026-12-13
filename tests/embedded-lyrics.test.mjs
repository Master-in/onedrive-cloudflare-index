/**
 * Embedded-lyrics parsing.
 *
 * Two halves, both real:
 *
 *   - A constructed ID3v2.3 tag and a constructed MP4 `©lyr` atom exercise each reader on
 *     bytes built here, so a failure names the exact offset that broke.
 *   - The M4A that the deployed drive actually serves is parsed when it is present,
 *     which is the only way to know the atom walk matches what real encoders emit. That
 *     file is a fixture kept out of the repository; the test skips when it is absent
 *     rather than pretending to have checked it.
 *
 * Run: node tests/embedded-lyrics.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const swc = await import('next/dist/build/swc/index.js')
const { registerHooks } = await import('node:module')

registerHooks({
  load(url, ctx, next) {
    if (url.startsWith('file:') && /\.ts$/.test(url)) {
      const path = fileURLToPath(url)
      const out = swc.transformSync(readFileSync(path, 'utf8'), {
        filename: path,
        jsc: { parser: { syntax: 'typescript' }, target: 'es2022' },
        module: { type: 'es6' },
      })
      return { format: 'module', source: out.code, shortCircuit: true }
    }
    return next(url, ctx)
  },
})

const { parseLrc, readEmbeddedLyrics } = await import('../src/utils/embeddedLyrics.ts')

const utf8 = text => new TextEncoder().encode(text)
const concat = (...parts) => {
  const total = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(total)
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

// --- LRC -------------------------------------------------------------------------------

test('LRC stamps become seconds, and a line with two stamps yields two entries', () => {
  const parsed = parseLrc('[00:12.50]first\n[01:02.345]second\n[00:03.00][00:09.00]twice')
  assert.equal(parsed.timed, true)
  assert.deepEqual(parsed.lines.map(l => [l.time, l.text]), [
    [3, 'twice'],
    [9, 'twice'],
    [12.5, 'first'],
    [62.345, 'second'],
  ])
})

test('one- and two-digit fractions are tenths and hundredths, not milliseconds', () => {
  // [00:01.5] is 1.5s; reading it as 1.005s would put every line early.
  assert.equal(parseLrc('[00:01.5]a').lines[0].time, 1.5)
  assert.equal(parseLrc('[00:01.05]a').lines[0].time, 1.05)
  assert.equal(parseLrc('[00:01.005]a').lines[0].time, 1.005)
})

test('a karaoke line collapses to one entry instead of one per character', () => {
  // The real file on the drive stores its Japanese lines this way, one stamp per glyph:
  //   [00:19.500]そ[00:19.900]っ[00:20.190]と...
  // Reading each stamp as a line turned a 46-line song into 530 duplicated rows.
  const karaoke = '[00:19.500]そ[00:19.900]っ[00:20.190]と[00:20.730]開いた'
  const parsed = parseLrc(karaoke + '\n[00:19.500]悄然开启的大门那边')
  assert.equal(parsed.timed, true)
  assert.deepEqual(parsed.lines.map(l => l.text), ['そっと開いた', '悄然开启的大门那边'])
  // Timed at the first stamp of the run, so the sentence appears as it is sung.
  assert.deepEqual(parsed.lines.map(l => l.time), [19.5, 19.5])
})

test('a repeated-chorus prefix still yields one entry per stamp', () => {
  // [00:03.00][00:09.00]same words is NOT karaoke: the stamps are all up front.
  const parsed = parseLrc('[00:03.00][00:09.00]the same chorus')
  assert.deepEqual(parsed.lines.map(l => l.text), ['the same chorus', 'the same chorus'])
  assert.deepEqual(parsed.lines.map(l => l.time), [3, 9])
})

test('a karaoke line and its translation share one timestamp', () => {
  const parsed = parseLrc('[00:19.500]そ[00:19.900]っ[00:20.190]と\n[00:19.500]translation')
  const at195 = parsed.lines.filter(l => l.time === 19.5)
  assert.equal(at195.length, 2, 'original and translation both land at 19.5s')
})

test('metadata stamps such as [ar:] and [ti:] are not mistaken for timing', () => {
  const parsed = parseLrc('[ar:someone]\n[ti:a song]\n[00:05.00]real line')
  assert.equal(parsed.timed, true)
  assert.equal(parsed.lines.length, 1)
  assert.equal(parsed.lines[0].text, 'real line')
})

test('plain, unstamped lyrics are still returned, just without timing', () => {
  const parsed = parseLrc('first line\n\nsecond line\n')
  assert.equal(parsed.timed, false)
  assert.deepEqual(parsed.lines.map(l => l.text), ['first line', 'second line'])
})

test('CRLF, a BOM and blank lines do not leak into the text', () => {
  const parsed = parseLrc('\uFEFF[00:01.00]a\r\n\r\n[00:02.00]b\r\n')
  assert.deepEqual(parsed.lines.map(l => l.text), ['a', 'b'])
})

// --- ID3v2 -----------------------------------------------------------------------------

/** Build an ID3v2.3 tag with one text frame. */
function id3v23(frames) {
  const body = frames.map(({ id, data }) => {
    const header = new Uint8Array(10)
    header.set(utf8(id), 0)
    const size = data.length
    header[4] = (size >>> 24) & 0xff
    header[5] = (size >>> 16) & 0xff
    header[6] = (size >>> 8) & 0xff
    header[7] = size & 0xff
    return concat(header, data)
  })
  const payload = concat(...body)
  const total = payload.length
  const tag = new Uint8Array(10)
  tag.set(utf8('ID3'), 0)
  tag[3] = 3
  // Syncsafe size: 7 bits per byte.
  tag[6] = (total >>> 21) & 0x7f
  tag[7] = (total >>> 14) & 0x7f
  tag[8] = (total >>> 7) & 0x7f
  tag[9] = total & 0x7f
  return concat(tag, payload)
}

const uslt = (text, encoding = 3) => {
  // encoding byte + 'eng' + empty descriptor + terminator + text.
  // A UTF-16 frame terminates the descriptor with a 16-bit NUL; a single zero byte is
  // not a terminator there, which is what made an earlier fixture decode to noise.
  const wide = encoding === 1 || encoding === 2
  const body = wide ? Buffer.from(text, 'utf16le') : utf8(text)
  const terminator = wide ? new Uint8Array([0, 0]) : new Uint8Array([0])
  return concat(new Uint8Array([encoding]), utf8('eng'), terminator, new Uint8Array(body))
}

test('a USLT frame in a v2.3 tag is read as LRC', () => {
  const tag = id3v23([{ id: 'TIT2', data: concat(new Uint8Array([3]), utf8('a title')) }, { id: 'USLT', data: uslt('[00:10.00]hello\n[00:20.00]world') }])
  const parsed = readEmbeddedLyrics(tag)
  assert.equal(parsed.timed, true)
  assert.deepEqual(parsed.lines.map(l => l.text), ['hello', 'world'])
})

test('a UTF-16 USLT frame decodes instead of turning into punctuation', () => {
  const tag = id3v23([{ id: 'USLT', data: uslt('[00:01.00]中文歌词', 1) }])
  const parsed = readEmbeddedLyrics(tag)
  assert.deepEqual(parsed.lines.map(l => l.text), ['中文歌词'])
})

test('a file with no lyrics frame reports none rather than garbage', () => {
  const tag = id3v23([{ id: 'TIT2', data: concat(new Uint8Array([3]), utf8('a title')) }])
  assert.deepEqual(readEmbeddedLyrics(tag), { timed: false, lines: [] })
})

test('a non-audio buffer is refused quietly', () => {
  assert.deepEqual(readEmbeddedLyrics(utf8('not an audio file at all')), { timed: false, lines: [] })
  assert.deepEqual(readEmbeddedLyrics(new Uint8Array(0)), { timed: false, lines: [] })
})

// --- MP4 -------------------------------------------------------------------------------

const be32 = n => new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff])
// A box type is four raw bytes, not UTF-8: ©lyr is 0xA9 0x6C 0x79 0x72 in an MP4, so
// encoding the string as UTF-8 would write 0xC2 0xA9 and the box would never be found.
const latin1 = text => {
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0xff
  return out
}
const atom = (type, body) => {
  const header = concat(be32(8 + body.length), latin1(type))
  return concat(header, body)
}

/** Build ftyp + moov>udta>meta>ilst>©lyr, mirroring what iTunes writes. */
function m4a(lyricText) {
  const data = atom('data', concat(be32(1), be32(0), utf8(lyricText)))
  const lyr = atom('©lyr', data)
  const ilst = atom('ilst', lyr)
  // meta is a full box: version/flags come before its children.
  const meta = atom('meta', concat(be32(0), ilst))
  const udta = atom('udta', meta)
  const moov = atom('moov', udta)
  const ftyp = atom('ftyp', concat(utf8('M4A '), be32(512)))
  return concat(ftyp, moov)
}

test('a ©lyr atom is read, with the data atom header skipped exactly', () => {
  const parsed = readEmbeddedLyrics(m4a('[00:05.00]from mp4\n[00:06.00]second'))
  assert.equal(parsed.timed, true)
  assert.deepEqual(parsed.lines.map(l => l.text), ['from mp4', 'second'])
  // The 4-byte type field must not survive into the text; that was a real bug.
  assert.doesNotMatch(parsed.lines[0].text, /\u0000|\u0001/)
})

test('a container that runs past the bytes we hold is still walked', () => {
  // The real failure this reproduces: /api/lyrics reads only the first 2 MB, and on the
  // drive's M4A moov declares 2,115,834 bytes while the ©lyr atom inside it ends at
  // 1,971,704. Treating the overrun as corruption skipped the whole moov subtree and the
  // song showed no lyrics even though every byte of them had arrived.
  //
  // The padding after ©lyr matters: it stands in for whatever else lives in moov after the
  // lyrics, so clipping the tail cuts the container and not the lyric itself.
  const padded = concat(m4a('[00:05.00]still here'), atom('free', new Uint8Array(32)))
  const parsed = readEmbeddedLyrics(padded.subarray(0, padded.length - 2))
  assert.equal(parsed.timed, true)
  assert.deepEqual(parsed.lines.map(l => l.text), ['still here'])
})

test('a truncated ©lyr payload is refused rather than half-read', () => {
  // Same clip, but far enough in to cut the lyric text itself: a partial payload must not
  // become a partial line.
  const full = m4a('[00:05.00]a line long enough to be cut')
  const parsed = readEmbeddedLyrics(full.subarray(0, full.length - 10))
  assert.deepEqual(parsed, { timed: false, lines: [] })
})

test('an MP4 without ©lyr reports none', () => {
  const ftyp = atom('ftyp', concat(utf8('M4A '), be32(512)))
  const moov = atom('moov', atom('udta', atom('meta', concat(be32(0), atom('ilst', atom('©nam', atom('data', concat(be32(1), be32(0), utf8('x')))))))))
  assert.deepEqual(readEmbeddedLyrics(concat(ftyp, moov)), { timed: false, lines: [] })
})

// --- the real file ---------------------------------------------------------------------

const SAMPLE = fileURLToPath(new URL('../.lyrics-fixture.m4a', import.meta.url))

test('the real M4A on the drive parses to timed lyric lines', { skip: !existsSync(SAMPLE) && 'no .lyrics-fixture.m4a fixture' }, () => {
  const parsed = readEmbeddedLyrics(new Uint8Array(readFileSync(SAMPLE)))
  assert.equal(parsed.timed, true)
  assert.ok(parsed.lines.length > 100, 'expected a full song, got ' + parsed.lines.length + ' lines')
  for (const line of parsed.lines) {
    assert.ok(Number.isFinite(line.time) && line.time >= 0, 'every line has a time')
    assert.ok(!/[\u0000\u0001]/.test(line.text), 'no binary header leaked into the text')
  }
  // Sorted, so the highlight can never jump backwards.
  for (let i = 1; i < parsed.lines.length; i += 1) {
    assert.ok(parsed.lines[i].time >= parsed.lines[i - 1].time, 'times are ordered')
  }
})
