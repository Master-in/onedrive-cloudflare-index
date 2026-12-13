import type { FC } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faBackward, faForward, faPause, faPlay, faVolumeHigh, faVolumeMute } from '@fortawesome/free-solid-svg-icons'

/**
 * Transport controls for the audio preview.
 *
 * The <audio> element stays a plain, uncontrolled media element: it owns buffering, the
 * seekable ranges and the volume the OS remembers. This component only mirrors what the
 * element reports and calls back into it, so there is exactly one source of truth - the
 * element - and nothing here can drift from what is actually playing.
 *
 * The element is rendered by the caller and handed over through `audioRef`; this file
 * never creates one, which keeps the media out of the control's own render tree and lets
 * the preview keep the thumbnail and lyric state it already has.
 */

const formatTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `${minutes}:${rest.toString().padStart(2, '0')}`
}

export interface AudioControlsProps {
  audioRef: React.RefObject<HTMLAudioElement | null>
  playing: boolean
  onPlayingChange: (playing: boolean) => void
  /** Report the playhead so the lyric panel can follow it. */
  onTimeChange: (time: number) => void
  disabled?: boolean
}

export const AudioControls: FC<AudioControlsProps> = ({
  audioRef,
  playing,
  onPlayingChange,
  onTimeChange,
  disabled,
}) => {
  const [duration, setDuration] = useState(0)
  const [current, setCurrent] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(1)
  const [seeking, setSeeking] = useState(false)
  // While the user drags, the thumb follows the pointer rather than the media clock; a
  // timeupdate landing mid-drag would otherwise fight the drag.
  const [draft, setDraft] = useState(0)

  useEffect(() => {
    const element = audioRef.current
    if (!element) return

    const onLoaded = () => setDuration(Number.isFinite(element.duration) ? element.duration : 0)
    const onTime = () => {
      setCurrent(element.currentTime)
      onTimeChange(element.currentTime)
    }
    const onProgress = () => {
      const ranges = element.buffered
      if (ranges.length > 0) setBuffered(ranges.end(ranges.length - 1))
    }
    const onVolume = () => {
      setMuted(element.muted)
      setVolume(element.volume)
    }

    // The element fires these on its own; listening here keeps the button honest when
    // playback is started by the native media keys or by leaving the tab.
    element.addEventListener('loadedmetadata', onLoaded)
    element.addEventListener('durationchange', onLoaded)
    element.addEventListener('timeupdate', onTime)
    element.addEventListener('progress', onProgress)
    element.addEventListener('volumechange', onVolume)
    // A file that is already cached can have metadata before this effect runs.
    onLoaded()
    onTime()
    onVolume()
    onProgress()

    return () => {
      element.removeEventListener('loadedmetadata', onLoaded)
      element.removeEventListener('durationchange', onLoaded)
      element.removeEventListener('timeupdate', onTime)
      element.removeEventListener('progress', onProgress)
      element.removeEventListener('volumechange', onVolume)
    }
  }, [audioRef, onTimeChange])

  const toggle = useCallback(() => {
    const element = audioRef.current
    if (!element) return
    if (element.paused) {
      // play() rejects when the browser blocks autoplay or the source is gone; the
      // element's own error/pause events then reset the button, so swallow it here.
      void element.play().catch(() => onPlayingChange(false))
    } else {
      element.pause()
    }
  }, [audioRef, onPlayingChange])

  const seekTo = useCallback(
    (value: number) => {
      const element = audioRef.current
      if (!element || !Number.isFinite(element.duration)) return
      const clamped = Math.min(Math.max(value, 0), element.duration)
      element.currentTime = clamped
      setCurrent(clamped)
      onTimeChange(clamped)
    },
    [audioRef, onTimeChange]
  )

  const nudge = useCallback((delta: number) => seekTo((audioRef.current?.currentTime ?? 0) + delta), [audioRef, seekTo])

  const progress = duration > 0 ? ((seeking ? draft : current) / duration) * 100 : 0
  const bufferedPercent = duration > 0 ? (buffered / duration) * 100 : 0

  return (
    <div className="mi-player">
      <div className="mi-player-buttons">
        <button
          type="button"
          className="mi-player-skip"
          onClick={() => nudge(-10)}
          disabled={disabled}
          aria-label="Back 10 seconds"
          title="Back 10 seconds"
        >
          <FontAwesomeIcon icon={faBackward} />
        </button>

        <button
          type="button"
          className="mi-player-play"
          onClick={toggle}
          disabled={disabled}
          aria-label={playing ? 'Pause' : 'Play'}
          title={playing ? 'Pause' : 'Play'}
        >
          <FontAwesomeIcon icon={playing ? faPause : faPlay} />
        </button>

        <button
          type="button"
          className="mi-player-skip"
          onClick={() => nudge(10)}
          disabled={disabled}
          aria-label="Forward 10 seconds"
          title="Forward 10 seconds"
        >
          <FontAwesomeIcon icon={faForward} />
        </button>
      </div>

      <div className="mi-player-timeline">
        <span className="mi-player-time">{formatTime(seeking ? draft : current)}</span>
        <div className="mi-player-track">
          <div className="mi-player-buffer" style={{ width: `${bufferedPercent}%` }} />
          <div className="mi-player-fill" style={{ width: `${progress}%` }} />
          <input
            type="range"
            className="mi-player-range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={seeking ? draft : current}
            disabled={disabled || duration <= 0}
            aria-label="Seek"
            onChange={event => {
              setSeeking(true)
              setDraft(Number(event.target.value))
            }}
            onPointerUp={event => {
              seekTo(Number((event.target as HTMLInputElement).value))
              setSeeking(false)
            }}
            onKeyUp={event => {
              seekTo(Number((event.target as HTMLInputElement).value))
              setSeeking(false)
            }}
            onBlur={() => setSeeking(false)}
          />
        </div>
        <span className="mi-player-time">{formatTime(duration)}</span>
      </div>

      <div className="mi-player-volume">
        <button
          type="button"
          className="mi-player-skip"
          onClick={() => {
            const element = audioRef.current
            if (!element) return
            element.muted = !element.muted
          }}
          aria-label={muted ? 'Unmute' : 'Mute'}
          title={muted ? 'Unmute' : 'Mute'}
        >
          <FontAwesomeIcon icon={muted || volume === 0 ? faVolumeMute : faVolumeHigh} />
        </button>
        <input
          type="range"
          className="mi-player-range mi-player-range--volume"
          min={0}
          max={1}
          step={0.01}
          value={muted ? 0 : volume}
          aria-label="Volume"
          onChange={event => {
            const element = audioRef.current
            if (!element) return
            const next = Number(event.target.value)
            element.volume = next
            element.muted = next === 0
          }}
        />
      </div>
    </div>
  )
}

export default AudioControls
