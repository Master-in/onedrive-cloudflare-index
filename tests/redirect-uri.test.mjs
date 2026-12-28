/**
 * Redirect URI derivation.
 *
 * The value has to be exactly right in two places at once: as the `redirect_uri` sent to Microsoft,
 * and as the expected origin/path the callback is checked against. Deriving both from one function is
 * what keeps them equal. These cases pin the header handling that makes it work across local dev,
 * Cloudflare (forwarded headers) and a proxy that comma-joins values.
 *
 * Run: node tests/redirect-uri.test.mjs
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

const { deriveRedirectUri, resolveRedirectUri, isLocalhost } = await import('../src/utils/redirectUri.ts')

test('a Cloudflare request derives https from the forwarded headers', () => {
  const uri = deriveRedirectUri({
    'x-forwarded-host': 'onedrive.sayaka.top',
    'x-forwarded-proto': 'https',
    host: 'onedrive.sayaka.top',
  })
  assert.equal(uri, 'https://onedrive.sayaka.top/api/oauth')
})

test('local development on localhost gets http, not https', () => {
  // No forwarded proto in next dev; loopback must stay http or the redirect is unusable.
  const uri = deriveRedirectUri({ host: 'localhost:3000' })
  assert.equal(uri, 'http://localhost:3000/api/oauth')
})

test('127.0.0.1 is treated as loopback too', () => {
  assert.equal(deriveRedirectUri({ host: '127.0.0.1:3000' }), 'http://127.0.0.1:3000/api/oauth')
})

test('a real host without a forwarded proto defaults to https', () => {
  assert.equal(deriveRedirectUri({ host: 'example.com' }), 'https://example.com/api/oauth')
})

test('comma-joined proxy headers use the first value', () => {
  const uri = deriveRedirectUri({
    'x-forwarded-host': 'edge.example.com, internal.example.com',
    'x-forwarded-proto': 'https, http',
    host: 'internal.example.com',
  })
  assert.equal(uri, 'https://edge.example.com/api/oauth')
})

test('x-forwarded-host wins over host', () => {
  const uri = deriveRedirectUri({ 'x-forwarded-host': 'public.example.com', host: 'internal.local' })
  assert.equal(uri, 'https://public.example.com/api/oauth')
})

test('no host yields an empty string rather than a broken URL', () => {
  assert.equal(deriveRedirectUri({}), '')
})

test('an explicit configuration overrides derivation', () => {
  const uri = resolveRedirectUri(
    { 'x-forwarded-host': 'ignored.example.com', 'x-forwarded-proto': 'https' },
    'https://pinned.example.com/api/oauth'
  )
  assert.equal(uri, 'https://pinned.example.com/api/oauth')
})

test('a blank explicit configuration falls back to derivation', () => {
  assert.equal(resolveRedirectUri({ host: 'localhost:3000' }, '   '), 'http://localhost:3000/api/oauth')
  assert.equal(resolveRedirectUri({ host: 'localhost:3000' }, undefined), 'http://localhost:3000/api/oauth')
})

test('isLocalhost recognises the loopback forms', () => {
  for (const host of ['localhost', 'localhost:3000', '127.0.0.1', '127.0.0.1:8080', '[::1]', '[::1]:3000'])
    assert.equal(isLocalhost(host), true, host)
  for (const host of ['example.com', 'onedrive.sayaka.top', '10.0.0.1']) assert.equal(isLocalhost(host), false, host)
})
