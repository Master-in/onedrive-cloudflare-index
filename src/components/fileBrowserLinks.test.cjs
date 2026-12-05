const assert = require('node:assert/strict')
const test = require('node:test')
const { getItemPath, getRawLink } = require('./fileBrowserLinks')

test('a root item is one path segment, not a protocol-relative URL', () => {
  assert.equal(getItemPath('/', '日本 & #1.txt'), '/%E6%97%A5%E6%9C%AC%20%26%20%231.txt')
})

test('preserves encoded parents and encodes literal percents exactly once', () => {
  assert.equal(getItemPath('/a%20b/%25', '100%2F?.md'), '/a%20b/%25/100%252F%3F.md')
})

test('relative downloads and copied permalinks resolve to the same protected item', () => {
  const origin = 'https://drive.example'
  const path = getItemPath('/abc%20def', 'a+b&c#d.txt')
  const relative = getRawLink(path, 'abcd')
  assert.equal(relative, '/api/raw/?path=/abc%20def/a%2Bb%26c%23d.txt&odpt=abcd')
  const url = new URL(relative, origin)
  assert.equal(url.href, getRawLink(path, 'abcd', origin))
  assert.equal(url.searchParams.get('path'), '/abc def/a+b&c#d.txt')
  assert.equal(url.searchParams.get('odpt'), 'abcd')
})

test('public download omits the token and does not add a second root slash', () => {
  assert.equal(getRawLink(getItemPath('/', 'a.txt'), null), '/api/raw/?path=/a.txt')
})
