/**
 * Reads the lyrics an audio file carries inside itself.
 *
 * Two container families cover every audio file this site previews:
 *
 *   - MP3 uses ID3v2, where the lyrics live in a USLT frame (unsynchronised) or a
 *     SYLT frame (synchronised, i.e. already timed). USLT is plain text that may
 *     contain LRC-style [mm:ss.xx] stamps, so both frames end up in the same shape.
 *   - MP4/M4A keeps them in the `©lyr` atom inside the ilst metadata box, again as
 *     plain text that may or may not be stamped.
 *
 * Only the header is parsed. A tag is at the front of the file, so the caller hands
 * this module the first chunk of bytes and never downloads a 100 MB song to show its
 * lyrics. Every entry point returns an empty result rather than throwing: a file with
 * no tag, a truncated tag or an unknown encoding simply means "no lyrics", which the
 * player renders as nothing at all.
 */

export interface LyricLine {
  /** Seconds from the start of the track. */
  time: number
  text: string
}

export interface ParsedLyrics {
  /** True when the file carried explicit [mm:ss] stamps rather than plain text. */
  timed: boolean
  lines: LyricLine[]
}

const EMPTY: ParsedLyrics = { timed: false, lines: [] }

/** Decode a buffer in one of the encodings an ID3 text frame may declare. */
function decodeText(bytes: Uint8Array, encoding: number): string {
  if (bytes.length === 0) return ''
  let label = 'latin1'
  if (encoding === 1) label = 'utf-16'
  else if (encoding === 2) label = 'utf-16be'
  else if (encoding === 3) label = 'utf-8'

  // A BOM chooses the byte order. Without one, ID3 declares only "UTF-16" and real
  // writers overwhelmingly mean little-endian, so that is the fallback: TextDecoder
  // ('utf-16') without a BOM assumes big-endian and turns every character into noise.
  if (encoding === 1) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) label = 'utf-16le'
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) label = 'utf-16be'
    else label = 'utf-16le'
  }

  try {
    return new TextDecoder(label).decode(bytes)
  } catch {
    // Unknown label on an old engine: fall back to a byte-per-character reading rather
    // than losing the frame entirely.
    let out = ''
    for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i])
    return out
  }
}

/** Strip the trailing NUL padding a fixed-size text field usually carries. */
function trimNuls(text: string): string {
  return text.replace(/\u0000+$/g, '').replace(/^\uFEFF/, '')
}

/**
 * ID3v2 sizes are "syncsafe": seven bits per byte, the top bit always zero.
 * Reading them as big-endian integers silently overruns the tag.
 */
function syncsafe(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  )
}

/** Undo ID3v2.2/2.3 unsynchronisation: 0xFF 0x00 becomes 0xFF. */
function deunsync(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length)
  let w = 0
  for (let r = 0; r < bytes.length; r += 1) {
    out[w] = bytes[r]
    w += 1
    if (bytes[r] === 0xff && bytes[r + 1] === 0x00) r += 1
  }
  return out.subarray(0, w)
}

const STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g

/** Seconds for one stamp captured by STAMP. */
function stampTime(match: RegExpMatchArray): number {
  const minutes = Number(match[1])
  const seconds = Number(match[2])
  // One or two fraction digits mean tenths/hundredths; three mean milliseconds.
  const fraction = match[3] ? Number('0.' + match[3]) : 0
  return minutes * 60 + seconds + fraction
}

/**
 * Split one physical line into its stamps and the text that belongs to each.
 *
 * Two shapes have to be told apart, and the difference is not cosmetic:
 *
 *   [00:19.500]そっと開いた...
 *       one stamp, then the whole sentence - an ordinary LRC line.
 *
 *   [00:19.500]そ[00:19.900]っ[00:20.190]と...
 *       a stamp before every character - a karaoke line. Reading each stamp as its own
 *       line duplicates the sentence once per character, which is what turned a 46-line
 *       song into 530 near-identical rows.
 *
 * A line is karaoke when it carries more than one stamp *and* the stamps are interleaved
 * with text rather than all sitting in a prefix (a prefix is a repeated-chorus LRC line).
 * A karaoke line is collapsed to one entry at its first stamp, keeping the concatenated
 * text; the per-character timing is dropped, because this panel scrolls by line.
 */
function lineSegments(line: string): { time: number; text: string }[] {
  const stamps = [...line.matchAll(STAMP)]
  if (stamps.length === 0) return []

  const body = line.replace(/\[[^\]]*\]/g, '').trim()

  if (stamps.length === 1) return [{ time: stampTime(stamps[0]), text: body }]

  // Are all the stamps contiguous from the start of the line?
  let prefixEnd = 0
  let prefixOnly = true
  for (const stamp of stamps) {
    if (stamp.index !== prefixEnd) {
      prefixOnly = false
      break
    }
    prefixEnd = stamp.index + stamp[0].length
  }

  if (prefixOnly) {
    // [00:03.00][00:09.00]same chorus - one entry per stamp, same text.
    return stamps.map(stamp => ({ time: stampTime(stamp), text: body }))
  }

  // Karaoke: collapse to the sentence, timed at its first stamp.
  return body === '' ? [] : [{ time: stampTime(stamps[0]), text: body }]
}

/**
 * Parse the LRC body an unsynchronised lyrics frame holds. Unstamped lines are kept
 * as a single block with time 0 so the player can still show them, just not scroll
 * them.
 */
export function parseLrc(raw: string): ParsedLyrics {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '')
  const lines: LyricLine[] = []
  let timed = false

  for (const line of text.split('\n')) {
    // [ar:], [ti:], [al:], [by:], [offset:] and friends are LRC metadata, not lyrics, and
    // their colon makes them look like a [mm:ss] stamp to a loose pattern. Drop them
    // before stamping so a header block never lands in the list as text at time 0.
    if (/^\[[a-zA-Z#]+:[^\]]*\]/.test(line.trim())) continue

    const segments = lineSegments(line)
    if (segments.length === 0) {
      if (line.trim() !== '') lines.push({ time: 0, text: line.trim() })
      continue
    }

    timed = true
    for (const segment of segments) {
      if (segment.text !== '') lines.push(segment)
    }
  }

  // A stamp is only meaningful if the file is actually in time order; sorting keeps a
  // sloppy tag from making the highlight jump backwards.
  const sorted = timed ? [...lines].sort((a, b) => a.time - b.time) : lines
  return { timed, lines: sorted }
}

/** Parse a USLT/SYLT frame body: <encoding><language:3><descriptor><0><text>. */
function parseLyricsFrame(body: Uint8Array): ParsedLyrics {
  const encoding = body[0]
  const wide = encoding === 1 || encoding === 2
  const step = wide ? 2 : 1
  let pos = 4 // encoding byte + 3-byte language code

  // Skip the content descriptor, which ends at the first NUL (or a 16-bit NUL when wide).
  while (pos + step <= body.length) {
    if (wide && body[pos] === 0 && body[pos + 1] === 0) {
      pos += 2
      break
    }
    if (!wide && body[pos] === 0) {
      pos += 1
      break
    }
    pos += step
  }

  const text = trimNuls(decodeText(body.subarray(pos), encoding))
  return text.trim() === '' ? EMPTY : parseLrc(text)
}

/**
 * Find the lyrics frame in an ID3v2 tag. v2.3 and v2.4 are the only versions that
 * carry one in practice; v2.2 is read too because a few old rippers still emit it.
 */
function parseId3(bytes: Uint8Array): ParsedLyrics {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return EMPTY

  const major = bytes[3]
  const tagFlags = bytes[5]
  const tagSize = syncsafe(bytes, 6)
  const end = Math.min(bytes.length, 10 + tagSize)
  let body = bytes.subarray(10, end)

  // v2.3 wraps every frame body in unsynchronisation when the tag-level bit is set;
  // v2.4 does it per frame. De-unsyncing the whole body is correct for v2.3 and a
  // no-op for v2.4 bodies that were not unsynchronised.
  if (major < 4 && (tagFlags & 0x80) !== 0) body = deunsync(body)

  // v2.2 puts an extended header in a different place; v2.3/2.4 use a 4-byte size
  // (syncsafe in v2.4). Both are skipped because the frames below follow them.
  let pos = 0
  if ((tagFlags & 0x40) !== 0) {
    if (major === 3) pos = 4 + body[0] * 0x1000000 + body[1] * 0x10000 + body[2] * 0x100 + body[3]
    else if (major === 4) pos = syncsafe(body, 0)
  }

  const idLength = major === 2 ? 3 : 4
  const headerLength = major === 2 ? 6 : 10

  while (pos + headerLength <= body.length) {
    const id = String.fromCharCode(...body.subarray(pos, pos + idLength))
    if (id.charCodeAt(0) === 0) break

    let frameSize: number
    if (major === 2) {
      frameSize = (body[pos + 3] << 16) | (body[pos + 4] << 8) | body[pos + 5]
    } else if (major === 4) {
      frameSize = syncsafe(body, pos + 4)
    } else {
      frameSize = (body[pos + 4] << 24) | (body[pos + 5] << 16) | (body[pos + 6] << 8) | body[pos + 7]
    }
    if (frameSize <= 0 || pos + headerLength + frameSize > body.length) break

    const frame = body.subarray(pos + headerLength, pos + headerLength + frameSize)
    if (id === 'USLT' || id === 'ULT') return parseLyricsFrame(frame)
    if (id === 'SYLT' || id === 'SLT') {
      // SYLT is already timed, so it is decoded straight into lines rather than through LRC.
      return parseSyltFrame(frame)
    }
    pos += headerLength + frameSize
  }

  return EMPTY
}

/** <encoding><language:3><format><type><descriptor><0><text><time:4>... */
function parseSyltFrame(body: Uint8Array): ParsedLyrics {
  const encoding = body[0]
  const wide = encoding === 1 || encoding === 2
  const step = wide ? 2 : 1
  let pos = 6 // encoding + language + timestamp format + content type

  while (pos + step <= body.length) {
    if (wide && body[pos] === 0 && body[pos + 1] === 0) {
      pos += 2
      break
    }
    if (!wide && body[pos] === 0) {
      pos += 1
      break
    }
    pos += step
  }

  const lines: LyricLine[] = []
  while (pos + 4 <= body.length) {
    // Each entry is text terminated by NUL, followed by a 4-byte big-endian timestamp in ms.
    let textEnd = pos
    if (wide) {
      while (textEnd + 1 < body.length && !(body[textEnd] === 0 && body[textEnd + 1] === 0)) textEnd += 2
    } else {
      while (textEnd < body.length && body[textEnd] !== 0) textEnd += 1
    }
    const text = trimNuls(decodeText(body.subarray(pos, textEnd), encoding)).trim()
    const timePos = textEnd + step
    if (timePos + 4 > body.length) break
    const ms = ((body[timePos] << 24) | (body[timePos + 1] << 16) | (body[timePos + 2] << 8) | body[timePos + 3]) >>> 0
    if (text !== '') lines.push({ time: ms / 1000, text })
    pos = timePos + 4
  }

  return lines.length ? { timed: true, lines } : EMPTY
}

/** Read a big-endian 32-bit atom length. */
function be32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0
}

/**
 * Walk the MP4 box tree looking for `©lyr`, which sits under moov.udta.meta.ilst.
 * The search is iterative because the nesting is fixed and shallow, and it stops as
 * soon as the atom is found rather than decoding artwork and the rest of the file.
 */
function parseMp4(bytes: Uint8Array): ParsedLyrics {
  // meta is a full box: 4 bytes of version/flags precede its children. Everything else
  // is a plain container. The stack tracks both the bounds and that offset.
  const stack: { start: number; end: number; skip: number }[] = [{ start: 0, end: bytes.length, skip: 0 }]
  let guard = 0

  while (stack.length > 0 && guard < 4096) {
    guard += 1
    const box = stack.pop()
    if (!box) break
    let pos = box.start + box.skip
    while (pos + 8 <= box.end) {
      let size = be32(bytes, pos)
      const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7])
      let header = 8
      if (size === 1) {
        // 64-bit size: read the low word; anything this large is not a tag we need.
        size = be32(bytes, pos + 12)
        header = 16
      } else if (size === 0) {
        size = box.end - pos
      }
      if (size < header) break

      // A container whose declared size runs past the bytes we hold is a truncated read,
      // not a corrupt file: the caller only ever fetches the first part of the song. Its
      // children that did arrive are still worth walking, because moov can easily be a few
      // kilobytes longer than the slice while the ©lyr atom inside it is complete. Leaf
      // atoms that are truncated are skipped: their payload would be partial.
      const clipped = pos + size > box.end
      const bodyStart = pos + header
      const bodyEnd = clipped ? box.end : pos + size

      if (type === '\u00a9lyr') {
        // The payload is one data atom: size(4) + 'data'(4) + type(4) + locale(4), then
        // the text. The type field flags the encoding: 1 is UTF-8, 2 is UTF-16. Skipping
        // only 8 bytes leaves the 4-byte type field in the text, which an earlier version
        // of this parser did.
        if (!clipped && bodyStart + 16 <= bodyEnd) {
          const dataSize = be32(bytes, bodyStart)
          const dataType = (bytes[bodyStart + 8] << 16) | (bytes[bodyStart + 9] << 8) | bytes[bodyStart + 10]
          const textStart = bodyStart + 16
          const textEnd = Math.min(bodyEnd, bodyStart + Math.max(16, dataSize))
          const encoding = dataType === 2 ? 1 : 3
          const text = trimNuls(decodeText(bytes.subarray(textStart, textEnd), encoding))
          return text.trim() === '' ? EMPTY : parseLrc(text)
        }
        return EMPTY
      }

      if (
        type === 'moov' ||
        type === 'udta' ||
        type === 'ilst' ||
        type === 'trak' ||
        type === 'mdia' ||
        type === 'minf' ||
        type === 'stbl'
      ) {
        stack.push({ start: bodyStart, end: bodyEnd, skip: 0 })
      } else if (type === 'meta') {
        stack.push({ start: bodyStart, end: bodyEnd, skip: 4 })
      }

      pos += size
    }
  }

  return EMPTY
}

/**
 * Read the lyrics out of the first bytes of an audio file. Pass the whole file only if
 * it is small; the tags this reads are always at the front.
 */
export function readEmbeddedLyrics(bytes: Uint8Array): ParsedLyrics {
  if (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return parseId3(bytes)
  if (bytes.length >= 12) {
    const brand = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7])
    if (brand === 'ftyp') return parseMp4(bytes)
  }
  return EMPTY
}
