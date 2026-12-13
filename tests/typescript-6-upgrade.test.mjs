/**
 * TypeScript 6 entrance guard.
 *
 * The compiler moved from 5.1.3 to 6.0.3. Two facts decide whether that upgrade
 * can be taken back by accident:
 *
 *   1. Next resolves the compiler at `typescript/lib/typescript.js` and refuses
 *      to run without it. TypeScript 7 restructures its package and no longer
 *      ships that file, so a "bump to latest" that jumps a major would break
 *      `next build` even though `tsc` still works.
 *   2. `target: "es5"` is deprecated in 6 and removed in 7. The project now
 *      compiles to ES2022, which is also what the test harness already parses.
 *
 * Run: node tests/typescript-6-upgrade.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const pkg = JSON.parse(read('package.json'))
// tsconfig.json carries comments; strip the line comments (and trailing commas) before parsing.
const tsconfig = JSON.parse(
  read('tsconfig.json')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,\s*([}\]])/g, '$1')
)
const require = createRequire(import.meta.url)

test('the pinned compiler is TypeScript 6', () => {
  assert.match(pkg.devDependencies.typescript, /^6\./)
  assert.match(require('typescript').version, /^6\./)
})

test('the compiler still answers at the path Next resolves', () => {
  // next/dist/lib/verify-typescript-setup.js hardcodes this file and refuses to build without it.
  const entry = new URL('../node_modules/typescript/lib/typescript.js', import.meta.url)
  assert.ok(existsSync(entry), 'Next resolves typescript/lib/typescript.js; a package without it cannot build')
})

test('the deprecated es5 target is gone, in favour of ES2022', () => {
  assert.equal(tsconfig.compilerOptions.target, 'ES2022')
})

test('compiling to ES2022 does not relax type checking', () => {
  // Moving off es5 must not be paid for with a looser checker.
  assert.equal(tsconfig.compilerOptions.strict, true)
  assert.equal(tsconfig.compilerOptions.noEmit, true)
})
