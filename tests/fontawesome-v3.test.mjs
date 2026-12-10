/**
 * React 19 moved the app to @fortawesome/react-fontawesome 3 and fontawesome-svg-core 6.
 * The component still resolves string icon names through the global library, and the app still
 * turns off the library's own CSS injection in _app.tsx and imports the stylesheet itself.
 * A v3 renderer resolves icons through the same library instance the app fills, so a regression
 * shows up either as a placeholder glyph or as a duplicated <style> block in the markup.
 *
 * Run: node tests/fontawesome-v3.test.mjs
 */
import './helpers/fontAwesomeLibrary.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const React = (await import('react')).default
const { renderToStaticMarkup } = await import('react-dom/server')
const { FontAwesomeIcon } = await import('@fortawesome/react-fontawesome')
const svgCore = await import('@fortawesome/fontawesome-svg-core')
const { faSearch } = await import('@fortawesome/free-solid-svg-icons')

const require = createRequire(import.meta.url)
const packageJson = name => JSON.parse(readFileSync(require.resolve(name + '/package.json'), 'utf8'))
const read = file => readFileSync(fileURLToPath(new URL('../' + file, import.meta.url)), 'utf8')
const h = React.createElement

test('the installed renderer is v3 and accepts the React 19 peer', () => {
  const renderer = packageJson('@fortawesome/react-fontawesome')
  assert.match(renderer.version, /^3\./)
  const reactPeer = renderer.peerDependencies.react
  assert.ok(reactPeer.includes('^18') && reactPeer.includes('^19'), 'peer range must accept React 18 and 19: ' + reactPeer)
  assert.match(renderer.peerDependencies['@fortawesome/fontawesome-svg-core'], /^~(6|7)/)
  assert.ok(FontAwesomeIcon && (typeof FontAwesomeIcon === 'function' || typeof FontAwesomeIcon === 'object'), 'the component is exported')
  assert.match(packageJson('@fortawesome/fontawesome-svg-core').version, /^6\./)
})

test('_app registers through the ESM entry the components import', () => {
  const app = read('src/pages/_app.tsx')
  // @fortawesome/fontawesome-svg-core ships index.js (CJS) and index.mjs (ESM). Requiring the CJS
  // build here gave _app a library object the components never saw: string icons then rendered no
  // <svg> on the server but did in the browser (React #418 hydration mismatch).
  const requireCore = app.indexOf("require('@fortawesome/fontawesome-svg-core')")
  const importCore = app.indexOf("import { library, config } from '@fortawesome/fontawesome-svg-core'")
  const autoAddCss = app.indexOf('config.autoAddCss = false')
  const addIcons = app.indexOf('library.add(')
  assert.equal(requireCore, -1, 'the CJS require would register into a second, unused library')
  assert.ok(importCore > 0, 'svg-core must be imported so it shares the component ESM instance')
  assert.ok(autoAddCss > importCore, 'autoAddCss must be turned off after importing svg-core')
  assert.ok(addIcons > autoAddCss, 'the library is filled only after CSS injection is disabled')
  assert.match(app, /^import '@fortawesome\/fontawesome-svg-core\/styles\.css'/m)
})

test('the CJS require and the ESM import expose different library objects', () => {
  const cjsLibrary = require('@fortawesome/fontawesome-svg-core').library
  assert.notEqual(cjsLibrary, svgCore.library, 'two builds, two libraries: mixing them hides registrations')
})

test('a string icon name resolves to the real glyph and injects no stylesheet', () => {
  const commonjsCore = require('@fortawesome/fontawesome-svg-core')
  for (const core of [svgCore, commonjsCore]) {
    core.config.autoAddCss = false
    if (!(core.library.definitions.fas && core.library.definitions.fas.search)) core.library.add(faSearch)
  }
  const html = renderToStaticMarkup(h(FontAwesomeIcon, { icon: 'search' }))
  assert.match(html, /^<svg/)
  assert.ok(html.includes('svg-inline--fa'))
  // fontawesome 6 renamed the glyph; the legacy name resolves through the library alias.
  assert.ok(html.includes('fa-magnifying-glass'), 'the resolved glyph keeps its icon name: ' + html.slice(0, 200))
  assert.ok(html.includes('data-icon="magnifying-glass"'))
  assert.ok(html.includes('<path'), 'a real glyph carries path data instead of a placeholder')
  assert.ok(!html.includes('<style'), 'the app supplies the stylesheet, so the icon must not inject one')
})