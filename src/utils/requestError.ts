// Classifies a failed directory request into something the UI can safely act on.
//
// The previous behaviour rendered every non-401/403 failure as a 404 and printed
// JSON.stringify(error.message) verbatim, which dumped whole HTML error pages
// (a gateway 500, a proxy body) straight into the DOM. Nothing from the upstream
// payload is allowed to survive here: only a kind, a numeric status and `retryable`.

export type DirectoryErrorKind = 'not-found' | 'unauthorized' | 'forbidden' | 'server' | 'network' | 'unknown'

export type DirectoryError = {
  kind: DirectoryErrorKind
  status?: number
  retryable: boolean
}

const TRANSPORT_CODES = new Set(['ERR_NETWORK', 'ECONNABORTED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND'])

/** True when the error looks like the request never reached the server. */
export function isTransportFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { code?: unknown; request?: unknown; response?: unknown }
  if (typeof candidate.code === 'string' && TRANSPORT_CODES.has(candidate.code)) return true
  // axios sets request but leaves response unset when no HTTP exchange completed.
  return candidate.request !== undefined && candidate.response === undefined
}

/** Pull a numeric HTTP status out of whatever the request layer threw. */
export function readErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const candidates = [
    (error as { status?: unknown }).status,
    (error as { response?: { status?: unknown } }).response?.status,
    (error as { statusCode?: unknown }).statusCode,
  ]
  for (const candidate of candidates) {
    const value = typeof candidate === 'string' ? Number(candidate) : candidate
    if (typeof value === 'number' && Number.isFinite(value) && value >= 100 && value <= 599) return value
  }
  return undefined
}

/**
 * Normalise any thrown request error into a DirectoryError.
 *
 * Deliberately discards the message: upstream bodies are HTML pages, JSON blobs or
 * reverse-proxy text, none of which is safe or useful to show a visitor.
 */
export function classifyDirectoryError(error: unknown): DirectoryError {
  const status = readErrorStatus(error)

  if (status === undefined) {
    // No HTTP status means the request never got a response: offline, DNS, CORS or a
    // transport-level abort. Anything else thrown without a status (a bare string, a
    // programming error) is reported as unknown rather than blamed on the network.
    return isTransportFailure(error) ? { kind: 'network', retryable: true } : { kind: 'unknown', retryable: true }
  }
  if (status === 404) return { kind: 'not-found', status, retryable: false }
  if (status === 401) return { kind: 'unauthorized', status, retryable: false }
  if (status === 403) return { kind: 'forbidden', status, retryable: false }
  if (status >= 500) return { kind: 'server', status, retryable: true }
  if (status >= 400) return { kind: 'unknown', status, retryable: true }

  // 1xx/2xx/3xx reaching the error path is not a path problem we can explain.
  return { kind: 'unknown', status, retryable: true }
}
