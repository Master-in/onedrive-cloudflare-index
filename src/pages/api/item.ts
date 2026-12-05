import axios from 'axios'
import type { NextApiRequest, NextApiResponse } from 'next'

import { checkAuthRoute, getAccessToken, upstreamFailure } from '.'
import apiConfig from '../../../config/api.config'
import { publishedItemPath, validItemId } from '../../utils/graphItemPath'
import { guardRoute, sendFailure } from '../../utils/apiErrors'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  return guardRoute(res, '/api/item', () => handleRequest(req, res))
}

async function handleRequest(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  const { id } = req.query
  if (!validItemId(id)) return res.status(400).json({ error: 'Invalid driveItem ID.' })
  const accessToken = await getAccessToken()
  if (!accessToken) return sendFailure(res, 'authorization-required')

  try {
    const { data } = await axios.get(`${apiConfig.driveApi}/items/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: { $select: 'id,name,parentReference' },
    })
    const path = publishedItemPath(data)
    if (path === null) return res.status(404).json({ error: 'Item not found.' })
    const { code, message } = await checkAuthRoute(path, accessToken, req.headers['od-protected-token'] as string)
    if (code !== 200) return res.status(code).json({ error: message })
    if (!message) res.setHeader('Cache-Control', apiConfig.cacheControlHeader)
    return res.status(200).json(data)
  } catch (error: any) {
    return sendFailure(res, upstreamFailure(error))
  }
}
