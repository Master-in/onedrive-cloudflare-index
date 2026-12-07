# Deploying to Cloudflare Workers (OpenNext)

**Status: the repository builds a Workers artifact and packages it without errors; nothing has been sent to
Cloudflare.** The Next.js upgrade that the previous version of this document called a blocker has landed —
this repository now runs Next.js 16.5.0 with `@opennextjs/cloudflare` 1.20.20 and wrangler 4.171.0 in the
lockfile. What is verified and what is not is separated below, because the two are easy to confuse.

| Tier | Claim | Evidence |
| --- | --- | --- |
| Verified, full — no build involved | The 13 files under `tests/` pass 82 of 82 assertions, and `src/components/fileBrowserLinks.test.cjs` passes 4 of 4 separately; `tsc --noEmit` exit 0; `eslint .` exit 0 with 0 errors and 1 standing warning | commands and exit codes in [Current local checks](#current-local-checks) |
| Verified, historical only — the `next build` run | `next build --webpack` exited 0 with 13 pages, but **that run used `workerThreads: true`**, the config that broke Workers Builds | the committed config is different and has not been built on this host — see [Current local checks](#current-local-checks) |
| Verified, with local scaffolding | `opennextjs-cloudflare build` produces `.open-next/worker.js` + `.open-next/assets` (317 files), server functions bundled | build log, see [How the build ran here](#how-the-build-ran-here) — on Windows this needed temporary, uncommitted scaffolding |
| Verified, with local scaffolding | `wrangler deploy --dry-run` reads the real `wrangler.jsonc`, resolves both bindings, and reports the upload size | dry-run log, see [Package size](#package-size) |
| Verified, with local scaffolding | The built artifact actually serves requests inside `workerd` (8 locales, static assets, API routes) | route table below — a bare `workerd` binary behind a hand-written service config (custom `ASSETS` service, `NEXT_PRIVATE_MINIMAL_MODE=1`), **not** `pnpm preview` and **not** Cloudflare |
| **Not verified** | Any Cloudflare account: no Worker, no bucket, no secret, no deployment | — |
| **Not verified** | `opennextjs-cloudflare preview`, `wrangler dev`, and the Workers Builds pipeline on this machine | attempts failed for host reasons, see [What is not verified](#what-is-not-verified) |
| **Not verified** | That the committed `workerThreads: false` fix carries a Workers Builds run to completion | the failure it addresses and the reasoning are under [Why `workerThreads` is pinned off](#why-workerthreads-is-pinned-off); the authoritative result is the next dashboard build or a `worker-smoke` run |
| **Not verified** | That the Workers Builds project is configured to run this repository's scripts at all | the run in the log executed `pnpm run build`, not `pnpm run build:worker` — see [Deploying from the dashboard](#deploying-from-the-dashboard-workers-builds) |

Nothing below should be read as "I deployed it and it worked".

## Current local checks

Run in this working tree on Node 24.20.0 / pnpm 8.15.9, after the Next.js 16.5.0 migration. These are the
numbers the table above cites. They supersede the pairing of "18/18 pages, 42/42 tests" that an earlier
version of this page quoted from [docs/verification.md](verification.md): that document is the record of a
previous pass (7 suites, 42 assertions) and no longer describes this tree.

| Command | Result |
| --- | --- |
| `pnpm run build` (`next build --webpack`) | **exit 0, historical** — measured while `workerThreads` was still `true`, i.e. not the committed config. The route table listed 13 pages plus the `/_app` entry: `/404` prerendered, the other twelve server-rendered because every page reaches for `getServerSideProps`. `Compiled successfully in 7.0s` |
| `pnpm exec tsc --noEmit` | **exit 0**, no diagnostics |
| `eslint .` — the command `pnpm run lint` runs | **exit 0, 0 errors, 1 warning** — `import/no-anonymous-default-export` in `eslint.config.mjs`. Run here as `node node_modules/eslint/bin/eslint.js .` because this sandbox denies the child-process spawn `pnpm` needs; same CLI, same arguments, same working directory |
| 13 files under `tests/`, `node <file>` one at a time | **82 assertions, 82 pass, 0 fail** — 7 api-errors, 12 backend-compatibility, 5 build-artifact-ssr, 9 directory-error-state, 7 directory-fetch-to-render, 6 frontend-render, 4 hooks-hydration, 6 i18n-locales, 1 navbar-hydration, 8 next-config-worker-threads, 5 oauth-setup, 4 preview-client-boundary, 8 worker-runtime-boundary |
| `node src/components/fileBrowserLinks.test.cjs` | **4 assertions, 4 pass, 0 fail** — listed separately: it lives in `src/`, not in `tests/`, so it is not counted in that total |

Two caveats about how those were obtained, because both are easy to misread:

- The test files must be run **one at a time** here. `node --test tests/` fails with `Error: spawn EPERM`
  from the runner's own child-process spawn — a restriction of this development sandbox, not a failing
  assertion. On an ordinary machine `node --test tests/` runs the same files.
- **No build has been run against the committed config.** The exit 0 above belongs to the earlier
  `workerThreads: true` tree; this host refuses to spawn child processes, so the current config cannot be built
  here at all. Everything that needs no build — the 82 assertions, `tsc`, `eslint`, and the workflow's YAML —
  was re-run after every source change described on this page.
- The lint row is unaffected by the local scratch tree now. `eslint.config.mjs` ignores the root-level
  verification artifacts (`.dsh-*`, `.dsh-*/**`, `.frozen-check/**`, `.npm-cache/**`, `.npm-cache-tmp/**`)
  alongside `.next`/`.open-next`/`.wrangler`, which is what removed the former `7 errors` that all came from
  `.dsh-tmp/dryrun3/worker.js`. Those paths are git-ignored too, but the rules are explicit and narrow —
  application, test, and configuration sources are never excluded, so a real error cannot hide behind them.

Why the counts differ from the older record: the page count fell because no route is statically generated in
this fork (i18n plus per-request Graph calls), and `tests/` grew from 7 files to 13. Every number above was
summed from the individual files' own output — 82 assertions inside `tests/`, plus 4 in
`src/components/fileBrowserLinks.test.cjs`, which earlier records folded into a single total. That is why 82
and 4 are stated separately instead of one round aggregate; no file in this repository sums to the "65" that
appeared in review notes, and none of them should be quoted as a total without re-running.
`tests/smoke/worker-preview.mjs` is a fourth kind of check: not a `node:test` file and not counted above, it is
the HTTP contract the `worker-smoke` workflow runs against a live `wrangler dev` on loopback.

## Toolchain actually installed

Read from `package.json` and `pnpm-lock.yaml`, not from memory:

| Component | Version | Where it is pinned |
| --- | --- | --- |
| Node.js | 24.20.0 | `.nvmrc`; `package.json` requires `>=22.12.0`, which is also wrangler 4.171.0's floor |
| pnpm | 8.15.9 | `packageManager` |
| Next.js | 16.5.0 | `dependencies.next`, exact |
| `@opennextjs/cloudflare` | 1.20.20 | `devDependencies`, exact (no caret) — `pnpm-lock.yaml:147` records `1.20.20(next@16.5.0)(wrangler@4.171.0)` |
| `wrangler` | 4.171.0 | `devDependencies`, `^4.171.0` — resolves to `wrangler@4.171.0` in the lockfile |
| `@opennextjs/aws` | 4.2.2 | transitive, via the adapter |

The adapter's peer ranges at this version: `next ">=15.5.29 <16 || >=16.4.5"`, `wrangler "^4.148.0"`,
`rclone.js "^0.6.6"` (optional). Next 16.5.0 satisfies the second alternative; wrangler 4.171.0 satisfies
`^4.148.0`. That is why the install resolves without `--force`.

## Scripts

`package.json` exposes the adapter as three independent scripts rather than the adapter's documented
compound form:

```json
"build:worker": "opennextjs-cloudflare build",
"preview": "opennextjs-cloudflare preview",
"deploy": "opennextjs-cloudflare deploy"
```

The difference matters:

- `pnpm run preview` does **not** build. It populates the cache and serves whatever is already in
  `.open-next/`, so the sequence is `pnpm run build:worker && pnpm run preview`. The adapter docs show
  `"preview": "opennextjs-cloudflare build && opennextjs-cloudflare preview"`; this repository keeps the two
  steps apart so CI can build once and preview/deploy the same artifact.
- There is **no `cf-typegen` script**. `cloudflare-env.d.ts` is git-ignored; if you want typed bindings,
  run `pnpm exec wrangler types --env-interface CloudflareEnv cloudflare-env.d.ts` once.
- Use `pnpm run deploy`, not `pnpm deploy`. `pnpm deploy` is a **built-in pnpm command** that copies a
  package into a target directory; it will not run this script.
- Prefer the adapter's CLI over `wrangler` directly. `build` compiles Next.js and rewrites the output for
  the Workers runtime; `preview` and `deploy` populate the cache, then hand off to wrangler.

## Why `workerThreads` is pinned off

The first real Workers Builds run — the Cloudflare dashboard pipeline, building this repository — failed after
the Next.js compile, which is the one failure mode a local `next build` on an ordinary machine never shows:

```
✓ Compiled successfully in 10.7s
Collecting page data using 1 worker ...
Error [ERR_WORKER_INVALID_EXEC_ARGV]: Initiated Worker with invalid NODE_OPTIONS env variable:
--use-openssl-ca is not allowed in NODE_OPTIONS
```

The chain, every link read from the installed packages rather than guessed:

- That build ran with `NODE_OPTIONS=--use-openssl-ca` — the log names the flag, and nothing more about the
  build machine is claimed here. Node's main process accepts it.
- Next.js copies the parent's `NODE_OPTIONS` into every build worker's environment
  (`next/dist/lib/worker/index.js`, `buildWorkerEnv`: `env.NODE_OPTIONS = formatted.nodeOptions`).
- With `experimental.workerThreads` enabled those workers are `worker_threads`, and Node refuses the flag
  inside one (`next/dist/lib/worker/worker-pool.js`, `_spawnWorker` → `_createThread` → `_newThread`). The
  retry that drops rejected flags only recovers flags that arrived through `process.execArgv`, so a flag that
  came in through `NODE_OPTIONS` cannot be recovered and the build stops there.
- With `workerThreads` off, the same workers are child processes (`child_process.fork`), where the identical
  `NODE_OPTIONS` is legal.

The fix is therefore committed configuration, not a build variable: `next.config.js` sets
`experimental.workerThreads: false`, which is also Next.js' own default (`config-shared.js`), written out
explicitly so it is not switched back on later. Nothing has to be set in the dashboard, and `pnpm run
build:worker` takes the same path on Linux, on macOS, and in Workers Builds.

`tests/next-config-worker-threads.test.mjs` holds that in place — 8 assertions, none of which needs a build.
It evaluates `next.config.js` in a VM sandbox and checks that the config leaves `NODE_OPTIONS` untouched, keeps
`workerThreads: false`, sets neither of the two removed overrides, and preserves `i18n`, `trailingSlash` and
`reactStrictMode`. The pre-fix config from HEAD is replayed through the same guard in memory, so the guard is
shown to reject `workerThreads: true` — without editing the working tree to prove it. The workflow half checks
that `worker-smoke` runs that file *before* the build, builds with `NODE_OPTIONS=--use-openssl-ca`, and adds
neither `NODE_OPTIONS` nor `NEXT_PRIVATE_MINIMAL_MODE` to the preview. The last assertion is the mechanism
itself: a worker opened with that flag in its env must be rejected with `ERR_WORKER_INVALID_EXEC_ARGV`, and a
Node that accepts it makes the test *skip*, never silently pass.

Two neighbours of this setting were deleted in the same commit: `useTypeScriptCli: false` and
`webpackBuildWorker: false`. Neither is a Next.js default — both were set during the Windows migration, on a
host that could not run the `tsc` CLI path or fork a webpack build worker (`next/dist/build/index.js`,
`useBuildWorker`) — and neither is related to this failure, so the config now returns to the framework defaults.
The regression test asserts they stay absent: re-adding either would be a silent behavioural change, not a fix.

## What is checked in

| File | Purpose |
| --- | --- |
| `wrangler.jsonc` | Worker definition: name, entry, static assets, self-reference binding, observability. No `account_id` — the account is resolved at deploy time, so nothing here pins one. |
| `open-next.config.ts` | Adapter configuration. Deliberately empty (`defineCloudflareConfig()`): no incremental cache is configured because no R2 bucket exists, and adding `r2IncrementalCache` without a bucket breaks `preview`. |
| `public/_headers` | Static-asset cache policy, copied into `.open-next/assets` by the build. |
| `.dev.vars.example` | Local Worker env template: only `NEXTJS_ENV=development`. The real `.dev.vars` is git-ignored. |
| `tests/next-config-worker-threads.test.mjs` | Static guard, run first in CI: evaluates `next.config.js` in a VM sandbox (no build, no child process), replays the pre-fix config from HEAD as a negative control, and asserts the workflow still builds under the recorded `NODE_OPTIONS`. |
| `.github/workflows/worker-smoke.yml` | Linux, read-only CI: that guard, then the committed `build:worker` → dry-run → `wrangler dev` → HTTP contract check. The build step carries `NODE_OPTIONS=--use-openssl-ca`, the flag the failing Workers Builds run had, so it fails the way that build did instead of passing quietly. |
| `tests/smoke/worker-preview.mjs` | The contract the workflow asserts over loopback: `/` and `/zh-CN/` as `text/html` with a matching `lang`, a real `/_next/static/*.js` taken from the served document, and `/api/?path=/` as a clean `503 setup-incomplete` JSON that echoes no secret. |
| `.gitignore` | `/.open-next/`, `/.wrangler/`, `.dev.vars`, `cloudflare-env.d.ts`. |

`wrangler.jsonc` in full:

```jsonc
{
  "$schema": "./node_modules/wrangler/config-schema.json",
  "name": "onedrive-vercel-index",
  "main": ".open-next/worker.js",
  "upload_source_maps": true,
  "compatibility_date": "2026-12-07",
  "compatibility_flags": ["nodejs_compat", "global_fetch_strictly_public"],
  "assets": { "directory": ".open-next/assets", "binding": "ASSETS" },
  "services": [
    { "binding": "WORKER_SELF_REFERENCE", "service": "onedrive-vercel-index" }
  ],
  "observability": { "enabled": true }
}
```

Flag decisions:

- `nodejs_compat` is not optional. `ioredis` needs `node:net`/`node:tls`
  (`src/utils/odAuthTokenStore.ts`), and Next.js itself expects Node APIs. With `compatibility_date` at or
  after 2026-08-04 the flag is already the default — the `workerd` run below logged exactly that — but it is
  kept explicit so the config stays correct if the date is moved back.
- `global_fetch_strictly_public` is safe here because every outbound request targets a public host
  (`login.microsoftonline.com`, `graph.microsoft.com`). It refuses private-address fetches outright.

## The two artifacts, and why they are not one thing

`opennextjs-cloudflare build` writes two separate trees, and both are deployed — but they travel by
different routes:

- **Worker entry** — `.open-next/worker.js` (2216 bytes as built). It is a thin dispatcher: skew-protection
  check, `/cdn-cgi/image`, `/_next/image` (trailing-slash aware), the middleware handler, then a dynamic
  `import("./server-functions/default/handler.mjs")` for everything else. It also exports the three Durable
  Object classes `DOQueueHandler`, `DOShardedTagCache`, `BucketCachePurge`. `main` in `wrangler.jsonc`
  points here; it never exists in a fresh checkout, only after a build.
- **Static assets** — `.open-next/assets/` (317 files: `BUILD_ID`, `_headers`, `_next/static/**`,
  `locales/**`, `images/**`, `icons/**`). These are uploaded as **Workers Static Assets attached to the same
  Worker** through the `assets` block, not as a separate Pages project and not to a bucket. The `ASSETS`
  binding is what the Worker reads them through.
- **Server functions** — `.open-next/server-functions/` (3081 files) is bundled *into* the Worker upload by
  wrangler; it is not a third deploy target.

So "separate deployment" means separate directories with separate upload paths inside one Worker version, not
two Cloudflare resources. Anything that expects a Pages-style `pages_build_output_dir` will not work with
this layout.

## Worker name, and matching it to the dashboard project

`name` in `wrangler.jsonc` (`onedrive-vercel-index`) is the deploy target **and** the string
`WORKER_SELF_REFERENCE.service` must equal it. The Worker calls itself through that binding for on-demand
revalidation and ISR re-renders; a mismatch fails at runtime, not at deploy time.

Practical consequences:

- If you create the Worker by importing a repository, whatever name the dashboard assigns must equal `name`.
  If the name is taken, change **both** `name` and `services[0].service` in the same commit.
- A terminal `pnpm run deploy` creates or updates the Worker named `onedrive-vercel-index` in the currently
  authenticated account. It does not rename an existing project, and it will not reuse a Pages project.
- Two Workers cannot share a name in one account. Renaming the Worker after the fact also invalidates the
  `WORKER_SELF_REFERENCE` binding until the config is updated.

## How the build ran here

`pnpm run build:worker` was executed on Windows 11 with Node 24.20.0. The log records:

```
WARN OpenNext is not fully compatible with Windows
Next.js version         : 16.5.0
@opennextjs/cloudflare  : 1.20.20
@opennextjs/aws         : 4.2.2
workerd compatibility   : 2026-12-07
WARN Skipping Next.js build
Worker saved in .open-next/worker.js
```

**That run was not stock.** Completing it on this host required a temporary Node module-loader that patched
three things inside the adapter — the traced-file copy step (pnpm's symlinked layout leaves junctions that
`copyTracedFiles` drops), and two esbuild externals for native/wasm packages (`sharp`, and the uninstalled
optional `@next/safe-image-optimization-wasm32`) that cannot run in `workerd` anyway. The loader and its
stubs live in a git-ignored scratch directory, are **not part of this repository**, and are **not a step you
should follow**. The log lines `[dsh] patched …` are that scaffolding talking, and they are the reason the
earlier statement "the adapter has never run here" no longer applies.

What this means for a real deployment: **build in WSL, a Linux VM, or CI (Workers Builds is Linux).** Upstream
states that OpenNext works on Windows but that full Windows support is not guaranteed, because Next.js' own
tooling has Windows problems. If a stock Linux build fails in the same places, the fix belongs in the
adapter's file-tracing, not in this repository's config — and the failure mode to expect is a traced-file
copy error or an esbuild resolution error for `sharp`, both of which happen after Next.js has already
compiled successfully.

## Package size

`wrangler deploy --dry-run` (wrangler 4.171.0, real `wrangler.jsonc`, no Cloudflare account) reports:

```
✨ Read 338 files from the assets directory ...\.open-next\assets
Total Upload: 15558.24 KiB / gzip: 3756.72 KiB
env.WORKER_SELF_REFERENCE (onedrive-vercel-index) Worker
env.ASSETS                        Assets
```

- The 338 files are the assets directory plus the entries wrangler adds; the 317 figure above counts
  `.open-next/assets` alone. Both numbers are normal, and both are far below the static-asset limits
  (20,000 files per Worker version on Free, 100,000 on Paid; 25 MiB for any individual asset).
- **The size limit that applies is 64 MiB of *uncompressed* bundle, and it is the same on Free and Paid.**
  Cloudflare's limits page states it directly: "Worker size (uncompressed) 64 MiB / 64 MiB" and "There is no
  compressed size limit. Only the uncompressed bundle size counts." The `Total Upload` figure wrangler
  prints — 15558.24 KiB ≈ 15.2 MiB here — is that uncompressed number; the `gzip: 3756.72 KiB` on the same
  line is informational. At 15.2 MiB this artifact sits at roughly a quarter of the 64 MiB limit on either
  plan. Nothing about this reading requires a paid plan, and no size check can be predicted to fail.
- Two `direct-eval` warnings are emitted from `handler.mjs` (esbuild refusing to bundle a runtime eval in a
  dependency). They are warnings; the upload proceeds.

Two honest limits on this evidence: the dry-run numbers come from wrangler 4.171.0 on 2026-12-07 and will
move with any dependency bump, and a dry-run never contacts Cloudflare, so no account-side check (quota,
name collision, startup time) has been exercised.

Reproduce without touching an account — from a shell that is allowed to spawn child processes (wrangler
forks one for its esbuild step, so a locked-down sandbox fails here with `Error: spawn EPERM` before any
configuration is read):

```bash
pnpm run build:worker
pnpm exec wrangler deploy --dry-run
```

## What the built Worker actually serves

The artifact was served by a bare `workerd` binary against `.open-next/` on Node 24.20.0 (port 8855), and
probed over HTTP. This exercises real Workers semantics — the V8 isolate, the compatibility flags, static
assets, and the server-function bundle — but it is **not** `pnpm preview` (which additionally runs the
adapter's cache population and wrangler's dev proxy) and **not** a Cloudflare deployment.

Read the table with its harness in mind. `workerd serve` was given a hand-written service config rather than
the repository's `wrangler.jsonc`, because wrangler itself could not start on this host. That config differs
from the real deployment in two ways that matter:

- It declares `ASSETS` as a second, **separate service** over `.open-next/assets` instead of the `assets`
  block in `wrangler.jsonc`. The binding name is the same, so the Worker code path is the same, but this is a
  simulation of Workers Static Assets, not the real thing.
- The server-function entry ran with `NEXT_PRIVATE_MINIMAL_MODE=1` set, and the compatibility date was
  `2026-12-07` with `nodejs_compat` implicitly on (the runtime logged that the flag became the default as of
  2026-08-04).

So the results below prove the bundle loads, routes, renders all eight locales, and returns the app's own
`setup-incomplete` 503 on data routes when no secret exists. They do **not** prove that the default
repository configuration deploys as-is, and they say nothing about Cloudflare's asset-serving behaviour under
load or about the R2/DO paths.

| Request | Status | Notes |
| --- | --- | --- |
| `/` | 200 `application/json` | root redirect target; JSON, not HTML |
| `/en/ /zh-CN/ /de-DE/ /es/ /hi/ /id/ /tr-TR/ /zh-TW/` | 200 `text/html` ×8 | all eight locales render; `Cache-Control: private, no-cache, no-store` (SSR, not cached) |
| `/_next/static/chunks/1764-*.js`, `/_buildManifest.js` | 200 | asset serving through the `ASSETS` binding |
| `/icons/`, `/favicon.ico` | 200 | public assets |
| `/api/`, `/api/raw/`, `/api/name/test/`, `/api/thumbnail/` | **503** | `setup-incomplete` — no `MS_CLIENT_SECRET`/`REDIS_URL` in this run. Expected, see below |
| `/api/search/` | 200 | needs no credentials |
| `/api/item/` | 400 | missing params, route reachable |
| `/onedrive-vercel-index-oauth/step-1/` | 200 `text/html` | authorisation wizard renders |
| `/some-folder/` | 200 `text/html` | catch-all route `src/pages/[...path].tsx` works |
| `/404` | 404 `text/html` | error page |

The locale half is the important one: it is the evidence that the i18n rework works on Workers. Locale JSON
is no longer read from disk at request time — `src/utils/i18nServer.ts` builds the page props from
`src/utils/i18nResources.ts`, which imports the eight `public/locales/*/common.json` files at build time.
Nothing under `src` touches `node:fs` for translations, which is why `nodejs_compat`'s virtual filesystem
is not on the critical path for page rendering.

## Environment variables

The app reads six names plus one optional prefix:

| Variable | Read at | Where it must live |
| --- | --- | --- |
| `NEXT_PUBLIC_MS_CLIENT_ID` | `config/api.config.js` — inlined into the browser bundle | **Build** variables and secrets, and runtime |
| `NEXT_PUBLIC_MS_REDIRECT_URI` | same | **Build**, and runtime |
| `NEXT_PUBLIC_MS_TENANT_ID` | same; falls back to `common` | Build, only if a single tenant is wanted |
| `NEXT_PUBLIC_USER_PRINCIPLE_NAME` | `config/site.config.js`, `src/pages/api/oauth.ts` | Build, and runtime (the API route reads it server-side) |
| `MS_CLIENT_SECRET` | `src/utils/graphOAuth.ts`, `src/pages/api/oauth.ts` | **Runtime secret only** — never `NEXT_PUBLIC_*` |
| `REDIS_URL` | `src/utils/odAuthTokenStore.ts` | **Runtime secret only** |
| `KV_PREFIX` | `config/site.config.js` | Optional; must match the keys already in Redis |

`NEXT_PUBLIC_*` values are inlined at build time, so a value present only in the runtime environment
produces a bundle that talks to the wrong app registration. That is the reason Workers Builds has a separate
"Build variables and secrets" section:

- **Build variables and secrets** (dashboard → the Worker → Settings → Build) — consumed by the
  `pnpm run build:worker` that Workers Builds runs. `NEXT_PUBLIC_*` belong here.
- **Runtime variables and secrets** (dashboard → the Worker → Settings → Variables and Secrets, or
  `wrangler secret put`) — read by the deployed Worker. `MS_CLIENT_SECRET` and `REDIS_URL` belong here.
  Secrets cannot be read back once created; losing one means rotating it in Entra or Upstash.
- A terminal deploy **overwrites** dashboard-set variables unless `--keep-vars` is passed:
  `pnpm run deploy -- --keep-vars`. The flag does reach wrangler: the adapter registers
  `deploy [args..]` and forwards unrecognised arguments to `wrangler deploy`
  (`@opennextjs/cloudflare/dist/cli/commands/deploy.js` → `utils.js`, `getWranglerArgs`), and wrangler
  4.171.0 defines `--keep-vars`. Without it, every variable set in the dashboard is replaced by what the
  deploy command carries.
- Locally, put them in Next.js `.env` files rather than `.dev.vars`; they are then visible to both
  `next dev` and `wrangler dev`. `.dev.vars` only needs `NEXTJS_ENV` to select which `.env.<name>` loads
  (`production` when unset).

## Deploying from the dashboard (Workers Builds)

1. **Entra first.** In the app registration add the Worker's callback URL `https://<worker-host>/api/oauth`
   as a redirect URI and keep the SPA/web platform settings intact. The in-app wizard at
   `/onedrive-vercel-index-oauth/step-1` is unchanged by this migration and still writes tokens to Redis.
   `config/api.config.js` defaults the redirect to `http://localhost`, so `NEXT_PUBLIC_MS_REDIRECT_URI`
   must be set to the deployed URL.
2. **Create the Worker.** Workers & Pages → Create → Workers → **Import a repository**, authorise, pick the
   branch.
3. **Build settings.** Workers Builds runs a build command, then a deploy command. Its default deploy command
   is `npx wrangler deploy`, which bypasses the adapter and must be replaced:

   | Field | Value |
   | --- | --- |
   | Build command | `pnpm run build:worker` |
   | Deploy command | `pnpm run deploy` |
   | Root directory | repository root |
   | Node version | 22.12.0 or newer; set a `NODE_VERSION` build variable if the image default is older. `.nvmrc` says 24.20.0 |

   These are this repository's own `package.json` scripts, so the dashboard and a terminal deploy run the same
   command. Do **not** leave the dashboard defaults: the recorded failing build log shows
   `Executing user build command: pnpm run build` — that is `next build`, which produces `.next/` and never
   `.open-next/worker.js`, so whatever was deployed could not be the Worker this repository describes.

   The Worker name the dashboard assigns must equal `name` in `wrangler.jsonc`, because
   `WORKER_SELF_REFERENCE` resolves by name.
4. **Build variables and secrets.** Add the `NEXT_PUBLIC_*` values. Without them the build still succeeds but
   produces a bundle pointing at `http://localhost` and the wrong client id.
5. **Runtime variables and secrets.** Add `MS_CLIENT_SECRET` and `REDIS_URL` as **secrets**. `REDIS_URL`
   must be the TCP form (`rediss://…:6379`); the HTTP REST endpoint is not what `ioredis` speaks.
6. **Deploy.** The build log must end with wrangler uploading `.open-next/worker.js` and the asset count from
   `.open-next/assets`. Compare the printed `Total Upload` against the 64 MiB uncompressed limit — see
   [Package size](#package-size). What fails here, in practice, is a name that does not match the configured
   Worker or a binding that cannot be resolved, not the bundle size.
7. **Smoke test, in this order.** `/api` returns a listing (proves Graph + Redis), `/de` and `/zh-CN` return
   translated pages, then `/onedrive-vercel-index-oauth/step-1` completes a full authorisation round trip.
   `/_next/image` is expected to fail until image optimisation is configured — see below.
8. **Custom domain.** Settings → Domains & Routes. Adding the route changes the callback URL, so update Entra
   and `NEXT_PUBLIC_MS_REDIRECT_URI` together.

Rollback: Workers & Pages → Deployments → "Rollback". This setup writes nothing durable except the Redis keys
the app already owns, so a rollback needs no cleanup.

## Replacing the old deploy command

Before the migration this repository had no deploy script at all — deployment was the Vercel Git integration
building on push, and no `vercel`/`npx vercel` command was ever checked in. What changes:

| Before | Now |
| --- | --- |
| push to the connected branch → Vercel built and hosted | push to the connected branch → Workers Builds runs `opennextjs-cloudflare build`, then `opennextjs-cloudflare deploy` |
| no local deploy command | `pnpm run build:worker && pnpm run deploy` (or `pnpm run deploy -- --keep-vars`) |
| `pnpm run start` served the built app | still valid for `next start` locally, but it does **not** prove anything about Workers — it runs the Node build |
| — | `pnpm run preview` for a local Workers run, after `pnpm run build:worker` |

Two traps: `pnpm deploy` is a pnpm built-in and must be written `pnpm run deploy`; and `next start` on
`.next/` is a different artifact from the one Cloudflare serves, so a green `next start` is not a Workers
smoke test.

## Checking the setup without any real secret

Everything below runs offline, needs no Cloudflare account, and is the fastest way to tell a config mistake
from a missing credential:

1. `node tests/next-config-worker-threads.test.mjs`, then `NODE_OPTIONS=--use-openssl-ca pnpm run
   build:worker` — the test runs in under a second and fails if `next.config.js` drifts back. The build must end
   with `Worker saved in .open-next/worker.js`. Prefix the variable because the recorded Workers Builds run had
   it and it used to stop the build right after a successful compile — see
   [Why `workerThreads` is pinned off](#why-workerthreads-is-pinned-off). Drop the prefix to confirm the build
   also passes without it.
2. `pnpm exec tsc --noEmit` and `eslint .` (what `pnpm run lint` runs) — both must exit 0. `tsc` is silent;
   `eslint` is expected to keep one standing warning, `import/no-anonymous-default-export` on the config file
   itself, and no errors. `open-next.config.ts` stays out of `tsconfig.json` on purpose: it imports a package
   that a bare checkout may not have installed. If ESLint starts reporting errors inside a build output
   directory, add a narrow ignore for that directory rather than changing the sources — that is how the
   root-level scratch artifacts (`.dsh-*`, `.frozen-check/**`, `.npm-cache/**`) are handled in
   `eslint.config.mjs`.
3. `pnpm exec wrangler deploy --dry-run` — proves wrangler parses `wrangler.jsonc`, resolves
   `WORKER_SELF_REFERENCE` and `ASSETS`, and reports an upload size. A missing `main`, a bad
   `compatibility_date`, or a name mismatch surfaces here. It needs a shell that can spawn a child process.
4. Serve the artifact and probe it (the `workerd` harness described under
   [What the built Worker actually serves](#what-the-built-worker-actually-serves)). With no secrets
   configured, the expected results are exactly the ones in the route table: eight locales at 200
   `text/html`, static assets at 200, and `503` with
   `"error": "The server is not configured for OneDrive yet."` on `/api`, `/api/raw/*`, `/api/name/*`,
   `/api/thumbnail/*`. That 503 comes from `src/utils/apiErrors.ts` mapping `DataPlaneError('setup-incomplete')`,
   so it means *the route loaded and correctly found no configuration* — a genuine routing or bundling
   failure looks completely different (500, or a module resolution error at startup).
5. If the 503s do not appear and the routes return 500 instead, the bundling is at fault: check that
   `nodejs_compat` survived in `wrangler.jsonc` and that `compatibility_date` was not moved before
   2024-09-23.

## What is not verified

- **Nothing has been deployed.** No account was touched, no secret was set, no DNS record was created.
- **`opennextjs-cloudflare preview` and `wrangler dev` were not observed working on this host.** Attempts
  failed for host reasons (process spawning restrictions in the development sandbox, and the adapter's
  Windows caveat); the successful artifact was produced by the scaffolding described above and served by a
  bare `workerd`. A stock Linux run is still the one to trust. The same restriction applies to the dry-run
  above: re-running `wrangler deploy --dry-run` in a normal shell here still exits 1 with `Error: spawn
  EPERM` raised inside `wrangler/bin/wrangler.js`, with no Cloudflare configuration involved.
- **`ioredis` over TLS on Workers.** `node:net` maps to `cloudflare:sockets` and can open TCP, but Workers'
  TLS support is documented as partial and every reachable Redis offering requires TLS. A failure shows up as
  `storage-unavailable` from `src/utils/odAuthTokenStore.ts`, not as a build error. Verify with a real
  `REDIS_URL`; the alternative is swapping `ioredis` for an HTTP-based Upstash client, which touches
  `src/utils/odAuthTokenStore.ts` and is out of scope here.
- **`/_next/image`.** The app uses `next/image` with local files (`src/components/Navbar.tsx`,
  `src/components/DownloadBtnGtoup.tsx`, the three oauth step pages) and `next.config.js` has no image
  configuration. The built worker routes `/_next/image` and `/cdn-cgi/image` calls itself, so requests are
  handled — but optimising requires either `"images": { "binding": "IMAGES" }` in `wrangler.jsonc` (prepared
  as a comment; Cloudflare Images is billed) or a custom `/cdn-cgi/image/` loader. Neither is configured.
- **`next.config.js` has no `initOpenNextCloudflareForDev()`.** That helper is only needed for `getCloudflareContext()`
  during `next dev`; this app does not use it. Adding it is optional and requires editing `next.config.js`.
- **Real tenant, real Graph, real Redis, browser viewports, interactive states** — unchanged from
  [docs/verification.md](verification.md), which lists them as not covered.
- **Whether `workerThreads: false` is enough.** The failure is reproduced and explained, and the config value
  is Next.js' own default, but no Workers Builds run has yet been observed to go through it end to end. What
  `NODE_OPTIONS=--use-openssl-ca pnpm run build:worker` does on Linux in the `worker-smoke` workflow is the
  nearest local proxy for that pipeline.
- **Version drift.** 1.20.20 / 4.171.0 are today's resolutions. The adapter's `next` peer moves with every
  Next.js security release; re-check `pnpm info @opennextjs/cloudflare peerDependencies` before upgrading.

## Why not `@cloudflare/next-on-pages`

That adapter builds for the Edge runtime only. This app is Node-only in both directions — a TCP Redis client
and Next.js' own Node expectations — and no route declares `export const runtime = 'edge'` (checked across
`src`). The Edge runtime would reject `node:net` at build time. Cloudflare's own framework guide also points
new projects at vinext and notes that wrangler's automatic configuration uses vinext for Next.js, which is
why every Workers file here is checked in by hand and configured explicitly.

## Sources

- `@opennextjs/cloudflare` metadata (versions, `peerDependencies`, publish dates):
  <https://registry.npmjs.org/@opennextjs/cloudflare>.
- Adapter overview, support matrix, Windows caveat: <https://opennext.js.org/cloudflare>.
- Worker/plan limits, including `Worker size (uncompressed) 64 MiB` on Free and Paid, "There is no compressed
  size limit", and the static-asset file counts and per-file size:
  <https://developers.cloudflare.com/workers/platform/limits/>.
- Adapter get-started, CLI, environment variables, image optimisation, develop/deploy:
  <https://opennext.js.org/cloudflare/get-started>, <https://opennext.js.org/cloudflare/cli>,
  <https://opennext.js.org/cloudflare/howtos/env-vars>, <https://opennext.js.org/cloudflare/howtos/image>,
  <https://opennext.js.org/cloudflare/howtos/dev-deploy>.
- Cloudflare framework guide (vinext is the automatic path; OpenNext must be configured manually; the
  `wrangler.jsonc` shape; `nodejs_compat` requirement):
  <https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/>.
- Workers Builds — build command / deploy command split and build-time variables:
  <https://developers.cloudflare.com/workers/ci-cd/builds/configuration/>.
