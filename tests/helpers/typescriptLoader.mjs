/**
 * Compile the app's TypeScript the way the UI tests already do.
 *
 * package.json carries no "type" field because next.config.js, next-i18next.config.js and the
 * other toolchain configs are CommonJS. When such a package loads a .ts module through Node's
 * built-in type stripping, Node has to guess the module format and prints
 * MODULE_TYPELESS_PACKAGE_JSON before reparsing the file as ESM. Returning the module from an
 * swc transform states the format explicitly, so the warning disappears at its source instead
 * of being filtered out of the output.
 *
 * Import this module once, before the first .ts import, in tests that do not register a
 * TypeScript load hook themselves.
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const swc = await import('next/dist/build/swc/index.js')

registerHooks({
  load(url, context, nextLoad) {
    if (!url.startsWith('file:') || !/\.(ts|tsx)$/.test(url)) return nextLoad(url, context)

    const path = fileURLToPath(url)
    const { code } = swc.transformSync(readFileSync(path, 'utf8'), {
      filename: path,
      jsc: {
        parser: { syntax: 'typescript', tsx: path.endsWith('.tsx') },
        transform: { react: { runtime: 'automatic' } },
        target: 'es2022',
      },
      module: { type: 'es6' },
    })

    return { format: 'module', source: code, shortCircuit: true }
  },
})
