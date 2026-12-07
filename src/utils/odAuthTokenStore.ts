import Redis from 'ioredis'
import siteConfig from '../../config/site.config'
import { DataPlaneError } from './apiErrors'

// Persistent key-value store is provided by Redis, hosted on Upstash
// https://vercel.com/integrations/upstash
//
// One connection per storage operation, released as soon as that operation settles. A Worker
// isolate evaluates this module once and then serves many requests, and an I/O object created by
// one invocation cannot be used by another ('Cannot perform I/O on behalf of a different
// request'). A cached client would either hand a dead socket to the next request or lend one
// request's connection to another's. Batching stays inside the operation: one MGET, or one MULTI.

function connection(url: string): Redis {
  const client = new Redis(url, {
    maxRetriesPerRequest: 1,
    // Bounded: no background reconnect that would outlive the operation that opened it.
    retryStrategy: () => null,
    connectTimeout: 5000,
  })
  // ioredis re-emits connection problems as 'error' events; without a listener Node treats them
  // as unhandled and can take the whole function down with them.
  if (typeof (client as any).on === 'function') {
    client.on('error', () => console.error('[storage] redis connection error'))
  }
  return client
}

/** Close the socket this operation opened. It is never reused: the next operation opens its own. */
function release(client: Redis) {
  try {
    if (typeof (client as any).disconnect === 'function') client.disconnect()
  } catch {
    // Already gone: the failure that got us here closed it.
  }
}

async function withRedis<T>(run: (client: Redis) => Promise<T>): Promise<T> {
  const url = process.env.REDIS_URL
  if (!url) throw new DataPlaneError('setup-incomplete')
  const client = connection(url)
  try {
    return await run(client)
  } finally {
    release(client)
  }
}

export async function getOdAuthTokens(): Promise<{ accessToken: unknown; refreshToken: unknown }> {
  let accessToken: unknown, refreshToken: unknown
  try {
    ;[accessToken, refreshToken] = await withRedis(client =>
      client.mget(siteConfig.kvPrefix + 'access_token', siteConfig.kvPrefix + 'refresh_token')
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
    const replies = await withRedis(client =>
      client
        .multi()
        .set(siteConfig.kvPrefix + 'access_token', accessToken, 'EX', accessTokenExpiry)
        .set(siteConfig.kvPrefix + 'refresh_token', refreshToken)
        .exec()
    )
    if (!replies || replies.some(([error]) => error)) throw new Error('rejected')
  } catch (error) {
    // A missing REDIS_URL is a configuration state, not a store outage.
    if (error instanceof DataPlaneError) throw error
    throw new DataPlaneError('storage-unavailable')
  }
}
