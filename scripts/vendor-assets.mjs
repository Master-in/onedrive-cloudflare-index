/**
 * Copy the Video.js skin stylesheet out of the pinned package into public/vendor.
 *
 * The stylesheet cannot be imported from src: it is written for Cascade Layers, and the
 * project's PostCSS pipeline runs Tailwind 3, which aborts the build on a bare
 * `@layer base {}` with "no matching `@tailwind base` directive is present". Serving
 * the unmodified file from public/ keeps the cascade semantics, avoids reserialising
 * vendor CSS through a toolchain it was not written for, and keeps the asset on our own
 * origin instead of a CDN.
 *
 * Run `node scripts/vendor-assets.mjs` after changing @videojs/react; the check mode
 * (used by the test suite and CI) fails when the copy and the package disagree.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Each entry is copied verbatim. `from` is resolved from the installed package so the
 * copy can be proven to come from the locked version, not from a hand-edited file.
 */
const ASSETS = [
  {
    from: join(root, 'node_modules/@videojs/react/dist/default/presets/video/skin.css'),
    to: join(root, 'public/vendor/videojs/react-10.8.0/skin.css'),
  },
  {
    from: join(root, 'node_modules/@videojs/react/LICENSE'),
    to: join(root, 'public/vendor/videojs/react-10.8.0/LICENSE'),
  },
]

const digest = buffer => createHash('sha256').update(buffer).digest('hex')

/** @returns {{ asset: typeof ASSETS[number], source: string, vendored: string | null }} */
function compare(asset) {
  const source = readFileSync(asset.from)
  let vendored = null
  try {
    vendored = readFileSync(asset.to)
  } catch {
    vendored = null
  }
  return { asset, source: digest(source), vendored: vendored ? digest(vendored) : null }
}

const args = new Set(process.argv.slice(2))
const checkOnly = args.has('--check')

let drift = 0
for (const asset of ASSETS) {
  const { source, vendored } = compare(asset)
  const relative = asset.to.slice(root.length + 1)
  if (source === vendored) {
    console.log(`ok   ${relative}`)
    continue
  }
  drift += 1
  if (checkOnly) {
    console.error(
      `drift ${relative}\n  package  ${source}\n  vendored ${vendored ?? '(missing)'}`
    )
    continue
  }
  mkdirSync(dirname(asset.to), { recursive: true })
  writeFileSync(asset.to, readFileSync(asset.from))
  console.log(`copy ${relative}`)
}

if (checkOnly && drift > 0) {
  console.error(
    `\n${drift} vendored asset(s) do not match the installed package. Run: node scripts/vendor-assets.mjs`
  )
  process.exitCode = 1
}
