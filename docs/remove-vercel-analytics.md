# Removing Vercel Analytics from a Worker deployment (task_fix_insights)

## The report

Every page load logged a console error:

```
Uncaught SyntaxError: Unexpected token '<'
  at https://onedrive.sayaka.top/_vercel/insights/script.js
Failed to load resource: the server responded with a status of 404 ()
```

## What was actually happening

`src/pages/_app.tsx` rendered `<Analytics />` from `@vercel/analytics` 2.0.1. In
production the component's `useEffect` appends `<script src="/_vercel/insights/script.js">`
to the document head (`dist/react/index.mjs`, `getScriptSrc` -> `/_vercel/insights/script.js`
unless `scriptSrc`/`basePath` is passed).

That endpoint is served by Vercel itself, and only there. This site runs on a Cloudflare
Worker, which the response headers show directly:

```
Server: cloudflare
x-opennext: 1
```

Nothing answers `/_vercel/insights/script.js` on the Worker. The request falls through to
the catch-all route `src/pages/[...path].tsx` (which re-exports `index`), and that route
does not 404 unknown paths: it renders the drive listing shell for whatever path it was
given. Measured against production before the fix:

| Request | Status | Content-Type | Body |
| --- | --- | --- | --- |
| `/_vercel/insights/script.js` | 200 | `text/html; charset=utf-8` | the app's HTML (27 KB) |
| `/_vercel/speed-insights/script.js` | 200 | `text/html; charset=utf-8` | the app's HTML |
| `/api/raw/` | 404 | `application/json` | `{"error":…}` (API routes do reject) |

So the browser asked for JavaScript, received HTML, and threw while parsing it. No
analytics data was ever collected either: the script that would have sent it could not run.

## The fix

Removed the component and the dependency. There is no supported switch to disable the
script injection: `AnalyticsProps` exposes `scriptSrc`, `dsn`, endpoint overrides and
`beforeSend`, but no off switch, and a `scriptSrc` pointing elsewhere would still be dead
weight on a platform that has no ingestion endpoint.

| File | Change |
| --- | --- |
| `src/pages/_app.tsx` | dropped the `@vercel/analytics/react` import and `<Analytics />` |
| `package.json` | removed `@vercel/analytics` ^2.0.1 |
| `pnpm-lock.yaml` | 37 lines removed (`Packages: +7 -196` on install) |
| `tests/no-vercel-analytics.test.mjs` | new guard: no import, no component, no dependency, no installed package, no lockfile entry |

## Verification

| Command | Result |
| --- | --- |
| `tsc --noEmit --incremental false` | exit 0 |
| `eslint . --max-warnings 0` | exit 0 |
| `prettier 'src/**/*.{js,ts,jsx,tsx}' --check` | all files match |
| `node tests/<each>.test.mjs` (35 suites) | 257 tests, 257 pass, 0 fail |
| `rm -rf .next && next build --webpack` | exit 0 |
| grep over `.next/**/*.js` for `vercel/analytics` / `_vercel/insights` | 0 files |

Runtime check with headless Edge over CDP, loading `next start` of the built app and
recording `Log.entryAdded`, `Runtime.exceptionThrown` and `Runtime.consoleAPICalled`:

| Build | Injected script | `window.va` | `_vercel` events | SyntaxError |
| --- | --- | --- | --- | --- |
| before the fix (git stash, reinstalled) | `/_vercel/insights/script.js` | `true` | 200 `text/html` | `Unexpected token '<'` |
| after the fix | none | `false` | 0 | none |

The "after" run used a fresh browser profile with `Network.setCacheDisabled`, and the page
reported `EVENTS 0`: no console error, no exception, no network entry.

## Not covered here

- The build that is live at `onedrive.sayaka.top` still carries `buildId`
  `Zh7tX-MYJAEBPmKu10H6i`, which predates this change; the fix reaches the deployed site
  only after the next Cloudflare Workers build and deploy.
- An earlier local run against a reused browser profile still showed one stale
  `_vercel` exception. A fresh profile with caching disabled did not, so it was the old
  document, not the new build.