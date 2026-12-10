# React 19 and dependency upgrade notes (task_mxh7bzif4d5nzl)

Baseline: HEAD 875613c ("fix: clear all build warnings except the React 18 deprecation").
This change set only touches `package.json`, `pnpm-lock.yaml` and this document. `src/**` and
`tests/**` are owned by another member and were not edited here.

## What ran and what came back

Install (real, exit code 0):

```sh
CI=true corepack pnpm@10.18.0 install --no-frozen-lockfile \
  --config.store-dir=C:/Users/Mikoury/Desktop/AI/.pnpm-store-v8
```

- Output: `Packages: +106 -144`, `Done in 19.9s using pnpm v10.18.0`.
- Full log: `.dsh-checks-logs/react19-install.log`.
- Re-check with `--frozen-lockfile` after the rewrite: exit code 0
  (`.dsh-checks-logs/react19-frozen-install.log`), so the lockfile matches the manifest.
- `pnpm-lock.yaml` was rewritten (lockfileVersion 9.0; `git diff --stat` 370 insertions, 237 deletions).
  It is modified, not regenerated from scratch: the patch hashes below did not change.
- Installed versions read from `node_modules/<pkg>/package.json`: react 19.3.1, react-dom 19.3.1,
  react-test-renderer 19.3.1, @headlessui/react 2.2.10, @fortawesome/react-fontawesome 3.5.0,
  swr 2.5.1, @types/react 19.3.3, @types/react-dom 19.3.0.
- `node_modules/react-copy-to-clipboard` and `node_modules/react-use-system-theme` are gone.

## Version changes and the peer evidence behind them

| Package | Before | After | Why |
| --- | --- | --- | --- |
| react | ^18.2.0 | ^19.3.1 | target of the upgrade; react-dom 19.3.1 peer is `react ^19.3.1` |
| react-dom | ^18.2.0 | ^19.3.1 | peer `react ^19.3.1` (npm packument for react-dom@19.3.1) |
| @types/react | 18.2.14 | 19.3.3 | must match the React 19 type surface |
| @types/react-dom | ^18.0.10 | ^19.3.0 | peer `@types/react ^19.3.0` (packument) |
| react-test-renderer | 18.2.0 | 19.3.1 | peer `react ^19.3.1`; must equal react exactly |
| @headlessui/react | ^1.7.8 | ^2.2.10 | v1 peer stops at ^18; v2 peer is `react ^18 || ^19` and `react-dom ^18 || ^19` |
| @fortawesome/react-fontawesome | ^0.2.0 | ^3.5.0 | v3 peer `react ^18.0.0 || ^19.0.0` and `@fortawesome/fontawesome-svg-core ~6 || ~7` (we keep core 6.2.1) |
| swr | ^2.0.3 | ^2.5.1 | 2.0.3 peer stops at ^18; 2.5.1 peer includes ^19 |

Removed:

- `react-copy-to-clipboard` ^5.0.3 (peer `react ^15 || ^16 || ^17 || ^18`). `rg` over `src/**`
  finds zero references; the code uses `use-clipboard-copy` 0.2.0, which stays.
- `react-use-system-theme` ^1.1.1 (peer pinned to `^16.12.0`, unmaintained). Only reference is
  `src/components/previews/CodePreview.tsx:3` (`import useSystemTheme from ...`) and line 20.
  Replacement: the browser member implements `matchMedia` + `useSyncExternalStore`.
- `@types/react-copy-to-clipboard` ^5.0.4, an orphan stub once the runtime package is gone.

Kept unchanged on purpose (peer ranges deliberately not "fixed" with overrides):

- `@videojs/react` 10.8.0 - peer accepts `react ^18 || ^19`; no change needed.
- `react-reader` 1.0.2 - its `react-swipeable` 7.0.0 still declares `react ^16.8.3 || ^17 || ^18`.
- `use-constant` 1.1.1 - peer declares `react ^16.8.0 || ^17.0.0 || ^18.0.0`.
- `preview-office-docs` 1.0.2 - known exception: peer is pinned to `react ^16.0.0`, but this package
  only renders an iframe. Kept at the old version and recorded as a known peer warning.

`pnpm install` printed these peer warnings (not suppressed, no `.npmrc` or `overrides` change):

```text
prettier-plugin-tailwindcss 0.8.1  unmet peer prettier@^3.0: found 2.8.3   (pre-existing)
preview-office-docs 1.0.2        unmet peer react@^16.0.0: found 19.3.1    (known exception)
react-reader -> react-swipeable 7.0.0  unmet peer react@^16.8.3 || ^17 || ^18
use-constant 1.1.1               unmet peer react@^16.8.0 || ^17.0.0 || ^18.0.0
```

## Lockfile drift outside the direct list

Parsed from `.dsh-checks-logs/lock-react19.diff` (only package keys, peer suffixes ignored):

- Added: the v2 dependency tree (@floating-ui/react 0.26.28, @react-aria/focus 3.22.1,
  @react-aria/interactions 3.28.1, @tanstack/react-virtual 3.14.33, react-aria 3.54.0,
  react-stately 3.52.0), react-is 19.3.1, scheduler 0.28.0, csstype 3.2.4 and their transitives.
- Removed: react-copy-to-clipboard 5.1.0, copy-to-clipboard 3.3.1, toggle-selection 1.0.6,
  react-use-system-theme 1.1.1, react-shallow-renderer 16.15.0, @types/scheduler 0.16.2.
- Changed: react 18.2.0 -> 19.3.1, react-dom 18.2.0 -> 19.3.1, @types/react 18.2.14 -> 19.3.3,
  @types/react-dom 18.0.10 -> 19.3.0, react-test-renderer 18.2.0 -> 19.3.1,
  @headlessui/react 1.7.8 -> 2.2.10, @fortawesome/react-fontawesome 0.2.0 -> 3.5.0,
  swr 2.0.3 -> 2.5.1, use-sync-external-store 1.2.0 -> 1.7.0 (pulled by headlessui/swr),
  scheduler 0.23.0 -> 0.28.0 (required by react-dom 19.3.1).

Patches: `patches/@opennextjs__cloudflare@1.20.20.patch` and `patches/next-i18next@13.0.3.patch`
were not edited. Their SHA-256 values still equal the `patchedDependencies` hashes in the lock:
`ba07d5cc90c7f84de5a4ef4e10aa23683d73c56b4ee499b1fb7366dbf338e628` and
`19a67a8a278ba50b6fcde8730eb295a28486fa5894a8bf4cb27d5027f6feb0b2`. The install reapplied them
(the installed run-wrangler.js still contains the no-shell spawn path, next-i18next still has the
no-op backend).

## @headlessui/react v1 to v2: breaking points for this repository

Verified against the installed package (`node_modules/@headlessui/react`), not against memory.

1. React baseline. v2 declares `react: ^18 || ^19 || ^19.0.0-rc` and `react-dom: ^18 || ^19`
   (`package.json` of 2.2.10). This is why v1 could not stay on React 19.
2. Sub-components are deprecated in favour of flat exports. The type file marks
   `Dialog.Panel`, `Dialog.Title`, `Dialog.Description` (dialog.d.ts:60,63,65,67) and
   `Menu.Button`, `Menu.Items`, `Menu.Item`, `Menu.Section`, `Menu.Heading`, `Menu.Separator`
   (menu/menu.d.ts:104-114) with `@deprecated`, pointing at `DialogPanel`, `DialogTitle`,
   `Description`, `MenuButton`, `MenuItems`, `MenuItem`, and so on. They still type-check today,
   so this is a deprecation to schedule, not a compile break.
3. `Menu.Item` render argument. `active` is `@deprecated use focus instead`
   (menu/menu.d.ts:50). At handoff, `src/components/Navbar.tsx:88` and `:91` destructured
   `({ active })` — it worked but was deprecated; both call sites have since been changed to
   `({ focus })`, which is what the final code uses. `focus`, `hover`, `disabled`, `close` are the
   maintained arguments.
4. Dialog ref typing. v2 declares `initialFocus?: MutableRefObject<HTMLElement | null>`
   (dialog.d.ts) and a `ref` of `Ref<HTMLElement>`. At handoff `src/components/ShellDialog.tsx`
   declared its own prop as `initialFocus?: RefObject<HTMLElement>`, which reacts badly to React 19
   refs (see the tsc list); the prop is now `RefObject<HTMLElement | null>` (`ShellDialog.tsx:12`),
   which is what type-checks against the installed v2.
5. New v2 surface used implicitly: `MenuItems` gained `anchor`, `portal`, `modal`, `transition`,
   `static`, `unmount`; focus management moved to `@react-aria/focus`; new `data-active`,
   `data-hover`, `data-focus` attributes replace some CSS pseudo-class styling. None of these are
   required for the current markup, but `data-active` is what `Navbar.tsx:88,91` styles; those call
   sites read it from `focus` (`data-active={focus}`) — originally from the deprecated `active`.
6. Verified in a real browser (Headless Edge 158 via the CDP protocol against `next start` on the
   production build, window 1288x720; scripts `.dsh-tmp/cdp-verify6.mjs`, `cdp-verify8.mjs` and `cdp-verify9.mjs`).
   Measured, not assumed:

   - **Portal.** The dialog is portalled: `[role=dialog]` is `div.mi-dialog` whose ancestor chain is
     `BODY > div > div > div > div.mi-dialog`, so `.mi-dialog { position: fixed; inset: 0 }` still
     applies at the top of the stacking context (`coversViewport: true` on a 1288x720 window).
     The menu is **not** portalled: `div.mi-menu` stays inside `div.mi-popover`, which is what keeps
     `position: absolute; top: calc(100% + .4rem); right: 0` anchored. This matches the source:
     `Dialog` always wraps its panel in `<Portal force>`
     (`node_modules/@headlessui/react/dist/components/dialog/dialog.js`), while `MenuItems` portals
     only when the `portal` prop is passed, which this repository does not.
   - **Positioning.** The Actions menu measured `rightAlignedUnderButton: true` with a 6 px gap below
     the button, i.e. the existing CSS still governs placement and v2's default `anchor`/`transition`
     did not take over. The panel is centred on both axes (`panelCenteredX/Y: true`, 432 px wide for
     the logout dialog, 608 px for the wide search dialog).
   - **`initialFocus`.** The search dialog opens with `document.activeElement` being the
     `<input type="search">` (`activeIsSearchInput: true`); the logout dialog opens on its first
     action button (`focusOnFirstAction: true`; measured as `activeIndexAmongButtons: 0` inside
     `['取消', '清除所有密钥']`). The `autoFocus` attribute on the OAuth
     step-2 textarea is a different page and was not part of this run.
   - **Focus trap and restore.** Tabs in the search dialog cycled
     `取消 -> 搜索文件 -> 取消 -> 搜索文件 -> 取消`, every one of the five stops inside the dialog
     (`inDialog: true`; a sixth stop in the first run still cycled). Tab in the logout dialog cycled
     `取消 -> 清除所有密钥 -> 取消 -> ...`, between the two buttons only. Escape closed both and
     returned focus to the element that opened them (`focusOnTrigger` / `focusOnActions: true`). The
     Actions `MenuButton` also gets `aria-expanded` back as `false`; the search trigger button carries
     no `aria-expanded` attribute at all, so only focus is restored there.
   - **Menu keyboard navigation.** v2 keeps DOM focus on `div[role=menu]` and moves the active item
     with `aria-activedescendant`. ArrowDown twice resolved `headlessui-menu-item-…` to Github and
     then Bilibili, each with `data-active="true"` and a tinted background
     (`rgb(230, 237, 255)` = `var(--mi-tint)`), so `data-active={focus}` still drives the highlight.
     Reading `document.activeElement` for this is wrong and produced a false negative in an earlier
     pass of this check.
   - **Backdrop click.** `.mi-dialog-layout` sits above `.mi-scrim` and covers the viewport, so
     `elementFromPoint(8, 8)` is the layout, not the scrim. Clicking at `(40, innerHeight/2)` — inside
     the layout, outside the panel — closed the dialog (`dialogGone: true`), so outside-click works.

   Screenshots were not taken; every claim above is a DOM/geometry reading from the live page.

## React 19 breaking changes: what is verified here

- Legacy `react-dom` APIs are gone. Runtime export enumeration of react-dom@19.3.1 yields only:
  `createPortal, flushSync, preconnect, prefetchDNS, preinit, preinitModule, preload,
  preloadModule, requestFormReset, unstable_batchedUpdates, useFormState, useFormStatus, version`.
  `render`, `hydrate`, `unmountComponentAtNode` and `findDOMNode` no longer exist, and
  `react-dom/client` exports only `createRoot` and `hydrateRoot`.
- The global `JSX` namespace is gone from the React types. `@types/react@19.3.3` keeps
  `namespace JSX` inside the module (index.d.ts:4234), so referencing bare `JSX.Element` fails
  with TS2503 unless the file imports `type { JSX } from "react"`. That is exactly the
  react-markdown v8 errors below.
- `RefObject` is now `interface RefObject<T> { current: T }` (index.d.ts:154), and
  `useRef<T>(null)` returns `RefObject<T | null>` (index.d.ts:1756). Passing a
  `RefObject<HTMLButtonElement | null>` where `RefObject<HTMLElement>` is expected is now an error.
- `react-test-renderer` is deprecated: its README says it is deprecated, unmaintained, will be
  removed, and that React 19 logs a console warning on `ReactTestRenderer.create()`. Tests still
  run, but the warning is expected and the library should be replaced later with DOM-based tests.
- New APIs available (verified present on the react export): `use`, `useActionState`,
  `useOptimistic`, plus the existing `useSyncExternalStore`.

Explicitly uncertain (do not present as verified): React 19 removing `defaultProps` for function
components, string refs, legacy context, and the exact runtime warnings for `ReactDOM.render`.
Those were not exercised by this repository in this task and need their own regression before
being cited as facts.

## TypeScript errors observed at handoff (all fixed since — kept as a debugging record)

> **Status:** every error below was fixed in the course of this change set; the final
> `tsc --noEmit` exits 0 with 0 errors. The original output is kept only as a record of what the
> first install produced.

At handoff, `node node_modules/typescript/bin/tsc --noEmit --incremental false` -> exit code 2,
7 errors in 21 log lines. Raw log: `.dsh-checks-logs/tsc-react19.log`. No tsconfig,
`skipLibCheck`, `@ts-ignore` or `any` change was made to hide them.

```text
node_modules/react-markdown/lib/complex-types.ts(25,21): error TS2503: Cannot find namespace 'JSX'.
node_modules/react-markdown/lib/complex-types.ts(26,13): error TS2503: Cannot find namespace 'JSX'.
node_modules/react-markdown/lib/complex-types.ts(27,46): error TS2344: Type 'TagName' does not satisfy the constraint 'ElementType<any, keyof IntrinsicElements>'.
  Type 'string | number | symbol' is not assignable to type 'ElementType<any, keyof IntrinsicElements>'.
    Type 'string' is not assignable to type 'ElementType<any, keyof IntrinsicElements>'.
      Type 'TagName' is not assignable to type 'FunctionComponent<any>'.
        Type 'string | number | symbol' is not assignable to type 'FunctionComponent<any>'.
          Type 'string' is not assignable to type 'FunctionComponent<any>'.
src/components/Navbar.tsx(100,79): error TS2322: Type 'RefObject<HTMLButtonElement | null>' is not assignable to type 'RefObject<HTMLElement>'.
  Type 'HTMLButtonElement | null' is not assignable to type 'HTMLElement'.
    Type 'null' is not assignable to type 'HTMLElement'.
src/components/previews/CodePreview.tsx(3,28): error TS2307: Cannot find module 'react-use-system-theme' or its corresponding type declarations.
src/components/previews/MarkdownPreview.tsx(134,13): error TS2322: Type '{ img: ({ alt, src, title, width, height, style, }: { alt?: string | undefined; src?: string | undefined; title?: string | undefined; width?: string | number | undefined; height?: string | number | undefined; style?: CSSProperties | undefined; }) => Element; code({ className, children, inline, ...props }: { ...; }):...' is not assignable to type 'Partial<Omit<NormalComponents, keyof SpecialComponents> & SpecialComponents>'.
  Property 'img' is incompatible with index signature.
    Type '({ alt, src, title, width, height, style, }: { alt?: string | undefined; src?: string | undefined; title?: string | undefined; width?: string | number | undefined; height?: string | number | undefined; style?: CSSProperties | undefined; }) => JSX.Element' is not assignable to type 'string | number | symbol | ComponentType<ReactMarkdownProps> | undefined'.
      Type '({ alt, src, title, width, height, style, }: ...) => JSX.Element' is not assignable to type 'FunctionComponent<ReactMarkdownProps>'.
        Types of parameters '__0' and 'props' are incompatible.
          Type 'ReactMarkdownProps' has no properties in common with type '{ alt?: string | undefined; ... }'.
src/components/SearchModal.tsx(66,41): error TS2322: Type 'RefObject<HTMLInputElement | null>' is not assignable to type 'RefObject<HTMLElement>'.
  Type 'HTMLInputElement | null' is not assignable to type 'HTMLElement'.
    Type 'null' is not assignable to type 'HTMLElement'.
```

Reading of those errors at the time — every item below was subsequently applied; kept as the record of the diagnosis:

- `react-markdown` 8.0.5 publishes raw `.ts` sources that assume the global JSX namespace. Either
  upgrade `react-markdown` to a version built for React 19 types, or add a narrow local
  declaration; do not enable `skipLibCheck` just to silence it. The second route was taken:
  `src/types/jsx.d.ts` restores a global `JSX` namespace aliasing React's, and react-markdown stays
  at 8.0.5.
- `ShellDialog` (src/components/ShellDialog.tsx) was widened to
  `RefObject<HTMLElement | null>`, which fixed both Navbar.tsx:100 and SearchModal.tsx:66.
  `useRef<HTMLButtonElement>(null)` now produces `RefObject<HTMLButtonElement | null>`.
- `CodePreview.tsx` dropped the `react-use-system-theme` import (the package is removed) and now
  uses the replacement hook built on `matchMedia` + `useSyncExternalStore`
  (`src/utils/useSystemTheme.ts`).
- `MarkdownPreview.tsx:134` component overrides no longer lined up with react-markdown types;
  with the global `JSX` namespace restored they type-check again, so no react-markdown upgrade was
  needed.

## Reproduce

```sh
# install (writes lock + node_modules)
CI=true corepack pnpm@10.18.0 install --no-frozen-lockfile \
  --config.store-dir=C:/Users/Mikoury/Desktop/AI/.pnpm-store-v8
# verify the lock is now authoritative
CI=true corepack pnpm@10.18.0 install --frozen-lockfile \
  --config.store-dir=C:/Users/Mikoury/Desktop/AI/.pnpm-store-v8
# type-check (exit 0 now; the 7 errors recorded above were the pre-fix state)
node node_modules/typescript/bin/tsc --noEmit --incremental false
```

Logs kept for review: `.dsh-checks-logs/react19-install.log`,
`.dsh-checks-logs/react19-frozen-install.log`, `.dsh-checks-logs/tsc-react19.log`,
`.dsh-checks-logs/lock-react19.diff`.