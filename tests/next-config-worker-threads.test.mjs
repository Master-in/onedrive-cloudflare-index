/**
 * Guards the Worker build against the NODE_OPTIONS the Workers Builds run carried.
 *
 * Next.js runs its build workers as worker_threads when experimental.workerThreads is on, and copies
 * the parent's NODE_OPTIONS into each worker's env. The Workers Builds run recorded in
 * docs/cloudflare-workers.md had NODE_OPTIONS=--use-openssl-ca, which Node refuses inside a worker:
 *   Error [ERR_WORKER_INVALID_EXEC_ARGV]: Initiated Worker with invalid NODE_OPTIONS env
 *   variable: --use-openssl-ca is not allowed in NODE_OPTIONS
 * The build stopped there, right after "Compiled successfully". With workerThreads off, the same
 * workers are child processes (child_process.fork), where the same NODE_OPTIONS is legal.
 *
 * Static half: next.config.js is evaluated in a VM sandbox and the workflow is read as text, so no
 * build runs and no child process is spawned. The pre-fix config from HEAD is replayed through the
 * same guard as a negative control, without touching the working tree.
 *
 * Runtime half: the last test documents that Node still refuses the flag inside a worker thread.
 *
 * Run: node tests/next-config-worker-threads.test.mjs
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import vm from 'node:vm'
import test from 'node:test'
import assert from 'node:assert/strict'

const CONFIG_URL = new URL('../next.config.js', import.meta.url)
const WORKFLOW_URL = new URL('../.github/workflows/worker-smoke.yml', import.meta.url)
const configRequire = createRequire(fileURLToPath(CONFIG_URL))
const workflow = readFileSync(WORKFLOW_URL, 'utf8')

const stepBlocks = workflow.split(/\n\s*- name: /).slice(1)
const step = (name) => stepBlocks.find((block) => block.startsWith(name)) ?? ''
const stepIndex = (name) => stepBlocks.findIndex((block) => block.startsWith(name))

// The flag the failing Workers Builds run had in NODE_OPTIONS, as recorded in the build log.
const BUILD_NODE_OPTIONS = '--use-openssl-ca'

// Exactly the experimental block that broke the build, kept in memory as the negative control.
const PRE_FIX_CONFIG = `const { i18n } = require('./next-i18next.config')

module.exports = {
  i18n,
  reactStrictMode: true,
  trailingSlash: true,
  experimental: {
    workerThreads: true,
    useTypeScriptCli: false,
    webpackBuildWorker: false,
  },
}
`

/**
 * Evaluates CommonJS config source in a sandbox with its own `process`, so a test can see what the
 * config reads or writes without the real process.env changing.
 */
function evaluateConfig(source) {
  const fakeProcess = {
    env: { NODE_OPTIONS: BUILD_NODE_OPTIONS },
    exit(code) {
      throw new Error(`the config called process.exit(${code})`)
    },
  }
  // Named `sandboxModule` so the file does not shadow Node's `module` (eslint's next ruleset forbids that).
  const sandboxModule = { exports: {} }
  const context = vm.createContext({ module: sandboxModule, exports: sandboxModule.exports, require: configRequire, process: fakeProcess })
  vm.runInContext(source, context, { filename: 'next.config.js', timeout: 5000 })
  return { config: sandboxModule.exports, fakeProcess }
}

/** Every condition that would put the Worker build back in the failing state. */
function violations(config) {
  const found = []
  const experimental = config?.experimental ?? {}
  if (experimental.workerThreads !== false) {
    found.push(
      `experimental.workerThreads is ${JSON.stringify(experimental.workerThreads)}; it must be false, or Next builds in worker_threads where a NODE_OPTIONS flag from the build machine kills the build`
    )
  }
  for (const override of ['useTypeScriptCli', 'webpackBuildWorker']) {
    if (override in experimental) found.push(`experimental.${override} should not be set: it is not a Next.js default`)
  }
  if (config?.trailingSlash !== true) found.push('trailingSlash must stay true, or i18n API routes 404')
  if (!config?.i18n || typeof config.i18n !== 'object') found.push('the i18n block must stay in the config')
  return found
}

test('the config itself carries no build-time environment change', () => {
  const realBefore = process.env.NODE_OPTIONS
  const { fakeProcess } = evaluateConfig(readFileSync(CONFIG_URL, 'utf8'))
  assert.equal(
    fakeProcess.env.NODE_OPTIONS,
    BUILD_NODE_OPTIONS,
    'evaluating next.config.js must not rewrite NODE_OPTIONS: the build machine sets it, and the config cannot "fix" it away'
  )
  assert.deepEqual(Object.keys(fakeProcess.env), ['NODE_OPTIONS'], 'the config must not add environment variables')
  assert.equal(process.env.NODE_OPTIONS, realBefore, 'evaluating the config must not change the real process environment')
})

test('next.config.js keeps the build out of worker_threads mode', () => {
  const { config } = evaluateConfig(readFileSync(CONFIG_URL, 'utf8'))
  assert.deepEqual(violations(config), [])
})

test('next.config.js keeps the settings the app depends on', () => {
  const { config } = evaluateConfig(readFileSync(CONFIG_URL, 'utf8'))
  assert.equal(config.trailingSlash, true, 'trailingSlash is required by Next i18n with API routes')
  assert.equal(config.reactStrictMode, true)
  assert.deepEqual(config.i18n, configRequire('./next-i18next.config').i18n, 'the i18n block must still come from next-i18next.config')
})

test('the guard rejects the config that broke the build', () => {
  // Negative control: the HEAD config, replayed in memory. If this ever passes with no violations,
  // the guard above has stopped guarding anything.
  const { config } = evaluateConfig(PRE_FIX_CONFIG)
  const found = violations(config)
  assert.ok(
    found.some((entry) => entry.includes('workerThreads')),
    `the guard must reject workerThreads: true, got ${JSON.stringify(found)}`
  )
  assert.ok(found.some((entry) => entry.includes('useTypeScriptCli')), 'the guard must report the removed overrides')
})

test('the worker smoke job checks the config before it builds', () => {
  const checkIndex = stepIndex('Check the build config')
  const buildIndex = stepIndex('Build the Worker')
  assert.ok(checkIndex >= 0, 'worker-smoke.yml should run this regression file')
  assert.ok(buildIndex >= 0, 'worker-smoke.yml should still build the Worker')
  assert.ok(checkIndex < buildIndex, 'the regression must fail in seconds, before the build spends minutes')
  assert.match(step('Check the build config'), /node tests\/next-config-worker-threads\.test\.mjs/)
})

test('the worker smoke job builds under the recorded NODE_OPTIONS', () => {
  const buildStep = step('Build the Worker')
  assert.match(
    buildStep,
    new RegExp(`NODE_OPTIONS:\\s*${BUILD_NODE_OPTIONS}`),
    'the build step must export the NODE_OPTIONS the failing build carried, otherwise this job can never catch the regression'
  )
  assert.match(buildStep, /pnpm run build:worker/, 'the build command must be the one Workers Builds should run')
})

test('the preview step adds no private runtime flags', () => {
  assert.doesNotMatch(workflow, /NEXT_PRIVATE_MINIMAL_MODE/, 'the preview must serve the committed wrangler.jsonc as-is')
  const previewStep = step('Start the native local preview')
  assert.ok(previewStep, 'worker-smoke.yml should still start the native preview')
  assert.doesNotMatch(previewStep, /NODE_OPTIONS/, 'the preview step must not override NODE_OPTIONS')
})

test('Node refuses that flag inside a worker thread', async (t) => {
  // Documents the mechanism the guard above exists for. A Node that tolerates the flag is reported
  // as skipped rather than passing silently, so the file never claims a check it did not perform.
  let worker = null
  let rejection = null
  try {
    worker = new Worker('0', { eval: true, env: { NODE_OPTIONS: BUILD_NODE_OPTIONS } })
  } catch (error) {
    rejection = error
  }
  if (worker) {
    await worker.terminate()
    t.skip(`this Node (${process.version}) accepts ${BUILD_NODE_OPTIONS} in a worker's NODE_OPTIONS; the mechanism no longer reproduces here`)
    return
  }
  assert.equal(rejection.code, 'ERR_WORKER_INVALID_EXEC_ARGV')
  assert.match(rejection.message, /--use-openssl-ca/, 'the error must name the flag that came from NODE_OPTIONS')
  assert.match(rejection.message, /NODE_OPTIONS/, 'the error must point at NODE_OPTIONS')
})
