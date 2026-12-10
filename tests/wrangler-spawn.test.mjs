/**
 * Guards the OpenNext wrangler spawn against DEP0190 and silent argument mangling.
 *
 * The adapter used to spawn the package manager with `shell: true` and an args array. Node deprecates
 * that combination (DEP0190) because the arguments are concatenated without escaping, and the same
 * concatenation dropped an explicit `--env ""` and split `--config <path with spaces>`. The patched
 * adapter spawns wrangler's CLI entry with `node` and a plain argv array instead.
 *
 * The behavioural half runs against a fake project whose `node_modules/wrangler/bin/wrangler.js`
 * records the argv it received, so no real wrangler invocation is needed. The last test resolves the
 * real wrangler installation and runs `--version`, which needs no wrangler config and no network.
 *
 * Run: node tests/wrangler-spawn.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const packageDir = path.dirname(require.resolve('@opennextjs/cloudflare/package.json'))
const runWranglerModule = path.join(packageDir, 'dist/cli/commands/utils/run-wrangler.js')
const { runWrangler, getWranglerEnvArgs } = await import(pathToFileURL(realpathSync(runWranglerModule)).href)

const projectRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)))

function fakeProject() {
  const root = mkdtempSync(path.join(tmpdir(), 'opennext-wrangler-'))
  const bin = path.join(root, 'node_modules', 'wrangler', 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(
    path.join(root, 'node_modules', 'wrangler', 'package.json'),
    JSON.stringify({ name: 'wrangler', version: '0.0.0', bin: { wrangler: 'bin/wrangler.js' } }),
  )
  const recorder = path.join(root, 'argv.json')
  const cli = [
    "const { writeFileSync } = require('node:fs')",
    "writeFileSync(process.env.WRANGLER_ARGV_OUT, JSON.stringify(process.argv.slice(2)))",
  ].join('\n')
  writeFileSync(path.join(bin, 'wrangler.js'), cli)
  return { root, recorder }
}

function run(root, recorder, packager, args, extra) {
  return runWrangler({ packager, monorepoRoot: root }, args, { logging: 'none', env: { WRANGLER_ARGV_OUT: recorder }, ...extra })
}

test('an empty environment and a config path with spaces arrive unchanged', () => {
  const { root, recorder } = fakeProject()
  const configPath = path.join(root, 'config dir', 'wrangler.jsonc')
  const result = run(root, recorder, 'pnpm', ['deploy', '--dry-run'], { environment: '', configPath, target: 'remote' })
  assert.equal(result.success, true)
  assert.deepEqual(JSON.parse(readFileSync(recorder, 'utf8')), [
    'deploy',
    '--dry-run',
    '--env',
    '',
    '--config',
    configPath,
    '--remote',
  ])
})

test('the packager passthrough flag is not injected when wrangler is spawned directly', () => {
  const { root, recorder } = fakeProject()
  const result = run(root, recorder, 'npm', ['deploy'], { environment: 'production' })
  assert.equal(result.success, true)
  assert.deepEqual(JSON.parse(readFileSync(recorder, 'utf8')), ['deploy', '--env', 'production'])
})

test('getWranglerEnvArgs passes an empty environment as a real empty argument', () => {
  assert.deepEqual(getWranglerEnvArgs(''), ['--env', ''])
  assert.deepEqual(getWranglerEnvArgs('staging'), ['--env', 'staging'])
  assert.deepEqual(getWranglerEnvArgs(undefined), [])
})

test('the patched module no longer relies on a shell or a pre-quoted empty value', () => {
  const source = readFileSync(runWranglerModule, 'utf8')
  assert.match(source, /spawnSync\(process\.execPath, \[wranglerCli, \.\.\.wranglerArgs\]/)
  assert.doesNotMatch(source, /--env=""/)
})

test('the installed wrangler answers --version through the patched spawn', () => {
  const result = runWrangler({ packager: 'pnpm', monorepoRoot: projectRoot }, ['--version'], { logging: 'none' })
  assert.equal(result.success, true)
})

const patchSource = readFileSync(new URL('../patches/@opennextjs__cloudflare@1.20.20.patch', import.meta.url), 'utf8')
const installedSource = readFileSync(runWranglerModule, 'utf8')
// The frozen install that applies the rewritten patch is an integration step; until it runs, the
// node_modules copy still carries the old shell fallback. The patch text is checked unconditionally,
// and the runtime assertions below state why they are held back instead of passing silently.
const patchApplied = /Could not locate wrangler/.test(installedSource) && !/buildPackagerCommand/.test(installedSource)
const heldBack = patchApplied ? false : 'pending pnpm install that applies the rewritten patch'

/** A fake project whose wrangler records its argv; the CLI body is supplied by the caller. */
function fakeProjectWith(body) {
  const root = mkdtempSync(path.join(tmpdir(), 'opennext-wrangler-'))
  const bin = path.join(root, 'node_modules', 'wrangler', 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(
    path.join(root, 'node_modules', 'wrangler', 'package.json'),
    JSON.stringify({ name: 'wrangler', version: '0.0.0', bin: { wrangler: 'bin/wrangler.js' } }),
  )
  const recorder = path.join(root, 'argv.json')
  writeFileSync(path.join(bin, 'wrangler.js'), body)
  return { root, recorder }
}

test('the patch itself has no shell fallback and no re-quoting helper', () => {
  // Removed context lines legitimately still spell the old code, so only added lines are judged.
  const added = patchSource
    .split('\n')
    .filter(line => line.startsWith('+') && !line.startsWith('+++'))
    .join('\n')
  // The explanatory comment quotes DEP0190's shape, so only an actual argument line counts.
  assert.doesNotMatch(added, /^\+\s*shell:\s*true,?$/m)
  assert.doesNotMatch(added, /buildPackagerCommand/)
  assert.doesNotMatch(added, /injectPassthroughFlagForArgs/)
  assert.doesNotMatch(added, /isYarnModern/)
  assert.match(patchSource, /throw new Error\("Could not locate wrangler/)
  assert.match(patchSource, /spawnSync\(process\.execPath, \[wranglerCli, \.\.\.wranglerArgs\], spawnOptions\)/)
})

test('the installed module carries no shell fallback once the patch is applied', { skip: heldBack }, () => {
  // The ported comment names DEP0190's shape, so only a standalone argument line counts.
  assert.doesNotMatch(installedSource, /^\s*shell:\s*true,?$/m)
  assert.doesNotMatch(installedSource, /buildPackagerCommand/)
})

test('shell metacharacters in an argument arrive as one argv entry', { skip: heldBack }, () => {
  const { root, recorder } = fakeProject()
  const hostile = "X=A;B|C&D$(echo pwned) 'q' \"d\""
  const result = run(root, recorder, 'pnpm', ['deploy', '--var', hostile], { target: 'local' })
  assert.equal(result.success, true)
  assert.deepEqual(JSON.parse(readFileSync(recorder, 'utf8')), ['deploy', '--var', hostile, '--local'])
})

test('a non-zero wrangler exit is reported as failure, not as success', { skip: heldBack }, () => {
  const { root } = fakeProjectWith(
    "const { writeFileSync } = require('node:fs')\n" +
      "writeFileSync(process.env.WRANGLER_ARGV_OUT, '[]')\n" +
      "process.stderr.write('wrangler failed')\n" +
      'process.exit(7)',
  )
  const result = run(root, path.join(root, 'argv.json'), 'pnpm', ['deploy'], {})
  assert.equal(result.success, false)
  assert.equal(result.stdout, '')
  // stderr is piped even with logging: none, so the failure text is available to the caller.
  assert.match(result.stderr, /wrangler failed/)
})

test('a wrangler killed by a signal is a failure, not a silent success', { skip: heldBack }, () => {
  const { root } = fakeProjectWith(
    "const { writeFileSync } = require('node:fs')\n" +
      "writeFileSync(process.env.WRANGLER_ARGV_OUT, '[]')\n" +
      "process.kill(process.pid, 'SIGTERM')",
  )
  const result = run(root, path.join(root, 'argv.json'), 'pnpm', ['deploy'], {})
  assert.equal(result.success, false)
})

test('a missing wrangler CLI throws instead of falling back to a shell', { skip: heldBack }, () => {
  const empty = mkdtempSync(path.join(tmpdir(), 'no-wrangler-'))
  const previous = process.cwd()
  process.chdir(empty)
  try {
    assert.throws(
      () => runWrangler({ packager: 'pnpm', monorepoRoot: empty }, ['--version'], { logging: 'none' }),
      /Could not locate wrangler at node_modules\/wrangler\/bin\/wrangler\.js/,
    )
  } finally {
    process.chdir(previous)
  }
})
