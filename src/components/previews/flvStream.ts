/**
 * FLV playback is driven through mpegts.js, which feeds the same <video> element the
 * Video.js skin owns. Every path through it lives here - supported check, create, attach,
 * load, the error event, and teardown - so a failure at any step tears down whatever was
 * already built instead of leaking a player that keeps buffering in the background.
 */

/** The subset of mpegts.js' Player this project uses. */
export interface FlvPlayer {
  attachMediaElement(element: unknown): void
  load(): void
  unload(): void
  detachMediaElement(): void
  destroy(): void
  on(event: string, listener: (...args: unknown[]) => void): void
  off(event: string, listener: (...args: unknown[]) => void): void
}

/** The module surface of `mpegts.js`. */
export interface FlvEngine {
  isSupported(): boolean
  createPlayer(source: { url: string; type: string }): FlvPlayer
}

/** Reported when the browser has no MediaSource support at all. */
export const FLV_UNSUPPORTED = 'unsupported'

export interface FlvAttachment {
  detach(): void
}

const noop: FlvAttachment = { detach: () => {} }

/**
 * Start `url` on `element`. Returns a teardown handle; calling it twice is a no-op, so
 * it is safe from an effect cleanup that React may run more than once.
 */
export function attachFlvStream(options: {
  engine: FlvEngine
  element: unknown
  url: string
  onError?: (reason: string) => void
}): FlvAttachment {
  const { engine, element, url, onError } = options

  let supported = false
  try {
    supported = engine.isSupported()
  } catch {
    supported = false
  }
  if (!supported) {
    onError?.(FLV_UNSUPPORTED)
    return noop
  }

  let player: FlvPlayer | null = null
  let disposed = false

  const handleError = (...args: unknown[]) => {
    if (disposed) return
    const [type, detail] = args
    const reason = [type, detail].filter(part => part !== undefined).join(': ')
    onError?.(reason || 'FLV stream error')
    // A dead stream holds buffers and listeners; drop it here rather than leaving it
    // attached until the component unmounts.
    teardown()
  }

  const teardown = () => {
    if (disposed) return
    disposed = true
    if (!player) return
    const active = player
    player = null
    try {
      active.off('error', handleError)
    } catch {
      /* a player that already failed may refuse the call */
    }
    for (const step of ['unload', 'detachMediaElement', 'destroy'] as const) {
      try {
        active[step]()
      } catch {
        /* keep unwinding: one failing step must not strand the others */
      }
    }
  }

  try {
    player = engine.createPlayer({ url, type: 'flv' })
    player.on('error', handleError)
    player.attachMediaElement(element)
    player.load()
  } catch (error) {
    onError?.(error instanceof Error ? error.message : 'FLV stream failed to start')
    teardown()
  }

  return { detach: teardown }
}
