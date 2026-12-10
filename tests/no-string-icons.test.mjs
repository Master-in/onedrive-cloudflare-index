import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = new URL('../src/', import.meta.url)

function sourceFiles(extension) {
  return readdirSync(SRC, { recursive: true })
    .filter(name => typeof name === 'string' && name.endsWith(extension))
    .map(name => join(SRC.pathname.replace(/^\/([A-Za-z]:)/, '$1'), name))
}

// React #418 on this site came from FontAwesome string icons: the server page bundles did not
// share the library object _app registered into, so the server rendered no <svg> and the browser
// rendered one after hydration. Definitions (faXxx / imported tuples) carry their own data and
// cannot regress that way, so any literal string or tuple icon prop is rejected here.
test('no <FontAwesomeIcon> uses a string or tuple icon prop', () => {
  const offenders = []
  for (const file of sourceFiles('.tsx')) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(/<FontAwesomeIcon\b([\s\S]*?)\/>/g)) {
      const attrs = match[1]
      if (/\bicon\s*=\s*["']/.test(attrs)) offenders.push(relative(join(SRC.pathname, '..'), file) + ': string icon')
      if (/\bicon\s*=\s*\{\s*[`"']/.test(attrs)) offenders.push(relative(join(SRC.pathname, '..'), file) + ': string expression icon')
      if (/\bicon\s*=\s*\{\s*\[/.test(attrs)) offenders.push(relative(join(SRC.pathname, '..'), file) + ': tuple icon')
    }
  }
  assert.deepEqual(offenders, [], 'use an imported icon definition instead of a library lookup: ' + offenders.join('; '))
})

test('no source file builds Font Awesome icon tuples', () => {
  const offenders = []
  for (const extension of ['.ts', '.tsx']) {
    for (const file of sourceFiles(extension)) {
      if (/\[\s*['"](?:far|fas|fab)['"]\s*,/.test(readFileSync(file, 'utf8'))) {
        offenders.push(relative(join(SRC.pathname, '..'), file))
      }
    }
  }
  assert.deepEqual(offenders, [], 'icon tuples only render when the per-bundle library was registered: ' + offenders.join('; '))
})
