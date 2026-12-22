import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Copy text to the clipboard, with a short "copied" flag for button feedback.
 *
 * Replaces `use-clipboard-copy`, which has not been published since 2023 and existed mainly to
 * paper over the old `document.execCommand('copy')` era. Every browser this site supports has
 * `navigator.clipboard.writeText`, so the hook is small enough to own:
 *
 *   const { copy, copied } = useCopyToClipboard(1200)
 *   <button onClick={() => copy(text)}>{copied ? icon : otherIcon}</button>
 *
 * `copied` flips back to false after `resetAfterMs`, and the timer is cleared on unmount so a
 * copy followed by navigation cannot set state on a dead component.
 */
export interface CopyToClipboard {
  copy: (text: string) => void
  copied: boolean
}

export function useCopyToClipboard(resetAfterMs = 1200): CopyToClipboard {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [])

  const copy = useCallback(
    (text: string) => {
      // Clipboard writes need a secure context and a user gesture. When either is missing the
      // promise rejects; the page shows its own toast either way, so a failure here must not
      // throw into the click handler.
      void navigator.clipboard?.writeText(text).catch(() => undefined)

      setCopied(true)
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), resetAfterMs)
    },
    [resetAfterMs]
  )

  return { copy, copied }
}

export default useCopyToClipboard
