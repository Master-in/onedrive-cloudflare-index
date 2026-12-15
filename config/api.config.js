// Public settings only. The confidential app's MS_CLIENT_SECRET is read exclusively by the server.
module.exports = {
  // App registration id. NEXT_PUBLIC_MS_CLIENT_ID still wins; the literal fallback is the deployment's
  // own registration carried over from the Master-in/Onedrive history, so it keeps working unconfigured.
  clientId: process.env.NEXT_PUBLIC_MS_CLIENT_ID || '8f8b513a-20d5-4149-a4b3-8c2d58554f6d',
  obfuscatedClientSecret: '',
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
