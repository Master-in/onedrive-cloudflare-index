import type { OdFileObject } from '../../types'

import { type SyntheticEvent, FC, useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import Head from 'next/head'
import { useTranslation } from 'next-i18next'

import axios from 'axios'
import toast from 'react-hot-toast'
import { Video, VideoPlayer, VideoSkin } from '@videojs/react/video'
import { useAsync } from 'react-async-hook'
import { useClipboard } from 'use-clipboard-copy'

import { encodePath, getRawLink, getRoutePath, getThumbnailLink } from '../fileBrowserLinks'
import { getBaseUrl } from '../../utils/getBaseUrl'
import { getExtension } from '../../utils/getFileIcon'
import { getStoredToken } from '../../utils/protectedRouteHandler'

import { DownloadButton } from '../DownloadBtnGtoup'
import { DownloadBtnContainer, PreviewContainer } from './Containers'
import { attachFlvStream, FlvEngine } from './flvStream'
import { loadSubtitleTrack } from './subtitleTrack'
import FourOhFour from '../FourOhFour'
import Loading from '../Loading'
import CustomEmbedLinkMenu from '../CustomEmbedLinkMenu'

// The skin stylesheet is served from public/vendor instead of being imported here: it is
// written for cascade layers and this project's PostCSS pipeline runs Tailwind 3, which
// aborts the build on a bare `@layer base {}` ("no matching `@tailwind base` directive").
// scripts/vendor-assets.mjs keeps the copy byte-identical to the pinned package.
const SKIN_HREF = '/vendor/videojs/react-10.8.0/skin.css'

/** Fall back to 16:9 unless both dimensions are usable pixel counts. */
const ratioOf = (width?: number, height?: number) =>
  width && height && width > 0 && height > 0 ? `${width} / ${height}` : '16 / 9'

export const VideoSurface: FC<{
  videoName: string
  videoUrl: string
  width?: number
  height?: number
  thumbnail: string
  subtitleSrc: string
  /**
   * Whether the current file is FLV. The surface, not the caller, decides what may own the
   * media element, so a demuxer left over from a previous file can never take over a file the
   * browser could have played itself.
   */
  flv: boolean
  mpegts?: FlvEngine
  onStreamError: (reason: string) => void
}> = ({ videoName, videoUrl, width, height, thumbnail, subtitleSrc, flv, mpegts, onStreamError }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const engine = flv ? mpegts : undefined

  // The OneDrive item usually carries no video facet, so the first paint falls back to 16:9. The
  // media element's own metadata is the authority once it arrives, and the caller keys this
  // surface by URL, so a ratio measured for one file can never leak into the next one.
  const [measuredSize, setMeasuredSize] = useState<{ width: number; height: number } | null>(null)
  const handleLoadedMetadata = (event: SyntheticEvent<HTMLVideoElement>) => {
    const { videoWidth, videoHeight } = event.currentTarget
    if (videoWidth > 0 && videoHeight > 0) setMeasuredSize({ width: videoWidth, height: videoHeight })
  }

  const frameWidth = measuredSize?.width ?? width
  const frameHeight = measuredSize?.height ?? height
  const ratio = ratioOf(frameWidth, frameHeight)
  // A portrait frame would otherwise be as tall as the parent is wide, so its width is capped at
  // ratio × 70vh: that is exactly the width whose aspect-ratio height is 70vh. Landscape frames
  // keep the full parent width, so 21:9, 16:9 and 4:3 lay out exactly as before.
  const portrait =
    !!frameWidth && !!frameHeight && frameWidth > 0 && frameHeight > 0 && frameWidth < frameHeight
  const frameStyle = portrait
    ? { aspectRatio: ratio, maxWidth: `calc(${ratio} * 70vh)` }
    : { aspectRatio: ratio }

  // FLV cannot be played natively: mpegts.js feeds the very same <video> element, and the
  // Video.js player reads the media events it emits. Without a src the player leaves the
  // element alone, which is what lets the engine own it. StrictMode runs this effect twice,
  // so the previous attachment is torn down before the next one starts.
  useEffect(() => {
    const element = videoRef.current
    if (!engine || !element) return

    const attachment = attachFlvStream({ engine, element, url: videoUrl, onError: onStreamError })
    return () => attachment.detach()
  }, [engine, videoUrl, onStreamError])

  return (
    <VideoPlayer poster={thumbnail} title={videoName}>
      <VideoSkin className={portrait ? 'media-container--portrait' : undefined} style={frameStyle}>
        <Video
          ref={videoRef}
          src={engine ? undefined : videoUrl}
          playsInline
          onLoadedMetadata={handleLoadedMetadata}
        >
          {/* A key forces the browser to reload the track when the blob URL changes. */}
          {subtitleSrc ? (
            <track key={subtitleSrc} kind="captions" label={videoName} src={subtitleSrc} default />
          ) : null}
        </Video>
      </VideoSkin>
    </VideoPlayer>
  )
}

const VideoPreview: FC<{ file: OdFileObject }> = ({ file }) => {
  const { asPath } = useRouter()
  const hashedToken = getStoredToken(asPath)
  const clipboard = useClipboard()

  const [menuOpen, setMenuOpen] = useState(false)
  const [track, setTrack] = useState<{ source: string; url: string } | null>(null)
  // Kept with the URL it describes: a verdict about the previous file must never outlive
  // the switch, so a stale failure cannot hide a working stream.
  const [failure, setFailure] = useState<{ url: string; reason: string } | null>(null)
  const { t } = useTranslation()

  // asPath is the address bar: percent-encoded, and it can carry a query or a hash. Decode
  // it once to get the real name, then encode each segment exactly once for the API query -
  // a "+" has to be %2B there or the server reads a space, and "&"/"#" would cut the path.
  const routePath = getRoutePath(asPath)
  const encodedPath = encodePath(routePath)

  // OneDrive generates thumbnails for its video files, we pick the thumbnail with the highest resolution
  const thumbnail = getThumbnailLink(encodedPath, hashedToken, 'large')

  // We assume subtitle files are beside the video with the same name, only webvtt '.vtt' files are supported
  const subtitle = getRawLink(`${encodePath(routePath.substring(0, routePath.lastIndexOf('.')))}.vtt`, hashedToken)

  // We also format the raw video file for the in-browser player as well as all other players
  const videoUrl = getRawLink(encodedPath, hashedToken)

  const isFlv = getExtension(file.name) === 'flv'

  // The .vtt is fetched and handed to the player as a blob URL instead of being pointed at
  // directly: the raw endpoint does not always answer with the file itself - a small proxied
  // file streams its body, and every other request redirects to OneDrive's preauthenticated
  // host - so the track would not be reading one address this origin owns. Owning the bytes
  // here keeps the object URL's lifetime paired with this effect.
  // The handle aborts the request and revokes the URL exactly once, and it never rejects - a
  // broken caption file leaves the video playing without captions. A track from another source
  // is never rendered, so switching files cannot leave the previous captions attached.
  useEffect(() => {
    const handle = loadSubtitleTrack(subtitle, {
      get: (url, config) => axios.get(url, config),
      createObjectURL: data => URL.createObjectURL(data as Blob),
      revokeObjectURL: url => URL.revokeObjectURL(url),
    })
    let active = true

    handle.result.then(url => {
      if (!active || !url) return
      setTrack({ source: subtitle, url })
    })

    return () => {
      active = false
      handle.release()
    }
  }, [subtitle])

  const subtitleSrc = track && track.source === subtitle ? track.url : ''

  const handleStreamError = useCallback(
    (reason: string) => setFailure({ url: videoUrl, reason }),
    [videoUrl, setFailure]
  )
  const streamError = failure && failure.url === videoUrl ? failure.reason : ''

  const {
    loading: engineLoading,
    error: engineError,
    result: engine,
  } = useAsync(async () => {
    if (isFlv) {
      return (await import('mpegts.js')).default
    }
  }, [isFlv])

  // useAsync keeps the result of its previous run, so after FLV -> MP4 the resolved engine
  // outlives the file it was loaded for. VideoSurface is given the file type and decides from
  // it, so that leftover engine is ignored rather than routing an .mp4 through the FLV
  // demuxer (which fails and leaves the preview stuck on "Cannot preview"). The loading and
  // error flags are gated the same way: a pending import for the previous file must not hold
  // back the new one.
  const loading = isFlv && engineLoading
  const error = isFlv ? engineError : undefined

  return (
    <>
      <Head>
        <link rel="stylesheet" href={SKIN_HREF} />
      </Head>
      <CustomEmbedLinkMenu path={asPath} menuOpen={menuOpen} setMenuOpen={setMenuOpen} />
      <PreviewContainer>
        {error ? (
          <FourOhFour errorMsg={error.message} />
        ) : loading ? (
          <Loading loadingText={t('Loading FLV extension...')} />
        ) : streamError ? (
          <FourOhFour errorMsg={`${t('Cannot preview {{path}}', { path: file.name })} (${streamError})`} />
        ) : (
          // Keyed by the source so a new file gets its own element instead of reusing the
          // previous one. mpegts.js blanks the media element it is torn down from
          // (`element.src = ''` plus removeAttribute('src')) while it unloads, and that cleanup
          // runs during the commit that follows the props change - on the same element the new
          // file would then be playing through. A fresh element keeps the old teardown and the
          // new stream from touching each other; it is also what makes the FLV engine and the
          // native src mutually exclusive per element rather than per component.
          <VideoSurface
            key={videoUrl}
            videoName={file.name}
            videoUrl={videoUrl}
            width={file.video?.width}
            height={file.video?.height}
            thumbnail={thumbnail}
            subtitleSrc={subtitleSrc}
            flv={isFlv}
            mpegts={engine as FlvEngine | undefined}
            onStreamError={handleStreamError}
          />
        )}
      </PreviewContainer>

      <DownloadBtnContainer>
        <div className="flex flex-wrap justify-center gap-2">
          <DownloadButton
            onClickCallback={() => window.open(videoUrl)}
            btnColor="blue"
            btnText={t('Download')}
            btnIcon="file-download"
          />
          <DownloadButton
            onClickCallback={() => {
              clipboard.copy(getRawLink(encodedPath, hashedToken, getBaseUrl()))
              toast.success(t('Copied direct link to clipboard.'))
            }}
            btnColor="pink"
            btnText={t('Copy direct link')}
            btnIcon="copy"
          />
          <DownloadButton
            onClickCallback={() => setMenuOpen(true)}
            btnColor="teal"
            btnText={t('Customise link')}
            btnIcon="pen"
          />

          <DownloadButton
            onClickCallback={() =>
              window.open(`iina://weblink?url=${encodeURIComponent(getBaseUrl() + videoUrl)}`)
            }
            btnText="IINA"
            btnImage="/players/iina.png"
          />
          <DownloadButton
            onClickCallback={() => window.open(`vlc://${getBaseUrl()}${videoUrl}`)}
            btnText="VLC"
            btnImage="/players/vlc.png"
          />
          <DownloadButton
            onClickCallback={() => window.open(`potplayer://${getBaseUrl()}${videoUrl}`)}
            btnText="PotPlayer"
            btnImage="/players/potplayer.png"
          />
          <DownloadButton
            onClickCallback={() => window.open(`nplayer-http://${window?.location.hostname ?? ''}${videoUrl}`)}
            btnText="nPlayer"
            btnImage="/players/nplayer.png"
          />
        </div>
      </DownloadBtnContainer>
    </>
  )
}

export default VideoPreview
