/**
 * The .vtt file is fetched and handed to the player as a blob URL rather than pointed at by
 * <track src>. The raw endpoint does not always answer with the file itself: a small proxied
 * file streams its body, and every other request answers with a redirect to OneDrive's
 * preauthenticated host. Fetching the bytes here leaves the track pointing at one same-origin
 * blob URL that this module owns, so it is revoked exactly once whichever of the response and
 * the unmount comes first.
 *
 * This module never rejects. A missing, unreachable or unreadable .vtt simply means the video
 * plays without captions, so every failure path resolves to null instead of surfacing as an
 * unhandled rejection in the component that mounts it.
 */

export interface SubtitleTrackResult {
  /** Resolves to the blob URL, or null when the file is missing or the track was released. */
  result: Promise<string | null>
  release(): void
}

export interface SubtitleTrackOptions {
  get: (
    url: string,
    config: { responseType: 'blob'; signal: AbortSignal }
  ) => Promise<{
    data: unknown
  }>
  createObjectURL: (data: unknown) => string
  revokeObjectURL: (url: string) => void
  /** Supply one to abort a previous request from the caller. */
  controller?: AbortController
}

export function loadSubtitleTrack(
  url: string,
  { get, createObjectURL, revokeObjectURL, controller }: SubtitleTrackOptions
): SubtitleTrackResult {
  const aborter = controller ?? new AbortController()
  let objectUrl: string | undefined
  let released = false

  const release = () => {
    if (released) return
    released = true
    aborter.abort()
    if (objectUrl) {
      revokeObjectURL(objectUrl)
      objectUrl = undefined
    }
  }

  const toBlobUrl = (data: unknown): string | null => {
    // A response that lands after release is dropped unsaved: creating the URL here would
    // leak it, because nothing would ever revoke it.
    if (released) return null
    try {
      objectUrl = createObjectURL(data)
    } catch {
      // URL.createObjectURL throws on anything that is not a Blob, and a broken caption file
      // must not stop the video from playing.
      return null
    }
    return objectUrl
  }

  let requested: Promise<{ data: unknown }>
  try {
    requested = get(url, { responseType: 'blob', signal: aborter.signal })
  } catch {
    // A transport that throws synchronously is as fatal as one that rejects.
    return { result: Promise.resolve(null), release }
  }

  const result = Promise.resolve(requested)
    .then(
      response => toBlobUrl(response && response.data),
      () => null
    )
    // Belt and braces: the two handlers above cover every path today, but the caller mounts
    // this without a rejection handler, so the contract has to hold by construction.
    .catch(() => null)

  return { result, release }
}
