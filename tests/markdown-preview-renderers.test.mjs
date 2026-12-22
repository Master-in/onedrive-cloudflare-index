/**
 * react-markdown 8 hands a renderer the intrinsic element attributes plus its own node
 * metadata (node / index / sourcePosition). The custom img and code renderers must accept that
 * shape and must not forward the metadata into the DOM: a spread of the rest props used to leak
 * a node object onto the rendered element.
 *
 * Run: node tests/markdown-preview-renderers.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const swc = await import('next/dist/build/swc/index.js')

const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })

const STUBS = {
  'react-i18next': 'export const useTranslation=()=>({t:(k)=>k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  'react-syntax-highlighter': "export const LightAsync = props => globalThis.React.createElement('pre', { 'data-language': props.language, 'data-keys': Object.keys(props).join(','), 'data-tag': props.PreTag }, props.children)",
  'react-syntax-highlighter/dist/cjs/styles/hljs': 'export const tomorrowNight={};export const tomorrow={};export const tomorrowNightEighties={}',
  '../../utils/fetchOnMount': 'export default () => globalThis.__markdownState',
  '../FourOhFour': "export default props => globalThis.React.createElement('div', { 'data-error': props.errorMsg || '' })",
  '../Loading': "export default props => globalThis.React.createElement('div', { 'data-loading': props.loadingText || '' })",
  '../DownloadBtnGtoup': 'export default () => null',
  './Containers': "export const PreviewContainer = props => globalThis.React.createElement('div', { 'data-preview': '' }, props.children);export const DownloadBtnContainer = props => globalThis.React.createElement('div', { 'data-downloads': '' }, props.children)",
  'crypto-js/sha256': 'export default value => String(value)',
}

globalThis.__siteConfig = { protectedRoutes: [], title: 'Test', icon: '/icon.png', baseDirectory: '/Public' }
globalThis.__markdownState = { response: '', error: null, validating: false }

registerHooks({
  resolve(id, context, next) {
    if (STUBS[id]) return stub(STUBS[id])
    if (id.endsWith('/site.config')) return stub('export default globalThis.__siteConfig')
    if (id.endsWith('.css')) return stub('export default {}')
    if (id.startsWith('.') && !/\.[a-z]+$/i.test(id)) {
      const path = fileURLToPath(new URL(id, context.parentURL))
      for (const extension of ['.js', '.tsx', '.ts', '.json']) {
        try {
          readFileSync(path + extension)
          id += extension
          break
        } catch {}
      }
    }
    return next(id, context)
  },
  load(url, context, nextLoad) {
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
    return nextLoad(url, context)
  },
})

const React = (await import('react')).default
globalThis.React = React
const { act, create } = await import('react-test-renderer')
const MarkdownPreview = (await import('../src/components/previews/MarkdownPreview.tsx')).default

const h = React.createElement

const DOC = [
  '# Heading',
  '',
  '![relative](shot.png)',
  '',
  '![absolute](https://example.invalid/remote.png)',
  '',
  '```js',
  'const a = 1',
  '```',
  '',
  'Inline `inline()` call.',
  '',
].join('\n')

const findByType = (node, type, found = []) => {
  if (!node || typeof node !== 'object') return found
  if (Array.isArray(node)) {
    for (const child of node) findByType(child, type, found)
    return found
  }
  if (node.type === type) found.push(node)
  findByType(node.children, type, found)
  return found
}

const mount = async () => {
  let renderer
  await act(async () => {
    renderer = create(h(MarkdownPreview, { file: { name: 'doc.md' }, path: '/Public/dir/doc.md' }))
  })
  return renderer
}

test('relative images resolve through the raw endpoint and absolute ones stay untouched', async () => {
  globalThis.__markdownState = { response: DOC, error: null, validating: false }
  const renderer = await mount()
  const images = findByType(renderer.toJSON(), 'img')
  assert.equal(images.length, 2)
  assert.equal(images[0].props.src, '/api/raw/?path=/Public/dir/shot.png')
  assert.equal(images[0].props.alt, 'relative')
  assert.equal(images[1].props.src, 'https://example.invalid/remote.png')
  await act(async () => renderer.unmount())
})

test('the code renderer forwards only syntax props, never the markdown node', async () => {
  globalThis.__markdownState = { response: DOC, error: null, validating: false }
  const renderer = await mount()
  const pres = findByType(renderer.toJSON(), 'pre')
  const blocks = pres.filter(node => 'data-language' in node.props)
  assert.equal(blocks.length, 1, 'one fenced block is rendered by the highlighter')
  const wrappers = pres.filter(node => !('data-language' in node.props))
  assert.equal(wrappers.length, 1, 'react-markdown still wraps the block in its own pre')
  assert.equal(wrappers[0].children[0], blocks[0], 'the highlighter pre is the wrapper child')
  const block = blocks[0]
  assert.equal(block.props['data-language'], 'js')
  assert.equal(block.props['data-tag'], 'div')
  const keys = block.props['data-keys'].split(',')
  assert.ok(keys.includes('children'))
  assert.ok(!keys.includes('node'), 'the markdown node must not reach the element props')
  assert.ok(!keys.includes('index'))
  assert.deepEqual(block.children, ['const a = 1'])
  const inline = findByType(renderer.toJSON(), 'code')
  assert.equal(inline.length, 1)
  assert.deepEqual(inline[0].children, ['inline()'])
  await act(async () => renderer.unmount())
})

test('the error and loading branches still short-circuit the markdown render', async () => {
  globalThis.__markdownState = { response: null, error: 'boom', validating: false }
  let renderer
  await act(async () => {
    renderer = create(h(MarkdownPreview, { file: { name: 'doc.md' }, path: '/Public/dir/doc.md' }))
  })
  assert.equal(findByType(renderer.toJSON(), 'div').filter(node => node.props['data-error'] === 'boom').length, 1)
  await act(async () => renderer.unmount())

  globalThis.__markdownState = { response: null, error: null, validating: true }
  await act(async () => {
    renderer = create(h(MarkdownPreview, { file: { name: 'doc.md' }, path: '/Public/dir/doc.md' }))
  })
  assert.equal(findByType(renderer.toJSON(), 'pre').length, 0)
  await act(async () => renderer.unmount())
})