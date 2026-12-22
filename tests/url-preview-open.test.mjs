/**
 * .url shortcut preview: the Open URL button must hand the browser the whole link and must not
 * open an empty window.
 *
 * A .url file is an InternetShortcut: "[InternetShortcut]", one "URL=" line, optional keys. The
 * link itself can carry its own '=' (every query string does) and a CRLF file leaves a CR at the
 * end of the line, so splitting on '=' is wrong and the CR is not part of the address. The button
 * previously did both: `split('=')[1]` truncated the link at the first '=' after URL=, and an
 * empty or missing URL still opened a blank tab. This exercises the real component with a real
 * click handler through react-test-renderer, since a static render cannot press a button.
 *
 * Run: node tests/url-preview-open.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import './helpers/fontAwesomeLibrary.mjs'

const swc = await import('next/dist/build/swc/index.js')

/** The file body the preview sees, mirroring useFileContent's return shape. */
globalThis.__fileContent = { response: '', error: '', validating: false }
globalThis.__asPath = '/dir/link.url'
globalThis.__opened = []

const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
const STUBS = {
  'next/router':
    'export const useRouter=()=>({asPath:globalThis.__asPath,pathname:"/[...path]",query:{},push(){}});export default {useRouter}',
  // Interpolation matters here: the button title embeds the link, so the stub must substitute
  // {{url}} the way i18next does.
  'react-i18next':
    'export const useTranslation=()=>({t:(k,o)=>o&&typeof o.url==="string"?k.split("{{url}}").join(o.url):k});export default {}',
  'react-hot-toast': 'const f=()=>{};export default {success:f,error:f,loading:f,dismiss:f}',
  'use-clipboard-copy': 'export const useClipboard=()=>({copy(){}})',
  'crypto-js/sha256': 'export default x=>String(x)',
  'emoji-regex': 'export default ()=>new RegExp("(?![\\s\\S])")',
}

registerHooks({
  resolve(id, ctx, next) {
    if (STUBS[id]) return stub(STUBS[id])
    // The download buttons import next/image; the real package is ESM-only under .js paths.
    if (id === 'next/image') return stub('export default function Image(p){return globalThis.React.createElement("img",{src:p.src,alt:p.alt})}')
    if (id.endsWith('/site.config')) return stub('export default {}')
    if (id.endsWith('.css')) return stub('export default new Proxy({},{get:(_,k)=>String(k)})')
    // Presentational boundaries and the data hook, so the test owns the file body.
    if (/(^|\/)FourOhFour$/.test(id))
      return stub(
        'export default function FourOhFour(p){return globalThis.React.createElement("div",{"data-404":String(p.errorMsg)},String(p.errorMsg))}'
      )
    if (/(^|\/)Loading$/.test(id))
      return stub(
        'export const LoadingIcon=()=>globalThis.React.createElement("span",{"data-loading-icon":""});export default function Loading(p){return globalThis.React.createElement("div",{"data-loading":String(p.loadingText)},String(p.loadingText))}'
      )
    if (/(^|\/)Containers$/.test(id))
      return stub(
        'const box=n=>function(p){return globalThis.React.createElement("div",{"data-container":n},p.children)};export const PreviewContainer=box("preview");export const DownloadBtnContainer=box("download")'
      )
    if (/(^|\/)fetchOnMount$/.test(id))
      return stub('export default ()=>globalThis.__fileContent')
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
const TextPreview = (await import('../src/components/previews/URLPreview.tsx')).default

globalThis.window = {
  open: url => {
    globalThis.__opened.push(url)
  },
}

/** Render the preview over one file body and return the tree. */
const show = (fileContent, asPath = '/dir/link.url') => {
  globalThis.__fileContent = fileContent
  globalThis.__asPath = asPath
  globalThis.__opened = []
  let tree
  act(() => {
    tree = TestRenderer.create(React.createElement(TextPreview, { file: { name: 'link.url' } }))
  })
  return tree
}

const button = tree => tree.root.findByType('button')
const openClick = tree => {
  act(() => button(tree).props.onClick())
  return globalThis.__opened
}

test('a query string survives the shortcut parser', () => {
  const body =
    '[InternetShortcut]\r\n' +
    'URL=https://example.com/watch?v=1&t=30\r\n' +
    'IconIndex=1\r\n'
  const tree = show({ response: body, error: '', validating: false })

  // The raw file is still what the reader shows.
  assert.equal(tree.root.findByType('pre').props.children, body)

  const title = button(tree).props.title
  assert.equal(title, 'Open URL https://example.com/watch?v=1&t=30', 'the title carries the whole link')

  assert.deepEqual(openClick(tree), ['https://example.com/watch?v=1&t=30'])
})

test('a link without its own = is opened unchanged', () => {
  const tree = show({ response: '[InternetShortcut]\nURL=https://example.com/path\n', error: '', validating: false })
  assert.deepEqual(openClick(tree), ['https://example.com/path'])
})

test('a shortcut with no URL line does not open a blank tab', () => {
  const tree = show({ response: '[InternetShortcut]\r\nIconIndex=0\r\n', error: '', validating: false })
  assert.equal(button(tree).props.title, 'Open URL ', 'the title shows no link when there is none')
  assert.deepEqual(openClick(tree), [])
})

test('an empty URL= does not open a blank tab', () => {
  const tree = show({ response: '[InternetShortcut]\nURL=\n', error: '', validating: false })
  assert.deepEqual(openClick(tree), [])
})

test('an empty file reports an empty file instead of a button', () => {
  const tree = show({ response: '', error: '', validating: false })
  assert.equal(tree.root.findByProps({ 'data-404': 'File is empty.' }).props['data-404'], 'File is empty.')
  assert.equal(tree.root.findAllByType('button').length, 0)
})

test('a load error is reported as the error', () => {
  const tree = show({ response: '', error: 'Cannot read file', validating: false })
  assert.equal(tree.root.findByProps({ 'data-404': 'Cannot read file' }).props['data-404'], 'Cannot read file')
})

test('while the body is loading the button is not offered', () => {
  const tree = show({ response: '', error: '', validating: true })
  assert.equal(tree.root.findByType('div').props['data-loading'], undefined)
  assert.equal(tree.root.findAllByProps({ 'data-loading': 'Loading file content...' }).length, 1)
  assert.equal(tree.root.findAllByType('button').length, 0)
})
