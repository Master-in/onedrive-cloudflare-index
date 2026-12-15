import { posix as pathPosix } from 'path'

import type { NextApiRequest, NextApiResponse } from 'next'
import axios from 'axios'

import apiConfig, { driveApi } from '../../../config/api.config'
import { guardRoute, sendFailure } from '../../utils/apiErrors'
import { encodePath, getAccessToken, checkAuthRoute } from '.'
import { resolveDownloadUrl } from '../../utils/graphDownload'
import { readEmbeddedLyrics } from '../../utils/embeddedLyrics'
import { HEADER_BYTES, toBytes } from '../../utils/lyricBytes'

/**
 * Read the lyrics a song carries in its own metadata and hand them to the player.
 *
 * The browser cannot do this itself. Lyrics live in an ID3v2 tag at the front of an MP3,
 * or in the ©lyr atom under moov.udta.meta.ilst in an M4A - and /api/raw either streams a
 * small file or redirects to OneDrive's host, which the page cannot range-request because
 * the redirect is cross-origin. Fetching even one song in full to read its tag would mean
 * tens of megabytes for a few kilobytes of text.
 *
 * So the read happens here, server-side, where the Graph token lives and a Range request
 * is possible. Only HEADER_BYTES are pulled, which covers the tag and the first packets;
 * an M4A whose moov sits at the end (a non-faststart file) will not be found, and that is
 * reported as "no lyrics" rather than as an error.
 */

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  return guardRoute(res, '/api/lyrics', () => handleRequest(req, res))
}

async function handleRequest(req: NextApiRequest, res: NextApiResponse) {
  // Set after the protected-route check below, where it is known whether the request may
  // be cached at all; until then the response must not be stored anywhere.
  res.setHeader('Cache-Control', 'private, no-store')
  const accessToken = await getAccessToken()
  if (!accessToken) return sendFailure(res, 'authorization-required')

  const { path = '/', odpt = '' } = req.query
  if (path === '[...path]') return sendFailure(res, 'bad-request')
  if (typeof path !== 'string') return sendFailure(res, 'bad-request')

  const cleanPath = pathPosix.resolve('/', pathPosix.normalize(path))
  const odTokenHeader = (req.headers['od-protected-token'] as string) ?? odpt

  const { code, message } = await checkAuthRoute(cleanPath, accessToken, odTokenHeader)
  if (code !== 200) return sendFailure(res, code === 401 ? 'password-required' : 'authorization-required', code)

  // Lyrics belong to the file and change only when the file is replaced, so a public song can
  // be cached for a day on the edge. A protected route keeps the no-store set above.
  if (message === '') res.setHeader('Cache-Control', apiConfig.lyricsCacheControlHeader)

  const requestUrl = `${driveApi}/root${encodePath(cleanPath)}`
  const { data } = await axios.get(requestUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
    params: { $select: 'id,size,@microsoft.graph.downloadUrl' },
  })

  const downloadUrl = await resolveDownloadUrl(requestUrl, accessToken, data['@microsoft.graph.downloadUrl'])
  if (downloadUrl === null) return sendFailure(res, 'not-found')

  const header = await readHeader(downloadUrl)
  // A song with no tag is not a failure: the player simply shows no lyrics panel.
  if (header === null) return res.status(200).json({ lyrics: { timed: false, lines: [] } })

  const parsed = readEmbeddedLyrics(header)
  // The lyric text is whatever the tag contains. Keep the shape small and stable.
  res.status(200).json({
    lyrics: {
      timed: parsed.timed,
      lines: parsed.lines.map(line => ({ time: line.time, text: line.text })),
    },
  })
}

async function readHeader(url: string): Promise<Uint8Array | null> {
  try {
    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      headers: { Range: `bytes=0-${HEADER_BYTES - 1}` },
      // A server that ignores Range answers 200 with the whole body; refusing anything
      // that is not a partial answer would lose the lyrics on such a host, so it is
      // accepted and sliced instead.
      maxContentLength: HEADER_BYTES,
      timeout: 15000,
    })
    return toBytes(response.data)
  } catch (error) {
    // An unreachable or malformed response is an absent lyric, not a player failure - but
    // swallowing it silently made a broken reader look like a song without a tag, which is
    // exactly how the Buffer/ArrayBuffer mistake survived a deploy. Name the cause, never
    // the URL (it carries a preauthenticated signature).
    const reason = error instanceof Error ? error.name : 'unknown'
    console.warn('[api] /api/lyrics header read failed: ' + reason)
    return null
  }
}
