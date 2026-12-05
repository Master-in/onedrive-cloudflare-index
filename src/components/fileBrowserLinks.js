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

module.exports = { getItemPath, getRawLink }
