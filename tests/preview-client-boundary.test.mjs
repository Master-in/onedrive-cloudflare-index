/**
 * SSR boundary regression: collecting page data for the site (the file listing
 * path) must never evaluate the video player or the DOM-bound pieces it depends on.
 * Before this guard, importing FileListing in Node pulled the browser-only player at
 * module evaluation time and crashed on document.createElement.
 * Run: node --test tests/preview-client-boundary.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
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

// Packages the video preview pulls in. @videojs/react/video mounts layout hooks that need a
// DOM and ships the skin stylesheet; mpegts.js reads window at module scope. Neither may reach
// the server render graph.
const PLAYER_PACKAGES = ['@videojs/react', 'mpegts.js']
const requested = []

const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
const STUBS = {
  'next/link':
    'export default function Link(p){const {href,children,...r}=p;return globalThis.React.createElement("a",{href:typeof href==="string"?href:"#",...r},children)}',
  'next/router': 'export const useRouter=()=>({asPath:"/",pathname:"/",query:{},push(){},reload(){}});export default {useRouter}',
  'next/head': 'export default function Head(){return null}',
  'next/image': 'export default function Image(p){return globalThis.React.createElement("img",{src:p.src,alt:p.alt})}',
  // Mirror the real no-SSR boundary without pulling the lazy module into this graph.
  'next/dynamic': 'export default function dynamic(loader,options){const C=()=>null;C.loader=loader;C.options=options;return C}',
  'react-i18next': 'export const useTranslation=()=>({t:k=>k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  'react-hot-toast': 'const f=()=>{};export default {success:f,error:f,loading:f,dismiss:f};export const Toaster=()=>null',
  'use-clipboard-copy': 'export const useClipboard=()=>({copy(){}})',
  'crypto-js/sha256': 'export default x=>String(x)',
  'emoji-regex': 'export default ()=>/\\p{Emoji}/u',
  'react-syntax-highlighter/dist/cjs/styles/hljs': 'export default {}',
}

registerHooks({
  resolve(id, ctx, next) {
    const pkg = id.startsWith('@') ? id.split('/').slice(0, 2).join('/') : id.split('/')[0]
    if (PLAYER_PACKAGES.includes(pkg)) requested.push(id)
    // Node ESM cannot resolve the package's directory-style subpath; point it at the index.
    if (id === 'react-syntax-highlighter/dist/cjs/styles/hljs') id += '/index.js'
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

globalThis.React = (await import('react')).default

test('the file listing module graph loads under Node without touching browser-only players', async () => {
  const FileListing = (await import('../src/components/FileListing.tsx')).default
  assert.equal(typeof FileListing, 'function', 'FileListing should import cleanly during SSR')
  assert.deepEqual(requested, [], 'browser-only player packages must not be imported during SSR')
})

test('page entries load in Node without evaluating the player', async () => {
  const indexPage = (await import('../src/pages/index.tsx')).default
  const dynamicPage = (await import('../src/pages/[...path].tsx')).default
  assert.equal(typeof indexPage, 'function')
  assert.equal(typeof dynamicPage, 'function')
  assert.deepEqual(requested, [], 'browser-only player packages must not be imported by a page entry')
})

test('the video preview itself loads and wires the Video.js preset', async () => {
  const VideoPreview = (await import('../src/components/previews/VideoPreview.tsx')).default
  assert.equal(typeof VideoPreview, 'function', 'the preview module must evaluate under Node')
  assert.ok(
    requested.includes('@videojs/react/video'),
    'the preview must import @videojs/react/video; the player was migrated off plyr'
  )
  assert.ok(
    !requested.some(id => id === 'plyr' || id === 'plyr-react'),
    'plyr must no longer appear anywhere in the module graph'
  )
  assert.ok(
    !requested.includes('mpegts.js'),
    'mpegts.js must stay behind the lazy FLV import instead of running at module scope'
  )
})

test('sanity: the guard observes a module that really needs a browser', async () => {
  // Guards against the assertions above passing for the wrong reason.
  await assert.rejects(async () => {
    await import('mpegts.js')
  }, /document|window|ReferenceError|is not defined/)
  assert.ok(requested.includes('mpegts.js'), 'the resolve hook must observe the direct import')
})

test('FileListing keeps video/audio previews behind an ssr:false dynamic boundary', () => {
  const source = readFileSync(fileURLToPath(new URL('../src/components/FileListing.tsx', import.meta.url)), 'utf8')
  assert.doesNotMatch(source, /^import\s+VideoPreview\s+from/m, 'VideoPreview must not be a static import')
  assert.match(
    source,
    /const VideoPreview = dynamic\(\(\) => import\('\.\/previews\/VideoPreview'\), \{\s*ssr: false,?\s*\}\)/,
    'VideoPreview must be loaded through dynamic(..., { ssr: false })'
  )
})
