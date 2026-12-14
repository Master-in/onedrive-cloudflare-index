import type { FC } from 'react'
import { useEffect, useMemo, useRef } from 'react'

import type { LyricLine } from '../../utils/embeddedLyrics'

/**
 * The scrolling lyric list beside the player.
 *
 * Three behaviours matter and each is deliberate:
 *
 *   - The active line is found by search, not by an index updated in the timeupdate
 *     handler. Seeking, stalling and replaying all move `currentTime` in ways that do not
 *     follow a monotonic cursor, so the position is recomputed from the clock every time.
 *   - Auto-scroll only runs while the user has not scrolled. Scrolling up means they are
 *     reading ahead or back, and yanking the list back on the next line would be hostile;
 *     a 4-second pause in scrolling returns control to the player.
 *   - Clicking a line seeks. A line with no timestamp (an untimed lyric) is not clickable,
 *     because there is no time to seek to.
 */

const AUTOSCROLL_RESUME_MS = 4000

/**
 * The scrollTop that puts `line` in the middle of `list`, clamped to what the list can
 * actually scroll.
 *
 * Measured with getBoundingClientRect on both boxes rather than with line.offsetTop.
 * offsetTop is relative to the nearest *positioned* ancestor, and the scroll box is not
 * positioned, so it reported the line's distance from the document top: the list then
 * scrolled past the target by however far down the page the panel happened to sit. That
 * is why a line played near the start could throw the list to its very bottom.
 */
export function centreTarget(
  list: Pick<HTMLElement, 'getBoundingClientRect' | 'scrollTop' | 'scrollHeight' | 'clientHeight'>,
  line: Pick<HTMLElement, 'getBoundingClientRect'>
): number {
  const box = list.getBoundingClientRect()
  const rect = line.getBoundingClientRect()
  const centre = rect.top - box.top + list.scrollTop - list.clientHeight / 2 + rect.height / 2
  const furthest = Math.max(0, list.scrollHeight - list.clientHeight)
  return Math.min(Math.max(0, centre), furthest)
}

export const LyricPanel: FC<{
  lines: LyricLine[]
  timed: boolean
  currentTime: number
  onSeek: (time: number) => void
}> = ({ lines, timed, currentTime, onSeek }) => {
  const listRef = useRef<HTMLDivElement | null>(null)
  const activeRef = useRef<HTMLParagraphElement | null>(null)
  // A ref, not state: the scroll handler must not re-render the list on every pixel.
  const manualUntil = useRef(0)

  // The index of the last line the clock has reached. Its timestamp is what identifies the
  // active group: bilingual files put the original and the translation on the same stamp,
  // and both should light up together rather than only the one that sorts last.
  const active = useMemo(() => {
    if (!timed || lines.length === 0) return -1
    let found = -1
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].time <= currentTime + 0.15) found = i
      else break
    }
    return found
  }, [lines, timed, currentTime])

  const activeTime = active >= 0 ? lines[active].time : null

  useEffect(() => {
    const list = listRef.current
    const line = activeRef.current
    if (!list || !line) return
    if (Date.now() < manualUntil.current) return

    // Centre the line in the list without scrolling the page around it: scrollTop is set on
    // the list itself, never scrollIntoView, which would also move the document.
    list.scrollTo({ top: centreTarget(list, line), behavior: 'smooth' })
  }, [active])

  const holdAutoscroll = () => {
    manualUntil.current = Date.now() + AUTOSCROLL_RESUME_MS
  }

  return (
    <div className="mi-lyrics" aria-label="Lyrics">
      <div
        className="mi-lyrics-scroll no-scrollbar"
        ref={listRef}
        onWheel={holdAutoscroll}
        onTouchMove={holdAutoscroll}
        // Keyboard scrolling to read ahead counts as manual too.
        onKeyDown={holdAutoscroll}
        tabIndex={0}
      >
        {lines.map((line, index) => {
          // Every line sharing the active timestamp is highlighted, so a bilingual pair
          // reads as one lyric rather than as one lit row and one dim one.
          const isActive = activeTime !== null && line.time === activeTime
          const isAnchor = index === active
          return (
            <p
              key={`${line.time}-${index}`}
              // Only the anchor carries the ref: several nodes sharing one ref would leave
              // the effect scrolling to whichever mounted last.
              ref={isAnchor ? activeRef : undefined}
              className={[
                'mi-lyric-line',
                isActive ? 'mi-lyric-line--active' : '',
                timed ? 'mi-lyric-line--seekable' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              // Untimed lyrics have no target, so they stay plain text.
              onClick={timed ? () => onSeek(line.time) : undefined}
              role={timed ? 'button' : undefined}
              tabIndex={timed ? 0 : undefined}
              onKeyDown={
                timed
                  ? event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        onSeek(line.time)
                      }
                    }
                  : undefined
              }
            >
              {line.text || '\u00a0'}
            </p>
          )
        })}
      </div>
    </div>
  )
}

export default LyricPanel
