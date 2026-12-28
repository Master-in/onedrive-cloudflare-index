/**
 * The theme control. Two things matter and are easy to break: the stored choice must win over the
 * OS preference, and applying a theme must set the \`dark\` class the whole CSS keys off.
 *
 * The DOM is faked just enough for theme.ts's browser branch; the pure part is tested directly.
 *
 * Run: node tests/theme.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import './helpers/typescriptLoader.mjs'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && !/\.(js|ts|tsx|json|mjs|cjs)$/i.test(specifier) && context.parentURL) {
      const base = fileURLToPath(new URL(specifier, context.parentURL))
      for (const ext of ['.ts', '.tsx', '.js', '.json']) {
        if (existsSync(base + ext)) return nextResolve(specifier + ext, context)
      }
    }
    return nextResolve(specifier, context)
  },
})

function installDom() {
  const store = new Map()
  const classes = new Set()
  globalThis.window = {
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }),
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
  }
  globalThis.document = {
    documentElement: {
      classList: {
        contains: c => classes.has(c),
        toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
        add: c => classes.add(c),
        remove: c => classes.delete(c),
      },
      style: {},
    },
  }
  globalThis.Event = class {
    constructor(type) {
      this.type = type
    }
  }
  return { store, classes }
}

const { resolveTheme, applyTheme, getTheme, toggleTheme, readStoredTheme, THEME_STORAGE_KEY, THEME_INIT_SCRIPT } =
  await import('../src/utils/theme.ts')

test('stored choice wins, otherwise the OS preference is used', () => {
  assert.equal(resolveTheme('dark', 'light'), 'dark')
  assert.equal(resolveTheme('light', 'dark'), 'light')
  assert.equal(resolveTheme(null, 'dark'), 'dark')
  assert.equal(resolveTheme(null, 'light'), 'light')
})

test('applying a theme sets the dark class, color-scheme and storage', () => {
  const { store, classes } = installDom()
  applyTheme('dark')
  assert.equal(classes.has('dark'), true)
  assert.equal(globalThis.document.documentElement.style.colorScheme, 'dark')
  assert.equal(store.get(THEME_STORAGE_KEY), 'dark')
  assert.equal(getTheme(), 'dark')

  applyTheme('light')
  assert.equal(classes.has('dark'), false)
  assert.equal(globalThis.document.documentElement.style.colorScheme, 'light')
  assert.equal(getTheme(), 'light')
})

test('toggle flips the current theme', () => {
  installDom()
  applyTheme('light')
  assert.equal(toggleTheme(), 'dark')
  assert.equal(getTheme(), 'dark')
  assert.equal(toggleTheme(), 'light')
})

test('readStoredTheme ignores junk values', () => {
  const { store } = installDom()
  store.set(THEME_STORAGE_KEY, 'purple')
  assert.equal(readStoredTheme(), null)
  store.set(THEME_STORAGE_KEY, 'dark')
  assert.equal(readStoredTheme(), 'dark')
})

test('the boot script consults the stored value then the media query', () => {
  assert.ok(THEME_INIT_SCRIPT.includes('od-theme'))
  assert.ok(THEME_INIT_SCRIPT.includes('prefers-color-scheme: dark'))
  assert.ok(THEME_INIT_SCRIPT.includes("classList.toggle('dark'"))
})
