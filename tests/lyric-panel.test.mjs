/**
 * Lyrics panel and transport controls.
 *
 * Both claims here are behavioural rather than structural: the panel must highlight the
 * line that matches the clock (including after a seek backwards), and the transport must
 * drive the real media element instead of keeping its own copy of the state. A static
 * render cannot show either, so react-test-renderer is used to fire events and read back
 * the props that resulted.
 *
 * Run: node tests/lyric-panel.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import './helpers/fontAwesomeLibrary.mjs'

const swc = await import('next/dist/build/swc/index.js')
const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })

registerHooks({
  resolve(id, ctx, next) {
    if (id.endsWith('.css')) return stub('export default new Proxy({},{get:(_,k)=>String(k)})')
    if (id.startsWith('.') && !/\.[a-z]+$/i.test(id)) {
      const p = fileURLToPath(new URL(id, ctx.parentURL))
      for (const ext of ['.ts', '.tsx', '.js', '.json']) {
        try { readFileSync(p + ext); id += ext; break } catch {}
      }
    }
    return next(id, ctx)
  },
  load(url, ctx, next) {
    if (url.startsWith('file:') && /\.(tsx|ts)$/.test(url)) {
      const path = fileURLToPath(url)
      const out = swc.transformSync(readFileSync(path, 'utf8'), {
        filename: path,
        jsc: { parser: { syntax: 'typescript', tsx: path.endsWith('.tsx') }, transform: { react: { runtime: 'automatic' } }, target: 'es2022' },
        module: { type: 'es6' },
      })
      return { format: 'module', source: out.code, shortCircuit: true }
    }
    return next(url, ctx)
  },
})

const React = (await import('react')).default
const TestRenderer = (await import('react-test-renderer')).default
const { act } = TestRenderer
const LyricPanel = (await import('../src/components/previews/LyricPanel.tsx')).default
const AudioControls = (await import('../src/components/previews/AudioControls.tsx')).default

const LINES = [
  { time: 0, text: 'zero' },
  { time: 5, text: 'five' },
  { time: 10, text: 'ten' },
  { time: 15, text: 'fifteen' },
]

const render = props => {
  let tree
  act(() => {
    tree = TestRenderer.create(React.createElement(LyricPanel, { lines: LINES, timed: true, currentTime: 0, onSeek: () => {}, ...props }))
  })
  return tree
}

const activeTexts = tree =>
  tree.root
    .findAllByType('p')
    // Split on whitespace before matching: a class list joined without a separator still
    // passes includes(), which is how "mi-lyric-linemi-lyric-line--seekable" shipped and
    // disabled every lyric style in production.
    .filter(node => String(node.props.className || '').split(/\s+/).includes('mi-lyric-line--active'))
    .map(node => node.props.children)

test('exactly one line is active and it follows the clock', () => {
  assert.deepEqual(activeTexts(render({ currentTime: 0 })), ['zero'])
  assert.deepEqual(activeTexts(render({ currentTime: 7 })), ['five'])
  assert.deepEqual(activeTexts(render({ currentTime: 12 })), ['ten'])
})

test('seek far past the end keeps the last line active', () => {
  assert.deepEqual(activeTexts(render({ currentTime: 999 })), ['fifteen'])
})

test('seeking backwards moves the highlight back rather than leaving it forward', () => {
  // A cursor kept by the previous timeupdate handler would stay on 'ten' here.
  assert.deepEqual(activeTexts(render({ currentTime: 9 })), ['five'])
  assert.deepEqual(activeTexts(render({ currentTime: 1 })), ['zero'])
})

test('a line tolerates a small early tick, so a line is not skipped by rounding', () => {
  // currentTime can land a fraction before the stamp it belongs to.
  assert.deepEqual(activeTexts(render({ currentTime: 4.95 })), ['five'])
})

test('the class list is separated, so the styles can match', () => {
  // A regression guard for the exact production bug: the className template glued its
  // segments together into "mi-lyric-linemi-lyric-line--seekable". Every lyric rendered,
  // but .mi-lyric-line matched nothing, the panel showed unstyled text and the active
  // line was never found, so it never scrolled.
  const tree = render({ currentTime: 0 })
  for (const node of tree.root.findAllByType('p')) {
    const classes = String(node.props.className || '').split(/\s+/).filter(Boolean)
    assert.ok(classes.includes('mi-lyric-line'), 'every line carries the base class: ' + node.props.className)
    assert.ok(classes.includes('mi-lyric-line--seekable'), 'a timed line is seekable: ' + node.props.className)
    // No token may be a run-together pair of the known classes.
    for (const token of classes) {
      assert.doesNotMatch(token, /mi-lyric-line.*mi-lyric-line/, 'classes are not glued: ' + token)
    }
  }
})

test('untimed lyrics are shown but not clickable', () => {
  const tree = render({ timed: false })
  const lines = tree.root.findAllByType('p')
  assert.equal(lines.length, LINES.length)
  assert.equal(activeTexts(tree).length, 0, 'nothing is highlighted without timestamps')
  assert.ok(lines.every(node => node.props.onClick === undefined), 'no line is a seek target')
})

test('a bilingual pair on one stamp lights up together', () => {
  // The real file puts the Japanese original and the Chinese translation on the same
  // timestamp. Highlighting only the row that sorts last made the translation look like
  // the only lyric, with the original sitting dim above it.
  const bilingual = [
    { time: 19.5, text: 'そっと開いたドアの向こうに' },
    { time: 19.5, text: '悄然开启的大门那边' },
    { time: 24.69, text: '壊れそうな世界はある' },
    { time: 24.69, text: '有着濒临崩坏的世界' },
  ]
  const tree = render({ lines: bilingual, currentTime: 20 })
  const active = tree.root.findAllByType('p').filter(n => String(n.props.className || '').includes('mi-lyric-line--active'))
  assert.deepEqual(
    active.map(n => n.props.children),
    ['そっと開いたドアの向こうに', '悄然开启的大门那边']
  )
})

test('clicking a timed line seeks to its stamp', () => {
  const seeks = []
  const tree = render({ onSeek: time => seeks.push(time) })
  const line = tree.root.findAllByType('p')[2]
  act(() => line.props.onClick())
  assert.deepEqual(seeks, [10])
})

test('an empty lyric list renders no lines instead of throwing', () => {
  const tree = render({ lines: [] })
  assert.equal(tree.root.findAllByType('p').length, 0)
})

// --- scroll targeting ------------------------------------------------------------------
// centreTarget is exported so this can be tested without a layout engine: the numbers below
// are the ones the browser reported for the real component.

const { centreTarget } = await import('../src/components/previews/LyricPanel.tsx')

// A scroll box 600px down the page, 272px tall, holding 2040px of lines.
const makeList = (scrollTop, scrollHeight = 2040, clientHeight = 272, top = 600) => ({
  scrollTop,
  scrollHeight,
  clientHeight,
  getBoundingClientRect: () => ({ top, bottom: top + clientHeight, height: clientHeight, left: 0, right: 0, width: 0, x: 0, y: top }),
})
// A line whose visual top is `offsetInPage` pixels down the document.
const makeLine = (offsetInPage, height = 34) => ({
  getBoundingClientRect: () => ({ top: offsetInPage, bottom: offsetInPage + height, height, left: 0, right: 0, width: 0, x: 0, y: offsetInPage }),
})

test('a line is centred in the scroll box, not in the document', () => {
  // The line sits 100px below the box's top edge, inside the list.
  const list = makeList(0, 2040, 272, 600)
  const line = makeLine(700, 34)
  // 100 (into the content) - 136 (half a box) + 17 (half a line) = -19, clamped to 0.
  assert.equal(centreTarget(list, line), 0)

  // Further down: 500px into the content -> 500 - 136 + 17 = 381.
  assert.equal(centreTarget(makeList(0, 2040, 272, 600), makeLine(1100, 34)), 381)
})

test('the document position of the panel does not leak into the target', () => {
  // Same line and same box size, panel 600px down the page vs 60px down. The old
  // offsetTop-based formula produced targets that differed by exactly this page offset,
  // which is what threw the list to the bottom.
  const near = centreTarget(makeList(0, 2040, 272, 60), makeLine(160, 34))
  const far = centreTarget(makeList(0, 2040, 272, 600), makeLine(700, 34))
  assert.equal(near, far, 'where the panel sits on the page must not change the target')
})

test('an existing scroll offset is taken into account', () => {
  // Scrolled to 300 already: a line 100px below the box top must produce 300 + 100 - 136 + 17.
  const target = centreTarget(makeList(300, 2040, 272, 600), makeLine(700, 34))
  assert.equal(target, 281)
})

test('the target never exceeds what the list can scroll', () => {
  // Last line: the formula asks for more than scrollHeight - clientHeight.
  const target = centreTarget(makeList(0, 2040, 272, 600), makeLine(600 + 2000, 34))
  assert.equal(target, 2040 - 272)
})

test('the target never goes negative before the first line', () => {
  assert.equal(centreTarget(makeList(0, 2040, 272, 600), makeLine(600, 34)), 0)
})

// --- transport -------------------------------------------------------------------------

/** A fake media element: records what the controls do to it. */
function fakeAudio(initial = {}) {
  const listeners = new Map()
  const element = {
    currentTime: 0,
    duration: 100,
    paused: true,
    muted: false,
    volume: 1,
    buffered: { length: 1, end: () => 40 },
    play() { this.paused = false; return Promise.resolve() },
    pause() { this.paused = true },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn) },
    emit(type) { for (const fn of listeners.get(type) ?? []) fn() },
    ...initial,
  }
  return element
}

const mountControls = (element, overrides = {}) => {
  const ref = { current: element }
  const calls = { playing: [], time: [] }
  let tree
  act(() => {
    tree = TestRenderer.create(
      React.createElement(AudioControls, {
        audioRef: ref,
        playing: false,
        onPlayingChange: value => calls.playing.push(value),
        onTimeChange: value => calls.time.push(value),
        ...overrides,
      })
    )
  })
  return { tree, calls, ref }
}

const buttonByLabel = (tree, label) => tree.root.findAllByType('button').find(node => node.props['aria-label'] === label)

test('the play button calls play() on the element, not a local flag', () => {
  const element = fakeAudio()
  const { tree } = mountControls(element)
  act(() => buttonByLabel(tree, 'Play').props.onClick())
  assert.equal(element.paused, false, 'the real element was started')
})

test('a playing element offers pause, and pause() stops it', () => {
  const element = fakeAudio({ paused: false })
  const { tree } = mountControls(element, { playing: true })
  act(() => buttonByLabel(tree, 'Pause').props.onClick())
  assert.equal(element.paused, true)
})

test('skipping seeks by ten seconds and clamps at the ends', () => {
  const element = fakeAudio({ currentTime: 3 })
  const { tree } = mountControls(element)
  act(() => buttonByLabel(tree, 'Back 10 seconds').props.onClick())
  assert.equal(element.currentTime, 0, 'never negative')

  element.currentTime = 95
  act(() => buttonByLabel(tree, 'Forward 10 seconds').props.onClick())
  assert.equal(element.currentTime, 100, 'never past the duration')
})

test('the element reports its own duration and buffered range', () => {
  const element = fakeAudio()
  const { tree } = mountControls(element)
  act(() => element.emit('loadedmetadata'))
  const ranges = tree.root.findAllByType('input').filter(node => node.props.type === 'range')
  assert.ok(ranges.length >= 1)
  // The seek range spans the real duration, so a drag maps onto real seconds.
  assert.equal(ranges[0].props.max, 100)
})

test('a timeupdate is forwarded so the lyric panel can follow it', () => {
  const element = fakeAudio()
  const { calls } = mountControls(element)
  element.currentTime = 12.5
  act(() => element.emit('timeupdate'))
  assert.ok(calls.time.includes(12.5))
})

test('muting writes through to the element instead of shadowing it', () => {
  const element = fakeAudio()
  const { tree } = mountControls(element)
  act(() => buttonByLabel(tree, 'Mute').props.onClick())
  assert.equal(element.muted, true)
})

test('the controls survive an element that is not mounted yet', () => {
  // audioRef starts null; pressing play before the element exists must not throw.
  const { tree } = mountControls(null)
  assert.doesNotThrow(() => act(() => buttonByLabel(tree, 'Play').props.onClick()))
})
