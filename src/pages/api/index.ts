import { posix as pathPosix } from 'path'

import type { NextApiRequest, NextApiResponse } from 'next'
import axios from 'axios'

import apiConfig from '../../../config/api.config'
import siteConfig from '../../../config/site.config'
import { DataPlaneError, guardRoute, sendFailure } from '../../utils/apiErrors'
import { requestTokens } from '../../utils/graphOAuth'
import { compareHashedToken } from '../../utils/protectedRouteHandler'
import { getOdAuthTokens, storeOdAuthTokens } from '../../utils/odAuthTokenStore'

const basePath = pathPosix.resolve('/', siteConfig.baseDirectory)

/**
 * Personal Vault is a protected area Graph does not expose to third-party apps: its children
 * cannot be read at all, so a listing must not offer it.
 *
 * Two shapes have to be recognised, because only one of them is documented:
 *
 *  1. specialFolder.name === 'vault'. Microsoft documents this marker, and $select requests the
 *     field. It is the check to keep for any tenant that does return it.
 *  2. Neither a 'folder' nor a 'file' facet. A consumer tenant was observed answering the vault
 *     with specialFolder: null while its ordinary children carry one facet each - 'documents'
 *     and 'attachments' do return specialFolder - so the marker alone leaves the vault visible.
 *     Every real child of a children collection is a folder or a file, so lacking both is not a
 *     shape Graph produces for ordinary items.
 *
 * Fixtures that describe a child without a facet are describing something Graph does not send;
 * they are corrected rather than accommodated here.
 *
 * @param item A child object returned by the OneDrive children collection
 * @returns Whether the item is the Personal Vault folder
 */
export function isPersonalVault(item: any): boolean {
  if (!item || typeof item !== 'object') return false
  if (item.specialFolder?.name === 'vault') return true
  return !item.folder && !item.file && typeof item.name === 'string'
}

/**
 * Encode the path of the file relative to the base directory
 *
 * @param path Relative path of the file to the base directory
 * @returns Absolute path of the file inside OneDrive
 */
export function encodePath(path: string): string {
  let encodedPath = pathPosix.join(basePath, path)
  if (encodedPath === '/' || encodedPath === '') {
    return ''
  }
  encodedPath = encodedPath.replace(/\/$/, '')
  return `:${encodedPath.split('/').map(encodeURIComponent).join('/')}`
}

/**
 * Fetch the access token from Redis storage and check if the token requires a renew
 *
 * @returns Access token for OneDrive API
 */
export async function getAccessToken(): Promise<string> {
  const { accessToken, refreshToken } = await getOdAuthTokens()

  if (typeof accessToken === 'string' && accessToken) return accessToken
  // Nothing stored yet is a setup state, not a fault: the UI sends the owner to the wizard.
  if (typeof refreshToken !== 'string' || !refreshToken) return ''
  const tokens = await requestTokens({ grant_type: 'refresh_token', refresh_token: refreshToken })
  // A rejected grant needs a new authorisation, not a retry.
  if (!tokens) throw new DataPlaneError('token-refresh-rejected')
  await storeOdAuthTokens(tokens)
  return tokens.accessToken
}

/**
 * Match protected routes in site config to get path to required auth token
 * @param path Path cleaned in advance
 * @returns Path to required auth token. If not required, return empty string.
 */
export function getAuthTokenPath(path: string) {
  // Ensure trailing slashes to compare paths component by component. Same for protectedRoutes.
  // Since OneDrive ignores case, lower case before comparing. Same for protectedRoutes.
  path = path.toLowerCase() + '/'
  const protectedRoutes = siteConfig.protectedRoutes as string[]
  let authTokenPath = ''
  for (let r of protectedRoutes) {
    if (typeof r !== 'string') continue
    r = r.toLowerCase().replace(/\/$/, '') + '/'
    if (path.startsWith(r)) {
      authTokenPath = `${r}.password`
      break
    }
  }
  return authTokenPath
}

/**
 * Handles protected route authentication:
 * - Match the cleanPath against an array of user defined protected routes
 * - If a match is found:
 * - 1. Download the .password file stored inside the protected route and parse its contents
 * - 2. Check if the od-protected-token header is present in the request
 * - The request is continued only if these two contents are exactly the same
 *
 * @param cleanPath Sanitised directory path, used for matching whether route is protected
 * @param accessToken OneDrive API access token
 * @param req Next.js request object
 * @param res Next.js response object
 */
export async function checkAuthRoute(
  cleanPath: string,
  accessToken: string,
  odTokenHeader: string
): Promise<{ code: 200 | 401 | 404 | 500; message: string }> {
  // Handle authentication through .password
  const authTokenPath = getAuthTokenPath(cleanPath)

  // Fetch password from remote file content
  if (authTokenPath === '') {
    return { code: 200, message: '' }
  }

  if (!odTokenHeader || typeof odTokenHeader !== 'string') {
    return { code: 401, message: 'Password required.' }
  }

  try {
    const token = await axios.get(`${apiConfig.driveApi}/root${encodePath(authTokenPath)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: {
        $select: '@microsoft.graph.downloadUrl,file',
      },
    })

    // Handle request and check for header 'od-protected-token'
    const odProtectedToken = await axios.get(token.data['@microsoft.graph.downloadUrl'])

    if (
      !compareHashedToken({
        odTokenHeader: odTokenHeader,
        dotPassword: odProtectedToken.data.toString(),
      })
    ) {
      return { code: 401, message: 'Password required.' }
    }
  } catch (error: any) {
    // Password file not found, fallback to 404
    if (error?.response?.status === 404) {
      return { code: 404, message: "You didn't set a password." }
    } else {
      return { code: 500, message: 'Internal server error.' }
    }
  }

  return { code: 200, message: 'Authenticated.' }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  return guardRoute(res, '/api', () => handleRequest(req, res))
}

/** Graph status codes the client can act on; anything else is an upstream fault. */
export function upstreamFailure(error: any): 'not-found' | 'authorization-required' | 'upstream-unavailable' {
  const status = error?.response?.status
  if (status === 404) return 'not-found'
  if (status === 401 || status === 403) return 'authorization-required'
  return 'upstream-unavailable'
}

async function handleRequest(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).json({ error: 'Method not allowed.' })
  }
  const { path = '/', next = '', sort = '' } = req.query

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
  // Besides normalizing and making absolute, trailing slashes are trimmed
  const cleanPath = pathPosix.resolve('/', pathPosix.normalize(path)).replace(/\/$/, '')

  // Validate sort param
  if (typeof sort !== 'string' || typeof next !== 'string') {
    res.status(400).json({ error: 'Sort query invalid.' })
    return
  }

  const accessToken = await getAccessToken()

  // Return error 403 if access_token is empty
  // Nothing stored yet: the client redirects to the setup wizard on 403.
  if (!accessToken) return sendFailure(res, 'authorization-required')

  // Handle protected routes authentication
  const { code, message } = await checkAuthRoute(cleanPath, accessToken, req.headers['od-protected-token'] as string)
  // Status code other than 200 means user has not authenticated yet
  if (code !== 200) {
    res.status(code).json({ error: message })
    return
  }
  // Directory listings are the hottest route and change rarely, so they get the longer
  // freshness window. A protected route is never cached either way.
  const cachePolicy = message === '' ? apiConfig.listingCacheControlHeader : 'private, no-store'

  const requestPath = encodePath(cleanPath)
  // Handle response from OneDrive API
  const requestUrl = `${apiConfig.driveApi}/root${requestPath}`
  // Whether path is root, which requires some special treatment
  const isRoot = requestPath === ''

  // specialFolder is what identifies Personal Vault. That folder is a protected area Microsoft
  // does not let any third-party app read: it arrives in a listing with neither 'folder' nor
  // 'file' set, and asking for its children fails upstream. Selecting the marker lets the
  // listing drop it instead of rendering a row that leads nowhere.
  const fields = 'name,size,id,lastModifiedDateTime,folder,file,video,image,specialFolder'
  const headers = { Authorization: `Bearer ${accessToken}` }
  try {
    // A continuation already identifies a children collection. Always authorize the path above first.
    if (!next && cleanPath !== '') {
      const { data } = await axios.get(requestUrl, { headers, params: { $select: fields } })
      if (!('folder' in data)) {
        // A deep link can still reach Personal Vault. It is not a file that failed to load, and
        // saying so is better than rendering it as one.
        if (isPersonalVault(data)) return sendFailure(res, 'vault-forbidden')
        res.setHeader('Cache-Control', cachePolicy)
        return res.status(200).json({ file: data })
      }
    }
    const { data: folder } = await axios.get(`${requestUrl}${isRoot ? '' : ':'}/children`, {
      headers,
      params: {
        $select: fields,
        $top: siteConfig.maxItems,
        ...(next ? { $skipToken: next } : {}),
        ...(sort ? { $orderby: sort } : {}),
      },
    })
    const link = folder['@odata.nextLink']
    let nextPage: string | undefined
    if (link) {
      // Keep the client contract (a query-safe token), never forward a client-supplied URL with a bearer token.
      const params = new URL(link).searchParams
      params.forEach((value, key) => {
        if (key.toLowerCase() === '$skiptoken') nextPage = encodeURIComponent(value)
      })
      if (!nextPage) return res.status(502).json({ error: 'Unsupported Graph continuation.' })
    }
    folder.value = Array.isArray(folder.value) ? folder.value.filter(item => !isPersonalVault(item)) : []
    res.setHeader('Cache-Control', cachePolicy)
    return res.status(200).json(nextPage ? { folder, next: nextPage } : { folder })
  } catch (error: any) {
    // Never echo the upstream body: it can name accounts, drives and endpoints.
    return sendFailure(res, upstreamFailure(error))
  }
}
