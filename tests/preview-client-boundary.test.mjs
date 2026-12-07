/**
 * SSR boundary regression: collecting page data for the site (the file listing
 * path) must never evaluate browser-only player libraries such as plyr.
 * Before this guard, importing FileListing in Node pulled "plyr" at module
 * evaluation time and crashed on document.createElement.
 * Run: node --test tests/preview-client-boundary.test.mjs
 */
import { registerHooks } from 'node:module'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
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

// Packages that evaluate DOM APIs at module scope and therefore explode during SSR.
// plyr touches document.createElement, mpegts.js touches window.
const BROWSER_ONLY = ['plyr', 'mpegts.js']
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
  'next-i18next': 'export const useTranslation=()=>({t:k=>k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  'react-hot-toast': 'const f=()=>{};export default {success:f,error:f,loading:f,dismiss:f};export const Toaster=()=>null',
  'use-clipboard-copy': 'export const useClipboard=()=>({copy(){}})',
  'crypto-js/sha256': 'export default x=>String(x)',
  'emoji-regex': 'export default ()=>/\\p{Emoji}/u',
  'react-syntax-highlighter/dist/cjs/styles/hljs': 'export default {}',
}

// pnpm keeps plyr nested under plyr-react, so a bare 'plyr' specifier does not resolve
// from this project root. Find the nested copy so the sanity check still evaluates
// the real module instead of failing with ERR_MODULE_NOT_FOUND for the wrong reason.
function plyrEntry() {
  const pnpmDir = new URL('../node_modules/.pnpm/', import.meta.url)
  for (const dirent of readdirSync(pnpmDir, { withFileTypes: true })) {
    if (!dirent.isDirectory() || !dirent.name.startsWith('plyr@')) continue
    const candidate = fileURLToPath(
      new URL(`../node_modules/.pnpm/${dirent.name}/node_modules/plyr/dist/plyr.js`, import.meta.url)
    )
    try {
      readFileSync(candidate)
      return candidate
    } catch {}
  }
  return null
}

registerHooks({
  resolve(id, ctx, next) {
    const pkg = id.startsWith('@') ? id.split('/').slice(0, 2).join('/') : id.split('/')[0]
    if (BROWSER_ONLY.includes(pkg)) requested.push(id)
    // Node ESM cannot resolve the package's directory-style subpath; point it at the index.
    if (id === 'react-syntax-highlighter/dist/cjs/styles/hljs') id += '/index.js'
    if (STUBS[id]) return stub(STUBS[id])
    if (id === 'plyr') {
      const entry = plyrEntry()
      if (entry) return { url: pathToFileURL(entry).href, shortCircuit: true }
    }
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

test('sanity: the browser-only list actually detects a direct plyr import', async () => {
  // Guards against the assertion above passing for the wrong reason.
  await assert.rejects(async () => {
    await import('plyr')
  }, /document|window|ReferenceError|is not defined/)
  assert.ok(requested.includes('plyr'), 'the resolve hook must observe the direct plyr import')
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
