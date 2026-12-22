import type { OdFileObject } from '../../types'
import { FC, useCallback, useEffect, useRef, useState } from 'react'

import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faMusic } from '@fortawesome/free-solid-svg-icons'
import { useTranslation } from 'react-i18next'
import { useRouter } from 'next/router'

import DownloadButtonGroup from '../DownloadBtnGtoup'
import { DownloadBtnContainer, PreviewContainer } from './Containers'
import { LoadingIcon } from '../Loading'
import { formatModifiedDateTime } from '../../utils/fileDetails'
import { getStoredToken } from '../../utils/protectedRouteHandler'
import type { LyricLine } from '../../utils/embeddedLyrics'
import AudioControls from './AudioControls'
import LyricPanel from './LyricPanel'

enum PlayerState {
  Loading,
  Ready,
  Playing,
  Paused,
  /** The browser refused the file: an unsupported codec, or a source it cannot decode. */
  Unplayable,
}

const AudioPreview: FC<{ file: OdFileObject }> = ({ file }) => {
  const { t } = useTranslation()
  const { asPath } = useRouter()
  const hashedToken = getStoredToken(asPath)

  const [playerStatus, setPlayerStatus] = useState(PlayerState.Loading)
  const [currentTime, setCurrentTime] = useState(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  // Render audio thumbnail, and also check for broken thumbnails
  const thumbnail = `/api/thumbnail/?path=${asPath}&size=medium${hashedToken ? `&odpt=${hashedToken}` : ''}`
  const [brokenThumbnail, setBrokenThumbnail] = useState(false)

  const [lyrics, setLyrics] = useState<{ timed: boolean; lines: LyricLine[] }>({ timed: false, lines: [] })
  const [lyricsLoaded, setLyricsLoaded] = useState(false)

  // Lyrics live in the song's own metadata, which only the server can range-read: the
  // browser would have to download the whole track to find the tag (see /api/lyrics).
  // A track without lyrics resolves to an empty list and the panel is simply not shown,
  // so this never becomes an error state on the page.
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const query = `/api/lyrics/?path=${asPath}${hashedToken ? `&odpt=${hashedToken}` : ''}`

    fetch(query, { signal: controller.signal, headers: hashedToken ? { 'od-protected-token': hashedToken } : {} })
      .then(response => (response.ok ? response.json() : null))
      .then(body => {
        if (!active) return
        const parsed = body && body.lyrics
        if (parsed && Array.isArray(parsed.lines) && parsed.lines.length > 0) {
          setLyrics({ timed: Boolean(parsed.timed), lines: parsed.lines })
        }
        setLyricsLoaded(true)
      })
      .catch(() => {
        // Aborted on unmount, or no lyrics: either way the player is unaffected.
        if (active) setLyricsLoaded(true)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [asPath, hashedToken])

  const handleTimeChange = useCallback((time: number) => setCurrentTime(time), [])
  const handleSeek = useCallback((time: number) => {
    const element = audioRef.current
    if (!element) return
    element.currentTime = time
    setCurrentTime(time)
  }, [])

  const hasLyrics = lyrics.lines.length > 0

  // Status is driven by the media events below rather than by a wrapper component's callbacks:
  // only the element itself reports buffering (waiting/seeking) and recovery (playing), which is
  // what keeps the spinner honest while the user seeks.
  return (
    <>
      <PreviewContainer>
        <div className={`mi-audio${hasLyrics ? 'mi-audio--with-lyrics' : ''}`}>
          <div className="mi-audio-art">
            <div className="relative flex aspect-square w-full items-center justify-center rounded bg-gray-100 transition-all duration-75 dark:bg-gray-700">
              {/* Loading is the only state that shows the spinner; paused, playing and unplayable
                  all leave the artwork clear, so a file the browser cannot decode reads as
                  "this track, which I cannot play" rather than "still loading". */}
              <div
                className={`absolute z-20 flex h-full w-full items-center justify-center transition-all duration-300 ${
                  playerStatus === PlayerState.Loading
                    ? 'bg-white opacity-80 dark:bg-gray-800'
                    : 'bg-transparent opacity-0'
                }`}
              >
                <LoadingIcon className="z-10 inline-block h-5 w-5 animate-spin" />
              </div>

              {!brokenThumbnail ? (
                <div className="absolute m-4 aspect-square rounded-full shadow-lg">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className={`h-full w-full rounded-full object-cover object-top ${
                      playerStatus === PlayerState.Playing ? 'animate-spin-slow' : ''
                    }`}
                    src={thumbnail}
                    alt={file.name}
                    onError={() => setBrokenThumbnail(true)}
                  />
                </div>
              ) : (
                <FontAwesomeIcon
                  className={`z-10 h-5 w-5 ${playerStatus === PlayerState.Playing ? 'animate-spin' : ''}`}
                  icon={faMusic}
                  size="2x"
                />
              )}
            </div>
          </div>

          <div className="mi-audio-main">
            <div>
              <div className="mb-2 font-medium">{file.name}</div>
              <div className="mb-4 text-sm text-gray-500">
                {t('Last modified:') + ' ' + formatModifiedDateTime(file.lastModifiedDateTime)}
              </div>
            </div>

            {/* The element is hidden: the controls below are the interface, but playback,
                buffering and volume stay the element's job. It is never display:none, which
                some browsers treat as "do not load". */}
            <audio
              ref={audioRef}
              className="mi-audio-element"
              src={`/api/raw/?path=${asPath}${hashedToken ? `&odpt=${hashedToken}` : ''}`}
              preload="auto"
              onCanPlay={() => setPlayerStatus(PlayerState.Ready)}
              onEnded={() => setPlayerStatus(PlayerState.Paused)}
              onPause={() => setPlayerStatus(PlayerState.Paused)}
              onPlay={() => setPlayerStatus(PlayerState.Playing)}
              onPlaying={() => setPlayerStatus(PlayerState.Playing)}
              onSeeking={() => setPlayerStatus(PlayerState.Loading)}
              onWaiting={() => setPlayerStatus(PlayerState.Loading)}
              onError={event => {
                // MEDIA_ERR_SRC_NOT_SUPPORTED (code 4) means the browser cannot decode the
                // file at all - an ALAC .m4a, for example, which Chromium and Firefox do not
                // support even though the container is a valid MP4. Any other error is a
                // transient source problem, which the pause state already covers. The event
                // may be absent when this handler is called directly, so read defensively.
                const code = event?.currentTarget?.error?.code
                setPlayerStatus(code === 4 ? PlayerState.Unplayable : PlayerState.Paused)
              }}
            />

            {playerStatus === PlayerState.Unplayable ? (
              // Say so instead of leaving dead controls: this file's codec is outside what
              // the browser decodes (ALAC is the common case), so no amount of waiting,
              // seeking or pressing play will start it.
              <p className="mi-audio-unplayable" role="alert">
                {t('This audio cannot be played in the browser. Its format is not supported - download it to listen.')}
              </p>
            ) : (
              <AudioControls
                audioRef={audioRef}
                playing={playerStatus === PlayerState.Playing}
                onPlayingChange={playing => setPlayerStatus(playing ? PlayerState.Playing : PlayerState.Paused)}
                onTimeChange={handleTimeChange}
                disabled={playerStatus === PlayerState.Loading && !lyricsLoaded}
              />
            )}
          </div>
        </div>

        {hasLyrics && (
          <LyricPanel lines={lyrics.lines} timed={lyrics.timed} currentTime={currentTime} onSeek={handleSeek} />
        )}
      </PreviewContainer>

      <DownloadBtnContainer>
        <DownloadButtonGroup />
      </DownloadBtnContainer>
    </>
  )
}

export default AudioPreview
