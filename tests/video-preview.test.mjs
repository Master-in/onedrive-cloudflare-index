/**
 * Video preview render regression: the player was migrated from plyr-react to the Video.js
 * React preset (@videojs/react/video). This mounts the real preview with the real library and
 * asserts what the player actually receives - skin, source, poster, aspect ratio, the vendored
 * stylesheet - for ordinary and hostile file names.
 *
 * It renders the component the way the app does. VideoPreview is a client-only component
 * (FileListing loads it with next/dynamic ssr:false, asserted in preview-client-boundary.test),
 * so rendering it with react-dom/server was the wrong path: the preset registers layout effects
 * and browser-facing attributes that only exist on the client, and React warns about every one
 * of them ("useLayoutEffect does nothing on the server", the fetchPriority/inert attributes).
 * Mounting it with react-test-renderer runs it where it really runs, so those warnings are gone
 * because the test is shaped correctly - not filtered out of the log.
 *
 * Scope: this file covers rendering. Lifecycle work happens in effects, so the FLV attachment is
 * proved in tests/flv-stream.test.mjs and the caption fetch/revoke in
 * tests/subtitle-track.test.mjs, both against the real modules. Neither replaces watching a
 * video in a browser; that stays a manual check.
 *
 * Run: node tests/video-preview.test.mjs
 */
import { registerHooks } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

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

const players = []

const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
const STUBS = {
  'next/link':
    'export default function Link(p){const {href,children,...r}=p;return globalThis.React.createElement("a",{href:typeof href==="string"?href:"#",...r},children)}',
  'next/router':
    'export const useRouter=()=>({asPath:globalThis.__asPath||"/dir/movie.mp4",pathname:"/[...path]",query:{},push(){},reload(){}});export default {useRouter}',
  // The real Head hoists into <head> as a side effect, which a mounted render never surfaces.
  // Rendering the children into the tree is what makes the injected stylesheet link observable.
  'next/head': 'export default function Head(p){return globalThis.React.createElement("div",{"data-head":""},p.children)}',
  'next/image': 'export default function Image(p){return globalThis.React.createElement("img",{src:p.src,alt:p.alt})}',
  'next-i18next':
    'export const useTranslation=()=>({t:(k,o)=>o?String(k).replace(/\{\{(\w+)\}\}/g,(_,n)=>String(o[n])):k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  'react-hot-toast': 'const f=()=>{};export default {success:f,error:f,loading:f,dismiss:f};export const Toaster=()=>null',
  'use-clipboard-copy': 'export const useClipboard=()=>({copied:false,copy(){}})',
  'crypto-js/sha256': 'export default x=>String(x)',
  'emoji-regex': 'export default ()=>new RegExp("(?![\\s\\S])")',
  axios: 'export default {get:()=>Promise.resolve({data:""})}',
  // A lazy import that never settles. The FLV branch must show its loading state while the
  // engine is being fetched, and leaving the import pending keeps the test at exactly that
  // moment without a real mpegts.js (which needs a document) or an unwrapped state update
  // after the render. The engine path itself is covered by flv-stream.test.mjs.
  'mpegts.js': 'await new Promise(()=>{})',
}

registerHooks({
  resolve(id, ctx, next) {
    if (id === '@videojs/react/video') players.push(id)
    if (id === 'plyr' || id === 'plyr-react' || id.startsWith('plyr/')) players.push(id)
    if (STUBS[id]) return stub(STUBS[id])
    if (id.endsWith('/site.config')) return stub('export default globalThis.__siteConfig')
    if (id.endsWith('/api.config')) return stub('export default globalThis.__apiConfig')
    if (id.endsWith('.css')) return stub('export default new Proxy({},{get:(_,k)=>String(k)})')
    // The embed-link dialog is a portal built on @headlessui, which reaches for document while
    // it commits. This file renders the player, not the dialog; its behaviour is unchanged by
    // this work and the lifecycle test stubs it for the same reason.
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

// The preset animates through requestAnimationFrame; react-test-renderer has no scheduler for
// it, and the player's popup helper fails on the missing global rather than degrading.
globalThis.requestAnimationFrame ??= callback => setTimeout(() => callback(Date.now()), 0)
globalThis.cancelAnimationFrame ??= handle => clearTimeout(handle)
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
globalThis.React = React
const TestRenderer = (await import('react-test-renderer')).default
const { act } = TestRenderer
const { default: VideoPreview, VideoSurface } = await import('../src/components/previews/VideoPreview.tsx')

const movieFile = (name, extra = {}) => ({
  id: 'v1',
  name,
  size: 1024,
  lastModifiedDateTime: '2024-03-04T05:06:07Z',
  file: { mimeType: 'video/mp4', hashes: {} },
  video: { width: 1920, height: 1080, duration: 60 },
  ...extra,
})

const mounted = []

const render = (file, asPath) => {
  globalThis.__asPath = asPath
  let tree
  act(() => {
    tree = TestRenderer.create(React.createElement(VideoPreview, { file }))
  })
  mounted.push(tree)
  return tree
}

/**
 * The player mounts its media element in an effect and then resolves a promise that updates state.
 * That update lands after the render act has returned, and React 19 reports an update outside act
 * for it. A macrotask inside act covers the promise, so the update is observed the way a browser
 * observes it instead of being filtered out of the log.
 */
// A mounted player keeps resolving its media promise after the assertion ran. Unmounting inside
// act ends that work inside the act scope, so a later test never sees an out-of-act update.
test.afterEach(async () => {
  await act(async () => {
    for (const tree of mounted.splice(0)) tree.unmount()
    await new Promise(done => setTimeout(done, 0))
  })
})
const settle = async () => {
  await act(async () => {
    await new Promise(done => setTimeout(done, 150))
  })
}

/** getStoredToken() reads window.location and localStorage once a window exists. */
const withBrowser = async fn => {
  globalThis.window = { location: { origin: 'http://localhost', hostname: 'localhost', open() {} } }
  globalThis.localStorage = { getItem: () => JSON.stringify('hunter2') }
  try {
    return await fn()
  } finally {
    delete globalThis.window
    delete globalThis.localStorage
  }
}

/** The API takes the path as a single query value; that is the contract worth asserting. */
const queryOf = (relative, origin = 'https://drive.example') => new URL(relative, origin).searchParams

const hosts = (tree, type) => tree.root.findAll(node => node.type === type)
const classOf = node => String(node.props.className ?? '')
const hostWithClass = (tree, type, needle) => hosts(tree, type).find(node => classOf(node).includes(needle))
const textOf = node =>
  typeof node === 'string'
    ? node
    : Array.isArray(node)
      ? node.map(textOf).join('')
      : node && node.children
        ? node.children.map(textOf).join('')
        : ''
const text = tree => textOf(tree.toJSON())

/** Concatenated text of a rendered instance, for a single button or label. */
const instanceText = node => {
  if (node == null) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(instanceText).join('')
  return node.children ? node.children.map(instanceText).join('') : ''
}
const html = tree => JSON.stringify(tree.toJSON())

const video = tree => {
  const node = hosts(tree, 'video')[0]
  assert.ok(node, 'expected a video element')
  return node
}
const poster = tree => {
  const node = hosts(tree, 'img')[0]
  assert.ok(node, 'expected a poster image')
  return node
}
const skin = tree => {
  const node = hostWithClass(tree, 'div', 'media-skin media-container video-skin')
  assert.ok(node, 'expected the preset skin')
  return node
}

test('the real Video.js skin renders the player, the source and the poster', async () => {
  const tree = render(movieFile('movie.mp4'), '/dir/movie.mp4')
  await settle()

  assert.equal(skin(tree).props['aria-label'], 'Media player')
  assert.equal(queryOf(video(tree).props.src).get('path'), '/dir/movie.mp4')
  assert.equal(
    queryOf(poster(tree).props.src).get('path'),
    '/dir/movie.mp4',
    'the poster comes from the thumbnail endpoint for the same file'
  )
  assert.equal(queryOf(poster(tree).props.src).get('size'), 'large')
  assert.equal(video(tree).props.playsInline, true, 'in-tree playback must stay inline')
  assert.equal(textOf(hostWithClass(tree, 'div', 'media-title')), 'movie.mp4')
  assert.doesNotMatch(html(tree), /plyr/i, 'the old player must be gone')
})

test('the aspect ratio comes from the file metadata', async () => {
  const wide = render(movieFile('wide.mp4'), '/dir/wide.mp4')
  await settle()
  assert.equal(skin(wide).props.style.aspectRatio, '1920 / 1080')

  const broken = render(movieFile('broken.mp4', { video: { width: 0, height: -1 } }), '/dir/broken.mp4')
  await settle()
  assert.equal(
    skin(broken).props.style.aspectRatio,
    '16 / 9',
    'unusable dimensions fall back to 16:9 rather than emitting "0 / -1"'
  )

  const noMeta = render(movieFile('nometa.mp4', { video: undefined }), '/dir/nometa.mp4')
  await settle()
  assert.equal(skin(noMeta).props.style.aspectRatio, '16 / 9')
})

test('a name with a space, a plus, an ampersand and a hash survives intact', async () => {
  const name = 'a+b&c#d 100%2F.mp4'
  const asPath = '/' + ['dir', name].map(encodeURIComponent).join('/')
  const tree = render(movieFile(name), asPath)
  await settle()

  const raw = queryOf(video(tree).props.src)
  assert.equal(raw.get('path'), '/dir/' + name, 'the server must recover the exact file name')
  assert.equal(raw.get('odpt'), null)

  const thumb = queryOf(poster(tree).props.src)
  assert.equal(thumb.get('path'), '/dir/' + name)
})

test('a non-ASCII path is transported without loss', async () => {
  const name = '视频 01.mp4'
  const asPath = '/' + ['个人 文件', name].map(encodeURIComponent).join('/')
  const tree = render(movieFile(name), asPath)
  await settle()

  assert.equal(queryOf(video(tree).props.src).get('path'), '/个人 文件/' + name)
})

test('the address bar query and fragment never end up in the file name', async () => {
  const tree = render(movieFile('movie.mp4'), '/dir/movie.mp4?autoplay=1#t=30')
  await settle()
  assert.equal(queryOf(video(tree).props.src).get('path'), '/dir/movie.mp4')
})

test('a protected route carries the hashed token on every request', async () => {
  await withBrowser(async () => {
    const tree = render(movieFile('movie.mp4'), '/private/movie.mp4')
    await settle()

    const raw = queryOf(video(tree).props.src)
    assert.equal(raw.get('path'), '/private/movie.mp4')
    assert.equal(raw.get('odpt'), 'hunter2', 'without the token the raw route refuses')

    const thumb = queryOf(poster(tree).props.src)
    assert.equal(thumb.get('path'), '/private/movie.mp4')
    assert.equal(thumb.get('size'), 'large')
    assert.equal(thumb.get('odpt'), 'hunter2', 'the thumbnail needs the same token or it 404s')
  })
})

test('captions are never linked directly: the player receives a blob URL or nothing', async () => {
  const tree = render(movieFile('movie.mp4'), '/dir/movie.mp4')
  await settle()
  // The .vtt sits behind the same redirect the video uses, so a <track src> cannot point at
  // it. Nothing is attached until the fetch resolves, which a mounted first render never reaches.
  assert.equal(hosts(tree, 'track').length, 0, 'no track may be rendered before the blob URL exists')
  assert.doesNotMatch(html(tree), /\.vtt/, 'the raw subtitle URL must not leak into the markup')
})

test('an FLV source waits for the engine and the surface never gives it a native src', async () => {
  const tree = render(movieFile('clip.flv'), '/dir/clip.flv')
  await settle()
  assert.match(text(tree), /Loading FLV extension\.\.\./, 'the engine is loaded lazily, so a loading state shows')
  assert.equal(hosts(tree, 'video').length, 0, 'no element is handed out before the engine exists')

  // With the engine present the surface must not give the element a src: mpegts.js owns it.
  let engineSurface
  act(() => {
    engineSurface = TestRenderer.create(
      React.createElement(VideoSurface, {
        videoName: 'clip.flv',
        videoUrl: '/api/raw/?path=/dir/clip.flv',
        width: 1280,
        height: 720,
        thumbnail: '/api/thumbnail/?path=/dir/clip.flv&size=large',
        subtitleSrc: '',
        flv: true,
        mpegts: { isSupported: () => true, createPlayer: () => ({}) },
        onStreamError: () => {},
      })
    )
  })
  assert.equal(video(engineSurface).props.src, undefined, 'a native src would fight the engine for the element')
  assert.equal(video(engineSurface).props.playsInline, true)

  // The same surface pointed at an MP4 must ignore a stale engine reference and let the
  // element stream the file itself. This is the exact shape the component is in for one
  // render right after an FLV -> MP4 switch.
  let mp4Surface
  act(() => {
    mp4Surface = TestRenderer.create(
      React.createElement(VideoSurface, {
        videoName: 'movie.mp4',
        videoUrl: '/api/raw/?path=/dir/movie.mp4',
        width: 1280,
        height: 720,
        thumbnail: '/api/thumbnail/?path=/dir/movie.mp4&size=large',
        subtitleSrc: '',
        flv: false,
        mpegts: { isSupported: () => true, createPlayer: () => ({}) },
        onStreamError: () => {},
      })
    )
  })
  assert.match(video(mp4Surface).props.src, /^\/api\/raw\/\?path=\/dir\/movie\.mp4/, 'an MP4 streams natively')
})

test('the download and external-player buttons keep working', async () => {
  await withBrowser(async () => {
    const tree = render(movieFile('movie.mp4'), '/dir/movie.mp4')
    await settle()
    const labels = hosts(tree, 'button').map(instanceText)
    for (const label of ['Download', 'Copy direct link', 'Customise link', 'IINA', 'VLC', 'PotPlayer', 'nPlayer']) {
      assert.ok(labels.includes(label), 'expected the ' + label + ' button, saw ' + JSON.stringify(labels))
    }
  })
})

test('the skin stylesheet is served from our own vendor path, not imported', async () => {
  const source = readFileSync(
    fileURLToPath(new URL('../src/components/previews/VideoPreview.tsx', import.meta.url)),
    'utf8'
  )
  assert.doesNotMatch(
    source,
    /^import\s+['"]@videojs\/react\/video\/skin\.css['"]/m,
    'importing the vendor CSS re-enters the PostCSS pipeline that cannot parse it'
  )
  assert.match(source, /const SKIN_HREF = '\/vendor\/videojs\/react-10\.8\.0\/skin\.css'/)

  const tree = render(movieFile('movie.mp4'), '/dir/movie.mp4')

  await settle()
  const links = hosts(tree, 'link').filter(node => node.props.rel === 'stylesheet')
  assert.equal(links.length, 1, 'the stylesheet must be linked exactly once')
  assert.equal(links[0].props.href, '/vendor/videojs/react-10.8.0/skin.css')

  const vendored = new URL('../public/vendor/videojs/react-10.8.0/skin.css', import.meta.url)
  assert.ok(existsSync(vendored), 'the vendored stylesheet must be checked in')
  const css = readFileSync(vendored, 'utf8')
  assert.match(css, /^@layer base \{/, 'the file must be the unmodified preset stylesheet')
  assert.doesNotMatch(css, /url\(|@import/, 'it must not pull in anything the browser cannot fetch')
})

test('the player packages are wired through the lazy boundary only', async () => {
  assert.ok(players.includes('@videojs/react/video'), 'the preset must be used')
  assert.ok(!players.includes('plyr') && !players.includes('plyr-react'), 'the old player must be gone')
})
