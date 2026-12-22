/**
 * Audio preview behaviour: the player's status is driven by the audio element's own media
 * events, not by a wrapper component. That is a real behavioural claim - the overlay disappears
 * when the file can play, the thumbnail spins exactly while it plays, buffering and seeking put
 * the spinner back - which a static render cannot prove because it never fires an event.
 *
 * react-test-renderer drives the component: state lives in React, so it is exercised, while the
 * media element stays a host node whose props we can call.
 *
 * Run: node tests/audio-preview-events.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import './helpers/fontAwesomeLibrary.mjs'

const swc = await import('next/dist/build/swc/index.js')

globalThis.__asPath = '/dir/song.mp3'
globalThis.__token = null

const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
const STUBS = {
  'next/router':
    'export const useRouter=()=>({asPath:globalThis.__asPath,pathname:"/[...path]",query:{},push(){}});export default {useRouter}',
  'react-i18next':
    'export const useTranslation=()=>({t:(k,o)=>o&&typeof o.url==="string"?k.split("{{url}}").join(o.url):k});export default {}',
  'react-hot-toast': 'const f=()=>{};export default {success:f,error:f,loading:f,dismiss:f}',
  'use-clipboard-copy': 'export const useClipboard=()=>({copy(){}})',
}

registerHooks({
  resolve(id, ctx, next) {
    if (STUBS[id]) return stub(STUBS[id])
    if (id.endsWith('/site.config')) return stub('export default {}')
    if (id.endsWith('.css')) return stub('export default new Proxy({},{get:(_,k)=>String(k)})')
    if (/(^|\/)DownloadBtnGtoup$/.test(id))
      return stub('export default ()=>globalThis.React.createElement("div",{"data-download-group":""});export const DownloadButton=()=>null')
    if (/(^|\/)Containers$/.test(id))
      return stub(
        'const box=n=>function(p){return globalThis.React.createElement("div",{"data-container":n},p.children)};export const PreviewContainer=box("preview");export const DownloadBtnContainer=box("download")'
      )
    if (/(^|\/)Loading$/.test(id))
      return stub('export const LoadingIcon=p=>globalThis.React.createElement("span",{"data-loading-icon":"",className:p.className})')
    if (/(^|\/)fileDetails$/.test(id))
      return stub('export const formatModifiedDateTime=()=>"4 Mar 2024"')
    if (/(^|\/)protectedRouteHandler$/.test(id))
      return stub('export const getStoredToken=()=>globalThis.__token')
    if (/(^|\/)CustomEmbedLinkMenu$/.test(id)) return stub('export default ()=>null')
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
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const TestRenderer = (await import('react-test-renderer')).default
const { act } = TestRenderer
const AudioPreview = (await import('../src/components/previews/AudioPreview.tsx')).default

const file = {
  id: 'a1',
  name: 'song.mp3',
  size: 2048,
  lastModifiedDateTime: '2024-03-04T05:06:07Z',
  file: { mimeType: 'audio/mpeg', hashes: {} },
  audio: { duration: 128 },
}

const show = (asPath = '/dir/song.mp3', token = null) => {
  globalThis.__asPath = asPath
  globalThis.__token = token
  let tree
  act(() => {
    tree = TestRenderer.create(React.createElement(AudioPreview, { file }))
  })
  return tree
}

const audio = tree => tree.root.findByType('audio')
const overlay = tree => tree.root.findAllByType('div').find(node => String(node.props.className || '').includes('absolute z-20'))
const thumbnail = tree => tree.root.findAllByType('img')[0]
const fire = (tree, event) => {
  act(() => audio(tree).props[event]())
}
const spinners = tree => tree.root.findAllByType('span').filter(n => n.props['data-loading-icon'] !== undefined)
const spinning = tree => String(thumbnail(tree).props.className || '').includes('animate-spin-slow')

test('the element carries the raw source and keeps native playback semantics', () => {
  const tree = show()
  const el = audio(tree)

  assert.equal(el.props.src, '/api/raw/?path=/dir/song.mp3')
  // The transport is ours now. The element must NOT also draw the browser's own control
  // strip, or the page would show two sets of controls.
  assert.equal(el.props.controls, undefined)
  assert.equal(el.props.preload, 'auto')

  // The still frame starts empty: the loading overlay is shown until the element can play.
  assert.match(String(overlay(tree).props.className), /bg-white opacity-80 dark:bg-gray-800/)
  assert.equal(spinners(tree).length, 1)
  assert.equal(spinning(tree), false, 'the thumbnail only spins while playing')
})

test('canplay clears the loading overlay without starting the spin', () => {
  const tree = show()
  fire(tree, 'onCanPlay')

  assert.match(String(overlay(tree).props.className), /bg-transparent opacity-0/)
  assert.equal(spinning(tree), false)
})

test('play spins the thumbnail and playing keeps it spun', () => {
  const tree = show()
  fire(tree, 'onPlay')
  assert.equal(spinning(tree), true)
  assert.match(String(overlay(tree).props.className), /bg-transparent opacity-0/)

  fire(tree, 'onPlaying')
  assert.equal(spinning(tree), true)
})

test('buffering and seeking put the loading overlay back', () => {
  for (const event of ['onWaiting', 'onSeeking']) {
    const tree = show()
    fire(tree, 'onPlay')
    fire(tree, event)

    assert.match(String(overlay(tree).props.className), /bg-white opacity-80 dark:bg-gray-800/, event + ' shows loading')
    // Waiting/seeking take the player back to loading, and the spin belongs to playing only:
    // the overlay, not the still frame, is what reports buffering.
    assert.equal(spinning(tree), false, event + ' leaves the playing state')

    fire(tree, 'onPlaying')
    assert.match(String(overlay(tree).props.className), /bg-transparent opacity-0/, event + ' recovers on playing')
  }
})

test('pause and ended stop the spin', () => {
  for (const event of ['onPause', 'onEnded']) {
    const tree = show()
    fire(tree, 'onPlay')
    fire(tree, event)

    assert.equal(spinning(tree), false, event + ' stops the spin')
    assert.match(String(overlay(tree).props.className), /bg-transparent opacity-0/, event + ' is not loading')
  }
})

test('a failed load settles instead of loading forever', () => {
  const tree = show()
  fire(tree, 'onError')
  assert.match(String(overlay(tree).props.className), /bg-transparent opacity-0/)
  assert.equal(spinning(tree), false)
})

test('a codec the browser cannot decode shows the notice instead of dead controls', () => {
  // ALAC in an .m4a is the real case: a valid MP4 that Chromium and Firefox refuse with
  // MEDIA_ERR_SRC_NOT_SUPPORTED (4). Before this, the element went to Paused and the page
  // showed a transport that did nothing.
  const tree = show()
  act(() => audio(tree).props.onError({ currentTarget: { error: { code: 4 } } }))

  assert.equal(tree.root.findAllByProps({ 'data-download-group': '' }).length, 1, 'download stays available')
  const notice = tree.root.findAllByType('p').find(n => String(n.props.className || '').split(/\s+/).includes('mi-audio-unplayable'))
  assert.ok(notice, 'a notice replaces the controls')
  assert.equal(notice.props.role, 'alert', 'it is announced')
  // The transport is gone; nothing invites a click that cannot work.
  assert.equal(tree.root.findAllByType('button').filter(n => String(n.props['aria-label'] || '') === 'Play').length, 0)
})

test('a transient media error still settles into the paused state, not the notice', () => {
  const tree = show()
  fire(tree, 'onPlay')
  act(() => audio(tree).props.onError({ currentTarget: { error: { code: 2 } } }))
  assert.match(String(overlay(tree).props.className), /bg-transparent opacity-0/)
  assert.equal(
    tree.root.findAllByType('p').filter(n => String(n.props.className || '').split(/\s+/).includes('mi-audio-unplayable')).length,
    0,
    'a decode error that is not "source not supported" keeps the controls'
  )
})

test('a protected route carries the stored token on both requests', () => {
  const tree = show('/private/song.mp3', 'hunter2')

  assert.equal(audio(tree).props.src, '/api/raw/?path=/private/song.mp3&odpt=hunter2')
  assert.equal(thumbnail(tree).props.src, '/api/thumbnail/?path=/private/song.mp3&size=medium&odpt=hunter2')
})

test('a public route asks for neither token', () => {
  const tree = show('/dir/song.mp3', null)

  assert.equal(audio(tree).props.src, '/api/raw/?path=/dir/song.mp3')
  assert.equal(thumbnail(tree).props.src, '/api/thumbnail/?path=/dir/song.mp3&size=medium')
})

test('a broken thumbnail becomes the music glyph, keeping its spin state', () => {
  const tree = show()
  fire(tree, 'onPlay')
  act(() => thumbnail(tree).props.onError())

  assert.equal(tree.root.findAllByType('img').length, 0, 'the broken image is gone')
  const glyph = tree.root.findAllByType('svg')[0]
  assert.ok(glyph, 'a FontAwesome glyph replaces it')
  assert.match(String(glyph.props.className), /fa-music/, 'and it is the music glyph')
  assert.match(String(glyph.props.className), /animate-spin/, 'the glyph spins while playing')
})

test('the download controls sit under the player', () => {
  const tree = show()
  assert.equal(tree.root.findAllByProps({ 'data-download-group': '' }).length, 1)
})

test('volume stays on the element instead of being mirrored into React props', () => {
  const tree = show()
  const el = audio(tree)

  // The wrapper component owned a volume prop and a volume-changed callback. The native element
  // keeps its own volume, so nothing here may re-declare or shadow it as props. The custom
  // transport reads element.volume and writes element.volume; it never becomes the authority.
  assert.equal(el.props.volume, undefined)
  assert.equal(el.props.onVolumeChange, undefined)

  const source = readFileSync(new URL('../src/components/previews/AudioPreview.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /react-audio-player|ReactAudioPlayer|playerVolume/)
})
