/**
 * Deployment configuration health, as a plain value.
 *
 * Why this exists: the API layer already distinguishes a deployment that is not configured
 * (`setup-incomplete`, 503) from one that is merely unauthorised (`authorization-required`, 403),
 * and src/utils/apiErrors.ts says clients may branch on the `code`. Those signals existed, but
 * nothing turned them into something a person setting the site up could act on - the setup wizard
 * checked only the client id and the home page only reacted to 403, so a missing secret or
 * REDIS_URL surfaced as "The server couldn't load this folder."
 *
 * This module answers, in one place, "is this deployment complete, and if not, which variable is
 * missing and where does it go?". It is pure and synchronous: every value is already read by
 * config/api.config.js and config/site.config.js at import time, so no request or network is
 * involved and it can be unit tested directly.
 *
 * Build vs runtime matters and is not obvious:
 *   - `NEXT_PUBLIC_*` is inlined by the bundler, so it must be present in the *build* environment.
 *     Setting it only at runtime produces a bundle whose value is empty - and rebuilding is the
 *     only fix, a restart is not enough.
 *   - `MS_CLIENT_SECRET` and `REDIS_URL` are read on every request by the Worker, so they live as
 *     runtime secrets.
 */

import apiConfig from '../../config/api.config'
import siteConfig from '../../config/site.config'

/**
 * `auto` is not a failure and not a plain ok: it means the value may be omitted because the app
 * derives it per request (currently only the redirect URI, from the Host header). It must not count
 * against readiness, and the checklist should say so rather than showing a red cross for a variable
 * the operator does not need to set.
 */
export type HealthState = 'ok' | 'missing' | 'invalid' | 'auto'

export type HealthScope = 'build' | 'runtime'

export type HealthItem = {
  /** The environment variable name, exactly as it must be typed. */
  variable: string
  /** Human-facing purpose, one short sentence. */
  label: string
  state: HealthState
  /** Where it has to be set. Drives the hint shown next to a missing item. */
  scope: HealthScope
}

export type ConfigHealth = {
  ready: boolean
  items: HealthItem[]
}

/** The five values the checklist is derived from, captured once so evaluation is a pure function. */
export type ConfigSnapshot = {
  clientId: string
  redirectUri: string
  userPrincipalName: string
  clientSecret: string | undefined
  redisUrl: string | undefined
}

/**
 * An absolute URL with a real host. Rejects the two values that historically slipped through:
 * an empty string, and a relative or host-less string that `new URL` would still accept in some
 * shapes. `http://localhost` is deliberately allowed - it is the documented local-preview value,
 * and a deployment that leaves it set will fail the origin check in api/oauth.ts with a clear 400
 * rather than looking healthy here.
 */
function isAbsoluteUrl(value: string): boolean {
  if (!value) return false
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0
  } catch {
    return false
  }
}

/**
 * Evaluate a snapshot. Pure, so it can be unit tested without arranging process.env or import
 * order - the ESM module cache makes env-then-import tests lie about which values were read.
 */
export function evaluateConfig(snapshot: ConfigSnapshot): ConfigHealth {
  const items: HealthItem[] = [
    {
      variable: 'NEXT_PUBLIC_MS_CLIENT_ID',
      label: 'Application (client) ID of your Entra app registration',
      state: snapshot.clientId ? 'ok' : 'missing',
      scope: 'build',
    },
    {
      variable: 'NEXT_PUBLIC_MS_REDIRECT_URI',
      label: 'Optional: overrides the redirect URI, which is otherwise derived from the request host',
      // Unset is fine: api/oauth.ts derives <scheme>://<host>/api/oauth. A set value only has to be
      // well formed - it is an explicit override for proxies or multi-host setups.
      state: !snapshot.redirectUri ? 'auto' : isAbsoluteUrl(snapshot.redirectUri) ? 'ok' : 'invalid',
      scope: 'build',
    },
    {
      variable: 'NEXT_PUBLIC_USER_PRINCIPLE_NAME',
      label: 'Microsoft account that owns the OneDrive being shared',
      state: snapshot.userPrincipalName ? 'ok' : 'missing',
      scope: 'build',
    },
    {
      variable: 'MS_CLIENT_SECRET',
      label: 'Client secret of the same app registration (server only)',
      state: snapshot.clientSecret ? 'ok' : 'missing',
      scope: 'runtime',
    },
    {
      variable: 'REDIS_URL',
      label: 'TCP/TLS Redis connection string for token storage',
      state: snapshot.redisUrl ? 'ok' : 'missing',
      scope: 'runtime',
    },
  ]

  return { ready: items.every(item => item.state === 'ok' || item.state === 'auto'), items }
}

/**
 * Inspect the current process's configuration.
 *
 * Called from getServerSideProps, so it observes the *server's* environment - which for the
 * public values is what the bundle was built with, and is exactly the thing that goes wrong.
 */
export function configHealth(): ConfigHealth {
  return evaluateConfig({
    clientId: apiConfig.clientId,
    redirectUri: apiConfig.redirectUri,
    userPrincipalName: siteConfig.userPrincipalName,
    clientSecret: process.env.MS_CLIENT_SECRET,
    redisUrl: process.env.REDIS_URL,
  })
}
