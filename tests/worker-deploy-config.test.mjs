/**
 * Guards the Worker deploy target against the mismatch Cloudflare rejected with error 10143.
 *
 * The Workers Builds project is named `onedrive`. Its build overrides wrangler.jsonc's top-level
 * `name` with the project name but leaves the `services` array untouched, so a checked-in
 * WORKER_SELF_REFERENCE naming a different Worker reached the deploy unchanged and the API refused
 * the version:
 *   10143: WORKER_SELF_REFERENCE references Worker onedrive-vercel-index which was not found
 *
 * Static half: wrangler.jsonc is parsed with TypeScript's JSONC reader (no new dependency, no
 * bundler) and the workflow is read as text. No Wrangler, no build, no network, no child process.
 * Both broken shapes used as negative controls are reconstructed in memory — one taken from the log,
 * one simulated — so the working tree is never modified and nothing is deployed.
 *
 * Run: node tests/worker-deploy-config.test.mjs
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const CONFIG_URL = new URL('../wrangler.jsonc', import.meta.url)
const WORKFLOW_URL = new URL('../.github/workflows/worker-smoke.yml', import.meta.url)
// The JSONC reader that ships with the repository's own TypeScript, so no parser is added.
const nodeRequire = createRequire(fileURLToPath(CONFIG_URL))
const ts = nodeRequire('typescript')

const configText = readFileSync(CONFIG_URL, 'utf8')
const workflow = readFileSync(WORKFLOW_URL, 'utf8')

// The Workers Builds project name, taken from the Cloudflare build log: the build reported
// "Configuration file ... name onedrive" while wrangler.jsonc still said onedrive-vercel-index.
const DEPLOY_TARGET = 'onedrive'
// What the checked-in config used to say, kept only to build the negative controls.
const LEGACY_NAME = 'onedrive-vercel-index'
// The earliest compatibility_date this OpenNext configuration accepts. Not the date nodejs_compat
// appeared — the flag is far older; this floor comes from what the adapter documents for its config.
const MIN_COMPATIBILITY_DATE = '2024-09-23'

function parseConfig(text) {
  const { config, error } = ts.parseConfigFileTextToJson('wrangler.jsonc', text)
  if (error) {
    throw new Error('wrangler.jsonc is not valid JSONC: ' + ts.flattenDiagnosticMessageText(error.messageText, ' '))
  }
  return config
}

/** Every service entry that makes the Worker call itself. */
function selfReferences(config) {
  const services = Array.isArray(config?.services) ? config.services : []
  return services.filter((entry) => entry && entry.binding === 'WORKER_SELF_REFERENCE')
}

/** Everything that would make the deploy fail, or silently deploy the wrong Worker. */
function violations(config) {
  const found = []
  const name = config?.name
  if (name !== DEPLOY_TARGET) {
    found.push(
      'name is ' + JSON.stringify(name) + '; it must be ' + JSON.stringify(DEPLOY_TARGET) +
      ' (the Workers Builds project name it is deployed into)'
    )
  }

  const refs = selfReferences(config)
  if (refs.length !== 1) {
    found.push('expected exactly one WORKER_SELF_REFERENCE service, found ' + refs.length)
  }
  for (const ref of refs) {
    if (ref.service !== name) {
      found.push(
        'WORKER_SELF_REFERENCE.service is ' + JSON.stringify(ref.service) + ' but name is ' +
        JSON.stringify(name) + '; the build only rewrites name, so the upload references a Worker ' +
        'that does not exist (error 10143)'
      )
    }
  }

  if (config?.main !== '.open-next/worker.js') {
    found.push('main must stay .open-next/worker.js, the file opennextjs-cloudflare build writes')
  }
  const assets = config?.assets
  if (assets?.directory !== '.open-next/assets') found.push('assets.directory must stay .open-next/assets')
  if (assets?.binding !== 'ASSETS') found.push('assets.binding must stay ASSETS, the binding the Worker reads')

  const flags = Array.isArray(config?.compatibility_flags) ? config.compatibility_flags : []
  if (!flags.includes('nodejs_compat')) {
    found.push('compatibility_flags must still include nodejs_compat: ioredis and Next.js need the Node APIs')
  }
  const date = config?.compatibility_date
  if (typeof date !== 'string' || date < MIN_COMPATIBILITY_DATE) {
    found.push('compatibility_date must be a date on or after ' + MIN_COMPATIBILITY_DATE + ', got ' + JSON.stringify(date))
  }
  return found
}

test('wrangler.jsonc parses as JSONC with no diagnostics', () => {
  const config = parseConfig(configText)
  assert.equal(typeof config, 'object', 'the config must parse to an object')
  assert.ok(config !== null && !Array.isArray(config), 'the config must be a JSON object, not an array')
})

test('the Worker name and its self reference agree on the deploy target', () => {
  assert.deepEqual(violations(parseConfig(configText)), [])
})

test('the self reference is declared once and keeps its binding', () => {
  const refs = selfReferences(parseConfig(configText))
  assert.equal(refs.length, 1, 'exactly one WORKER_SELF_REFERENCE keeps the deploy target unambiguous')
  assert.equal(refs[0].binding, 'WORKER_SELF_REFERENCE')
  assert.equal(refs[0].service, DEPLOY_TARGET)
})

test('the artifact layout and compatibility flags stay in place', () => {
  const config = parseConfig(configText)
  assert.equal(config.main, '.open-next/worker.js')
  assert.deepEqual(config.assets, { directory: '.open-next/assets', binding: 'ASSETS' })
  assert.ok(config.compatibility_flags.includes('nodejs_compat'), 'nodejs_compat must stay enabled')
  assert.equal(config.compatibility_date, '2026-12-07')
})

test('the guard rejects the config Cloudflare refused with 10143', () => {
  // Negative control A, in memory only: the build overrides the top-level name to the project name
  // and leaves the stale service behind. This is exactly the uploaded shape that failed.
  const overridden = configText.replace('"service": "onedrive"', '"service": "' + LEGACY_NAME + '"')
  assert.notEqual(overridden, configText, 'the negative control must actually differ from the real config')
  const found = violations(parseConfig(overridden))
  assert.ok(found.length > 0, 'a stale self reference must be reported')
  assert.ok(found.some((entry) => entry.includes('10143')), 'the report must name the Cloudflare error')
})

test('the guard rejects a config that names only the legacy Worker everywhere', () => {
  // Negative control B: both names are consistent with each other but not with the project the
  // build deploys into, so the deploy target is wrong even though nothing looks "mismatched".
  const legacy = configText
    .replace('"name": "onedrive"', '"name": "' + LEGACY_NAME + '"')
    .replace('"service": "onedrive"', '"service": "' + LEGACY_NAME + '"')
  const config = parseConfig(legacy)
  const found = violations(config)
  assert.ok(found.length > 0, 'a Worker name other than the project name must be reported')
  assert.ok(found.some((entry) => entry.includes('Workers Builds project name')), 'the report must explain the deploy target')
})

test('the workflow runs this regression before it builds the Worker', () => {
  const run = 'node tests/worker-deploy-config.test.mjs'
  const at = workflow.indexOf(run)
  assert.ok(at > -1, 'worker-smoke.yml must run ' + run)
  assert.ok(workflow.indexOf('pnpm run build:worker') > at, 'the check must run before the Worker build')
  // The earlier guard keeps its own step, name and command.
  assert.ok(workflow.includes('- name: Check the build config'), 'the existing build-config step must stay')
  assert.ok(workflow.includes('node tests/next-config-worker-threads.test.mjs'), 'the existing check must stay runnable')
})
