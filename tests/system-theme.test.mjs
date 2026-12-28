/**
 * The dark theme is derived from the colour-scheme media query through useSyncExternalStore.
 * These assertions pin the three contracts that make that safe: a deterministic server snapshot,
 * a subscription that is added and removed by the same API, and a re-render when the query fires.
 *
 * Run: node tests/system-theme.test.mjs
 */
import './helpers/typescriptLoader.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { act, create } = await import('react-test-renderer')
const { renderToString } = await import('react-dom/server')
const useSystemTheme = (await import('../src/utils/useSystemTheme.ts')).default

const QUERY = '(prefers-color-scheme: dark)'

const Probe = () => React.createElement('span', { 'data-theme': useSystemTheme() }, 'theme')

function fakeMediaQuery(options = {}) {
  const { matches = false, listenerApi = true } = options
  const listeners = new Set()
  const query = { matches, addCalls: 0, removeCalls: 0, wrongType: 0 }
  const record = type => {
    if (type !== 'change') query.wrongType++
  }
  if (listenerApi) {
    query.addEventListener = (type, listener) => {
      record(type)
      listeners.add(listener)
      query.addCalls++
    }
    query.removeEventListener = (type, listener) => {
      record(type)
      listeners.delete(listener)
      query.removeCalls++
    }
  } else {
    query.addListener = listener => {
      listeners.add(listener)
      query.addCalls++
    }
    query.removeListener = listener => {
      listeners.delete(listener)
      query.removeCalls++
    }
  }
  query.fire = next => {
    query.matches = next
    for (const listener of [...listeners]) listener({ matches: next })
  }
  query.listeners = listeners
  return query
}

function withWindow(query) {
  globalThis.window = {
    matchMedia: requested => {
      assert.equal(requested, QUERY, 'the hook must ask for the dark colour scheme')
      return query
    },
  }
}

function withoutWindow() {
  delete globalThis.window
}

test('the server snapshot is the app default, not the client preference', () => {
  const query = fakeMediaQuery({ matches: false })
  withWindow(query)
  const html = renderToString(React.createElement(Probe))
  assert.match(html, /data-theme="dark"/)
  assert.equal(query.addCalls, 0, 'a server render must not subscribe')
  withoutWindow()
})

test('the first client render reads the media query', async () => {
  const query = fakeMediaQuery({ matches: false })
  withWindow(query)
  let renderer
  await act(async () => {
    renderer = create(React.createElement(Probe))
  })
  assert.equal(renderer.toJSON().props['data-theme'], 'light')
  assert.equal(query.addCalls, 1)
  assert.equal(query.listeners.size, 1)
  await act(async () => renderer.unmount())
  assert.equal(query.listeners.size, 0, 'unmounting must drop the subscription')
  assert.equal(query.removeCalls, 1)
  withoutWindow()
})

test('a change event switches the rendered theme and keeps one subscription', async () => {
  const query = fakeMediaQuery({ matches: false })
  withWindow(query)
  let renderer
  await act(async () => {
    renderer = create(React.createElement(Probe))
  })
  assert.equal(renderer.toJSON().props['data-theme'], 'light')
  await act(async () => {
    query.fire(true)
  })
  assert.equal(renderer.toJSON().props['data-theme'], 'dark')
  await act(async () => {
    query.fire(false)
  })
  assert.equal(renderer.toJSON().props['data-theme'], 'light')
  assert.equal(query.addCalls, 1, 'a change event must not re-subscribe')
  assert.equal(query.wrongType, 0)
  await act(async () => renderer.unmount())
  withoutWindow()
})

test('engines with only the legacy listener API subscribe and clean up through it', async () => {
  const query = fakeMediaQuery({ matches: true, listenerApi: false })
  withWindow(query)
  let renderer
  await act(async () => {
    renderer = create(React.createElement(Probe))
  })
  assert.equal(renderer.toJSON().props['data-theme'], 'dark')
  assert.equal(query.addCalls, 1)
  await act(async () => renderer.unmount())
  assert.equal(query.removeCalls, 1)
  assert.equal(query.listeners.size, 0)
  withoutWindow()
})

test('without matchMedia the hook stays on the default and never throws', async () => {
  globalThis.window = {}
  let renderer
  await act(async () => {
    renderer = create(React.createElement(Probe))
  })
  assert.equal(renderer.toJSON().props['data-theme'], 'light')
  await act(async () => renderer.unmount())
  withoutWindow()
})

test('CodePreview takes its theme from the shared useTheme hook', () => {
  // useTheme reflects the theme actually applied to <html>, so a manual light/dark switch also
  // updates the code-block highlighting; useSystemTheme alone no longer drives any component.
  const codePreview = readFileSync(new URL('../src/components/previews/CodePreview.tsx', import.meta.url), 'utf8')
  assert.match(codePreview, /import useTheme from '\.\.\/\.\.\/utils\/useTheme'/)
  assert.doesNotMatch(codePreview, /react-use-system-theme/)
  assert.match(codePreview, /const theme = useTheme\(\)/)
})
