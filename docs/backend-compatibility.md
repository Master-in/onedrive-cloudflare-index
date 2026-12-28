# Graph / OAuth backend compatibility

**Evidence levels:** The links below are published API contracts. The checks in this repository exercise handlers with fake HTTP and Redis, not a Microsoft account. Neither a working tenant, a deployed CDN, the historical shared app registration, nor any third-party deployment was probed.

## Graph v1.0: keep the endpoints, fix their use

| Application response | Microsoft contract | Offline behavior checked |
| --- | --- | --- |
| `GET /api` → `{file}` or `{folder,next?}` | [Get driveItem](https://learn.microsoft.com/en-us/graph/api/driveitem-get?view=graph-rest-1.0), [list children](https://learn.microsoft.com/en-us/graph/api/driveitem-list-children?view=graph-rest-1.0), [path addressing](https://learn.microsoft.com/en-us/graph/onedrive-addressing-driveitems) | Encode individual path segments, retain slashes and Graph's colons, use documented `$select/$top/$orderby`. Root and continuation: **1 instead of 2 Graph calls**. Nested first page: 1 for a file, 2 for a folder (type not known yet). |
| `GET /api/raw`, alias `/api/name/…` | [Download file content](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0) | Keep redirect to a short-lived preauthenticated URL; optional raw proxy for files strictly below 4 MiB. Proxy forwards representation headers, not origin CDN/cache directives. Treat redirect URLs as credentials; never log them. |
| `GET /api/thumbnail` → redirect | [List thumbnails](https://learn.microsoft.com/en-us/graph/api/driveitem-list-thumbnails?view=graph-rest-1.0) | small/medium/large; missing rendition is a handled response, not a thrown exception. |
| `GET /api/search?q=…` → array, `GET /api/item?id=…` → metadata | [Search driveItems](https://learn.microsoft.com/en-us/graph/api/driveitem-search?view=graph-rest-1.0), [itemReference.path](https://learn.microsoft.com/en-us/graph/api/resources/itemreference?view=graph-rest-1.0), [JSON batching](https://learn.microsoft.com/en-us/graph/json-batching) | Only return in-root paths. Search never returns protected hits; individual item lookup enforces the path password. When business search omits parent paths, resolve up to 20 per batch; 21 missing paths take 1 search + 2 batch requests, not 1 search + 21 item requests. Unresolved hits are not disclosed. Search remains a single page, not an exhaustive drive scan. |

[Graph paging](https://learn.microsoft.com/en-us/graph/paging) recommends following the entire opaque next link. For the existing frontend's token-only interface, this adapter supports the documented driveItem children `$skipToken`: parse it by query key, preserve its transport encoding, and use it only with the locally constructed, authorized path and original options. A different continuation format is not silently treated as end-of-list; a client-supplied URL is never fetched with the bearer token. Use the same path and sort on subsequent requests.

[Vercel cache controls](https://vercel.com/docs/caching/cache-control-headers): only successful public results opt into shared caching. Protected listing, item, thumbnail and proxy (including denials) use `private, no-store`; missing passwords skip both password-file requests. A previously public file may already have a cached representation or an issued download URL: changing protection does not retroactively invalidate it. Purge old CDN entries when changing visibility. A password is not DRM for files a user already downloaded.

## What changed, what stayed, what is untested

| Item | Baseline (bc82aff) | Now | Evidence |
| --- | --- | --- | --- |
| `$select` / `$top` sent as `select` / `top` | silently ignored by Graph | correct OData names | request-shape assertions in the suite |
| Root folder listing | metadata call + children call = **2 Graph calls** | **1 Graph call** | `counters`/`calls.length === 1` |
| Nested first page | metadata call + children call = 2 | **1** for a file (metadata only), **2** for a folder | test asserts 2, then 1 with a continuation |
| Continuation token | `nextLink.match(/&\$skiptoken=(.+)/)` — crashes when a link uses `?$skiptoken=` | parsed by query key, transport form preserved, client URL never fetched | token round-trip test |
| Token fetch | two sequential Redis `GET`s | **one `MGET`** | `counters.reads === 1` |
| Token write | two unguarded `SET`s (partial write possible) | one `MULTI`/`EXEC`, error-checked | invalid-grant / rotation tests |
| Search rows missing `parentReference.path` | frontend issued **1 `/api/item` request per row** | resolved in **`$batch` groups of 20** (21 rows → 1 search + 2 batch calls) | test asserts 3 calls total |
| Protected paths | `no-cache` (still shared-cacheable) | `private, no-store`, password file only fetched when a token is present | denial test asserts 0 content calls |
| Client-supplied secret | AES-“obfuscated” `clientSecret` in `config/api.config.js`, shipped to the browser | removed; `MS_CLIENT_SECRET` server-only | config diff |
| Download link missing from metadata | 404 `No download url found.` from `/api/raw` | `GET <item>/content` for a 302 `Location`; still one Graph call when the property is present | fallback suite: 16 tests |

Kept deliberately: the `/api`, `/api/raw`, `/api/thumbnail`, `/api/search`, `/api/item` response shapes and the `/api/name/[name]` alias; the redirect (not proxy) default for downloads; the `od-protected-token` header plus the legacy `odpt` query parameter, because `f-16 ≤ 4 MiB` previews such as `VideoPreview`/`ImagePreview` load `/api/raw` as a subresource and cannot set a header.

Not verified here, and still needing a tenant: consent with the configured account type, legacy/shared app registration availability, national clouds, Redis/TLS reachability, Vercel CDN behaviour, and the protected-thumbnail redirect (a browser image request cannot carry `odpt`, so a protected thumbnail is expected to prompt rather than render).
## Verification

With Node 24, no installed application dependencies, Redis account, credentials or network are required for these commands:

```sh
node tests/backend-compatibility.test.mjs   # backend handlers: 11 tests
node tests/oauth-setup.test.mjs             # wizard helpers against the same handler: 5 tests
node tests/worker-runtime-boundary.test.mjs # isolate lifecycle: import, env, per-request sockets: 8 tests
node tests/raw-download-fallback.test.mjs   # download URL fallback, endpoint contract and failure mapping: 16 tests
node src/components/fileBrowserLinks.test.cjs  # client URL building: 4 tests
```

Every suite imports the real TS modules; only network, storage and framework middleware dependencies are replaced. `tests/graph-download-transport.test.mjs` (6 tests, added by the review pass) covers the same resolver over a real socket instead of a `Response` double; it is not in the list above, and the totals that include it are in [download-fallback.md](download-fallback.md) and [cloudflare-workers.md](cloudflare-workers.md). Counts are data-plane request counts, not benchmarks for latency, quota consumption or real CDN hits.

## Worker runtime boundary: an isolate is not a process

A Workers deployment does not run `src/pages/api/**` in a Node process. It runs a bundle that was evaluated once per isolate, possibly minutes before a request, in an environment that gets its secrets from bindings rather than from a started process. Three consequences follow, and all three were checked against Cloudflare's own documentation rather than assumed:

| Isolate property | Official statement | What it means for this code | Change |
| --- | --- | --- | --- |
| `process.env` is empty at module evaluation unless populated | "In the Workers implementation, there is no process-level environment, so by default `env` is an empty object"; `nodejs_compat_populate_process_env` fills it, and with Wrangler/Vite "`process.env.NODE_ENV` is statically replaced at build time and is not a runtime value" ([process](https://developers.cloudflare.com/workers/runtime-apis/nodejs/process/)) | Importing a route must not read configuration, open anything, or throw. Config reads stay inside the handler, where they run under the request's environment. | `src/pages/api/oauth.ts:28` (`flowCookie`) builds the cookie per request; the previous module-scope constant froze whatever `NODE_ENV` the build inlined |
| An I/O object belongs to the request that created it | "I/O objects … created in the context of one request handler cannot be accessed from a different request's handler" ([errors](https://developers.cloudflare.com/workers/observability/errors/)) | A module-scope `ioredis` client is shared across invocations, which lends one request's socket to another even while it is healthy. No cached client may exist. | `src/utils/odAuthTokenStore.ts:38` (`withRedis`) opens one connection per storage operation and closes it in `finally`; `:30` (`release`) is the only place a client is dropped |
| Outbound connections are capped per invocation | "Each Worker invocation can have up to six connections simultaneously waiting for response headers", counting `fetch()` and "opening a TCP socket using the `connect()` API" ([limits](https://developers.cloudflare.com/workers/platform/limits/)) | One Redis socket plus one Graph call per request is fine. Retrying a dead connection while the original is still open is not. | `retryStrategy: () => null` and `connectTimeout: 5000` in `src/utils/odAuthTokenStore.ts:14` bound the connection; nothing reconnects in the background. Releasing per operation also means a request never carries a socket it did not open. |

Error categories were also re-checked against that boundary: a missing `MS_CLIENT_SECRET` used to surface as `upstream-unavailable` (502, "Graph failed") because the guard threw a plain `Error`. It is a deployment state, so `src/utils/graphOAuth.ts:14` now throws `DataPlaneError('setup-incomplete')` and the route answers 503. That is a correctness fix independent of the runtime, and it is what makes an unconfigured Worker answer `503 setup-incomplete` instead of crashing during module load.

**Migration path, unchanged:** the token store still speaks Redis over TCP via `ioredis` and still reads `REDIS_URL`. Nothing in this change replaces it with an HTTP store. On Workers that requires a TCP/TLS endpoint (`rediss://…`), `nodejs_compat` for `node:net`/`node:tls`, and the six-connection budget above; an Upstash HTTP REST URL/token will not work with `ioredis` and must not be substituted. Moving to a REST-backed store is a separate change with its own contract and is not attempted here.

The price of one connection per operation is one TCP/TLS handshake per storage call — measurable on a long-lived Node server, where a cached client would amortise it. It is paid deliberately: correctness on an isolate runtime comes first, the extra connection still sits inside the six-connection budget, and every request that touches the store already makes a Graph round trip. A pool would have to be scoped per runtime, and that is a separate decision, not a silent optimisation.

`node tests/worker-runtime-boundary.test.mjs` reproduces the boundary offline: it imports every route with `REDIS_URL`, `MS_CLIENT_SECRET` and the owner unset (no connection opened, no token read, no throw), asserts `503 setup-incomplete` on all six data routes and on `GET /api/oauth` (no cookie, no redirect to Microsoft), then asserts that two sequential requests open **two** connections and that both are closed (no connection serves two operations), that two concurrent requests open two distinct sockets, that a failing store still closes the connection it opened, and that the flow cookie keeps `Secure` for a loopback and a non-loopback redirect alike, on issuance and on clearing.

Still unvalidated: an actual `wrangler deploy`, real isolate recycling under load, `ioredis` behaviour on `nodejs_compat` in production, the six-connection limit under concurrent previews, and whether the deployment's Redis endpoint accepts TLS from Cloudflare's egress. Those need a deployed Worker, not a fake.

## Download URL fallback: `/content` instead of a 404

Graph normally returns `@microsoft.graph.downloadUrl` in driveItem metadata, and
[driveitem-get-content](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0)
documents the same URL behind a `302 Found` `Location`. It also documents that the
preauthenticated URL needs no `Authorization` header and expires within minutes. A
reported item — a 2.16 GB Chinese/ó-titled `video/mp4` — returned complete, correct
metadata with no download link, so both entry points that existed at the time answered 404
for a file that exists.

`src/utils/graphDownload.ts` is the resolution point for `/api/raw`, the only download entry
point. The legacy `/api?raw=true` branch has been deleted, not merely disabled, and `/api`
answers listing and item metadata with no redirect path left in it: a bookmark such as
`/api/?path=…&raw=true` is no longer a download link, because `raw` is an unknown parameter
that no handler reads.

`/api/raw` selects the property explicitly (`$select: 'id,size,@microsoft.graph.downloadUrl'`),
so an absent value is not a missed projection: the drive answered without it. The `/api`
listing route selects `name,size,id,lastModifiedDateTime,folder,file,video,image`, which does
not include the preauthenticated URL.

1. A non-empty `@microsoft.graph.downloadUrl` that parses as HTTPS with no embedded
   credentials is used as-is — zero extra requests. An empty string, whitespace, `null` or
   `undefined` all count as absent and take the fallback; an unusable value is never
   redirected to.
2. Otherwise the code requests `<item>/content` on the same authenticated driveItem. Only
   the configured `driveApi` origin ever receives the bearer token; the download host never does.
3. The response is inspected with `redirect: 'manual'`. Workers document that `manual`
   "returns the redirect response without following it", so the real status and `Location` are
   visible and can be validated before anything follows them ([fetch](https://developers.cloudflare.com/workers/runtime-apis/fetch/)).
   The mode is passed explicitly rather than left to whatever the platform's default is.
4. The full media body is not buffered: only the status and `Location` header are inspected,
   and the body is cancelled in a `finally`. Cancelling is not a claim that zero bytes were
   ever read — by the time a response arrives the network stack may already hold a buffer —
   only that the item is never accumulated or streamed through this code. A 10 s
   `AbortController` bounds the request; the timeout is not measured in a test (see below).

Failure mapping keeps the file-missing report narrow:

| Upstream | Result |
| --- | --- |
| 3xx with an HTTPS, credential-free `Location` | redirect the browser to it |
| 3xx with an empty, malformed, non-HTTPS or credential-bearing `Location` | 502 `upstream-unavailable` |
| 404 | 404 `No download url found.` (a folder or a stream-less item) |
| 401 / 403 | 403 `authorization-required` |
| 200 / 204 / 206, 429, 5xx, network error, timeout, non-HTTPS `driveApi` | 502 `upstream-unavailable` |

Two behaviours are deliberate and asserted. The `/content` path keeps Graph's
path-addressing colon (`/root:/{path}:/content`, and `/root/content` for the drive root),
because `/root:/{path}/content` names a different item and 404s. `contentEndpoint()` accepts
only those two path forms: this code addresses items by path, so an item-id URL
(`/items/{id}`) or any other shape is refused with `upstream-unavailable` rather than
rewritten by guesswork.

The single entry point is not a new code path for the browser: every preview and download
link already used `/api/raw` (`getRawLink` in `src/components/fileBrowserLinks.js` builds
`/api/raw/?path=…`), and the one caller that still built the old URL — relative images inside
a rendered markdown file — now uses the same helper, appending the hashed `odpt` token when
the containing route is protected. `/api` keeps its `{file}` / `{folder,next?}` contract and
has no `raw` parameter to honour any more, while `/api/raw` keeps
the mapping 401/403 → `403 authorization-required`, a Graph 404 → `404 not-found`, and the
rest → 502 `upstream-unavailable`.

The fallback suite replaces `fetch` with a double that records the URL, `redirect`,
`Authorization` and whether the body was cancelled, and restores the real `fetch` in
`afterEach`. Its 16 tests cover `/api/raw`, the only download entry point: the single-call
case when the property is present; an empty, whitespace, `null` and `undefined` value; a
2.16 GB item; unicode/ó/`#`/space paths; a protected path with no password (zero Graph
requests); the small-file proxy; folders; six classes of bad `Location`; 200/204/206/429/5xx;
401/403; network and non-HTTPS faults; and the retired `/api/?path=…&raw=true` query
answering metadata rather than redirecting. One test asserts an `AbortError`
as an upstream fault. That last test proves the error mapping, not the 10 s expiry: the
abort is injected, so the timeout duration itself remains unmeasured.

Still unvalidated: the real cause of the missing property for that item, and whether a
production tenant answers `/content` with 302 for it rather than 404. The tests prove the
code path, not the tenant's behaviour.

## Setup flow: server-side PKCE replaces the client wizard

`GET /api/oauth` sets a 24-byte `state` and a PKCE `code_verifier` in the HttpOnly `od-oauth-flow` cookie (600 s, `SameSite=Strict`, `Secure` — always: the redirect URI is a third-party app-registration value and is usually `http://localhost` in development, so it cannot be allowed to strip the attribute from a cookie served over HTTPS, and browsers already waive the https requirement for loopback ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)); the clearing cookie carries the same attributes) and redirects to the tenant's `/authorize` with `code_challenge_method=S256`. `POST /api/oauth` accepts only the redirect address the operator pastes back: the origin and path must equal `NEXT_PUBLIC_MS_REDIRECT_URI`, `state` must match the cookie, and a `code` must be present. The exchange runs server-side with `MS_CLIENT_SECRET`; the resulting access token must resolve to the configured owner before either token is written. Contracts: [authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) (official; PKCE is documented there), [reply URL restrictions](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url).

Offline checks (`tests/backend-compatibility.test.mjs`): 302 with `code_challenge_method=S256`, wrong `state` and a foreign origin rejected **with zero network calls**, a different owner rejected with 403 and **zero Redis writes**, missing secret/owner gives 503, non-GET/POST gives 405, and no token material appears in a response body.

### The wizard itself

`/onedrive-cloudflare-index-oauth/step-1` lists what the deployment is configured with (never the secret), `step-2` is the working path, and `step-3` reports the result. The installer:

1. reads the configuration table — `CLIENT_ID`, `OWNER`, `REDIRECT_URI`, the tenant token endpoint, the Graph base URL and the scope. `CLIENT_SECRET` shows only "server-side only", and `OWNER` shows `NEXT_PUBLIC_USER_PRINCIPLE_NAME`;
2. opens the `/api/oauth` link, which sets the flow cookie and redirects to Microsoft. The browser leaves the site, so the wizard tab stays open and the operator pastes the address the browser was redirected to;
3. pastes that address. `src/utils/oauthSetup.ts` checks it client-side (same origin and path as the redirect URI, a `code` and a `state` present) purely to give immediate feedback, then `POST`s `{redirectUrl}` to the **same** `/api/oauth` endpoint — same origin, so the `HttpOnly`, `SameSite=Strict` cookie set by the GET is sent. The server repeats every check and is the authority;
4. sees one of: success (204, forwarded to `step-3`), 400 "rejected or expired, start again", 403 "not the configured owner", 503 "setup is not configured, set the three variables and redeploy", or a network failure. Nothing echoes a code, token or secret back into the page.

The retired browser flow is gone: `src/utils/oAuthHandler.ts` (the AES-`obfuscateToken` helpers, `generateAuthorisationUrl`, `requestTokenWithAuthCode`, `getAuthPersonInfo`, `sendTokenToServer`) is deleted, and no page posts to `POST /api` any more.

Wizard checks (`tests/oauth-setup.test.mjs`) drive the real page helpers against the real `/api/oauth` handler: `GET` starts the flow with **zero network calls**; the client-side validator rejects a malformed address, a foreign origin, a different path, and a missing code or state; a full `GET` → `POST` round trip with matching `state` stores both tokens after exactly **two** calls (token request + owner check); a foreign owner gives 403 with **zero Redis writes**; a mismatched `state` gives 400 with **zero** further calls; an unset secret gives 503; a thrown `fetch` becomes a visible error, not a success; and the recorded request log contains `/api/oauth` only.

### Deploying this build: what differs from the old instructions

| | Old deployment | This build |
| --- | --- | --- |
| App registration | public client with an AES-"obfuscated" secret committed in `config/api.config.js` | Web/confidential app; `MS_CLIENT_SECRET` in the environment only. Rotate any secret that was ever committed |
| Client ID | hard-coded or `NEXT_PUBLIC_MS_CLIENT_ID` | `NEXT_PUBLIC_MS_CLIENT_ID` (empty by default — set it, then redeploy so the browser build picks it up) |
| Redirect URI | `http://localhost` from config | `NEXT_PUBLIC_MS_REDIRECT_URI`; register that exact URI on the app. The localhost value still works for the manual paste |
| Setup path | step 3 exchanged the code in the browser and `POST`ed tokens to `/api` | `step-2` `POST`s the redirect address to `/api/oauth`; the exchange is server-side |
| Codes and tokens | unit of trust was the browser tab | unit of trust is the server: PKCE verifier + state in an `HttpOnly` cookie |
| Owner check | browser compared `userPrincipalName` | server compares it before storing anything |
| Extra service | an external callback service was sometimes used to capture the code | none: same tab, paste the address |

Nothing is tenant-verified: consent, app-registration availability, national clouds and Redis/TLS remain deployment-time checks.
## Deployment checklist: tenant-owned resources, not just an API URL

- Use a Microsoft account with a provisioned OneDrive, or a work/school account permitted by its tenant. Register a **Web/confidential** app for the account types you intend to support, with a currently valid client credential. The global-cloud default is Microsoft identity platform v2 (`/common/oauth2/v2.0/{authorize,token}`) and Graph v1.0 (`/me/drive`). These are supported contracts, not a warranty that an old shared registration is still enabled, consenting, or safe to use. For a single-tenant registration set `NEXT_PUBLIC_MS_TENANT_ID` to that tenant ID. [Authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) · [National cloud endpoints](https://learn.microsoft.com/en-us/graph/deployments).
- Configure `NEXT_PUBLIC_MS_CLIENT_ID` (public app ID), `MS_CLIENT_SECRET` (server only), and `NEXT_PUBLIC_USER_PRINCIPLE_NAME` (existing spelling; set your owner's actual **userPrincipalName**, not necessarily the display email). Redeploy after changes to public build-time settings. Do not commit credentials or put a secret into a `NEXT_PUBLIC_` variable. The owner is not a password. Single-tenant deployments should restrict their registration accordingly.
- Register the **exact redirect URI** (default `http://localhost`, configurable with `NEXT_PUBLIC_MS_REDIRECT_URI`) on the Web app. In the manual localhost flow the operator copies the redirected address; an external callback service is **not** required. Never send the address, codes, tokens, network dumps or issued download links to support. See [redirect URI restrictions](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url). Delegated consent must cover the configured scopes, including profile access for `/me`, file read and `offline_access`; tenant policy may require admin consent. This is not an app-only/client-credentials integration.
- Provide persistent Redis reachable over TCP/TLS from the function (for example, a TLS-enabled Upstash Redis connection string in `REDIS_URL`, not an HTTP REST endpoint/token). Use a **fresh, isolated** `KV_PREFIX` per deployment/account/app registration, especially when migrating from shared credentials. Never reuse existing unverified token keys. Configure `baseDirectory` and `protectedRoutes` before deployment. [MGET](https://redis.io/docs/latest/commands/mget/) retrieves both token keys in **one** Redis read instead of two; the access TTL and persistent refresh-token update use a transaction. Restrict Redis access and rotate any previously exposed credentials. The instance is not a multi-user token store.

### When the home page shows an error instead of a listing

Every data route now answers JSON with `{ error, code }` and `Cache-Control: private, no-store` on failure; the browser never receives the framework's HTML 500 page for these paths. Read the `code` to decide what to fix:

| code | status | meaning | what to do |
| --- | --- | --- | --- |
| `setup-incomplete` | 503 | `REDIS_URL` is unset on the server | Set `REDIS_URL` (a TCP/TLS Redis URL, not an HTTP REST token) and redeploy |
| `storage-unavailable` | 503 | Redis rejected or refused the connection | Check the URL, TLS settings and the Upstash instance state; the access token is *not* retried against Graph while storage is down |
| `authorization-required` | 403 | nothing stored yet, or Graph answered 401/403 | Run the setup wizard again; a revoked consent needs a new authorisation, not a retry |
| `token-refresh-rejected` | 403 | the stored refresh token was rejected (expired/revoked) | complete the setup flow again; rotate `KV_PREFIX` if the old keys may be stale |
| `upstream-unavailable` | 502 | Graph did not answer or failed | retry later; nothing from the upstream body is echoed, so check the function log line `[api] <route> failed: <code>` |
| `not-found` | 404 | the path or item genuinely does not exist | check `baseDirectory` and the requested path |

The server log carries only `[api] <route> failed: <code>` and `[storage] redis connection error`; no token, connection string or upstream body is logged. Reproduce the classification offline with `node tests/api-errors.test.mjs` (missing `REDIS_URL`, unreachable store, empty store, rejected refresh, healthy listing, Graph 5xx/404/401).

What is **not** proven here: the exact reason a specific deployment failed. The offline suite shows that each of these states produces a distinct, JSON, non-cacheable answer; only the deployment's own response `code` and function log identify which one is happening in production.

### Manual acceptance (owner runs privately on a disposable, access-controlled deployment)

1. Configure the private environment in the deployment dashboard. Use a non-sensitive test folder and fixture files, including a subfolder with a password. Do not paste real values into examples, chat, screenshots, logs or git. Rebuild and open the site's setup flow over HTTPS. Test consent with the intended account type; confirm a different test owner is rejected without replacing the configured drive.
2. Load a folder with more items than `maxItems`; paginate and compare names/order, including spaces, Unicode and a literal #. Test a file's raw redirect and thumbnail; record **status only**, not redirect destinations. Repeat with a personal or business tenant as appropriate, and check the search fallback when `parentReference.path` is missing.
3. Open a protected folder and proxy a small protected fixture with authorization. From a clean browser without the password, confirm the same file still prompts/denies and no response is served from shared cache. Inspect only cache-control/status, never auth headers or full network exports. Check behavior after access-token expiry and after consent revocation (reauthorize); verify Redis TTL/key existence, never the values.
4. Personal vs. business consent, sovereign clouds, actual app registration/secret expiry, Redis/TLS, deployed proxy limits, and CDN behavior **remain tenant/deployment validation**, not evidence from the offline suite. A revoked/expired grant needs reauthorization, not a Graph API version change. [Refresh-token lifecycle](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens).

