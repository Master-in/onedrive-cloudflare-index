import { posix as pathPosix } from 'path'

import type { NextApiRequest, NextApiResponse } from 'next'
import axios from 'axios'
import Cors from 'cors'

import { driveApi, cacheControlHeader } from '../../../config/api.config'
import { DataPlaneError, guardRoute, sendFailure } from '../../utils/apiErrors'
import { encodePath, getAccessToken, checkAuthRoute, upstreamFailure } from '.'
import { resolveDownloadUrl } from '../../utils/graphDownload'

// CORS middleware for raw links: https://nextjs.org/docs/api-routes/api-middlewares
export function runCorsMiddleware(req: NextApiRequest, res: NextApiResponse) {
  const cors = Cors({ methods: ['GET', 'HEAD'] })
  return new Promise((resolve, reject) => {
    cors(req, res, result => {
      if (result instanceof Error) {
        return reject(result)
      }

      return resolve(result)
    })
  })
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  return guardRoute(res, '/api/raw', () => handleRequest(req, res))
}

async function handleRequest(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  const accessToken = await getAccessToken()
  if (!accessToken) return sendFailure(res, 'authorization-required')

  const { path = '/', odpt = '', proxy = false } = req.query

  // Sometimes the path parameter is defaulted to '[...path]' which we need to handle
  if (path === '[...path]') {
    res.status(400).json({ error: 'No path specified.' })
    return
  }
  // If the path is not a valid path, return 400
  if (typeof path !== 'string') {
    res.status(400).json({ error: 'Path query invalid.' })
    return
  }
  const cleanPath = pathPosix.resolve('/', pathPosix.normalize(path))

  // Handle protected routes authentication
  const odTokenHeader = (req.headers['od-protected-token'] as string) ?? odpt

  const { code, message } = await checkAuthRoute(cleanPath, accessToken, odTokenHeader)
  // Status code other than 200 means user has not authenticated yet
  if (code !== 200) {
    res.status(code).json({ error: message })
    return
  }

  await runCorsMiddleware(req, res)
  try {
    // Handle response from OneDrive API
    const requestUrl = `${driveApi}/root${encodePath(cleanPath)}`
    const { data } = await axios.get(requestUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: {
        // OneDrive international version fails when only selecting the downloadUrl (what a stupid bug)
        $select: 'id,size,@microsoft.graph.downloadUrl',
      },
    })

    // Observed: this item's metadata response carries no @microsoft.graph.downloadUrl, so the
    // documented /content endpoint is used instead of reporting a missing file.
    const downloadUrl = await resolveDownloadUrl(
      requestUrl,
      accessToken,
      data['@microsoft.graph.downloadUrl']
    )

    if (downloadUrl === null) {
      // Only a 404 (folder or stream-less item) reaches this branch; other failures are typed.
      res.status(404).json({ error: 'No download url found.' })
      return
    }

    // Only proxy raw file content response for files up to 4MB
    if (proxy && 'size' in data && data['size'] < 4194304) {
      const { headers, data: stream } = await axios.get(downloadUrl, {
        responseType: 'stream',
      })
      // Only forward representation headers. Upstream/CDN cache directives must not override our policy.
      for (const name of ['content-type', 'content-length', 'content-disposition']) {
        if (headers[name] != null) res.setHeader(name, headers[name])
      }
      res.setHeader('Cache-Control', message === '' ? cacheControlHeader : 'private, no-store')
      stream.pipe(res)
    } else {
      res.redirect(downloadUrl)
    }
    return
  } catch (error: any) {
    // A typed failure (e.g. authorization-required from /content) keeps its category; an axios
    // error still maps by its Graph status, so a 404 stays a 404.
    sendFailure(res, error instanceof DataPlaneError ? error.code : upstreamFailure(error))
    return
  }
}
