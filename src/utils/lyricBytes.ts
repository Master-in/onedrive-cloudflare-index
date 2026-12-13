/**
 * Normalise an axios response body to the bytes it carries.
 *
 * axios returns a Node Buffer for `responseType: 'arraybuffer'` on Node and on Workers,
 * and a real ArrayBuffer only in a browser. Testing `body instanceof ArrayBuffer` therefore
 * rejected every response /api/lyrics actually received, and because the failure was
 * swallowed the route answered 200 with an empty lyric list - a song with 530 lines showed
 * no panel. A Buffer is a Uint8Array, so one branch covers both.
 */

/** Cap on how much of a file is handed to the parser. */
export const HEADER_BYTES = 2 * 1024 * 1024

export function toBytes(body: unknown): Uint8Array | null {
  const bytes =
    body instanceof Uint8Array
      ? body
      : body instanceof ArrayBuffer
        ? new Uint8Array(body)
        : ArrayBuffer.isView(body)
          ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
          : null
  if (!bytes || bytes.byteLength === 0) return null
  // subarray, not slice: the parser only reads, so a view over the same buffer is enough.
  return bytes.byteLength > HEADER_BYTES ? bytes.subarray(0, HEADER_BYTES) : bytes
}
