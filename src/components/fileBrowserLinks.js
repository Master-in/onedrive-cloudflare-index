/** The router already encoded each parent segment. Only the new item is raw.
 * @param {string} parent
 * @param {string} name
 */
function getItemPath(parent, name) {
  return (parent === '/' ? '' : parent) + '/' + encodeURIComponent(name)
}

/** Relative for fetching/downloading; supply the origin when sharing a permalink.
 * @param {string} path
 * @param {string | null} token
 * @param {string} [origin]
 */
function getRawLink(path, token, origin = '') {
  return origin + '/api/raw/?path=' + path + (token ? '&odpt=' + token : '')
}

/** The thumbnail endpoint takes the same `path`/`odpt` pair as the raw endpoint.
 * @param {string} path encoded path
 * @param {string | null} token
 * @param {string} [size]
 * @param {string} [origin]
 */
function getThumbnailLink(path, token, size = 'large', origin = '') {
  return (
    origin + '/api/thumbnail/?path=' + path + '&size=' + size + (token ? '&odpt=' + token : '')
  )
}

/** `router.asPath` is the address bar: percent-encoded, and it can carry a query or a
 * hash. Decode each segment exactly once so the caller holds the real file name; a name
 * that contains a literal percent arrives as `%25` and must not be decoded twice.
 * @param {string} asPath
 */
function getRoutePath(asPath) {
  if (!asPath) return '/'
  const route = asPath.split('#')[0].split('?')[0]
  const rooted = route.startsWith('/') ? route : '/' + route
  return rooted
    .split('/')
    .map(segment => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })
    .join('/')
}

/** Put a decoded path into a query value, once. A `+` has to become `%2B` or the
 * server reads it as a space; `&` and `#` would otherwise end the path early. The
 * separators stay literal because both API routes read the path as one value.
 * @param {string} path decoded path
 */
function encodePath(path) {
  return path
    .split('/')
    .map(segment => encodeURIComponent(segment))
    .join('/')
}

module.exports = { getItemPath, getRawLink, getThumbnailLink, getRoutePath, encodePath }
