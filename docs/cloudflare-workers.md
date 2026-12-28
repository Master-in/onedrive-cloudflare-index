# Deploying to Cloudflare Workers (OpenNext)

**Status: the supplied Workers Builds run built and uploaded this repository's artifact, and the deploy step
then failed at the API; nothing here covers a version Cloudflare accepted.** On 2026-12-07 the real Linux
pipeline ran `pnpm run build:worker`,
compiled, saved `.open-next/worker.js`, uploaded all 314 static assets — and Cloudflare's API then rejected the
version with **error 10143**, because `WORKER_SELF_REFERENCE` still named `onedrive-vercel-index` while the
build system had overridden the Worker name to `onedrive`. Both names in `wrangler.jsonc` are now `onedrive`,
and `tests/worker-deploy-config.test.mjs` holds them together; **no run since that change is reported here**.
What is verified and what is not is separated below, because the two are easy to confuse.

| Tier | Claim | Evidence |
| --- | --- | --- |
| Verified in the real pipeline | Workers Builds runs this repository's own build command and produces a complete artifact: compile, `Worker saved in .open-next/worker.js`, `Success! Uploaded 314 files`, `Total Upload: 12732.14 KiB` | the pipeline's build log, quoted under [Package size](#package-size); that run predates the React 19 upgrade |
| Verified in the real pipeline | The deploy step **fails**: the Cloudflare API rejected the version with `10143` on the stale self-reference binding | same log; cause and fix under [Worker name](#worker-name-and-matching-it-to-the-dashboard-project) |
| Verified, full — no build involved | The 32 files under `tests/` run 242 assertions: 242 pass, 0 fail, 0 skip in this tree with a `.next` present — the 7 build-artifact assertions are the ones that would otherwise skip (a clean checkout therefore gives 235 pass and 7 skip); `src/components/fileBrowserLinks.test.cjs` passes 10 of 10 separately; `tsc --noEmit` exit 0; `eslint .` exit 0 with 0 errors and 0 warnings | commands and exit codes in [Current local checks](#current-local-checks) |
| Verified locally — the cold install | `CI=true pnpm install --frozen-lockfile` on pnpm 10.18.0 on an emptied tree (the previous `node_modules` was renamed aside, not deleted): `Packages: +1233`, `Done in 19.9s`, exit 0; only the two permitted lifecycle scripts ran (`esbuild`, `workerd` — their `install.js` populated the native binaries), and the patched `run-wrangler.js` in `node_modules` matched the lockfile's patch hash `ba07d5cc…` | [Toolchain migration](#toolchain-migration-pnpm-8-to-pnpm-10-lockfile-v6-to-v9) |
| Verified — the local `next build` | `next build --webpack` exited 0 on a tree whose old `.next`/`.open-next` had been renamed aside and whose `node_modules` came from the cold install: `Finished TypeScript in 2.9s` (the real project check, no `ignoreBuildErrors`), `Compiled successfully in 6.0s`, 13 page routes, `.next/BUILD_ID` `97Sxbz-UpLHaZVvtpk2bn` (that is the toolchain-migration run); `tests/build-artifact-ssr.test.mjs` then passed 7/7, and the full suite ran 213/213 against that output. Re-run after the React 19 upgrade, the same command exits 0 with the same 13 page routes, `.next/BUILD_ID` `60kOAOHy1pvgc6q0RAZRg` and 242/242 assertions | commands and exit codes in [Current local checks](#current-local-checks) |
| Verified, committed config | `opennextjs-cloudflare build` exited 0 with the committed `open-next.config.ts`/`wrangler.jsonc` and no scaffolding (`TEMP`/`TMP` pointed inside the repo): `Worker saved in .open-next/worker.js`, `.open-next/assets` produced, server function bundled; the only warnings are OpenNext's three “not fully compatible with Windows” notices | `.dsh-checks-logs/build-worker.log` |
| Verified — the dry-run | `wrangler deploy --dry-run` (wrangler 4.171.0) read the real `wrangler.jsonc`, printed `env.WORKER_SELF_REFERENCE (onedrive)` and `env.ASSETS`, `Total Upload: 13305.61 KiB / gzip: 3117.64 KiB`, no `[direct-eval]` warning, and `--dry-run: exiting now` — nothing was uploaded (this reading belongs to the toolchain-migration delivery; the React 19 upgrade did not re-run the dry-run, so no newer `Total Upload` figure exists) | dry-run log, see [Package size](#package-size) |
| Verified, with local scaffolding | The built artifact actually serves requests inside `workerd` (8 locales, static assets, API routes) | route table below — a bare `workerd` binary behind a hand-written service config (custom `ASSETS` service, `NEXT_PRIVATE_MINIMAL_MODE=1`), **not** `pnpm preview` and **not** Cloudflare |
| **Not verified** | A successful deployment: the supplied run did not get past the version-creation request, so nothing here shows an accepted version, a configured secret, or a served request — and, as one run, nothing here rules out other state in the account either | — |
| **Not verified** | That the renamed config completes the deploy — the `onedrive`/`onedrive` pairing is derived from the failing log, not observed working | see [What is not verified](#what-is-not-verified) |
| **Not verified** | `opennextjs-cloudflare preview` and `wrangler dev` on this host | attempts failed for host reasons, see [What is not verified](#what-is-not-verified) |

Nothing below should be read as "I deployed it and it worked". The furthest any of this got: the pipeline built
the artifact and uploaded it, and the API refused to create the version.

## Current local checks

Run in this working tree on Node 24.20.0 / pnpm 10.18.0, after the Next.js 16.5.0 migration. These are the
numbers the table above cites. They supersede the pairing of "18/18 pages, 42/42 tests" that an earlier
version of this page quoted from [docs/verification.md](verification.md): that document is the record of a
previous pass (7 suites, 42 assertions) and no longer describes this tree.

| Command | Result |
| --- | --- |
| `pnpm exec tsc --noEmit` | **exit 0**, no diagnostics |
| `eslint .` — the command `pnpm run lint` runs | **exit 0, 0 errors, 0 warnings** — `eslint.config.mjs` now exports a named `config` array, which retires the former `import/no-anonymous-default-export` warning. Run here as `node node_modules/eslint/bin/eslint.js .` because this sandbox denies the child-process spawn `pnpm` needs; same CLI, same arguments, same working directory |
| 32 files under `tests/`, `node <file>` one at a time | **242 assertions: 242 pass, 0 fail, 0 skipped after a local build** — 11 audio-preview-events, 7 api-errors, 11 backend-compatibility, 7 build-artifact-ssr, 9 directory-error-state, 7 directory-fetch-to-render, 8 flv-stream, 4 fontawesome-v3, 6 frontend-render, 6 graph-download-transport, 5 headlessui-v2-usage, 4 hooks-hydration, 5 i18n-inlined-backend, 19 i18n-locale-chain, 6 i18n-locales, 3 markdown-preview-renderers, 1 navbar-hydration, 8 next-config-worker-threads, 2 no-string-icons, 5 oauth-setup, 5 preview-client-boundary, 16 raw-download-fallback, 6 subtitle-track, 6 system-theme, 5 toolchain-lockfile, 7 url-preview-open, 6 vendor-assets, 12 video-preview-lifecycle, 19 video-preview, 7 worker-deploy-config, 8 worker-runtime-boundary, 11 wrangler-spawn. The seven `build-artifact-ssr` assertions need a completed `.next` to inspect: they ran here because a build was present, and they skip (never pass silently) on a clean checkout |
| `node src/components/fileBrowserLinks.test.cjs` | **10 assertions, 10 pass, 0 fail** — listed separately: it lives in `src/`, not in `tests/`, so it is not counted in that total |

The `next build` row needs a sentence of its own, because the same command has two outcomes here depending on the
shell. Under the *default* sandbox, which denies `fork`, the stock command stops at `Running TypeScript ... spawn EPERM`, `exit 1`, before any
page is compiled. Re-run in a shell that permits child processes — same working tree, the committed
`next.config.js`, no scaffolding of any kind — the same command completed: `Finished TypeScript in 2.9s` (the
real project check, no `ignoreBuildErrors` anywhere), `Compiled successfully in 6.0s`, `exit 0`. That produced
13 page routes (16 prerendered pages: eight shipped locales times `404` and `500`), with `.next/BUILD_ID` =
`97Sxbz-UpLHaZVvtpk2bn` (the toolchain-migration run), and `tests/build-artifact-ssr.test.mjs` then passed 7 of 7 against
that output while the whole suite ran 213/213. Re-run after the React 19 upgrade, the same command gives
`.next/BUILD_ID` `60kOAOHy1pvgc6q0RAZRg` and 242/242 assertions. The
earlier scaffolded attempt that this page used to quote (`workerThreads: true`, `useTypeScriptCli: false`) is
superseded by that run and is no longer the evidence for anything here: the shipped configuration builds as
committed.

Two caveats about how the numbers above were obtained, because both are easy to misread:

- The test files must be run **one at a time** here. `node --test tests/` fails with `Error: spawn EPERM`
  from the runner's own child-process spawn — a restriction of this development sandbox, not a failing
  assertion. The directory form is also wrong on Node 24: `node --test tests/` exits `MODULE_NOT_FOUND`
  because the argument is treated as a file; the glob form this page quotes, `node --test tests/*.test.mjs`,
  is what actually ran — 242 assertions, 0 skipped, once spawn was allowed.
- Everything that needs no build — the 235 assertions that can run here without a `.next` tree, `tsc`,
  `eslint`, and the workflow's YAML — was re-run after every source change described on this page.
- The lint row is unaffected by the local scratch tree now. `eslint.config.mjs` ignores the root-level
  verification artifacts (`.dsh-*`, `.dsh-*/**`, `.frozen-check/**`, `.npm-cache/**`, `.npm-cache-tmp/**`)
  alongside `.next`/`.open-next`/`.wrangler`, which is what removed the former `7 errors` that all came from
  `.dsh-tmp/dryrun3/worker.js`. Those paths are git-ignored too, but the rules are explicit and narrow —
  application, test, and configuration sources are never excluded, so a real error cannot hide behind them.

Why the counts differ from the older record: the page count fell because no route is statically generated in
this fork (i18n plus per-request Graph calls), and `tests/` grew from 7 files to 32 — the five newest
(`fontawesome-v3`, `headlessui-v2-usage`, `markdown-preview-renderers`, `system-theme`, `no-string-icons`)
guard the React 19 dependency swap, the last keeping FontAwesome off string icons; before them, `tests/video-preview-lifecycle.test.mjs` mounts the real preview with
`react-test-renderer` and lets the effects run, and the two before it, `tests/worker-deploy-config.test.mjs`
and `tests/raw-download-fallback.test.mjs`, guard the Worker name pairing described below and the
download-URL fallback recorded in
[download-fallback.md](download-fallback.md). Every
number above was counted from the individual files' own output — 242 assertions inside `tests/` (all of them
able to run here once a build exists; 7 skip otherwise), plus 10 in
`src/components/fileBrowserLinks.test.cjs`, which earlier records folded into a single total. That is why they
are stated separately instead of one round aggregate; no file in this repository sums to the "65" that appeared
in review notes, and none of them should be quoted as a total without re-running.
`tests/smoke/worker-preview.mjs` is a fourth kind of check: not a `node:test` file and not counted above, it is
the HTTP contract the `worker-smoke` workflow runs against a live `wrangler dev` on loopback.

## Toolchain actually installed

Read from `package.json` and `pnpm-lock.yaml`, not from memory:

| Component | Version | Where it is pinned |
| --- | --- | --- |
| Node.js | 24.20.0 | `.nvmrc`; `package.json` requires `>=22.12.0`, which is also wrangler 4.171.0's floor |
| pnpm | 10.18.0 | `packageManager` — the lockfile is `lockfileVersion: 9.0` |
| Next.js | 16.5.0 | `dependencies.next`, exact |
| `@opennextjs/cloudflare` | 1.20.20 | `devDependencies`, exact (no caret) — `pnpm-lock.yaml:147` records `1.20.20(next@16.5.0)(wrangler@4.171.0)` |
| `wrangler` | 4.171.0 | `devDependencies`, `^4.171.0` — resolves to `wrangler@4.171.0` in the lockfile |
| `@opennextjs/aws` | 4.2.2 | transitive, via the adapter |
| `react` / `react-dom` | 19.3.1 | `dependencies`, `^19.3.1` |
| `react-test-renderer` | 19.3.1 | `devDependencies`, exact — the renderer version must track React's major/minor, which is why it is pinned rather than ranged; it exists so the preview's effects can be run without a DOM |

The adapter's peer ranges at this version: `next ">=15.5.29 <16 || >=16.4.5"`, `wrangler "^4.148.0"`,
`rclone.js "^0.6.6"` (optional). Next 16.5.0 satisfies the second alternative; wrangler 4.171.0 satisfies
`^4.148.0`. That is why the install resolves without `--force`.

## Toolchain migration: pnpm 8 to pnpm 10, lockfile v6 to v9

The tree pins `pnpm@10.18.0` in `packageManager` and ships `pnpm-lock.yaml` as `lockfileVersion: 9.0`. The migration was a format conversion, not a dependency refresh:

- The v6 lockfile was converted in place with pnpm 9.15.9 `install --lockfile-only`, then frozen-installed with pnpm 10.18.0 to recompute the patched-dependency hashes.
- Comparing the resolved package keys of the committed v6 lockfile with the new v9 lockfile: identical except one intended removal (`react-audio-player`, dropped when the audio preview moved to a native `<audio>` element) and one intentional bump (`caniuse-lite` 1.0.30001448 / 1.0.30001830 collapsed to a single 1.0.30001832). No other version drifted.
- Four packages changed only their digest format in the v9 lockfile (`sha1` → `sha512`): `@types/localforage@0.0.34`, `path-webpack@0.0.3`, `vary@1.1.2`, `void-elements@3.1.0`. Checked against the registry on 2026-12-10: each old `sha1` decodes to exactly the `dist.shasum` of the same version, and each new `sha512` equals its `dist.integrity`, so the tarballs did not change — pnpm only upgraded the recorded algorithm.
- `.npmrc` pins `node-linker=hoisted`. Beyond OpenNext traced-file copying, pnpm 10 default isolated layout also breaks `node --test` here: Node ESM cannot resolve the nested `@babel/runtime` dependency of `i18next` through the top-level symlink, so the runner dies with `ERR_MODULE_NOT_FOUND`.
- `CI=true pnpm install --frozen-lockfile` is the supported install, **without** `--ignore-scripts`: pnpm 10.18.0 built `node_modules` from empty in 19.9s (`Packages: +1233`, exit 0; the previous tree was renamed aside, not deleted) and ran exactly the two lifecycle scripts allowed in `pnpm-workspace.yaml` — `esbuild` and `workerd`, whose `node install.js` verifies or repairs the native binaries both the build and wrangler need. The other seven candidates (`@fortawesome/*`, `core-js`, `es5-ext`) are in `ignoredBuiltDependencies`: their postinstall scripts only print attribution or donation banners. The `CI=true` is only needed for the local module-directory reinstall into this tree; the lockfile itself installs cleanly without it.

Patched dependencies moved from `package.json` (`pnpm.patchedDependencies`) to `pnpm-workspace.yaml`, because pnpm 10 no longer reads the `package.json` field — wrangler logged that exact warning (`The pnpm field in package.json is no longer read by pnpm`). Two patches ship:

| Patch | What it changes | Why |
| --- | --- | --- |
| `@opennextjs/cloudflare@1.20.20` | `dist/cli/commands/utils/run-wrangler.js` resolves the local `wrangler` CLI and spawns it as `node <wrangler.js>` with `shell: false`; if the CLI cannot be resolved it throws instead of falling back to a shell; an empty environment is passed as a real empty argument instead of a pre-quoted `--env=`, and `--config` is passed as two argv entries. The patch file's SHA-256 (`ba07d5cc…`) is the `patchedDependencies` hash recorded in the lockfile | the upstream `spawnSync(packager, [...args], { shell: true })` shape raises `DEP0190` on Node 24 and mangles empty or spaced arguments inside the shell |
| `next-i18next@13.0.3` | `createClient/node.js` in the commonjs / es / esm builds no longer `require`s `i18next-fs-backend` at module scope; it inlines an equivalent no-op backend | OpenNext bundles that module through esbuild, where the runtime `eval` inside `i18next-fs-backend` triggers wrangler `[direct-eval]` warning; this app always supplies its own inlined backend, so the module-scope load was dead weight |

Both patches are regression-guarded. `tests/wrangler-spawn.test.mjs` drives the patched `run-wrangler.js` with a stub `wrangler` binary and asserts the exact argv (empty `--env`, spaced `--config`, shell metacharacters arriving as one entry), that a non-zero exit and a signal-killed child are reported as failure, that a missing CLI throws instead of dropping into a shell, and — statically — that neither the patch nor the installed module contains `shell: true` or a re-quoting helper. `tests/i18n-inlined-backend.test.mjs` asserts the inlined backend answers i18next callbacks and that the installed `node_modules` copy carries the patch, and `tests/toolchain-lockfile.test.mjs` pins the pnpm version, the lockfile version, the `--webpack` scripts, both patch registrations and the lifecycle allow-list.

The deprecation warnings in the earlier record are now gone at their sources: `DEP0169` came from pnpm 8 use of `url.parse`, `DEP0190` from the wrangler spawn shape, the two `direct-eval` warnings from the module-scope `i18next-fs-backend` load, and the `caniuse-lite is outdated` notice is unreachable with a single current copy installed. `next dev` runs as `next dev --webpack` so Next 16.5.0 does not demand a Turbopack configuration for the webpack alias that resolves `i18next-fs-backend` to the inlined backend.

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

**The 2026-12-07 Workers Builds run did not repeat that failure.** Its log shows `pnpm run build:worker` on
Linux compiling and reaching `Worker saved in .open-next/worker.js`, and the earlier
`ERR_WORKER_INVALID_EXEC_ARGV` does not appear in it. The log does not record that run's own
`NODE_OPTIONS`, so this says the stock build command got past the point where the old one stopped — not that
a particular environment was in force. The deploy that followed failed for an
unrelated reason (the self-reference name, below).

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
| `tests/worker-deploy-config.test.mjs` | Parses the real `wrangler.jsonc` with the repository's own TypeScript (`parseConfigFileTextToJson`, no new dependency) and fails if the Worker name and `WORKER_SELF_REFERENCE.service` ever drift apart again. Its negative controls are replayed in memory, so the guard is shown to reject them without editing the tree: one is the shape the pipeline log reports (top-level `name` overridden to the project name, stale `service` left behind), the other a simulated all-legacy config that is consistent with itself and wrong for this project. |
| `.github/workflows/worker-smoke.yml` | Linux, read-only CI: the build-config guard, then the player boundary (module graph, rendered preview, mounted lifecycle, FLV/caption lifecycles) and the vendored-stylesheet drift check, then the committed `build:worker` → dry-run → `wrangler dev` → HTTP contract check. The build step carries `NODE_OPTIONS=--use-openssl-ca`, the flag the failing Workers Builds run had, so it fails the way that build did instead of passing quietly. |
| `tests/video-preview.test.mjs` | Renders the real `src/components/previews/VideoPreview.tsx` under Node and asserts what the player migration actually wired: the Video.js skin, the OneDrive stream and poster URLs, the aspect ratio — a real `videoWidth`/`videoHeight` reported by the element replaces the OneDrive facet's guess, an unusable pair never erases a ratio that was already measured, and a source with no usable facet adopts 16:9 — the portrait frame keeping `max-width` at `ratio × 70vh` next to `max-height: 70vh` and `margin-inline: auto` (and still honouring `70vh` once the metadata lands), the unlayered `globals.css` override the skin depends on (`height: 100%`, `border-radius: 0`, `object-fit: contain`, `object-position: center`, no `!important`) sitting beside a vendored `skin.css` that keeps its own 28px and `inherit` values, the three landscape ratios reading as before, the vendor stylesheet link, the download/external-player buttons, and that no `<track>` leaks before a caption blob exists. An invalid size never yields a malformed `calc()`. It also renders `VideoSurface` with a settled engine on a non-FLV source and requires the native `src` to come back — the same invariant the lifecycle test drives through a real mount. Paths like `a+b&c#d 100%2F.mp4` are decoded once and re-encoded, so the query the player sends is the file's real name. It also fails if `plyr` reappears anywhere in the module graph. |
| `tests/video-preview-lifecycle.test.mjs` | Mounts the real `VideoPreview` with `react-test-renderer@19.3.1` — the renderer matching the pinned React 19.3.1 — and lets its effects run against a fake media element and a recording FLV engine. This is the only file that can catch the state bugs a render-to-string test cannot see: an FLV source switching to MP4 must never hand the element to the engine (nor resurrect the stale "Cannot preview" error), an engine that resolves after the source already changed must be ignored, a stream error must tear down in order and clear when the source recovers, unmount must detach, and a caption failure — a non-Blob body, a 404, a response landing after unmount — must leave no unhandled rejection and no leaked object URL. Two assertions cover the media element itself, so the engine double blanks the element it holds, exactly as `mpegts.js` does in `detachMediaElement` (`element.src = ''` then `removeAttribute('src')`): an FLV → MP4 switch must render the MP4 on a *different* node that still holds its `src` after the old player's teardown ran, and the deliberate negative control — the same surface and engine with no `key` — must end with that `src` blanked. Removing the key from `VideoPreview` fails only the first; removing the emulated blanking fails only the control. Mutating the `flv` gate back to the old unconditional engine makes exactly the FLV→MP4 assertion fail, so the file is not vacuous. The renderer itself is deprecated upstream: React 19 prints its own deprecation notice on each `ReactTestRenderer.create()`, and a full test run surfaces 55 such library-level lines — they come from the library, not from application code, and nothing filters them. |
| `tests/flv-stream.test.mjs` | Drives `attachFlvStream` against a fake engine that records call order: create → listen for `error` → attach → load, and teardown in reverse on a stream error, on a thrown `load`, on a failed `attach`, and on unmount. A double teardown must not touch the element twice, and an unsupported engine must report before a player is ever created. |
| `tests/subtitle-track.test.mjs` | Drives `loadSubtitleTrack` with a deferred transport: a caption blob becomes one object URL, a 404 resolves to no track instead of failing the preview, and a response that arrives after release creates nothing — the URL that no one could revoke is never made. |
| `tests/vendor-assets.test.mjs` | Holds the vendored skin to the installed package: same SHA-256 as `node_modules/@videojs/react`, the Apache-2.0 licence alongside it, no `url()` or `@import` to resolve, the `@layer base` first line that Tailwind cannot process, the theme rules the skin is there to provide, and the `/vendor/*` immutable cache header. |
| `scripts/vendor-assets.mjs` | Copies the pinned package's skin and licence into `public/vendor/videojs/react-<version>/`, and with `--check` reports drift with exit code 1 instead of writing. This is what makes the stylesheet reproducible without asking Next.js to run vendor CSS through PostCSS. |
| `public/vendor/videojs/react-10.10.0/` | The pinned skin and licence, byte-identical to `@videojs/react@10.8.0`. Served as a plain stylesheet from `<Head>` because Next.js refuses global CSS imported from `node_modules` and PostCSS + Tailwind 3 rejects the file's `@layer base`. |
| `tests/smoke/worker-preview.mjs` | The contract the workflow asserts over loopback: `/` and `/zh-CN/` as `text/html` with a matching `lang`, a real `/_next/static/*.js` taken from the served document, and `/api/?path=/` as a clean `503 setup-incomplete` JSON that echoes no secret. |
| `.gitignore` | `/.open-next/`, `/.wrangler/`, `.dev.vars`, `cloudflare-env.d.ts`. |

`wrangler.jsonc` in full:

```jsonc
{
  "$schema": "./node_modules/wrangler/config-schema.json",
  "name": "onedrive",
  "main": ".open-next/worker.js",
  "upload_source_maps": true,
  "compatibility_date": "2026-12-07",
  "compatibility_flags": ["nodejs_compat", "global_fetch_strictly_public"],
  "assets": { "directory": ".open-next/assets", "binding": "ASSETS" },
  "services": [
    { "binding": "WORKER_SELF_REFERENCE", "service": "onedrive" }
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
- **Static assets** — `.open-next/assets/` (343 files on the latest build: `BUILD_ID`, `_headers`, `_next/static/**`,
  `locales/**`, `images/**`, `icons/**`). These are uploaded as **Workers Static Assets attached to the same
  Worker** through the `assets` block, not as a separate Pages project and not to a bucket. The `ASSETS`
  binding is what the Worker reads them through.
- **Server functions** — `.open-next/server-functions/` (3081 files) is bundled *into* the Worker upload by
  wrangler; it is not a third deploy target.

So "separate deployment" means separate directories with separate upload paths inside one Worker version, not
two Cloudflare resources. Anything that expects a Pages-style `pages_build_output_dir` will not work with
this layout.

## Worker name, and matching it to the dashboard project

Both names in `wrangler.jsonc` are `onedrive`: the top-level `name` **and** `WORKER_SELF_REFERENCE.service`.
The Worker calls itself through that binding for on-demand revalidation and ISR re-renders; the two have to
agree, and the failure when they do not is the one that actually happened here.

The pipeline reported it in two steps. First a warning that names the mechanism:

```
▲ [WARNING] Failed to match Worker name. Your config file is using the Worker name "onedrive-vercel-index",
but the CI system expected "onedrive". Overriding using the CI provided Worker name.
```

Then, after the asset upload succeeded, the API rejected the whole version:

```
✘ [ERROR] A request to the Cloudflare API (/accounts/<redacted>/workers/scripts/onedrive/versions) failed.
  Service binding 'WORKER_SELF_REFERENCE' references Worker 'onedrive-vercel-index' which was not found.
  Verify the Worker exists in your account and that the service name in your configuration is correct.
  [code: 10143]
```

The important part is the asymmetry: **Workers Builds rewrites only the top-level `name`**, because that is
the Worker it was told to deploy. It does not rewrite `services[].service`. So a config whose `name` merely
disagrees gets silently corrected and deployed, while a self-reference pointing at the old name survives into
the upload and fails there — after the build and the asset upload have already succeeded, which is why the
error looks like a binding problem rather than a naming one.

Practical consequences:

- Keep `name` equal to the Workers Builds project name. If the project is called `onedrive`, the config says
  `onedrive`; do not rely on the CI override, because it repairs only half of the pair.
- Change **both** `name` and `services[0].service` in the same commit, always. `tests/worker-deploy-config.test.mjs`
  enforces exactly that, including the case the CI override hides (top-level name correct, binding stale).
- A terminal `pnpm run deploy` creates or updates the Worker named `onedrive` in the currently authenticated
  account. It does not rename an existing project, and it will not reuse a Pages project.
- Two Workers cannot share a name in one account. Renaming the Worker afterwards also invalidates the
  `WORKER_SELF_REFERENCE` binding until the config is updated — the same 10143, one deploy later.

The repository directory, the npm package name and the OAuth routes keep their original names. Only the two
Worker identity fields are `onedrive`; `/onedrive-cloudflare-index-oauth/step-1` is unchanged.

## How the build ran here

Skip this section if you only want the deployment result: the pipeline's own Linux build is the stock one, and
it is quoted under [Package size](#package-size). What follows is the *local* Windows build, kept because it
is the run that produced the artifact served and probed further down.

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

A later build no longer needs that scaffolding: with `node-linker=hoisted` installed and `TEMP`/`TMP`/`TMPDIR` pointed inside the working tree, `pnpm run build:worker` completes stock (only OpenNext own "not fully compatible with Windows" warnings), because the hoisted layout leaves no junctions for the traced-file copy to drop.

What this means for a real deployment: **build in WSL, a Linux VM, or CI (Workers Builds is Linux).** Upstream
states that OpenNext works on Windows but that full Windows support is not guaranteed, because Next.js' own
tooling has Windows problems. If a stock Linux build fails in the same places, the fix belongs in the
adapter's file-tracing, not in this repository's config — and the failure mode to expect is a traced-file
copy error or an esbuild resolution error for `sharp`, both of which happen after Next.js has already
compiled successfully.

## Package size

The authoritative reading is the pipeline's own, from the 2026-12-07 Workers Builds run — wrangler 4.171.0 on
Cloudflare's Linux image, the real config, and a real upload. That run predates the React 19 upgrade; the
figures below are reproduced from the log exactly as printed:

```
✨ Success! Uploaded 314 files (1.44 sec)
Total Upload: 12732.14 KiB / gzip: 3013.51 KiB
env.WORKER_SELF_REFERENCE (onedrive-vercel-index) Worker
env.ASSETS                        Assets
```

That binding line is printed verbatim in the log, and it is what the deploy request was rejected on: the build
system had already overridden the Worker name to `onedrive`, so the self-reference still named
`onedrive-vercel-index`.

- **The size limit that applies is 64 MiB of *uncompressed* bundle, and it is the same on Free and Paid.**
  Cloudflare's limits page states it directly: "Worker size (uncompressed) 64 MiB / 64 MiB" and "There is no
  compressed size limit. Only the uncompressed bundle size counts." The `Total Upload` figure — 12732.14 KiB
  ≈ 12.4 MiB here — is that uncompressed number; the `gzip` figure on the same line is informational. At
  12.4 MiB this artifact sits well under the 64 MiB ceiling on either plan. Nothing here requires a paid plan,
  and the upload itself is not what failed.
- **This log reports a binding error, not a size error.** After 314 of 314 assets had uploaded, the API
  rejected the version with `10143` on the self-reference binding, and the log carries no size complaint. What
  a larger artifact would have hit first is not something this run shows.
- The 314 asset files are below both static-asset limits (20,000 per Worker version on Free, 100,000 on Paid;
  25 MiB for any individual asset).
- Two `direct-eval` warnings were emitted from `handler.mjs` (esbuild refusing to bundle a runtime eval in a
  dependency). The log does not name that dependency, and neither warning stopped the upload; neither is the
  current failure. Both warnings are now removed at the source by the `next-i18next` patch described above: a rebuilt `.open-next/server-functions/default/handler.mjs` contains no `eval(data)` and the local dry-run log carries no `direct-eval` line.

An earlier, **historical** dry-run on this host — same wrangler version, no account, before the rename —
reported `Read 338 files`, `Total Upload: 15558.24 KiB / gzip: 3756.72 KiB`, and
`env.WORKER_SELF_REFERENCE (onedrive-vercel-index)`, i.e. the **old** Worker name. It is kept here only
because it is the one reading that exercises wrangler's resolution without a network round trip; the numbers
differ from the pipeline's because it was a scaffolded Windows build of a slightly different tree. Do not quote
it as the deploy-time size.

Two honest limits on the pipeline reading: it is one run of wrangler 4.171.0 on 2026-12-07 and will move with
any dependency bump, and it stopped at the version-creation request — the account API was reached and it
validated the bindings, but nothing beyond that point (a created version, a startup, a served request) is
observed here.

Reproduce without touching an account — from a shell that is allowed to spawn child processes (wrangler
forks one for its esbuild step, so a locked-down sandbox fails here with `Error: spawn EPERM` before any
configuration is read):

```bash
pnpm run build:worker
pnpm exec wrangler deploy --dry-run
```

One Windows caveat: point `TEMP`, `TMP` and `TMPDIR` at a directory inside the working tree first. OpenNext writes its esbuild config under the temp directory, and a sandboxed or read-only `%LOCALAPPDATA%\\Temp` surfaces as `Access is denied` from `esbuild`. With the hoisted layout and an in-tree temp directory the build runs stock, as recorded under [How the build ran here](#how-the-build-ran-here).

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
| `/onedrive-cloudflare-index-oauth/step-1/` | 200 `text/html` | authorisation wizard renders |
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
   `/onedrive-cloudflare-index-oauth/step-1` is unchanged by this migration and still writes tokens to Redis.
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
   `WORKER_SELF_REFERENCE` resolves by name — and, as the failing run showed, the build system overwrites only
   `name`, never the binding's `service`. Both are `onedrive` here for that reason.
4. **Build variables and secrets.** Add the `NEXT_PUBLIC_*` values. Without them the build still succeeds but
   produces a bundle pointing at `http://localhost` and the wrong client id.
5. **Runtime variables and secrets.** Add `MS_CLIENT_SECRET` and `REDIS_URL` as **secrets**. `REDIS_URL`
   must be the TCP form (`rediss://…:6379`); the HTTP REST endpoint is not what `ioredis` speaks.
6. **Deploy.** The build log must end with wrangler uploading `.open-next/worker.js` and the asset count from
   `.open-next/assets`. Compare the printed `Total Upload` against the 64 MiB uncompressed limit — see
   [Package size](#package-size). The failure on record here is a binding that could not be resolved: `10143`
   on the self-reference, with the log's name-override warning as its lead-up. Bundle size is not what the
   recorded runs failed on.
7. **Smoke test, in this order.** `/api` returns a listing (proves Graph + Redis), `/de` and `/zh-CN` return
   translated pages, then `/onedrive-cloudflare-index-oauth/step-1` completes a full authorisation round trip.
   The OAuth path keeps its original name — only the Worker identity is `onedrive`.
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
3. `node tests/worker-deploy-config.test.mjs` — parses `wrangler.jsonc` with the repository's own
   TypeScript and fails if `name` and `WORKER_SELF_REFERENCE.service` differ, which is the one mistake that
   got past every other check here. It needs no account, no build and no child process, so it runs anywhere,
   including this sandbox.
4. `pnpm exec wrangler deploy --dry-run` — shows that wrangler parses `wrangler.jsonc`, resolves
   `WORKER_SELF_REFERENCE` and `ASSETS`, and reports an upload size; a missing `main` or a malformed
   `compatibility_date` shows up here. It needs a shell that can spawn a child process. What it cannot do is
   confirm anything on the account side: it does not ask Cloudflare whether the referenced Worker exists or
   whether `name` matches the project it deploys into, so the stale self-reference that produced `10143` was
   locally clean.
5. Serve the artifact and probe it (the `workerd` harness described under
   [What the built Worker actually serves](#what-the-built-worker-actually-serves)). With no secrets
   configured, the expected results are exactly the ones in the route table: eight locales at 200
   `text/html`, static assets at 200, and `503` with
   `"error": "The server is not configured for OneDrive yet."` on `/api`, `/api/raw/*`, `/api/name/*`,
   `/api/thumbnail/*`. That 503 comes from `src/utils/apiErrors.ts` mapping `DataPlaneError('setup-incomplete')`,
   so it means *the route loaded and correctly found no configuration* — a genuine routing or bundling
   failure looks completely different (500, or a module resolution error at startup).
6. If the 503s do not appear and the routes return 500 instead, the bundling is at fault: check that
   `nodejs_compat` survived in `wrangler.jsonc` and that `compatibility_date` was not moved before
   2024-09-23.

## What is not verified

- **A successful deployment.** The supplied run reached the upload and was rejected by the API with `10143`,
  so it says nothing about an accepted version, a configured secret, or a served request — and, as one run, it
  says nothing about the rest of the account's state either.
- **That the renamed config deploys.** `name` and `service` are both `onedrive` now and
  `tests/worker-deploy-config.test.mjs` holds them equal, but the pairing is *derived* from the failing log —
  the next Workers Builds run is what proves it. Treat the first successful run as the confirmation, not this
  page.
- **`opennextjs-cloudflare preview` and `wrangler dev` were not observed working on this host.** Attempts
  failed for host reasons (process spawning restrictions in the development sandbox, and the adapter's
  Windows caveat); the successful artifact was produced by the scaffolding described above and served by a
  bare `workerd`. A stock Linux run is still the one to trust. The same restriction applies to a local
  dry-run: re-running `wrangler deploy --dry-run` in a normal shell here still exits 1 with `Error: spawn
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
- **Nothing beyond the build for the `workerThreads: false` fix.** What is observed: the 2026-12-07 run's log
  shows `pnpm run build:worker` compiling on Linux and saving `.open-next/worker.js`, with no
  `ERR_WORKER_INVALID_EXEC_ARGV` line. The log does not state that run's own `NODE_OPTIONS`, so the exact
  environment is not proven either way. What remains unobserved is the deploy step after it, which failed for
  the naming reason above.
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
- Service bindings — what `10143` means and why the referenced Worker must already exist:
  <https://developers.cloudflare.com/workers/configuration/bindings/about-service-bindings/>.
