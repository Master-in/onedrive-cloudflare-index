/**
 * Path handling regression.
 *
 * router.asPath is the address bar: every segment is percent-encoded, and it may carry a
 * query string or a fragment. The API routes take the path as a single query value, so it
 * has to be decoded once and re-encoded once - not zero times (a "+" arrives as a space,
 * "&" truncates) and not twice (a literal %25 becomes %).
 *
 * Run: node --test src/components/fileBrowserLinks.test.cjs
 */
const test = require('node:test')
const assert = require('node:assert/strict')

const { encodePath, getItemPath, getRawLink, getRoutePath, getThumbnailLink } = require('./fileBrowserLinks')

test('getItemPath encodes only the new segment', () => {
  assert.equal(getItemPath('/', '日本 & #1.txt'), '/%E6%97%A5%E6%9C%AC%20%26%20%231.txt')
  assert.equal(getItemPath('/a%20b/%25', '100%2F?.md'), '/a%20b/%25/100%252F%3F.md')
})

test('getRawLink keeps the path verbatim and appends the token', () => {
  const path = '/abc%20def/a%2Bb%26c%23d.txt'
  assert.equal(getRawLink(path, 'abcd'), '/api/raw/?path=/abc%20def/a%2Bb%26c%23d.txt&odpt=abcd')
  const absolute = new URL(getRawLink(path, 'abcd', 'https://drive.example'))
  assert.equal(absolute.pathname, '/api/raw/')
  assert.equal(absolute.searchParams.get('path'), '/abc def/a+b&c#d.txt')
  assert.equal(absolute.searchParams.get('odpt'), 'abcd')
  assert.equal(getRawLink(getItemPath('/', 'a.txt'), null), '/api/raw/?path=/a.txt')
})

test('getThumbnailLink carries the size and the token', () => {
  assert.equal(
    getThumbnailLink('/dir/movie.mp4', 'abcd'),
    '/api/thumbnail/?path=/dir/movie.mp4&size=large&odpt=abcd'
  )
  assert.equal(getThumbnailLink('/dir/movie.mp4', null, 'small'), '/api/thumbnail/?path=/dir/movie.mp4&size=small')
})

test('getRoutePath decodes a name the router encoded', () => {
  assert.equal(getRoutePath('/dir/movie.mp4'), '/dir/movie.mp4')
  assert.equal(
    getRoutePath('/%E5%80%8B%E4%BA%BA%20%E6%96%87%E4%BB%B6/a%2Bb.mp4'),
    '/\u500b\u4eba \u6587\u4ef6/a+b.mp4'
  )
  assert.equal(getRoutePath('/dir/a%26b%23c.mp4'), '/dir/a&b#c.mp4')
})

test('getRoutePath strips the query and the fragment first', () => {
  // Otherwise "?path=" or "#t=10" would end up inside the file name.
  assert.equal(getRoutePath('/dir/movie.mp4?foo=1&bar=2'), '/dir/movie.mp4')
  assert.equal(getRoutePath('/dir/movie.mp4#t=30'), '/dir/movie.mp4')
  assert.equal(getRoutePath('/dir/a%20b.mp4?x=%20#y'), '/dir/a b.mp4')
})

test('getRoutePath decodes once, so a literal percent survives', () => {
  // "100% done.mp4" is %25100%25... on the wire; decoding twice would corrupt it.
  assert.equal(getRoutePath('/dir/100%25%20done.mp4'), '/dir/100% done.mp4')
  assert.equal(getRoutePath('/dir/%2526.mp4'), '/dir/%26.mp4')
})

test('getRoutePath tolerates a malformed escape instead of throwing', () => {
  assert.equal(getRoutePath('/dir/100%.mp4'), '/dir/100%.mp4')
})

test('encodePath puts each segment into a query value exactly once', () => {
  assert.equal(encodePath('/个人 文件/视频 01.mp4'), '/%E4%B8%AA%E4%BA%BA%20%E6%96%87%E4%BB%B6/%E8%A7%86%E9%A2%91%2001.mp4')
  // A "+" has to become %2B, or the server decodes it as a space.
  assert.equal(encodePath('/dir/a+b.mp4'), '/dir/a%2Bb.mp4')
  // "&" and "#" would end the query value early.
  assert.equal(encodePath('/dir/a&b#c.mp4'), '/dir/a%26b%23c.mp4')
})

test('decode then encode round-trips a hostile name into the real path', () => {
  const asPath = '/' + ['个人 文件', 'a+b&c#d 100%2F.mp4'].map(encodeURIComponent).join('/')
  const routePath = getRoutePath(asPath)
  assert.equal(routePath, '/个人 文件/a+b&c#d 100%2F.mp4')

  const url = new URL(getRawLink(encodePath(routePath), 'tok'), 'https://drive.example')
  assert.equal(url.searchParams.get('path'), routePath, 'the server must recover the exact name')
  assert.equal(url.searchParams.get('odpt'), 'tok')

  const thumb = new URL(getThumbnailLink(encodePath(routePath), 'tok'), 'https://drive.example')
  assert.equal(thumb.searchParams.get('path'), routePath)
  assert.equal(thumb.searchParams.get('size'), 'large')
})

test('an encoded-name video keeps its vtt sibling resolvable', () => {
  const asPath = '/' + ['我的 视频', '第一集 01.mp4'].map(encodeURIComponent).join('/')
  const routePath = getRoutePath(asPath)
  const vtt = encodePath(routePath.substring(0, routePath.lastIndexOf('.')) + '.vtt')
  assert.equal(new URL(getRawLink(vtt, null), 'https://x').searchParams.get('path'), '/我的 视频/第一集 01.vtt')
})
