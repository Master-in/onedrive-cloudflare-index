/**
 * Navbar reads token presence straight from localStorage instead of copying it into
 * state from an effect. That means the server render must be token-free and must not
 * warn or differ from the client's first pass when tokens do exist.
 *
 * Run: node tests/navbar-hydration.test.mjs
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const swc = await import('next/dist/build/swc/index.js')

const stub = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
const STUBS = {
  'next/image':
    'export default function Image(p){const {src,alt,width,height,priority,...r}=p;return globalThis.React.createElement("img",{src,alt,width,height,...r})}',
  'next/link':
    'export default function Link(p){const {href,children,...r}=p;return globalThis.React.createElement("a",{href:typeof href==="string"?href:"#",...r},children)}',
  'next/router':
    'export const useRouter=()=>({asPath:"/private",pathname:"/private",query:{},push(){},reload(){}});export default {useRouter}',
  'react-i18next':
    'export const useTranslation=()=>({t:(k)=>k});export const Trans=p=>p.i18nKey;export const serverSideTranslations=async()=>({})',
  'react-hot-toast':
    'const f=()=>{};export default {success:f,error:f,loading:f,dismiss:f};export const Toaster=()=>null',
  'react-hotkeys-hook': 'export const useHotkeys=()=>{}',
  // Headless UI v2 exposes the parts as flat exports instead of compound children.
  '@headlessui/react':
    'export const Menu=()=>null;export const MenuButton=()=>null;export const MenuItems=()=>null;export const MenuItem=()=>null;export const Dialog=()=>null;export const DialogBackdrop=()=>null;export const DialogPanel=()=>null;export const DialogTitle=()=>null;export const Description=()=>null',
  '@fortawesome/react-fontawesome': 'export const FontAwesomeIcon=()=>null',
  // Navbar now imports icon definitions instead of asking the library to resolve strings.
  '@fortawesome/free-solid-svg-icons':
    'export const faEllipsis={};export const faKey={};export const faSearch={};export const faSignOutAlt={};export const faLink={};export const faMoon={};export const faSun={}',
  '@fortawesome/free-regular-svg-icons': 'export const faEnvelope={}',
  // src/utils/brandIcon.ts imports the brand definitions it maps by name; the stub has to export
  // every one of them, or the module fails to instantiate before the test can mount anything.
  '@fortawesome/free-brands-svg-icons':
    'export const faBilibili={};export const faDiscord={};export const faDocker={};export const faFacebook={};export const faGithub={};export const faInstagram={};export const faLinkedin={};export const faMastodon={};export const faNpm={};export const faQq={};export const faReddit={};export const faSoundcloud={};export const faSpotify={};export const faSteam={};export const faTelegram={};export const faTiktok={};export const faTwitch={};export const faTwitter={};export const faVimeo={};export const faWeibo={};export const faWeixin={};export const faYoutube={};export const faZhihu={}',
  // Only the children are isolated: Navbar itself runs for real.
  './SearchModal': 'export default function SearchModal(){return null}',
  './ShellDialog': 'export default function ShellDialog(){return null}',
  './SwitchLang': 'export default function SwitchLang(){return null}',
}

registerHooks({
  resolve(id, ctx, next) {
    if (STUBS[id]) return stub(STUBS[id])
    if (id.endsWith('/site.config')) return stub('export default globalThis.__siteConfig')
    if (id.endsWith('.css')) return stub('export default new Proxy({},{get:(_,k)=>String(k)})')
    if (id.startsWith('.') && !/\.[a-z]+$/i.test(id)) {
      const p = fileURLToPath(new URL(id, ctx.parentURL))
      for (const ext of ['.ts', '.tsx', '.js', '.json']) {
        try {
          readFileSync(p + ext)
          id += ext
          break
        } catch {}
      }
    }
    return next(id, ctx)
  },
  load(url, ctx, next) {
    if (url.startsWith('file:') && /\.(tsx|ts)$/.test(url)) {
      const path = fileURLToPath(url)
      const out = swc.transformSync(readFileSync(path, 'utf8'), {
        filename: path,
        jsc: {
          parser: { syntax: 'typescript', tsx: path.endsWith('.tsx') },
          transform: { react: { runtime: 'automatic' } },
          target: 'es2022',
        },
        module: { type: 'es6' },
      })
      return { format: 'module', source: out.code, shortCircuit: true }
    }
    return next(url, ctx)
  },
})

globalThis.__siteConfig = {
  protectedRoutes: ['/private'],
  links: [],
  email: '',
  title: 'Test',
  icon: '/icon.png',
  baseDirectory: '/Public',
  maxItems: 100,
  kvPrefix: '',
  userPrincipalName: 'owner@example.invalid',
}

const React = (await import('react')).default
globalThis.React = React
const { renderToStaticMarkup } = await import('react-dom/server')
const Navbar = (await import('../src/components/Navbar.tsx')).default

const storage = item => ({
  getItem: () => item,
  setItem: () => {},
  removeItem: () => {},
  clear: () => {},
})

test('the server render has no token even when localStorage holds one', () => {
  let reads = 0
  const base = storage(JSON.stringify('hash'))
  globalThis.window = {
    localStorage: { ...base, getItem: key => (reads++, base.getItem(key)) },
    navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }

  const html = renderToStaticMarkup(React.createElement(Navbar))

  // Server snapshot is 'no tokens'; nothing browser-only may be read while rendering it.
  assert.equal(reads, 0, 'server render must not touch localStorage')
  assert.doesNotMatch(html, /Logout/, 'the logout item belongs to the client snapshot')
  // useDeviceOS also renders its server snapshot, so the shortcut must not claim a Mac.
  assert.match(html, /Ctrl K/)
})
