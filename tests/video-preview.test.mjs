/**
 * Video preview render regression: the player was migrated from plyr-react to the Video.js
 * React preset (@videojs/react/video). This renders the real preview with the real library
 * under Node and asserts what the markup actually carries - skin, source, poster, aspect
 * ratio, the vendored stylesheet - for ordinary and hostile file names.
 *
 * Scope: this file covers rendering only. Lifecycle work happens in effects, which a
 * static render never runs, so the FLV attachment is proved in tests/flv-stream.test.mjs
 * and the caption fetch/revoke in tests/subtitle-track.test.mjs, both against the real
 * modules. Neither replaces watching a video in a browser; that stays a manual check.
 *
 * Run: node tests/video-preview.test.mjs
 */
import { registerHooks } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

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
  // The real Head hoists into <head> as a side effect, which a static render cannot
  // surface. Rendering the children into the tree is what makes the injected
  // stylesheet link observable here.
  'next/head':
    'export default function Head(p){return globalThis.React.createElement("div",{"data-head":""},p.children)}',
  'next/image': 'export default function Image(p){return globalThis.React.createElement("img",{src:p.src,alt:p.alt})}',
  'next-i18next':
    'export const useTranslation=()=>({t:k=>k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  'react-hot-toast': 'const f=()=>{};export default {success:f,error:f,loading:f,dismiss:f};export const Toaster=()=>null',
  'use-clipboard-copy': 'export const useClipboard=()=>({copy(){}})',
  'crypto-js/sha256': 'export default x=>String(x)',
  'emoji-regex': 'export default ()=>/\p{Emoji}/u',
  axios: 'export default {get:()=>Promise.resolve({data:""})}',
}

registerHooks({
  resolve(id, ctx, next) {
    const pkg = id.startsWith('@') ? id.split('/').slice(0, 2).join('/') : id.split('/')[0]
    if (pkg === '@videojs/react' || pkg === 'mpegts.js') players.push(id)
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
const { renderToStaticMarkup } = await import('react-dom/server')
const VideoPreview = (await import('../src/components/previews/VideoPreview.tsx')).default
const { VideoSurface } = await import('../src/components/previews/VideoPreview.tsx')

const movieFile = (name, extra = {}) => ({
  id: 'v1',
  name,
  size: 1024,
  lastModifiedDateTime: '2024-03-04T05:06:07Z',
  file: { mimeType: 'video/mp4', hashes: {} },
  video: { width: 1920, height: 1080, duration: 60 },
  ...extra,
})

const render = (file, asPath) => {
  globalThis.__asPath = asPath
  return renderToStaticMarkup(React.createElement(VideoPreview, { file }))
}

/** getStoredToken() reads window.location and localStorage once a window exists. */
const withBrowser = (fn) => {
  globalThis.window = { location: { origin: 'http://localhost', hostname: 'localhost' } }
  globalThis.localStorage = { getItem: () => JSON.stringify('hunter2') }
  try {
    return fn()
  } finally {
    delete globalThis.window
    delete globalThis.localStorage
  }
}

/** Pull one attribute out of the markup under test. */
const attr = (html, re, what) => {
  const m = html.match(re)
  assert.ok(m, 'expected the markup to carry ' + what)
  return m[1]
}

/**
 * The API takes the path as a single query value; that is the contract worth asserting.
 * The markup escapes "&" as "&amp;", so undo that before parsing - otherwise the token
 * arrives as a parameter literally named "amp;odpt".
 */
const queryOf = (relative, origin = 'https://drive.example') =>
  new URL(relative.replace(/&amp;/g, '&'), origin).searchParams

test('the real Video.js skin renders the player, the source and the poster', () => {
  const html = render(movieFile('movie.mp4'), '/dir/movie.mp4')

  assert.match(html, /class="media-skin media-container video-skin"/i, 'the preset skin must render')
  assert.match(html, /aria-label="Media player"/)
  assert.equal(queryOf(attr(html, /<video[^>]*src="([^"]+)"/, 'the video source')).get('path'), '/dir/movie.mp4')
  assert.equal(
    queryOf(attr(html, /<img[^>]*src="([^"]+)"/, 'the poster')).get('path'),
    '/dir/movie.mp4',
    'the poster comes from the thumbnail endpoint for the same file'
  )
  assert.equal(queryOf(attr(html, /<img[^>]*src="([^"]+)"/, 'the poster')).get('size'), 'large')
  assert.match(html, /playsinline/i)
  assert.match(html, /class="media-title">movie.mp4</)
  assert.doesNotMatch(html, /plyr/i, 'the old player must be gone')
})

test('the aspect ratio comes from the file metadata', () => {
  assert.match(render(movieFile('wide.mp4'), '/dir/wide.mp4'), /aspect-ratio:1920 \/ 1080/)
  assert.match(
    render(movieFile('broken.mp4', { video: { width: 0, height: -1 } }), '/dir/broken.mp4'),
    /aspect-ratio:16 \/ 9/,
    'unusable dimensions fall back to 16:9 rather than emitting "0 / -1"'
  )
  assert.match(
    render(movieFile('nometa.mp4', { video: undefined }), '/dir/nometa.mp4'),
    /aspect-ratio:16 \/ 9/
  )
})

test('a name with a space, a plus, an ampersand and a hash survives intact', () => {
  const name = 'a+b&c#d 100%2F.mp4'
  const asPath = '/' + ['dir', name].map(encodeURIComponent).join('/')
  const html = render(movieFile(name), asPath)

  const raw = queryOf(attr(html, /<video[^>]*src="([^"]+)"/, 'the video source'))
  assert.equal(raw.get('path'), '/dir/' + name, 'the server must recover the exact file name')
  assert.equal(raw.get('odpt'), null)

  const thumb = queryOf(attr(html, /<img[^>]*src="([^"]+)"/, 'the poster'))
  assert.equal(thumb.get('path'), '/dir/' + name)
})

test('a non-ASCII path is transported without loss', () => {
  const name = '视频 01.mp4'
  const asPath = '/' + ['个人 文件', name].map(encodeURIComponent).join('/')
  const html = render(movieFile(name), asPath)

  assert.equal(
    queryOf(attr(html, /<video[^>]*src="([^"]+)"/, 'the video source')).get('path'),
    '/个人 文件/' + name
  )
})

test('the address bar query and fragment never end up in the file name', () => {
  const html = render(movieFile('movie.mp4'), '/dir/movie.mp4?autoplay=1#t=30')
  assert.equal(
    queryOf(attr(html, /<video[^>]*src="([^"]+)"/, 'the video source')).get('path'),
    '/dir/movie.mp4'
  )
})

test('a protected route carries the hashed token on every request', () => {
  withBrowser(() => {
    const html = render(movieFile('movie.mp4'), '/private/movie.mp4')

    const raw = queryOf(attr(html, /<video[^>]*src="([^"]+)"/, 'the video source'))
    assert.equal(raw.get('path'), '/private/movie.mp4')
    assert.equal(raw.get('odpt'), 'hunter2', 'without the token the raw route refuses')

    const thumb = queryOf(attr(html, /<img[^>]*src="([^"]+)"/, 'the poster'))
    assert.equal(thumb.get('path'), '/private/movie.mp4')
    assert.equal(thumb.get('size'), 'large')
    assert.equal(thumb.get('odpt'), 'hunter2', 'the thumbnail needs the same token or it 404s')
  })
})

test('captions are never linked directly: the player receives a blob URL or nothing', () => {
  const html = render(movieFile('movie.mp4'), '/dir/movie.mp4')
  // The .vtt sits behind the same redirect the video uses, so a <track src> cannot point at
  // it. Nothing is attached until the fetch resolves, which a static render never reaches.
  assert.doesNotMatch(html, /<track/, 'no track may be rendered before the blob URL exists')
  assert.doesNotMatch(html, /\.vtt/, 'the raw subtitle URL must not leak into the markup')
})

test('an FLV source waits for the engine and then hands the element over', () => {
  const html = render(movieFile('clip.flv'), '/dir/clip.flv')
  assert.match(html, /Loading FLV extension\.\.\./, 'the engine is loaded lazily, so a loading state shows')

  // With the engine present the surface must not give the element a src: mpegts.js owns it.
  const surface = renderToStaticMarkup(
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
  assert.doesNotMatch(surface, /<video[^>]*src=/, 'a native src would fight the engine for the element')
  assert.match(surface, /<video[^>]*playsinline/i)

  // The same surface pointed at an MP4 must ignore a stale engine reference and let the
  // element stream the file itself. This is the exact shape the component is in for one
  // render right after an FLV -> MP4 switch.
  const mp4 = renderToStaticMarkup(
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
  assert.match(mp4, /<video[^>]*src="\/api\/raw\/\?path=\/dir\/movie\.mp4/, 'an MP4 streams natively')
})

test('the download and external-player buttons keep working', () => {
  withBrowser(() => {
    const html = render(movieFile('movie.mp4'), '/dir/movie.mp4')
    for (const label of ['Download', 'Copy direct link', 'Customise link', 'IINA', 'VLC', 'PotPlayer', 'nPlayer']) {
      assert.match(html, new RegExp('>' + label + '<'), 'expected the ' + label + ' button')
    }
  })
})

test('the skin stylesheet is served from our own vendor path, not imported', () => {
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

  const html = render(movieFile('movie.mp4'), '/dir/movie.mp4')
  assert.match(
    html,
    /<link rel="stylesheet" href="\/vendor\/videojs\/react-10\.8\.0\/skin\.css"\/>/,
    'the stylesheet must be linked, not imported'
  )

  const vendored = new URL('../public/vendor/videojs/react-10.8.0/skin.css', import.meta.url)
  assert.ok(existsSync(vendored), 'the vendored stylesheet must be checked in')
  const css = readFileSync(vendored, 'utf8')
  assert.match(css, /^@layer base \{/, 'the file must be the unmodified preset stylesheet')
  assert.doesNotMatch(css, /url\(|@import/, 'it must not pull in anything the browser cannot fetch')
})

test('the player packages are wired through the lazy boundary only', () => {
  assert.ok(players.includes('@videojs/react/video'), 'the preset must be used')
  assert.ok(!players.includes('plyr') && !players.includes('plyr-react'), 'the old player must be gone')
})
