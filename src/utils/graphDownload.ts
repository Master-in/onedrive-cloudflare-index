import { driveApi } from '../../config/api.config'
import { DataPlaneError } from './apiErrors'

// The browser is eventually pointed at this URL, so it must be a plain HTTPS URL with
// no embedded credentials. Anything else is treated as "no download URL at all".
export const DOWNLOAD_TIMEOUT_MS = 10_000

export function trustedHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const candidate = value.trim()
  if (candidate === '') return null
  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username !== '' || parsed.password !== '') return null
  if (parsed.hostname === '') return null
  return candidate
}

// This code only addresses items by path, so only the path forms are supported here:
// ${driveApi}/root:/{path} -> /root:/{path}:/content, and the bare ${driveApi}/root -> /root/content.
// The trailing colon is part of the address; dropping it names a different item. An item-id
// URL (/items/{id}) never reaches this helper and is refused rather than guessed at.
export function contentEndpoint(requestUrl: string): string {
  if (requestUrl === `${driveApi}/root`) return `${requestUrl}/content`
  if (requestUrl.startsWith(`${driveApi}/root:`)) return `${requestUrl}:/content`
  throw new DataPlaneError('upstream-unavailable')
}

// Only the configured drive endpoint may receive the bearer token. The preauthenticated
// download host is never called from here, so the token never leaves Graph.
function trustedGraphEndpoint(value: string): boolean {
  try {
    const endpoint = new URL(value)
    const base = new URL(driveApi)
    return endpoint.protocol === 'https:' && endpoint.origin === base.origin
  } catch {
    return false
  }
}

// The body of a /content answer is never used: a redirect carries the URL and an error
// carries nothing. Cancel it so a multi-gigabyte item never streams into this runtime.
async function discardBody(response: Response): Promise<void> {
  if (!response.body) return
  try {
    await response.body.cancel()
  } catch {
    // A body that is already closed or locked needs no cleanup.
  }
}

/**
 * Resolve the download URL of one driveItem.
 *
 * A non-empty HTTPS @microsoft.graph.downloadUrl is used as-is. When Graph omits it,
 * the documented equivalent GET <item>/content answers 302 with the same
 * preauthenticated URL in Location; that response is inspected without being followed,
 * so the caller can redirect the browser instead of downloading the file here.
 *
 * Returns null when the item genuinely has no downloadable content (Graph 404, e.g. a
 * folder). Every other failure is a typed DataPlaneError so it is not reported as a
 * missing file.
 */
export async function resolveDownloadUrl(
  requestUrl: string,
  accessToken: string,
  provided: unknown
): Promise<string | null> {
  const direct = trustedHttpsUrl(provided)
  if (direct !== null) return direct

  const contentUrl = contentEndpoint(requestUrl)
  if (!trustedGraphEndpoint(contentUrl)) throw new DataPlaneError('upstream-unavailable')
  if (typeof fetch !== 'function') throw new DataPlaneError('upstream-unavailable')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS)
  try {
    const response = await fetch(contentUrl, {
      method: 'GET',
      // Graph answers 302 for /content. Manual mode keeps that response, which is the same
      // behaviour a Worker gives an incoming request, rather than downloading the file.
      redirect: 'manual',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    try {
      if (response.status >= 300 && response.status < 400) {
        const targeted = trustedHttpsUrl(response.headers.get('location'))
        if (targeted === null) throw new DataPlaneError('upstream-unavailable')
        return targeted
      }
      if (response.status === 404) return null
      if (response.status === 401 || response.status === 403) {
        throw new DataPlaneError('authorization-required')
      }
      throw new DataPlaneError('upstream-unavailable')
    } finally {
      await discardBody(response)
    }
  } catch (error) {
    if (error instanceof DataPlaneError) throw error
    throw new DataPlaneError('upstream-unavailable')
  } finally {
    clearTimeout(timer)
  }
}
