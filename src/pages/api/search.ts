import axios from 'axios'
import type { NextApiRequest, NextApiResponse } from 'next'

import { encodePath, getAccessToken, getAuthTokenPath, upstreamFailure } from '.'
import apiConfig from '../../../config/api.config'
import siteConfig from '../../../config/site.config'
import { publishedItemPath, validItemId } from '../../utils/graphItemPath'
import type { OdSearchResult } from '../../types'
import { guardRoute, sendFailure } from '../../utils/apiErrors'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  return guardRoute(res, '/api/search', () => handleRequest(req, res))
}

async function handleRequest(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  const { q } = req.query
  if (typeof q !== 'string' || !q.trim()) return res.status(200).json([])

  const accessToken = await getAccessToken()
  if (!accessToken) return sendFailure(res, 'authorization-required')
  const headers = { Authorization: `Bearer ${accessToken}` }
  const root = encodePath('/')
  const query = encodeURIComponent(q.replace(/'/g, "''").replace(/[?/]/g, ' '))
  const searchUrl = `${apiConfig.driveApi}/root${root ? root + ':' : ''}/search(q='${query}')`
  try {
    const { data } = await axios.get(searchUrl, {
      headers,
      params: {
        $select: 'id,name,file,folder,parentReference,specialFolder',
        $top: siteConfig.maxItems,
      },
    })
    const items: OdSearchResult = data.value
    // Some business drives omit parentReference.path on search. Resolve it before disclosing the name;
    // the UI previously performed one /api/item request for each such row after receiving results.
    const unresolved = items.filter(i => !i.parentReference?.path && validItemId(i.id))
    for (let start = 0; start < unresolved.length; start += 20) {
      const group = unresolved.slice(start, start + 20)
      const requests = group.map((item, i) => ({
        id: String(i),
        method: 'GET',
        url: `/me/drive/items/${encodeURIComponent(item.id)}?$select=id,parentReference`,
      }))
      const { data: batch } = await axios.post(
        apiConfig.driveApi.replace(/\/me\/drive$/, '/$batch'),
        { requests },
        { headers }
      )
      for (const reply of batch.responses) {
        const item = group[Number(reply.id)]
        if (item && reply.status === 200 && reply.body?.id === item.id)
          item.parentReference = reply.body.parentReference
      }
    }
    const visible = items.filter(item => {
      // Personal Vault must never surface: it is not reachable, and its name alone is information
      // the site is not allowed to publish.
      if (item.specialFolder?.name === 'vault') return false
      const path = publishedItemPath(item)
      return path !== null && !getAuthTokenPath(path)
    })
    res.setHeader('Cache-Control', apiConfig.cacheControlHeader)
    return res.status(200).json(visible)
  } catch (error: any) {
    return sendFailure(res, upstreamFailure(error))
  }
}
