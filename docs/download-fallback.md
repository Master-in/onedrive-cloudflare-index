# Download fallback — acceptance record

Scope: the change that makes `/api/raw` resolve a missing `@microsoft.graph.downloadUrl`
through `GET <item>/content` instead of answering 404 for a file that exists. The legacy
`/api?raw=true` branch that once shared this resolution has since been deleted, so `/api/raw`
is the only download entry point; nothing below describes that branch as live. This page
records what was verified on this host, how, and what was not. At the time of this review the
change was uncommitted, undeployed, and had not been run against a Microsoft tenant.

Tree under test: working tree on top of `bf4876d8f95a9a34b78aef9968cdd22cf658f473`.
Node v24.20.0, pnpm 8.15.9, Next.js 16.5.0. Those are the versions the recorded run used; the repository now
pins pnpm 10.18.0 with a v9 lockfile, see
[cloudflare-workers.md](cloudflare-workers.md#toolchain-migration-pnpm-8-to-pnpm-10-lockfile-v6-to-v9).

## What was reviewed

| File | Role |
| --- | --- |
| `src/utils/graphDownload.ts` | single resolution point: trust the metadata URL when usable, otherwise ask `/content` |
| `src/pages/api/raw.ts` | modern download entry point; keeps the < 4 MiB proxy branch |
| `src/utils/apiErrors.ts` | `DataPlaneError` plus the status mapping used by the download entry |

Three properties were read in the code and then asserted. They are stated narrowly, because
each has a boundary:

1. **`redirect: 'manual'` in the fallback request.** While resolving a missing
   `downloadUrl`, the resolver reads the 302 and does not let the platform follow it; the
   preauthenticated URL is taken from `Location` and handed to the browser. This is a
   property of the resolver's own request, not of the application: the small-file proxy
   branch in `/api/raw` opens the download host deliberately, and a browser follows the
   redirect by design.
2. **The media body of the `/content` answer is not buffered.** Only the status and
   `Location` are read, and `discardBody` cancels `response.body` in a `finally`. What
   the tests establish is that the stream is cancelled before the whole body is written and
   that no full item is accumulated — not that zero bytes ever reached the runtime. By the
   time a `fetch` promise resolves, the network stack may already hold a buffer of the
   body, and cancelling cannot un-read it.
3. **The bearer token only reaches the configured Graph origin.** `trustedGraphEndpoint`
   compares the request origin with `driveApi` before the request is made, so the
   preauthenticated download host never receives the `Authorization` header from the
   resolver. The proxy branch sends no token either, but it does contact the download host —
   see property 1.

## Two suites, because they answer different questions

`tests/raw-download-fallback.test.mjs` (16 tests, written by the implementer) drives the
**real route handlers** — query parsing, auth gate, CORS, `$select`, the < 4 MiB proxy
branch, the failure mapping — with a `fetch` double. It proves the handler answers the right
thing. It cannot prove that a real `Response` behaves the way the double says.

`tests/graph-download-transport.test.mjs` (6 tests, added by this review) covers that gap by
talking to a **real socket**. A loopback HTTP server on `127.0.0.1:0` answers the paths the
resolver requests; the only substitution is a transport wrapper installed on
`globalThis.fetch` for the duration of the file, which rewrites the configured
`https://graph.invalid` origin and the `https://download.invalid` host onto that server and
otherwise passes `init` through untouched. Production code still sees the HTTPS URLs it
validates — `redirect`, `method`, `headers` and `signal` reach the platform `fetch`
unchanged — so the test exercises the real HTTP stack without weakening a single check.

| Assertion | What it establishes |
| --- | --- |
| a 302 is read, not followed | exactly one request leaves the runtime, its `Authorization` is `Bearer test-access`, and the redirect target is hit **0** times |
| the same reachable 302: refused by the resolver, followed by the platform | one fixture, two redirect modes. The resolver receives a 302 whose `Location` is an absolute `http` loopback URL, rejects it as `upstream-unavailable` and stops after its single request; the platform's own `fetch` with `redirect: 'follow'` on the same URL follows to `/media/loop` and reads `media body`. The difference between the halves is the redirect mode, not the fixture. |
| a 302 carrying 16 MiB is cancelled | the server observes the body closed early and fewer bytes written than the full body — the item is not pulled into the runtime |
| real 404 → `null`, real 401 → `authorization-required` | status classification against real responses, token present on both |
| a refused `connect()` → `upstream-unavailable` | the catch path, on a socket the kernel rejects. A control `fetch` to the same just-closed port must fail with `cause.code === 'ECONNREFUSED'` first, so the classification is not resting on an arbitrary fetch-level rejection |
| the fixture, not a mock, is what ran | the server address is loopback and the wrapper is still installed at the end of the file |

Both files restore `globalThis.fetch` when they finish, and the transport file closes the
server and its sockets in `after` — including on a failing test.

## Regression run

Run `node --test "tests/*.test.mjs"` in this tree, or one file at a time with `node <file>`. The
directory form `node --test tests/` is not usable: Node 24 treats the argument as a file and exits
`MODULE_NOT_FOUND`. Under the default sandbox `--test` also needs child processes, so the per-file
form is the fallback there.

| Suite | Assertions |
| --- | --- |
| audio-preview-events | 11 |
| api-errors | 7 |
| backend-compatibility | 11 |
| build-artifact-ssr | 7 — skipped when no build is present |
| directory-error-state | 9 |
| directory-fetch-to-render | 7 |
| **flv-stream** | **8** |
| fontawesome-v3 | 3 |
| frontend-render | 6 |
| **graph-download-transport** | **6** |
| headlessui-v2-usage | 5 |
| hooks-hydration | 4 |
| i18n-inlined-backend | 5 |
| i18n-locale-chain | 18 |
| i18n-locales | 6 |
| markdown-preview-renderers | 3 |
| navbar-hydration | 1 |
| next-config-worker-threads | 8 |
| oauth-setup | 5 |
| preview-client-boundary | 5 |
| **raw-download-fallback** | **16** |
| **subtitle-track** | **6** |
| system-theme | 6 |
| toolchain-lockfile | 5 |
| url-preview-open | 7 |
| **vendor-assets** | **6** |
| **video-preview** | **11** |
| **video-preview-lifecycle** | **12** |
| worker-deploy-config | 7 |
| worker-runtime-boundary | 8 |
| wrangler-spawn | 11 |
| **total** | **230 assertions: 230 pass, 0 fail, 0 skipped after a build; 7 skip on a clean checkout** |

The 7 build-artifact assertions need a completed local build to inspect. They are counted as skipped when no
build is present, never as passing.

`video-preview-lifecycle` mounts the component with `react-test-renderer` and lets its effects run, so it
covers behaviour the render-to-string suites cannot: source changes, a late engine, teardown, and caption
failures that must not surface as unhandled rejections. Two of its assertions are about the media element
itself, so the engine double blanks the element it holds the way `mpegts.js` does on detach. One mounts the
preview and switches FLV → MP4: the element the MP4 plays on must be a different node, and it must still
carry its `src` after the old player's teardown has run. The other is the negative control — the same
surface, same engine, same teardown, without the key — and it must end with the `src` blanked. Drop the key
from `VideoPreview` and only the first one fails; drop the engine's blanking and only the control fails.
The other `video-preview` suite still renders the same component statically; both are kept because they
fail for different reasons.

`node src/components/fileBrowserLinks.test.cjs` → 10 pass, 0 fail, counted separately because
it lives under `src/`.

Other checks:

| Command | Result |
| --- | --- |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | exit 0, no diagnostics |
| `node node_modules/eslint/bin/eslint.js .` | exit 0 — 0 errors, 0 warnings (the former `import/no-anonymous-default-export` warning is gone: `eslint.config.mjs` now exports a named `config`) |
| `next build --webpack`, unrestricted shell, committed config | **exit 0** — `Finished TypeScript in 3.1s`, `Compiled successfully in 2.7s`, 13 page routes, 16 prerendered pages (8 locales × `404`/`500`), `.next/BUILD_ID` written |

The build needs one child process for its TypeScript step, so under the default restricted sandbox it stops at
`Running TypeScript ... spawn EPERM` with exit 1 — a limit of that sandbox, not a failing build. Re-run in a
shell where `fork` is permitted, with no change to the tree or to `next.config.js`, it completed at exit 0 and
wrote a real `.next`. The two route handlers and the new module therefore have been through a production build,
and `tests/build-artifact-ssr.test.mjs` passed 7 of 7 against that output.

No background process was left behind: the job list is empty and every server the tests start
is closed in the same run.

## Not verified

- **The tenant's own behaviour.** Whether a real Microsoft 365 drive answers `/content` with
  a 302 for the item that triggered the report, and why that item omitted
  `@microsoft.graph.downloadUrl` in the first place. Both suites prove the code path, not
  the tenant.
- **A browser following the 302.** The tests stop at the URL handed back; the redirect the
  browser then performs, and whether the preauthenticated link's short lifetime is long
  enough, were not observed.
- **The 10 s abort in production.** `DOWNLOAD_TIMEOUT_MS` bounds the request, but the suite
  asserts the classification of an abort, not the expiry of the real timer.
- **A deployed Worker.** Cloudflare's `fetch` is the platform's, not Node's; that a
  `redirect: 'manual'` response arrives with a readable `Location` there is documented
  behaviour (and is why the code is written this way) but was not observed on this host.
- **The real route under load.** The < 4 MiB proxy branch is asserted against a double; no
  real stream was piped.
