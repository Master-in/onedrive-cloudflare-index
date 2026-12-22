/**
 * Guards the toolchain that replaced pnpm 8 + lockfile v6.
 *
 * `pnpm install` under 8.15.9 emitted DEP0169 from its own `url.parse` call, and pnpm 11 refuses a v6
 * lockfile but writes a v9 one. The repository therefore pins pnpm 10.18.0 (no DEP0169, reads v9) and
 * carries the converted lockfile. `next dev` has to keep `--webpack` because next.config.js only
 * configures the webpack pipeline; Next 16 exits when turbopack is the default and no turbopack
 * config exists.
 *
 * Run: node tests/toolchain-lockfile.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const pkg = JSON.parse(read('package.json'))
const lock = read('pnpm-lock.yaml')

test('the repository pins pnpm 10 and its v9 lockfile', () => {
  assert.equal(pkg.packageManager, 'pnpm@10.18.0')
  assert.match(lock, /^lockfileVersion: '9\.0'$/m)
})

test('next dev uses webpack, because next.config.js only configures the webpack pipeline', () => {
  assert.equal(pkg.scripts.dev, 'next dev --webpack')
  assert.equal(pkg.scripts.build, 'next build --webpack')
  // The webpack section (and its i18next-fs-backend alias) was removed with next-i18next:
  // the app builds its own i18next instance, so nothing needs the alias. dev/build still pass
  // --webpack because next.config.js carries no turbopack configuration.
  assert.match(read('next.config.js'), /workerThreads: false/)
})

test('the one remaining patch is registered where pnpm 10 reads it', () => {
  assert.equal(pkg.pnpm, undefined)
  assert.doesNotMatch(read('package.json'), /patchedDependencies/)
  const workspace = read('pnpm-workspace.yaml')
  assert.match(workspace, /patchedDependencies:/)
  assert.match(workspace, /'@opennextjs\/cloudflare@1\.20\.20': patches\/@opennextjs__cloudflare@1\.20\.20\.patch/)
  // The next-i18next patch died with the dependency. It existed to replace that package's
  // `i18next-fs-backend` import with a no-op; this app now builds its own i18next instance and
  // never imports next-i18next, so there is nothing to patch.
  assert.doesNotMatch(workspace, /next-i18next/)
  assert.equal(existsSync(new URL('../patches/next-i18next@13.0.3.patch', import.meta.url)), false)
})

test('the converted lockfile resolves the patched adapter and none of the removed packages', () => {
  assert.match(lock, /patchedDependencies:/)
  assert.match(lock, /path: patches\/@opennextjs__cloudflare@1\.20\.20\.patch/)
  assert.doesNotMatch(lock, /react-audio-player/)
  assert.doesNotMatch(lock, /caniuse-lite@1\.0\.30001448/)
})

test('lifecycle scripts are allowed or ignored explicitly, after a per-package review', () => {
  const workspace = read('pnpm-workspace.yaml')

  const listAfter = (name) => {
    const lines = workspace.split('\n')
    const start = lines.indexOf(name + ':')
    assert.ok(start >= 0, name + ' exists')
    const entries = []
    for (let i = start + 1; i < lines.length; i += 1) {
      if (!lines[i].startsWith('  - ')) break
      entries.push(lines[i].slice(4).replace(/'/g, ''))
    }
    return entries
  }

  // Allow-list: only the two install scripts that can provision a native binary a build step runs.
  assert.deepEqual(listAfter('onlyBuiltDependencies'), ['esbuild', 'workerd'])

  // Ignore-list: every other package pnpm reported, each whose script only prints text.
  const ignored = listAfter('ignoredBuiltDependencies')
  for (const name of [
    '@fortawesome/fontawesome-common-types',
    '@fortawesome/fontawesome-svg-core',
    '@fortawesome/free-brands-svg-icons',
    '@fortawesome/free-regular-svg-icons',
    '@fortawesome/free-solid-svg-icons',
    'core-js',
    'es5-ext',
  ]) {
    assert.ok(ignored.includes(name), name + ' is listed as ignored')
  }

  // The two lists must not disagree about the same package.
  assert.deepEqual(listAfter('onlyBuiltDependencies').filter(name => ignored.includes(name)), [])
})
