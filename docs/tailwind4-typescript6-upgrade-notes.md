# Tailwind 4 + TypeScript 6 upgrade notes

Baseline: HEAD `05465dd` ("Upgrade the markdown renderer chain and adopt Prettier 3").
This change set touches `package.json`, `pnpm-lock.yaml`, `postcss.config.js`,
`tailwind.config.js`, `tsconfig.json`, `src/styles/globals.css`, the class order in eight
`src/**` files, and adds two tests. Nothing under `src/pages/api` changed.

## Version changes

| Package | Before | After | Why |
| --- | --- | --- | --- |
| tailwindcss | ^3.2.4 | ^4.3.5 | target of the upgrade |
| @tailwindcss/postcss | - | ^4.3.5 | v4 ships its PostCSS plugin in a separate package; the v3 plugin entry no longer exists |
| autoprefixer | ^10.4.13 | removed | v4 integrates vendor prefixing itself; leaving it in PostCSS would double-process every rule |
| @tailwindcss/line-clamp | ^0.4.2 | removed | `line-clamp-*` is core in v4; the plugin is v3-only |
| typescript | 5.1.3 | 6.0.3 | target of the upgrade |
| (tsconfig target) | `es5` | `ES2022` | `target: es5` is deprecated in TypeScript 6 and removed in 7 |

Installed (read back from `node_modules/<pkg>/package.json`): tailwindcss 4.3.5,
@tailwindcss/postcss 4.3.5, typescript 6.0.3. `node_modules/autoprefixer` and
`node_modules/@tailwindcss/line-clamp` are gone.

## Why TypeScript 6.0.3 is the ceiling, not 7

`next/dist/lib/verify-typescript-setup.js` resolves the compiler by a hardcoded path
(`typescript/lib/typescript.js`, line 82) and installs `typescript@^6.0.0` when it is
missing (line 85). TypeScript 7.0.2's package ships no `lib/typescript.js`, so
`next build` would refuse to type-check at all. 6.0.3 does ship that file. Next only
enforces a lower bound (`semver.lt(version, '5.1.0')`), so 6.0.3 is accepted.

## Code changes the upgrade forced

1. **The stylesheet became the configuration.** `@tailwind base/components/utilities`
   is v3 syntax; `globals.css` now starts with `@import 'tailwindcss'`. v4 no longer
   auto-detects a JS config, so `@config '../../tailwind.config.js'` points at the
   existing one - the colour aliases and font stacks in it are unchanged.
2. **`@apply ... !important` is not syntax that survived.** v4 reads the bang as a
   utility and fails with "Cannot apply unknown utility class" for `!important`.
   The one site in `globals.css` uses v4's suffix form: `@apply font-mono!;`.
3. **Prettier reordered class lists in eight files.** `prettier-plugin-tailwindcss`
   0.8.1 sorts by the installed Tailwind version, and v4's order differs (container
   spacing before paint, `md:` before `dark:`, `px` before `py`). `prettier --write`
   applied it; the diff is class order only, no class was added or removed.

## Three visual regressions that a build cannot catch, and their fixes

Both versions compile either way; only the computed style changes. Each is restored in
`globals.css`'s base layer and pinned by `tests/tailwind-v4-entry.test.mjs`.

| Regression | v3 | v4 | Fix |
| --- | --- | --- | --- |
| a bare `border` loses its colour | `*` had `border-color: #e4e4e7` (zinc-200) | `border: 0 solid`, so the colour is `currentColor` - a text-coloured hairline | base layer sets `border-color: #e4e4e7` on `*`, `::before`, `::after`, `::backdrop`, `::file-selector-button` |
| `ring` narrowed | 3px | 1px (`--tw-ring-shadow` uses `calc(1px + ...)`) | the setup page's focus field asks for `focus:ring-3` |
| buttons lost the pointer cursor | `[role='button'], button { cursor: pointer }`, `:disabled { cursor: default }` | both rules removed from preflight | base layer restores `button:not(:disabled), [role='button']:not(:disabled) { cursor: pointer }` |

Measured in a real browser (headless Edge, CDP `getComputedStyle`) against
`next start` of the new build:

- bare `border` on a probe element -> `1px` / `rgb(228, 228, 231)`;
- the setup page's focused input -> `--tw-ring-shadow: 0 0 0 calc(3px + 0px) ...`, resolved
  box-shadow `... 0px 0px 0px 3px`;
- the nav bar's icon button -> `cursor: pointer`, still `display: flex`, background
  `rgb(233, 236, 242)`;
- the page's own borders -> `rgb(220, 224, 232)` (`--mi-border`), i.e. the explicit
  colour utilities and Miuix variables still win over the restored default.

## Verification

| Command | Result |
| --- | --- |
| `tsc --noEmit --incremental false` | exit 0, no diagnostics (TypeScript 6.0.3, `target: ES2022`) |
| `eslint . --max-warnings 0` | exit 0 |
| `prettier 'src/**/*.{js,ts,jsx,tsx}' --check` | "All matched files use Prettier code style!" |
| `node tests/<each>.test.mjs` (34 suites) | 253 tests, 253 pass, 0 fail |
| `rm -rf .next && next build --webpack` | exit 0, 13 routes, no warnings |
| `next start` + headless Edge | see the computed-style measurements above |

`next build` reports no TypeScript deprecation, because `target` is no longer `es5`.
The build's CSS is about 90 kB across three files and still contains the vendored skin
corrections, the Miuix tokens, `animate-spin-slow` and the `@apply` sites.

## What was deliberately not changed

- **Next.js stays 16.5.0.** Moving to 16.5.1 would also bump `eslint-config-next` and
  the lockfile's `1.20.20(next@16.5.0)` patch key. It is unrelated to this upgrade and
  was left for a separate change.
- **The vendored Video.js skin stays in `public/vendor`.** The comment in
  `VideoPreview.tsx` and `tests/vendor-assets.test.mjs` say it is vendored because
  Tailwind 3's PostCSS pipeline aborts on a bare `@layer base {}`. That reason no longer
  applies to v4, but un-vendoring it is a different change with its own byte-comparison
  test; the copy is untouched here and the tests still pass.
- **The `es5`-era `lib` list and `noImplicitAny: false` stay.** Only `target` moved.
  `strict` and `noEmit` are unchanged, and `tests/typescript-6-upgrade.test.mjs` asserts it.
