
/**
 * Mounted-lifecycle regression for the video preview. tests/video-preview.test.mjs renders
 * the component to static markup, which never runs an effect; this file mounts the real
 * component with react-test-renderer so the effects that attach the FLV engine, walk the
 * player through a source change and fetch captions actually execute.
 *
 * What is faked and what is real:
 *   real   - VideoPreview / VideoSurface, their effects, useAsync state machine, fileBrowserLinks,
 *            attachFlvStream, loadSubtitleTrack, the hashed-token lookup, URL.createObjectURL /
 *            revokeObjectURL (Node's own Blob URL registry, so a non-Blob argument throws here
 *            exactly as it does in a browser)
 *   faked  - the player render layers (@videojs/react/video becomes plain host elements so
 *            react-test-renderer can expose the <video> props), mpegts.js (a recording engine
 *            whose resolvable gate lets a test decide when the lazy import lands), axios,
 *            next/*, next-i18next
 *
 * This proves the state machine and the teardown order. It cannot prove that a real FLV
 * decodes, that the real Video.js skin paints, or that a browser honours a MediaSource -
 * those stay a manual check in a browser.
 *
 * Run: node tests/video-preview-lifecycle.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

// The rendered components name icons by string; without the app's library every icon logs
// "Could not find icon" and renders a placeholder instead of the real glyph.
import './helpers/fontAwesomeLibrary.mjs'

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

/* ------------------------------------------------------------------ *
 * Global test doubles
 * ------------------------------------------------------------------ */

/** Every unhandled rejection seen while the suite runs; the caption path must add none. */
const unhandled = []
process.on('unhandledRejection', reason => unhandled.push(reason))

/** Blob URLs minted and revoked through the real Node implementation. */
const createdBlobUrls = []
const revokedBlobUrls = []
const realCreateObjectURL = URL.createObjectURL.bind(URL)
const realRevokeObjectURL = URL.revokeObjectURL.bind(URL)
URL.createObjectURL = data => {
  const url = realCreateObjectURL(data)
  createdBlobUrls.push(url)
  return url
}
URL.revokeObjectURL = url => {
  revokedBlobUrls.push(url)
  realRevokeObjectURL(url)
}

/** The <video> instance every engine is handed, so assertions can identify the element. */
const videoElement = { tag: 'video' }

/** Recording stand-in for mpegts.js. */
const engine = {
  supported: true,
  players: [],
  isSupported() {
    return engine.supported
  },
  createPlayer(source) {
    const player = {
      source,
      element: undefined,
      calls: [],
      listeners: { error: [] },
      on(event, listener) {
        player.listeners[event].push(listener)
      },
      off(event, listener) {
        player.listeners[event] = player.listeners[event].filter(entry => entry !== listener)
      },
      attachMediaElement(element) {
        player.element = element
        player.calls.push('attach')
      },
      load() {
        player.calls.push('load')
      },
      unload() {
        player.calls.push('unload')
      },
      detachMediaElement() {
        player.calls.push('detach')
      },
      destroy() {
        player.calls.push('destroy')
      },
      /** Fire the demuxer's error event the way mpegts.js does. */
      fail(type, detail) {
        for (const listener of [...player.listeners.error]) listener(type, detail)
      },
    }
    engine.players.push(player)
    return player
  },
}

/** A promise pair a test resolves to decide when the lazy mpegts import completes. */
const deferred = () => {
  let resolve
  const promise = new Promise(done => (resolve = done))
  return { promise, resolve }
}

let mpegtsLoads = 0

const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })

// The player render layers are the only thing replaced inside @videojs/react. Video forwards
// its ref to a real host <video>, which is what lets the surface's effect find the element.
//
// The stub also does the one job a real renderer performs and react-test-renderer does not:
// it applies props.src to the host instance during the commit. Without that the mock element
// is never given a source, so a teardown that blanks the element (see the isolation section at
// the end of this file) could not be observed. Props still pass through untouched, so the
// rendered tree keeps reporting what the component asked for.
const VIDEOJS_STUB = `
const { useRef, useLayoutEffect, useCallback, forwardRef, createElement } = globalThis.React
export const Video = forwardRef(function Video(props, ref) {
  const { children, ...rest } = props
  const nodeRef = useRef(null)
  // The ref callback must keep its identity across renders: a fresh function would make React
  // detach and re-attach it every commit, and every attach hands out a new mock instance,
  // which would hide the fact that one element survives a props change.
  const attach = useCallback(
    node => {
      nodeRef.current = node
      if (node) {
        const seen = globalThis.__renderedVideoNodes || (globalThis.__renderedVideoNodes = [])
        if (seen.indexOf(node) === -1) seen.push(node)
      }
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    },
    [ref]
  )
  useLayoutEffect(() => {
    const node = nodeRef.current
    // A source is assigned by the renderer, before passive effects run. A missing src means
    // "no native source" (the FLV engine owns the element), not "clear the element".
    if (node && typeof props.src === 'string') node.src = props.src
  }, [props.src])
  return createElement('video', Object.assign({}, rest, { ref: attach }), children)
})
export const VideoPlayer = props => globalThis.React.createElement('div', { 'data-player': '' }, props.children)
export const VideoSkin = props => globalThis.React.createElement('div', { 'data-skin': '' }, props.children)
`

// The gate is read when the module evaluates, so a test can hold the lazy import open and
// then release it to land the engine at a chosen moment.
const MPEGTS_STUB = `
if (globalThis.__mpegtsGate) { await globalThis.__mpegtsGate }
export default globalThis.__mpegtsEngine
`

// A run counter keeps each import a distinct module, so a cached evaluation from an earlier
// test cannot answer for this one.
const mpegtsModule = () => stub(MPEGTS_STUB + ';//' + ++mpegtsLoads)

const STUBS = {
  'next/link':
    'export default function Link(p){const {href,children,...r}=p;return globalThis.React.createElement("a",{href:typeof href==="string"?href:"#",...r},children)}',
  'next/head': 'export default function Head(p){return globalThis.React.createElement("div",{"data-head":""},p.children)}',
  'next/image': 'export default function Image(p){return globalThis.React.createElement("img",{src:p.src,alt:p.alt})}',
  'react-i18next': 'export const useTranslation=()=>({t:(k,o)=>o?String(k).replace(/\{\{(\w+)\}\}/g,(_,n)=>String(o[n])):k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  'react-hot-toast': 'const f=()=>{};export default {success:f,error:f,loading:f,dismiss:f};export const Toaster=()=>null',
  'use-clipboard-copy': 'export const useClipboard=()=>({copied:false,copy(){}})',
  'crypto-js/sha256': 'export default x=>String(x)',
  'emoji-regex': 'export default ()=>/\p{Emoji}/u',
  // Headless UI v2 exposes the dialog parts as flat exports; the embed menu is the only user here.
  '@headlessui/react':
    "const D=p=>p.open?globalThis.React.createElement('div',{'data-dialog':''},p.children):null;export const Dialog=D;export const DialogBackdrop=p=>null;export const DialogPanel=p=>globalThis.React.createElement('div',{},p.children);export const DialogTitle=p=>globalThis.React.createElement('h2',{},p.children);export const Description=p=>globalThis.React.createElement('div',{},p.children);export const Menu=p=>null;export const MenuButton=p=>null;export const MenuItems=p=>null;export const MenuItem=p=>null",
}

registerHooks({
  resolve(id, ctx, next) {
    if (id === 'mpegts.js') return mpegtsModule()
    if (id === '@videojs/react/video') return stub(VIDEOJS_STUB)
    if (id === 'next/router') {
      return stub(
        'export const useRouter=()=>({asPath:globalThis.__asPath,pathname:"/[...path]",query:{},push(){},reload(){}});export default {useRouter}'
      )
    }
    if (id === 'axios') return stub('export default {get:(url,config)=>globalThis.__axiosGet(url,config)}')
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
globalThis.__mpegtsEngine = engine
const TestRenderer = (await import('react-test-renderer')).default
const { act } = TestRenderer
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const { default: VideoPreview, VideoSurface } = await import('../src/components/previews/VideoPreview.tsx')

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

const movieFile = (name, extra = {}) => ({
  id: 'v1',
  name,
  size: 1024,
  lastModifiedDateTime: '2024-03-04T05:06:07Z',
  file: { mimeType: 'video/mp4', hashes: {} },
  video: { width: 1920, height: 1080, duration: 60 },
  ...extra,
})

const mount = async (file, asPath) => {
  globalThis.__asPath = asPath
  let renderer
  act(() => {
    renderer = TestRenderer.create(React.createElement(VideoPreview, { file }), {
      createNodeMock: element => (element.type === 'video' ? videoElement : null),
    })
  })
  await act(async () => {
    await new Promise(done => setTimeout(done, 120))
  })

  return renderer
}

const rerender = (renderer, file, asPath) => {
  globalThis.__asPath = asPath
  act(() => {
    renderer.update(React.createElement(VideoPreview, { file }))
  })
}

const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise(done => setTimeout(done, ms))
  })
}

const markup = renderer => JSON.stringify(renderer.toJSON())

const videoOf = renderer => renderer.root.findByType('video')

test.beforeEach(() => {
  engine.players.length = 0
  engine.supported = true
  unhandled.length = 0
  createdBlobUrls.length = 0
  revokedBlobUrls.length = 0
  globalThis.__mpegtsGate = undefined
  globalThis.__renderedVideoNodes = []
  globalThis.__axiosGet = () => Promise.resolve({ data: new Blob(['WEBVTT'], { type: 'text/vtt' }) })
})

/* ------------------------------------------------------------------ *
 * FLV ownership
 * ------------------------------------------------------------------ */

test('an FLV file hands the element to the engine and never gives it a src', async () => {
  const gate = deferred()
  globalThis.__mpegtsGate = gate.promise

  const renderer = await mount(movieFile('clip.flv'), '/dir/clip.flv')
  assert.match(markup(renderer), /Loading FLV extension/, 'the engine is imported lazily, so a loading state shows')

  gate.resolve()
  await flush()

  assert.equal(engine.players.length, 1)
  const player = engine.players[0]
  assert.equal(player.source.url, '/api/raw/?path=/dir/clip.flv')
  assert.equal(player.source.type, 'flv')
  assert.equal(player.element, videoElement, 'the engine feeds the same element the skin owns')
  assert.deepEqual(player.calls, ['attach', 'load'])
  assert.equal(videoOf(renderer).props.src, undefined, 'a native src would fight the engine for the element')

  await act(async () => {

    renderer.unmount()

  })
})

test('switching from FLV to MP4 never routes the MP4 through the engine', async () => {
  const gate = deferred()
  globalThis.__mpegtsGate = gate.promise

  const renderer = await mount(movieFile('clip.flv'), '/dir/clip.flv')
  gate.resolve()
  await flush()
  assert.equal(engine.players.length, 1, 'the FLV file is playing through the engine')

  // useAsync keeps its previous result, so the resolved engine is still in hand here. That is
  // exactly the state the preview is in for the first render after the switch.
  rerender(renderer, movieFile('movie.mp4'), '/dir/movie.mp4')
  await flush()

  assert.equal(engine.players.length, 1, 'the MP4 must not create a second mpegts player')
  assert.ok(
    engine.players.every(player => !/movie\.mp4/.test(player.source.url)),
    'no player may be pointed at the mp4'
  )

  assert.equal(videoOf(renderer).props.src, '/api/raw/?path=/dir/movie.mp4', 'the element streams the mp4 natively')

  const tree = markup(renderer)
  assert.doesNotMatch(tree, /Cannot preview/, 'a leftover engine must not be reported as a stream failure')
  assert.doesNotMatch(tree, /Loading FLV extension/, 'the MP4 is not waiting for an FLV engine')

  await act(async () => {

    renderer.unmount()

  })
})

test('an engine that resolves after the switch is ignored, not attached', async () => {
  const gate = deferred()
  globalThis.__mpegtsGate = gate.promise

  // The FLV file starts the lazy import, and the user switches away before it lands. useAsync
  // must not hand the late result to the MP4 that is on screen by then.
  const renderer = await mount(movieFile('clip.flv'), '/dir/clip.flv')
  assert.match(markup(renderer), /Loading FLV extension/)

  rerender(renderer, movieFile('movie.mp4'), '/dir/movie.mp4')
  assert.equal(videoOf(renderer).props.src, '/api/raw/?path=/dir/movie.mp4', 'the MP4 plays while the import is pending')

  gate.resolve()
  await flush()

  assert.equal(engine.players.length, 0, 'a late engine must not take over a playable file')
  assert.equal(videoOf(renderer).props.src, '/api/raw/?path=/dir/movie.mp4')
  assert.doesNotMatch(markup(renderer), /Cannot preview/)

  await act(async () => {

    renderer.unmount()

  })
})

test('an FLV stream error is cleared when the next file is playable', async () => {
  const gate = deferred()
  globalThis.__mpegtsGate = gate.promise

  const renderer = await mount(movieFile('broken.flv'), '/dir/broken.flv')
  gate.resolve()
  await flush()

  act(() => {
    engine.players[0].fail('NetworkError', 'NetworkException')
  })
  await flush()
  assert.match(markup(renderer), /Cannot preview/, 'a dead stream is reported instead of an empty player')
  assert.deepEqual(engine.players[0].calls, ['attach', 'load', 'unload', 'detach', 'destroy'])

  rerender(renderer, movieFile('movie.mp4'), '/dir/movie.mp4')
  await flush()

  assert.doesNotMatch(markup(renderer), /Cannot preview/, 'the verdict belonged to the previous file')
  assert.equal(videoOf(renderer).props.src, '/api/raw/?path=/dir/movie.mp4')

  await act(async () => {

    renderer.unmount()

  })
})

test('changing the FLV source tears the old player down before starting the new one', async () => {
  const gate = deferred()
  globalThis.__mpegtsGate = gate.promise

  const renderer = await mount(movieFile('first.flv'), '/dir/first.flv')
  gate.resolve()
  await flush()
  assert.equal(engine.players.length, 1)

  rerender(renderer, movieFile('second.flv'), '/dir/second.flv')
  await flush()

  assert.equal(engine.players.length, 2, 'the new source needs its own player')
  assert.deepEqual(engine.players[0].calls, ['attach', 'load', 'unload', 'detach', 'destroy'])
  assert.deepEqual(engine.players[1].calls, ['attach', 'load'])
  assert.equal(engine.players[1].source.url, '/api/raw/?path=/dir/second.flv')
  assert.equal(engine.players[0].listeners.error.length, 0, 'the dead player keeps no listener')

  await act(async () => {

    renderer.unmount()

  })
})

test('unmounting destroys the player and drops the error listener', async () => {
  const gate = deferred()
  globalThis.__mpegtsGate = gate.promise

  const renderer = await mount(movieFile('clip.flv'), '/dir/clip.flv')
  gate.resolve()
  await flush()
  const player = engine.players[0]
  assert.equal(player.listeners.error.length, 1)

  act(() => renderer.unmount())

  assert.deepEqual(player.calls, ['attach', 'load', 'unload', 'detach', 'destroy'])
  assert.equal(player.listeners.error.length, 0)
})

/* ------------------------------------------------------------------ *
 * Captions
 * ------------------------------------------------------------------ */

test('a caption response that is not a blob is dropped instead of rejecting', async () => {
  // A string is what the raw route answers with when it is not the file itself:
  // URL.createObjectURL throws on it, and that throw used to escape as an unhandled rejection.
  globalThis.__axiosGet = () => Promise.resolve({ data: '' })

  const renderer = await mount(movieFile('movie.mp4'), '/dir/movie.mp4')
  await flush(10)

  assert.equal(createdBlobUrls.length, 0, 'nothing may be allocated for an unusable response')
  assert.equal(renderer.root.findAllByType('track').length, 0, 'no caption track is attached')
  assert.equal(videoOf(renderer).props.src, '/api/raw/?path=/dir/movie.mp4', 'the video still plays')
  assert.deepEqual(unhandled, [], 'the component must not surface an unhandled rejection')

  await act(async () => {

    renderer.unmount()

  })
})

test('a failing caption request leaves the video playing', async () => {
  globalThis.__axiosGet = () => Promise.reject(new Error('404'))

  const renderer = await mount(movieFile('movie.mp4'), '/dir/movie.mp4')
  await flush(10)

  assert.equal(renderer.root.findAllByType('track').length, 0)
  assert.equal(videoOf(renderer).props.src, '/api/raw/?path=/dir/movie.mp4')
  assert.deepEqual(unhandled, [])

  await act(async () => {

    renderer.unmount()

  })
})

test('a caption that loads becomes a blob URL and is revoked exactly once', async () => {
  const renderer = await mount(movieFile('movie.mp4'), '/dir/movie.mp4')
  await flush(10)

  const tracks = renderer.root.findAllByType('track')
  assert.equal(tracks.length, 1, 'a usable .vtt is attached')
  const blobUrl = tracks[0].props.src
  assert.match(blobUrl, /^blob:/, 'the track points at a blob, never at the raw API')
  assert.equal(tracks[0].props.kind, 'captions')
  assert.equal(createdBlobUrls.length, 1)

  act(() => renderer.unmount())
  assert.deepEqual(revokedBlobUrls, [blobUrl], 'the object URL is released with the component')
})

test('a caption response arriving after unmount allocates nothing', async () => {
  const gate = deferred()
  globalThis.__axiosGet = () => gate.promise

  const renderer = await mount(movieFile('movie.mp4'), '/dir/movie.mp4')
  act(() => renderer.unmount())

  gate.resolve({ data: new Blob(['WEBVTT'], { type: 'text/vtt' }) })
  await flush(10)

  assert.equal(createdBlobUrls.length, 0, 'a URL minted after unmount would never be revoked')
  assert.equal(revokedBlobUrls.length, 0)
  assert.deepEqual(unhandled, [])
})

/* ------------------------------------------------------------------ *
 * Element isolation across a source change
 *
 * mpegts.js gives up an element by blanking it, in detachMediaElement:
 *   this._mediaElement.src = ''; this._mediaElement.removeAttribute('src')
 * (node_modules/mpegts.js/dist/mpegts.js). A <video> that React reuses across a source
 * change would therefore lose the new file's src to the previous player's teardown: the
 * commit assigns the new source first, then the old passive cleanup runs and clears it.
 * The engine double below performs that same write on the element it really holds, so the
 * effect is observable here instead of being assumed.
 * ------------------------------------------------------------------ */

/** One observable media element: writes to src and removeAttribute('src') are recorded. */
const makeMediaNode = () => {
  const node = { type: 'video', writes: [], removed: [] }
  let current = undefined
  Object.defineProperty(node, 'src', {
    get: () => current,
    set(value) {
      current = value
      node.writes.push(value)
    },
  })
  node.removeAttribute = name => {
    if (name === 'src') {
      current = undefined
      node.removed.push(name)
    }
  }
  return node
}

/** An engine whose teardown blanks the element it was attached to, exactly like mpegts.js. */
const detachingEngine = () => {
  const record = { players: [] }
  record.isSupported = () => true
  record.createPlayer = source => {
    const player = {
      source,
      element: undefined,
      calls: [],
      listeners: { error: [] },
      on(event, listener) {
        player.listeners[event].push(listener)
      },
      off(event, listener) {
        player.listeners[event] = player.listeners[event].filter(entry => entry !== listener)
      },
      attachMediaElement(element) {
        player.element = element
        player.calls.push('attach')
      },
      load() {
        player.calls.push('load')
      },
      unload() {
        player.calls.push('unload')
      },
      detachMediaElement() {
        player.calls.push('detach')
        if (player.element) {
          player.element.src = ''
          player.element.removeAttribute('src')
        }
      },
      destroy() {
        player.calls.push('destroy')
      },
    }
    record.players.push(player)
    return player
  }
  return record
}

/** Mounts the real preview against observable media elements. */
const mountObservable = async (file, asPath) => {
  globalThis.__asPath = asPath
  let renderer
  act(() => {
    renderer = TestRenderer.create(React.createElement(VideoPreview, { file }), {
      createNodeMock: element => (element.type === 'video' ? makeMediaNode() : null),
    })
  })
  await act(async () => {
    await new Promise(done => setTimeout(done, 120))
  })

  return renderer
}

/** Every element the surface has rendered so far, in mount order. */
const renderedNodes = () => globalThis.__renderedVideoNodes || []

test('a source change gives the new file its own media element', async () => {
  const detach = detachingEngine()
  globalThis.__mpegtsEngine = detach

  try {
    const renderer = await mountObservable(movieFile('clip.flv'), '/dir/clip.flv')
    await flush()

    assert.equal(detach.players.length, 1, 'the FLV file plays through the engine')
    const flvNode = detach.players[0].element
    assert.ok(flvNode, 'the engine was handed an element')
    assert.equal(flvNode.src, undefined, 'an FLV element is owned by the engine, not by a src')
    assert.deepEqual(renderedNodes(), [flvNode])

    rerender(renderer, movieFile('movie.mp4'), '/dir/movie.mp4')
    await flush()

    // The old player really was torn down, and it really blanked the element it held.
    assert.deepEqual(detach.players[0].calls, ['attach', 'load', 'unload', 'detach', 'destroy'])
    assert.deepEqual(flvNode.removed, ['src'], 'the dead player cleared its own element')

    const nodes = renderedNodes()
    assert.equal(nodes.length, 2, 'the MP4 is rendered on a fresh element, not the FLV one')
    assert.notEqual(nodes[1], flvNode, 'the elements are distinct')
    assert.equal(
      nodes[1].src,
      '/api/raw/?path=/dir/movie.mp4',
      'the new element keeps the mp4 source the old teardown would have wiped'
    )

    await act(async () => {

      renderer.unmount()

    })
  } finally {
    globalThis.__mpegtsEngine = engine
  }
})

test('a controlled teardown without a key wipes the new element, so the isolation is load-bearing', async () => {
  // Negative control. This renders the same exported surface, the same engine and the same
  // teardown sequence, and omits only the key - the shape VideoPreview had before the fix.
  // It must end with the MP4's source gone; if it did not, the test above would prove nothing.
  const detach = detachingEngine()

  const Switch = ({ file, engineRef }) => {
    const flv = file.name.endsWith('.flv')
    return React.createElement(VideoSurface, {
      videoName: file.name,
      videoUrl: '/api/raw/?path=/dir/' + file.name,
      thumbnail: '/api/thumbnail/?path=/dir/thumb.jpg&size=large',
      subtitleSrc: '',
      flv,
      mpegts: engineRef,
      onStreamError: () => {},
    })
  }

  let renderer
  act(() => {
    renderer = TestRenderer.create(React.createElement(Switch, { file: movieFile('clip.flv'), engineRef: detach }), {
      createNodeMock: element => (element.type === 'video' ? makeMediaNode() : null),
    })
  })
  await flush()

  assert.equal(detach.players.length, 1)
  const node = detach.players[0].element

  act(() => {
    renderer.update(
      React.createElement(Switch, { file: movieFile('movie.mp4'), engineRef: detach })
    )
  })
  await flush()

  assert.deepEqual(detach.players[0].calls, ['attach', 'load', 'unload', 'detach', 'destroy'])
  assert.equal(renderedNodes().length, 1, 'without a key React reuses the element')
  assert.deepEqual(node.writes, ['/api/raw/?path=/dir/movie.mp4', ''], 'the src was assigned, then cleared')
  assert.equal(node.src, undefined, 'the unkeyed element lost the mp4 source: this is the defect')

  await act(async () => {

    renderer.unmount()

  })
})