// Public settings only. The confidential app's MS_CLIENT_SECRET is read exclusively by the server.
module.exports = {
  // App registration id. NEXT_PUBLIC_MS_CLIENT_ID still wins; the literal fallback is the deployment's
  // own registration carried over from the Master-in/Onedrive history, so it keeps working unconfigured.
  clientId: process.env.NEXT_PUBLIC_MS_CLIENT_ID || 'ae40de7d-ce2f-455f-ad0b-e75a5a44bd1c',
  redirectUri: process.env.NEXT_PUBLIC_MS_REDIRECT_URI || 'http://localhost',
  authApi: `https://login.microsoftonline.com/${encodeURIComponent(process.env.NEXT_PUBLIC_MS_TENANT_ID || 'common')}/oauth2/v2.0/token`,
  driveApi: 'https://graph.microsoft.com/v1.0/me/drive',
  scope: 'User.Read Files.Read offline_access',

  // Public responses only: fresh for 60 seconds on the CDN, stale for a further 60 while revalidating.
  cacheControlHeader: 'max-age=0, s-maxage=60, stale-while-revalidate=60',
}
