/**
 * Deployment health is the check that turns "the site does not work" into "this variable is missing
 * and here is where it goes".
 *
 * The behaviour under test is the part that is easy to regress and invisible at a glance:
 *   - an empty client id is reported missing, not silently accepted (it used to fall back to the
 *     original author's registration, which made every guard pass);
 *   - MS_CLIENT_SECRET and REDIS_URL are reported as runtime, the NEXT_PUBLIC_* ones as build,
 *     because setting a public value only at runtime leaves the bundle empty;
 *   - ready is true only when every item is ok.
 *
 * evaluateConfig is pure and takes a snapshot, so each case states its inputs directly. Driving it
 * through process.env plus a fresh import would lie: the ESM module cache keeps config/api.config.js
 * alive across imports, so a later case would observe the first case's values.
 *
 * Run: node tests/config-health.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import './helpers/typescriptLoader.mjs'

registerHooks({
  resolve(specifier, context, nextResolve) {
    // Match only real module extensions: a looser /\.[a-z]+$/ would treat the ".config" in
    // "../../config/api.config" as an extension and skip the lookup.
    if (specifier.startsWith('.') && !/\.(js|ts|tsx|json|mjs|cjs)$/i.test(specifier) && context.parentURL) {
      const base = fileURLToPath(new URL(specifier, context.parentURL))
      for (const ext of ['.ts', '.tsx', '.js', '.json']) {
        if (existsSync(base + ext)) return nextResolve(specifier + ext, context)
      }
    }
    return nextResolve(specifier, context)
  },
})

const { evaluateConfig } = await import('../src/utils/configHealth.ts')

const REQUIRED = [
  'NEXT_PUBLIC_MS_CLIENT_ID',
  'NEXT_PUBLIC_MS_REDIRECT_URI',
  'NEXT_PUBLIC_USER_PRINCIPLE_NAME',
  'MS_CLIENT_SECRET',
  'REDIS_URL',
]

const EMPTY = { clientId: '', redirectUri: '', userPrincipalName: '', clientSecret: undefined, redisUrl: undefined }

const FULL = {
  clientId: '11111111-2222-3333-4444-555555555555',
  redirectUri: 'https://drive.example.invalid/api/oauth',
  userPrincipalName: 'owner@example.invalid',
  clientSecret: 'secret-value',
  redisUrl: 'rediss://default:pw@example.invalid:6379',
}

const stateOf = (health, variable) => health.items.find(i => i.variable === variable).state

test('an empty deployment reports every variable missing and is not ready', () => {
  const health = evaluateConfig(EMPTY)
  assert.equal(health.ready, false)
  assert.equal(health.items.length, 5)
  assert.deepEqual(
    health.items.map(i => i.state),
    ['missing', 'missing', 'missing', 'missing', 'missing']
  )
  assert.deepEqual(health.items.map(i => i.variable).sort(), [...REQUIRED].sort())
})

test('a empty client id is missing, never a built-in fallback', () => {
  const health = evaluateConfig(EMPTY)
  assert.equal(stateOf(health, 'NEXT_PUBLIC_MS_CLIENT_ID'), 'missing')
})

test('a fully configured deployment is ready', () => {
  const health = evaluateConfig(FULL)
  assert.equal(health.ready, true)
  assert.ok(health.items.every(i => i.state === 'ok'))
})

test('public values are build-scoped and secrets are runtime-scoped', () => {
  const health = evaluateConfig(FULL)
  const scope = Object.fromEntries(health.items.map(i => [i.variable, i.scope]))
  assert.equal(scope.NEXT_PUBLIC_MS_CLIENT_ID, 'build')
  assert.equal(scope.NEXT_PUBLIC_MS_REDIRECT_URI, 'build')
  assert.equal(scope.NEXT_PUBLIC_USER_PRINCIPLE_NAME, 'build')
  assert.equal(scope.MS_CLIENT_SECRET, 'runtime')
  assert.equal(scope.REDIS_URL, 'runtime')
})

test('a secret without the matching id still reports the id missing', () => {
  // The exact mis-configuration the old fallback hid: secret present, id absent.
  const health = evaluateConfig({ ...FULL, clientId: '' })
  assert.equal(health.ready, false)
  assert.equal(stateOf(health, 'NEXT_PUBLIC_MS_CLIENT_ID'), 'missing')
})

test('a redirect URI that is not an absolute http(s) URL is flagged invalid, not ok', () => {
  const health = evaluateConfig({ ...FULL, redirectUri: 'not-a-url' })
  assert.equal(health.ready, false)
  assert.equal(stateOf(health, 'NEXT_PUBLIC_MS_REDIRECT_URI'), 'invalid')
})

test('an empty redirect URI is missing rather than invalid', () => {
  // The deployed config defaults it to http://localhost, so an empty value here means the override
  // was explicitly blanked; "not set" is the right message, not "invalid".
  const health = evaluateConfig({ ...FULL, redirectUri: '' })
  assert.equal(stateOf(health, 'NEXT_PUBLIC_MS_REDIRECT_URI'), 'missing')
  assert.equal(health.ready, false)
})

test('a redirect URI missing its host is invalid', () => {
  const health = evaluateConfig({ ...FULL, redirectUri: 'http://' })
  assert.equal(stateOf(health, 'NEXT_PUBLIC_MS_REDIRECT_URI'), 'invalid')
})
