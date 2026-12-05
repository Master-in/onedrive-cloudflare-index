import Redis from 'ioredis'
import siteConfig from '../../config/site.config'

// Persistent key-value store is provided by Redis, hosted on Upstash
// https://vercel.com/integrations/upstash
let client: Redis | undefined
function redis() {
  if (!process.env.REDIS_URL) throw new Error('REDIS_URL is required.')
  return (client ??= new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 }))
}

export async function getOdAuthTokens(): Promise<{ accessToken: unknown; refreshToken: unknown }> {
  const [accessToken, refreshToken] = await redis().mget(`${siteConfig.kvPrefix}access_token`, `${siteConfig.kvPrefix}refresh_token`)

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
  const replies = await redis().multi()
    .set(`${siteConfig.kvPrefix}access_token`, accessToken, 'EX', accessTokenExpiry)
    .set(`${siteConfig.kvPrefix}refresh_token`, refreshToken)
    .exec()
  if (!replies || replies.some(([error]) => error)) throw new Error('Token storage failed.')
}
