/**
 * Register the icon library the app registers at boot.
 *
 * Components name icons by string ("copy", "far:folder") and FontAwesome resolves them through
 * its global library. src/pages/_app.tsx populates that library for the browser; a test that
 * renders a component without doing the same gets `Could not find icon {...}` for every icon
 * and a placeholder in place of the real glyph, which both floods the log and hides a genuinely
 * unknown icon name.
 *
 * Both module instances have to be filled. In a browser bundle @fortawesome/fontawesome-svg-core
 * exists once, but under Node the test's own import takes the ESM entry while
 * @fortawesome/react-fontawesome (which has no `exports` map) is loaded through its CommonJS
 * entry. They are two independent libraries, so registering in only one leaves the renderer
 * looking at an empty library - exactly the symptom this module exists to prevent.
 */
import { library } from '@fortawesome/fontawesome-svg-core'
import * as solid from '@fortawesome/free-solid-svg-icons'
import * as regular from '@fortawesome/free-regular-svg-icons'
import * as brands from '@fortawesome/free-brands-svg-icons'

const FAMILIES = [solid, regular, brands]
const icons = []

for (const family of FAMILIES) {
  for (const [name, value] of Object.entries(family)) {
    // The packages also export the style names (fas/far/fab) and their prefix strings.
    if (name === 'fas' || name === 'far' || name === 'fab' || name === 'prefix') continue
    if (value && typeof value === 'object' && typeof value.iconName === 'string') icons.push(value)
  }
}

library.add(...icons)

const { createRequire } = await import('node:module')
const require = createRequire(import.meta.url)
const commonjsLibrary = require('@fortawesome/fontawesome-svg-core').library

if (commonjsLibrary !== library) commonjsLibrary.add(...icons)
