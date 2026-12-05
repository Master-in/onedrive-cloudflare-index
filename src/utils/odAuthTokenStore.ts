import Redis from 'ioredis'
import siteConfig from '../../config/site.config'
import { DataPlaneError } from './apiErrors'

// Persistent key-value store is provided by Redis, hosted on Upstash
// https://vercel.com/integrations/upstash
let client: Redis | undefined
function redis() {
  if (!process.env.REDIS_URL) throw new DataPlaneError('setup-incomplete')
  if (!client) {
    client = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 })
    // ioredis re-emits connection problems as 'error' events; without a listener Node
    // treats them as unhandled and can take the whole function down with them.
    if (typeof (client as any).on === 'function') {
      client.on('error', () => console.error('[storage] redis connection error'))
    }
  }
  return client
}

export async function getOdAuthTokens(): Promise<{ accessToken: unknown; refreshToken: unknown }> {
  let accessToken: unknown, refreshToken: unknown
  try {
    ;[accessToken, refreshToken] = await redis().mget(
      `${siteConfig.kvPrefix}access_token`,
      `${siteConfig.kvPrefix}refresh_token`
    )
  } catch (error) {
    // Keep the configuration diagnosis; everything else is the store being unreachable.
    if (error instanceof DataPlaneError) throw error
    throw new DataPlaneError('storage-unavailable')
  }

  return {
    accessToken,
    refreshToken,
  }
}

export async function storeOdAuthTokens({
  accessToken,
  accessTokenExpiry,
  refreshToken,
}: {
  accessToken: string
  accessTokenExpiry: number
  refreshToken: string
}): Promise<void> {
  try {
    const replies = await redis()
      .multi()
      .set(`${siteConfig.kvPrefix}access_token`, accessToken, 'EX', accessTokenExpiry)
      .set(`${siteConfig.kvPrefix}refresh_token`, refreshToken)
      .exec()
    if (!replies || replies.some(([error]) => error)) throw new Error('rejected')
  } catch {
    throw new DataPlaneError('storage-unavailable')
  }
}
