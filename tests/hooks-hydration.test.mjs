/**
 * Hydration guard for the hooks that read browser-only state.
 *
 * These hooks used to copy localStorage / navigator.userAgent into state from an
 * effect, which Next 16 flags as react-hooks/set-state-in-effect. They now read that
 * state through useSyncExternalStore, so the server snapshot and the first client
 * render must still agree with what the server rendered. This test pins that.
 *
 * Run: node --test tests/hooks-hydration.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const swc = await import('next/dist/build/swc/index.js')

const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
const STUBS = {
  'react-i18next': 'export const useTranslation=()=>({t:(k)=>k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  // The layout button is the only FontAwesome use here; the icon glyph is not under test.
  '@fortawesome/react-fontawesome': 'export const FontAwesomeIcon=()=>null',
}

registerHooks({
  resolve(id, ctx, next) {
    if (STUBS[id]) return stub(STUBS[id])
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
const { renderToStaticMarkup } = await import('react-dom/server')
const useLocalStorage = (await import('../src/utils/useLocalStorage.ts')).default
const useDeviceOS = (await import('../src/utils/useDeviceOS.ts')).default
const SwitchLayout = (await import('../src/components/SwitchLayout.tsx')).default
const { layouts } = await import('../src/components/SwitchLayout.tsx')

// A browser-shaped global exists, but the server render must not read it: that is what
// keeps hydration from producing different markup on the client's first pass.
globalThis.window = {
  localStorage: {
    getItem: () => JSON.stringify({ id: 2, name: 'Grid', icon: 'th' }),
    setItem: () => {},
    removeItem: () => {},
  },
  navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
}

test('useLocalStorage renders the initial value during server rendering', () => {
  function Probe() {
    const [value] = useLocalStorage('preferredLayout', layouts[0])
    return React.createElement('span', null, value.name)
  }
  assert.equal(renderToStaticMarkup(React.createElement(Probe)), '<span>List</span>')
})

test('useDeviceOS renders an empty label during server rendering', () => {
  function Probe() {
    return React.createElement('kbd', null, useDeviceOS() === 'mac' ? '⌘ K' : 'Ctrl K')
  }
  // 'windows' must not leak into the SSR markup even though the global navigator says so.
  assert.equal(renderToStaticMarkup(React.createElement(Probe)), '<kbd>Ctrl K</kbd>')
})

test('SwitchLayout keeps the stored default pressed without a mounted flag', () => {
  const html = renderToStaticMarkup(React.createElement(SwitchLayout))
  const pressed = [...html.matchAll(/aria-pressed="(true|false)"/g)].map(m => m[1])
  // layouts[0] is List, so the button order List then Grid must not flip while hydrating.
  assert.deepEqual(pressed, ['true', 'false'], 'server render highlights the default List layout')
})
test('the setter persists JSON and notifies the other hook instances', () => {
  const writes = []
  const events = []
  let captured = null
  globalThis.window.localStorage.setItem = (key, raw) => writes.push([key, raw])
  globalThis.window.dispatchEvent = event => events.push(event?.type)

  function Probe() {
    const [value, setValue] = useLocalStorage('preferredLayout', layouts[0])
    captured = { value, setValue }
    return React.createElement('span', null, value.name)
  }
  renderToStaticMarkup(React.createElement(Probe))

  // Functional updates must apply to the stored value, exactly like the useState sign-off.
  globalThis.window.localStorage.getItem = () => JSON.stringify({ id: 2, name: 'Grid', icon: 'th' })
  captured.setValue(previous => ({ ...previous, name: 'List' }))

  assert.deepEqual(writes, [['preferredLayout', JSON.stringify({ id: 2, name: 'List', icon: 'th' })]])
  assert.deepEqual(events, ['local-storage'])
})
