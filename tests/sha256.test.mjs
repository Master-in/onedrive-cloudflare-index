/**
 * SHA-256, and the contract it has to keep.
 *
 * Replacing crypto-js only works if the hash is byte-identical: a visitor's browser computes
 * sha256(.password) and stores it, while the Worker recomputes it from the `.password` file and
 * compares. Any difference locks every protected route, and the failure would look like a wrong
 * password rather than a broken hasher.
 *
 * The boundary lengths matter more than they look. SHA-256 pads to 64-byte blocks with 0x80, then
 * zeroes, then an eight-byte length; a message whose length plus nine is exactly a multiple of 64
 * needs a whole extra block. Getting that off by one produces a valid-looking hash of the wrong
 * input, so lengths 55, 56, 119 and 120 are tested explicitly.
 *
 * Run: node tests/sha256.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const swc = await import('next/dist/build/swc/index.js')
const { registerHooks } = await import('node:module')

registerHooks({
  load(url, ctx, next) {
    if (url.startsWith('file:') && /\.ts$/.test(url)) {
      const path = fileURLToPath(url)
      const out = swc.transformSync(readFileSync(path, 'utf8'), {
        filename: path,
        jsc: { parser: { syntax: 'typescript' }, target: 'es2022' },
        module: { type: 'es6' },
      })
      return { format: 'module', source: out.code, shortCircuit: true }
    }
    return next(url, ctx)
  },
})

const { sha256Hex } = await import('../src/utils/sha256.ts')

/** The reference every case is checked against - Node's own implementation. */
const reference = text => createHash('sha256').update(text, 'utf8').digest('hex')

test('the FIPS 180-4 vectors', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(
    sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'
  )
})

test('the padding boundaries agree with the reference', () => {
  // 55 and 119 are the cases a block-count formula written as ((len + 9) >> 6) + 1 gets wrong.
  for (const length of [0, 1, 54, 55, 56, 57, 63, 64, 65, 118, 119, 120, 128, 1000]) {
    const input = 'x'.repeat(length)
    assert.equal(sha256Hex(input), reference(input), 'length ' + length)
  }
})

test('a multi-byte string is hashed as UTF-8, not as UTF-16 code units', () => {
  for (const input of ['中文密码', 'パスワード', 'пароль', '🔐😀', 'café']) {
    assert.equal(sha256Hex(input), reference(input), JSON.stringify(input))
  }
})

test('a surrogate-pair emoji is one code point, not two broken halves', () => {
  // A hand-rolled UTF-8 encoder that ignores surrogate pairs would hash the replacement
  // character instead, and the mismatch would only show up on a password with an emoji.
  assert.equal(sha256Hex('🔐'), reference('🔐'))
  assert.notEqual(sha256Hex('🔐'), sha256Hex('\uFFFD'))
})

test('the shape is lowercase hex, the form the stored tokens already use', () => {
  const hash = sha256Hex('hunter2')
  assert.match(hash, /^[0-9a-f]{64}$/)
  // The value crypto-js produced for the same input, which the fixtures and any already-stored
  // token depend on.
  assert.equal(hash, 'f52fbd32b2b3b86ff88ef6c490628285f482af15ddcb29541f94bcf526a3f6c7')
})

test('the implementation does not import a crypto library', () => {
  const source = readFileSync(new URL('../src/utils/sha256.ts', import.meta.url), 'utf8')
  // Only import statements count: the doc comment above deliberately names crypto-js and
  // node:crypto to explain why neither is used, so a whole-file scan would match itself.
  const imports = source.split('\n').filter(line => /^\s*import\s/.test(line) || /require\(/.test(line))
  assert.deepEqual(imports, [], 'the module imports nothing at all')
})
