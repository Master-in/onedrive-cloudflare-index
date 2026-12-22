/**
 * Offline frontend regression: renders the list and grid folder layouts and the
 * setup-wizard callback checks with in-process doubles. No browser, no network.
 * Run: node --test tests/frontend-render.test.mjs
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
globalThis.__siteConfig = { baseDirectory: '/Public', maxItems: 100, kvPrefix: '', protectedRoutes: ['/private'], userPrincipalName: 'owner@example.invalid', title: 'Test' }
globalThis.__apiConfig = { driveApi: 'https://graph.invalid/v1.0/me/drive', authApi: 'https://login.invalid/token', cacheControlHeader: 's-maxage=60', clientId: 'fixture', redirectUri: 'http://localhost', scope: 'User.Read' }
const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
const STUBS = {
  'next/link':
    'export default function Link(p){const {href,children,...r}=p;return globalThis.React.createElement("a",{href:typeof href==="string"?href:"#",...r},children)}',
  'next/router': 'export const useRouter=()=>({asPath:"/",pathname:"/",query:{},push(){},reload(){}});export default {useRouter}',
  'next/head': 'export default function Head(){return null}',
  'react-i18next': 'export const useTranslation=()=>({t:(k)=>k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  'react-hot-toast': 'const f=()=>{};export default {success:f,error:f,loading:f,dismiss:f};export const Toaster=()=>null',
  'use-clipboard-copy': 'export const useClipboard=()=>({copy(){}})',
  'crypto-js/sha256': 'export default x=>String(x)',
  'emoji-regex': 'export default ()=>/\\p{Emoji}/u',
}

registerHooks({
  resolve(id, ctx, next) {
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
const FolderListLayout = (await import('../src/components/FolderListLayout.tsx')).default
const FolderGridLayout = (await import('../src/components/FolderGridLayout.tsx')).default
const { checkCallbackUrl } = await import('../src/utils/oauthSetup.ts')

const FIXTURE = [
  { id: '1', name: 'notes.txt', size: 12, lastModifiedDateTime: '2024-01-02T03:04:05Z', file: { mimeType: 'text/plain', hashes: {} } },
  { id: '2', name: 'Photos', size: 0, lastModifiedDateTime: '2024-02-03T04:05:06Z',
    folder: { childCount: 7, view: { sortBy: 'name', sortOrder: 'ascending', viewType: 'thumbnails' } } },
  { id: '3', name: 'movie.mp4', size: 999, lastModifiedDateTime: '2024-03-04T05:06:07Z', file: { mimeType: 'video/mp4', hashes: {} }, video: {} },
  { id: '4', name: '.password', size: 4, lastModifiedDateTime: '2024-04-05T06:07:08Z', file: { mimeType: 'text/plain', hashes: {} } },
]
const model = children => ({
  path: '/dir', token: null, folderChildren: children, selected: {}, toggleItemSelected() {}, totalSelected: 0,
  toggleTotalSelected() {}, totalGenerating: false, handleSelectedDownload() {}, folderGenerating: {},
  handleSelectedPermalink: () => '/x', handleFolderDownload: () => () => {},
})

test('list layout renders every child and keeps its link shape', () => {
  const html = renderToStaticMarkup(React.createElement(FolderListLayout, model(FIXTURE)))
  for (const name of ['notes.txt', 'Photos', 'movie.mp4']) assert.ok(html.includes(name), `missing ${name}`)
  assert.match(html, /href="\/dir\/notes\.txt"/)
  assert.match(html, /href="\/dir\/Photos"/)
  assert.match(html, /<h2 class="heading">Folders<span>1<\/span><\/h2>/, 'folder group heading and count')
  assert.match(html, /<h2 class="heading">Files<span>3<\/span><\/h2>/, 'file group heading and count')
  assert.ok(html.indexOf('Photos') < html.indexOf('notes.txt'), 'folders grouped before files')
})

test('grid layout renders a thumbnail slot for folders and files', () => {
  const html = renderToStaticMarkup(React.createElement(FolderGridLayout, model(FIXTURE)))
  assert.ok(html.includes('notes.txt') && html.includes('Photos'))
  assert.match(html, /<img[^>]+\/api\/thumbnail\/\?path=\/dir\/notes\.txt&amp;size=medium/)
  assert.doesNotMatch(html, /thumbnail[^"]*Photos/, 'folders do not request a thumbnail')
})

test('selection offers no checkbox for the .password marker file', () => {
  const html = renderToStaticMarkup(React.createElement(FolderListLayout, model(FIXTURE)))
  const boxes = html.match(/type="checkbox"/g) ?? []
  assert.equal(boxes.length, 3, 'two files plus the select-all box, never .password')
  assert.doesNotMatch(html, /Select file: \.password/)
})

test('an empty folder renders the empty state with a live region', () => {
  const html = renderToStaticMarkup(React.createElement(FolderListLayout, model([])))
  assert.match(html, /role="status"/)
  assert.match(html, /Nothing here\./)
})

test('every row action is labelled for assistive technology', () => {
  const html = renderToStaticMarkup(React.createElement(FolderListLayout, model(FIXTURE)))
  assert.match(html, /aria-label="Actions: notes\.txt"/)
  assert.match(html, /aria-label="Download file: notes\.txt"/)
  assert.match(html, /aria-label="Download folder: Photos"/)
})

test('setup wizard accepts only this deployment redirect with code and state', () => {
  const ok = checkCallbackUrl('http://localhost/?code=abc&state=xyz', 'http://localhost')
  assert.equal(ok.ok, true)
  assert.equal(checkCallbackUrl('http://evil.example/?code=abc&state=xyz', 'http://localhost').problem, 'origin')
  assert.equal(checkCallbackUrl('http://localhost/?state=xyz', 'http://localhost').problem, 'code')
  assert.equal(checkCallbackUrl('http://localhost/?code=abc', 'http://localhost').problem, 'state')
  assert.equal(checkCallbackUrl('not a url', 'http://localhost').problem, 'malformed')
  assert.equal(checkCallbackUrl('http://user:pw@localhost/?code=abc&state=xyz', 'http://localhost').problem, 'origin')
})