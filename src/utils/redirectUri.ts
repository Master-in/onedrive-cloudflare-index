/**
 * Work out the OAuth redirect URI without asking the operator to configure it.
 *
 * The value is fully determined by how the site is being reached: it is always
 * `<scheme>://<host>/api/oauth`. Making people set NEXT_PUBLIC_MS_REDIRECT_URI by hand meant a
 * build-time variable that had to match their custom domain exactly, and getting it wrong - or
 * leaving the old hardcoded `http://localhost` fallback in place - produced an OAuth failure far
 * from the cause.
 *
 * The URI still has to be registered in the Entra app; that is a Microsoft requirement and no code
 * can avoid it. What this removes is only the environment variable.
 *
 * An explicit NEXT_PUBLIC_MS_REDIRECT_URI still wins, so a deployment behind a proxy that rewrites
 * Host, or one that serves several hostnames under one app registration, can pin the value.
 */

export type HeaderBag = Record<string, string | string[] | undefined>

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** First value of a header that may arrive comma-joined from a proxy. */
function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return (value[0] ?? '').trim()
  if (typeof value !== 'string') return ''
  return (value.split(',')[0] ?? '').trim()
}

/** True when the host is loopback, where OAuth is allowed to use plain http. */
export function isLocalhost(host: string): boolean {
  const name = host.replace(/:\d+$/, '').toLowerCase()
  return LOCAL_HOSTS.has(name)
}

/**
 * Derive `<scheme>://<host>/api/oauth` from request headers.
 *
 * Returns '' when no host can be determined, which the caller treats as "cannot start OAuth"
 * rather than silently building a broken URL.
 */
export function deriveRedirectUri(headers: HeaderBag): string {
  const host = first(headers['x-forwarded-host']) || first(headers['host'])
  if (!host) return ''

  // A proxy states the original scheme; without it, infer: loopback is http, everything else is
  // https. Defaulting to https everywhere would break `next dev` on http://localhost:3000, and
  // defaulting to http everywhere would produce a redirect Microsoft rejects for any real domain.
  const forwardedProto = first(headers['x-forwarded-proto']).toLowerCase()
  const scheme =
    forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : isLocalhost(host) ? 'http' : 'https'

  return `${scheme}://${host}/api/oauth`
}

/**
 * The URI the app should use for both the authorisation request and the callback check.
 *
 * Explicit configuration first, then derivation. Both call sites (starting the flow and verifying
 * the pasted callback) go through here so they can never disagree - a mismatch between them was
 * exactly the 400 that used to be so hard to diagnose.
 */
export function resolveRedirectUri(headers: HeaderBag, configured?: string): string {
  const explicit = (configured ?? '').trim()
  if (explicit) return explicit
  return deriveRedirectUri(headers)
}
