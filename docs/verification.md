# Verification record — UI/backend integration pass

> **Historical.** This record was made before the Next.js 16.5.0 migration and does not describe the current
> tree: the build here produced 18/18 static pages and 7 test suites / 42 assertions, while the current tree
> has 13 routes, 230 assertions across the 31 files under `tests/`, and 10 more in
> `src/components/fileBrowserLinks.test.cjs`; the toolchain has also moved from pnpm 8.15.9 / lockfile v6 to
> pnpm 10.18.0 / lockfile v9 since this run (see
> [cloudflare-workers.md](cloudflare-workers.md#current-local-checks)). Keep it for the reasoning and the
> listed gaps, not for the numbers.

**Scope:** the working tree at the time of this run (baseline commit `bc82aff`, 42 files with content
changes plus 12 untracked files added by this batch). Nothing here was committed.

**Honesty statement.** Every line below is a command that was actually executed on Windows 11 /
Node v24.20.0 / pnpm 8.15.9, and the result shown is the result that command produced. Items that could
not be executed are listed under [Not verified](#not-verified) with the reason. No Microsoft tenant, no
deployed CDN, and no real browser was used.

**This document describes two phases, and they disagree on one point.** In the first phase the production
build failed with `spawn EPERM` because the sandbox forbade child processes; that is recorded below as it
happened. In the final phase the same build was run under an unrestricted shell and **succeeded**: exit 0,
18 of 18 static pages, followed by `tests/build-artifact-ssr.test.mjs` at 5/5 against the real `.next`
output. **The build is not an outstanding problem.** The original failure is kept in the record only
because it explains the commands and workarounds documented here; do not read it as the current state.

## Environment

| Item | Value |
| --- | --- |
| OS shell | MSYS Bash on Windows (sandboxed DSH session, `workspace-write`) |
| Node | v24.20.0 |
| Package manager | pnpm 8.15.9 (lockfileVersion 6.0; the globally installed pnpm 11 refuses this lockfile) |
| Dependency install | `pnpm install --frozen-lockfile --ignore-scripts --config.node-linker=hoisted` |
| Installed tree | 741 packages; `pnpm-lock.yaml` / `package.json` content unchanged |

`--ignore-scripts` and `--config.node-linker=hoisted` are both required on this host: the default
isolated layout produced a broken `node_modules/next` that could not resolve `@next/env`, and package
lifecycle scripts fail with `spawn EPERM` because the restricted sandbox forbids creating child processes.

The **install** therefore never ran lifecycle scripts, which is the only lasting consequence. The
**build** itself was later run in a shell where child processes are permitted and it completed normally,
so no build artefact here is degraded by that restriction.

## Commands that pass

| Command | Result |
| --- | --- |
| `NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build` | **exit 0**, 18/18 static pages generated; `.next/BUILD_ID` written |
| `pnpm --config.verify-deps-before-run=false lint` | `✔ No ESLint warnings or errors` (exit 0) |
| `pnpm --config.verify-deps-before-run=false exec tsc --noEmit --incremental false` | exit 0, no diagnostics |
| `node tests/build-artifact-ssr.test.mjs` | 5 tests, 5 pass — run against the real `.next` output |
| `node tests/preview-client-boundary.test.mjs` | 4 tests, 4 pass (now 5 — the player migration added one) |
| `node tests/i18n-locales.test.mjs` | 6 tests, 6 pass |
| `node tests/frontend-render.test.mjs` | 6 tests, 6 pass |
| `node tests/backend-compatibility.test.mjs` | 12 tests, 12 pass |
| `node tests/oauth-setup.test.mjs` | 5 tests, 5 pass |
| `node src/components/fileBrowserLinks.test.cjs` | 4 tests, 4 pass |
| **Total** | **42 of 42 across the six suites plus the build-artifact guard** |

The production build was the one check that failed in the first phase and passed in the second. It was
re-run as `node node_modules/next/dist/bin/next build` directly rather than through `pnpm build`, because
pnpm's dependency check is what raises `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY` here; the command is
the same build either way. `tests/build-artifact-ssr.test.mjs` then loaded
`.next/server/pages/index.js` under Node and asserted it carries no synchronous player reference
(`plyr` when that test was written, `@videojs/react` since the player migration), which is the check
that reproduces "Failed to collect page data for /" if the SSR boundary regresses.

The plain `pnpm lint` / `pnpm exec tsc` forms fail *before* running the script, with
`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`: pnpm 8's dependency check rejects the lockfile written by
the pnpm 11 install and tries to purge `node_modules` without a TTY. `--config.verify-deps-before-run=false`
skips that check; the scripts themselves are unaffected. A clean machine using pnpm 8 throughout does not
hit this.

`node --test <dir>` also fails on this host, but for an environmental reason: the Node test runner
spawns each file as a child process and the sandbox answers `spawn EPERM`. Running the same files
directly (`node tests/x.test.mjs`) executes them in-process and they pass. The test files must be run
one file at a time here; `node --test` will work on a normal machine.

## What the new frontend test (`tests/frontend-render.test.mjs`) actually covers

It compiles the real `.tsx` sources with Next's bundled SWC, renders them with `react-dom/server`, and
makes assertions on the resulting markup. It is a real render of the real components, not a mock of them.

| Assertion | Evidence |
| --- | --- |
| Every child is rendered, folder links keep their shape | `href="/dir/notes.txt"`, `href="/dir/Photos"` present |
| List view groups folders before files with counts | `<h2 class="heading">Folders<span>1</span></h2>`, `Files<span>3</span>` |
| Grid view requests a thumbnail only for files | `<img src="/api/thumbnail/?path=/dir/notes.txt&amp;size=medium"`; no thumbnail request for `Photos` |
| `.password` is never selectable | exactly 3 checkboxes (two files + select-all), no `Select file: .password` |
| Empty folder renders a live region | `role="status"` + `Nothing here.` |
| Row actions are labelled | `aria-label="Actions: notes.txt"`, `Download folder: Photos` |
| Setup wizard rejects foreign callbacks | `origin`, `code`, `state`, `malformed`, and `user:pass@` cases all rejected |

## Static checks beyond the test suites

These were checked with file searches, not by running the app:

- **UI class wiring is complete.** All 40 `mi-*` classes used by components are defined in
  `src/styles/globals.css`, and all 40 defined ones are used — no dead or missing global class.
  Likewise all 37 `styles.*` names used in `.tsx` files exist in `src/components/FileBrowser.module.css`,
  and all 37 module classes are referenced.
- **Import graph resolves.** 186 relative imports across `src/`; 173 resolve to a real file and the
  remaining 13 are `../types` / `../../types`, which resolve to `src/types/index.d.ts` — confirmed present.
- **Responsive rules exist.** `globals.css` has a `max-width: 639px` block (app bar height, icon-only
  search trigger, bottom-sheet dialog padding); `FileBrowser.module.css` has `max-width: 32rem` and
  `max-width: 23rem` blocks that shrink the grid track from `11rem` to `8.75rem`; the grid itself is
  `repeat(auto-fill, minmax(min(100%, 11rem), 1fr))`, so it reflows without a media query.
- **Motion and contrast are honoured.** `prefers-reduced-motion` disables spinners and panel animation;
  `prefers-color-scheme: dark` redefines every surface token.
- **No new debug output.** The only `console.log` in `src/` is `VideoPreview.tsx:104`, which is unchanged
  from baseline `bc82aff` (verified with `git show HEAD:...`).

## Defects found earlier in this review (fixed in the i18n follow-up)

1. **Translation keys used by the interface but present in no locale.** `FolderBrowser.tsx:201–202`
   renders `t('Folders')` / `t('Files')` as group headings, and the OAuth wizard renders new headings,
   buttons and explanations. With `keySeparator: false` i18next echoes the key, so every language showed
   raw English. All 19 strings plus the plural base keys are now translated in the 8 shipped locales
   (`public/locales/*/common.json`).
2. **`{{count}} item(s)` plural forms were unreachable.** `FolderBrowser.tsx:144` passes `{ count }`, but
   the catalogs only shipped some plural categories. `en`, `de-DE`, `es` and `tr-TR` now carry
   `——one` / `——other`; `hi` carries `——one` / `——few` / `——many` / `——other`; `zh-CN`, `zh-TW` and `id`
   carry a single `——other`, which is the correct CLDR shape for those languages — adding a `——one` form
   to them would be wrong, not merely redundant.
3. **OAuth wizard errors were English-only literals.** `src/utils/oauthSetup.ts` returns `message`
   strings. They are unchanged as plain messages, and `step-2.tsx` now renders them through `t(message)`,
   so each message resolves to its catalog entry when present and falls back to the English literal
   otherwise. Authorisation and token-exchange logic is untouched.
4. **`src/utils/oAuthHandler.ts` appears in `git diff --numstat` as `0 +111` but does not exist on disk.**
   It is a deleted tracked file, not a new module; nothing imports it (`grep` for `oAuthHandler` returns
   no matches). Listed here so it is not mistaken for missing work.

## Not verified

| Item | Why | What would settle it |
| --- | --- | --- |
| `pnpm dev` / any running server | Still `spawn EPERM` at `next-dev.js` `cluster.fork` in the restricted sandbox. This is the one piece the unrestricted build did not cover: the build needs one child process, the dev server keeps a cluster of them. | Start `pnpm dev` on an unrestricted machine. |
| Narrow/wide viewport behaviour in a real browser | No headless browser can start: local Edge aborts at `mojo` channel creation (access denied), and no Playwright/Puppeteer is installed. Only the CSS rules were read and the responsive breakpoints confirmed to exist. | Open the built app in Chrome/Edge DevTools at 360 px and 1440 px, or install `playwright` and run `chromium` headless. |
| Interactive states (dialog focus trap, search keystrokes, drag of the token menu) | Needs a live DOM with event loop; `react-dom/server` renders markup only, no events. The focus-trap code is in `ShellDialog.tsx` using Headless UI's `Dialog`, unexercised. | Manual click-through, or a headless browser run. |
| Navigation between folders, list/grid switching persistence | Requires the running app plus a Graph response. `useLocalStorage` + `SwitchLayout` were only read. | Manual click-through. |
| Search, preview and download against a real tenant | Requires a Microsoft account, `MS_CLIENT_SECRET`, and Redis. The handler paths are exercised with fake HTTP/Redis in `tests/backend-compatibility.test.mjs`, which is a simulation, not a tenant. | Deploy with real credentials and a protected folder, then walk the flows. |
| Redis / Upstash behaviour | Only the in-process `FakeRedis` double is used. | Point `REDIS_URL` at a real instance. |
| i18n rendering in each of the 8 languages | `tests/i18n-locales.test.mjs` resolves every shipped string through a real i18next instance built on the actual catalog files, including plural categories and interpolation — but it checks the translation output, not the painted page. | Run the app with `?lng=zh-CN` etc. and read the group headings and the wizard. |

## Reproducing this record

These are the commands as this record ran them. The current toolchain is pnpm 10.18.0 with a v9 lockfile, so on a clean machine plain `pnpm install --frozen-lockfile` and `pnpm run lint` / `pnpm exec tsc --noEmit` work without the `--config.verify-deps-before-run=false` workaround that pnpm 8 needed here. Note the current install no longer passes `--ignore-scripts`: `pnpm-workspace.yaml` lists `esbuild` and `workerd` as the only lifecycle scripts that may run (their postinstall verifies the native binaries) and records the rest, which only print banners, under `ignoredBuiltDependencies`. The historical commands below keep the flag as the record actually ran it.

```bash
export npm_config_cache="$TEMP/npm-cache-dsh"
npx --yes pnpm@8.15.9 install --frozen-lockfile --ignore-scripts --config.node-linker=hoisted
pnpm --config.verify-deps-before-run=false lint
pnpm --config.verify-deps-before-run=false exec tsc --noEmit --incremental false
NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node tests/build-artifact-ssr.test.mjs
node tests/preview-client-boundary.test.mjs
node tests/i18n-locales.test.mjs
node tests/frontend-render.test.mjs
node tests/backend-compatibility.test.mjs
node tests/oauth-setup.test.mjs
node src/components/fileBrowserLinks.test.cjs
```

Order matters for one item: `build-artifact-ssr.test.mjs` inspects `.next/`, so it must run after the
build. Without a build it skips its artifact assertions, which is why it is not listed among the
source-only suites above.

The i18n catalog check needs no test runner: `node tests/i18n-locales.test.mjs` loads
`public/locales/*/common.json` and asserts, per locale, that the shell headings, the wizard buttons and the
OAuth error messages resolve to non-English text, that plural categories expand with the count, and that
no locale is missing a key the others ship. It exits non-zero on failure.

On a machine that allows child processes, replace the `node <file>` lines with
`node --test tests/ src/components/fileBrowserLinks.test.cjs`. That aggregates the six suites; run
`next build` and `build-artifact-ssr.test.mjs` separately, since the artifact guard needs the build to
exist first.
