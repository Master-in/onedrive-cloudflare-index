// Public settings only. The confidential app's MS_CLIENT_SECRET is read exclusively by the server.
module.exports = {
  // App registration id. No fallback on purpose.
  //
  // It used to default to the original author's registration, which made an unconfigured deployment
  // *look* configured: every `!apiConfig.clientId` guard passed, so a visitor who set a client secret
  // but forgot the id was sent to Microsoft with someone else's app id and got an `invalid_client`
  // that reads like a problem with their tenant. Empty is the honest value - the setup checks in
  // src/utils/configHealth.ts and the 503 `setup-incomplete` path both key off it.
  clientId: process.env.NEXT_PUBLIC_MS_CLIENT_ID || '',
  obfuscatedClientSecret: '',
  // Default http://localhost is deliberate, not a placeholder. The setup wizard's flow is: start the
  // authorisation, let Microsoft redirect the browser to http://localhost/?code=... (which does not
  // load - expected), then paste that address into the wizard, which posts it back to
  // /api/oauth. So the callback never has to reach this deployment, and the same redirect URI works
  // for any host. Register http://localhost in the Entra app registration and this works unchanged.
  // Set NEXT_PUBLIC_MS_REDIRECT_URI to a real URL to use the automatic browser redirect instead.
  redirectUri: process.env.NEXT_PUBLIC_MS_REDIRECT_URI || 'http://localhost',
  authApi: `https://login.microsoftonline.com/${encodeURIComponent(process.env.NEXT_PUBLIC_MS_TENANT_ID || 'common')}/oauth2/v2.0/token`,
  driveApi: 'https://graph.microsoft.com/v1.0/me/drive',
  scope: 'User.Read Files.Read offline_access',

  // Public responses only: fresh for 60 seconds on the CDN, stale for a further 60 while revalidating.
  cacheControlHeader: 'max-age=0, s-maxage=60, stale-while-revalidate=60',

  // Directory listings change when a file is added or renamed, which is rare compared with how
  // often they are read. Five minutes of edge freshness removes almost every Graph round trip
  // while keeping a new upload visible well within a coffee break.
  listingCacheControlHeader: 'max-age=0, s-maxage=300, stale-while-revalidate=600',

  // A file's embedded lyrics are part of the file: they change only when the file itself is
  // replaced, which changes its modified time and therefore its path entry. A day of edge
  // freshness removes the 2 MB ranged read that this route otherwise pays on every visit.
  lyricsCacheControlHeader: 'max-age=0, s-maxage=86400, stale-while-revalidate=604800',
}
