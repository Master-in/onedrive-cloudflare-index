/**
 * React 19 ships with Headless UI 2, where the dialog and menu parts are flat exports and
 * Menu.Item reports focus instead of the deprecated active flag. The package assertions pin
 * the exports, the mounted menu pins the roles and accessible names the app depends on, and
 * the source scan keeps every component on that surface (a compound accessor still exists as
 * a deprecated alias, so the compiler alone would not catch a regression).
 *
 * Focus trapping, Escape handling and backdrop clicks need a real document; those are
 * verified against the running app in a browser as part of the task verification.
 *
 * Run: node tests/headlessui-v2-usage.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { act, create } = await import('react-test-renderer')
const ui = await import('@headlessui/react')

const h = React.createElement

const SOURCE_FILES = [
  'src/components/ShellDialog.tsx',
  'src/components/Navbar.tsx',
  'src/components/SearchModal.tsx',
  'src/components/SwitchLang.tsx',
  'src/components/CustomEmbedLinkMenu.tsx',
]

const read = file => readFileSync(fileURLToPath(new URL('../' + file, import.meta.url)), 'utf8')

test('the installed package exposes the v2 parts as flat exports', () => {
  for (const name of ['Dialog', 'DialogBackdrop', 'DialogPanel', 'DialogTitle', 'DialogDescription', 'Description', 'Menu', 'MenuButton', 'MenuItems', 'MenuItem']) {
    assert.notEqual(ui[name], undefined, name + ' must be exported')
  }
  // v2 keeps the compound spellings only as deprecated aliases; both point at the same part.
  assert.equal(ui.Dialog.Panel, ui.DialogPanel)
  assert.equal(ui.Dialog.Title, ui.DialogTitle)
  assert.equal(ui.Dialog.Description, ui.DialogDescription)
})

test('a mounted menu keeps its accessible roles and reports focus to the item render prop', async () => {
  const seen = []
  let renderer
  await act(async () => {
    renderer = create(
      h(ui.Menu, { as: 'div' },
        h(ui.MenuButton, { className: 'mi-icon-button' }, 'Actions'),
        h(ui.MenuItems, { static: true, className: 'mi-menu' },
          h(ui.MenuItem, null, props => {
            seen.push(props)
            return h('a', { 'data-active': props.focus }, 'link')
          }))))
  })
  const tree = renderer.toJSON()
  const button = tree.children[0]
  const items = tree.children[1]
  const item = items.children[0]
  assert.equal(button.type, 'button')
  assert.equal(button.props['aria-haspopup'], 'menu')
  assert.equal(button.props['aria-expanded'], false)
  assert.equal(items.props.role, 'menu')
  assert.equal(item.props.role, 'menuitem')
  assert.equal(item.props.tabIndex, -1)
  assert.equal(item.props['data-active'], false)
  const props = seen[seen.length - 1]
  assert.equal(typeof props.focus, 'boolean')
  assert.equal(typeof props.close, 'function')
  // active is the deprecated spelling of focus and still mirrors it exactly.
  assert.equal(props.active, props.focus)
  await act(async () => renderer.unmount())
})

test('no component still reaches the deprecated compound children or the active render prop', () => {
  for (const file of SOURCE_FILES) {
    const text = read(file)
    assert.doesNotMatch(text, /<Dialog\.(Panel|Title|Description)\b/, file + ' uses a compound Dialog child')
    assert.doesNotMatch(text, /<Menu\.(Button|Items|Item)\b/, file + ' uses a compound Menu child')
    assert.doesNotMatch(text, /\{\s*\(\{\s*active\s*\}\)/, file + ' still destructures the active render prop')
    assert.doesNotMatch(text, /data-active=\{active\}/, file + ' still mirrors the deprecated active flag')
  }
})

test('each component imports the flat parts it renders', () => {
  assert.match(read('src/components/ShellDialog.tsx'), /import \{ Dialog, DialogBackdrop, DialogPanel \} from '@headlessui\/react'/)
  assert.match(read('src/components/SearchModal.tsx'), /import \{ DialogTitle \} from '@headlessui\/react'/)
  assert.match(read('src/components/Navbar.tsx'), /import \{ Description, DialogTitle, Menu, MenuButton, MenuItem, MenuItems \} from '@headlessui\/react'/)
  assert.match(read('src/components/SwitchLang.tsx'), /import \{ Menu, MenuButton, MenuItem, MenuItems \} from '@headlessui\/react'/)
  assert.match(read('src/components/CustomEmbedLinkMenu.tsx'), /import \{ Description, Dialog, DialogBackdrop, DialogPanel, DialogTitle \} from '@headlessui\/react'/)
})

test('the dialog wrapper hands v2 the types and parts it expects', () => {
  const shell = read('src/components/ShellDialog.tsx')
  assert.match(shell, /initialFocus\?: RefObject<HTMLElement \| null>/)
  assert.match(shell, /<DialogBackdrop className="mi-scrim" \/>/)
  assert.match(shell, /<DialogPanel className=\{wide \? 'mi-panel mi-panel-wide' : 'mi-panel'\}>/)
})