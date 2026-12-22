import '@fortawesome/fontawesome-svg-core/styles.css'

import '../styles/globals.css'
import '../styles/markdown-github.css'

// Register through the same ESM entry @fortawesome/react-fontawesome imports: requiring the
// CommonJS build gave _app and the components different library objects (React #418 mismatch).
import { library, config } from '@fortawesome/fontawesome-svg-core'
config.autoAddCss = false

import {
  faFileImage,
  faFilePdf,
  faFileWord,
  faFilePowerpoint,
  faFileExcel,
  faFileAudio,
  faFileVideo,
  faFileArchive,
  faFileCode,
  faFileAlt,
  faFile,
  faFolder,
  faCopy,
  faArrowAltCircleDown,
  faTrashAlt,
  faEnvelope,
  faFlag,
  faCheckCircle,
} from '@fortawesome/free-regular-svg-icons'
import {
  faSearch,
  faPen,
  faCheck,
  faPlus,
  faMinus,
  faCopy as faCopySolid,
  faAngleRight,
  faDownload,
  faMusic,
  faArrowLeft,
  faArrowRight,
  faFileDownload,
  faUndo,
  faBook,
  faKey,
  faSignOutAlt,
  faCloud,
  faChevronCircleDown,
  faChevronDown,
  faLink,
  faExternalLinkAlt,
  faExclamationCircle,
  faExclamationTriangle,
  faTh,
  faThLarge,
  faThList,
  faHome,
  faLanguage,
} from '@fortawesome/free-solid-svg-icons'

import type { AppProps } from 'next/app'
import NextNProgress from 'nextjs-progressbar'
import { I18nextProvider } from 'react-i18next'
import { activateLocale, getI18n } from '../utils/i18nConfig'

// Brand icons are not registered here. The barrel package re-exports all 465 of them with their
// glyph paths, and spreading that list into library.add() put every one into the first-load bundle
// (about 466 KB raw / 180 KB gzip) to render the two links site.config actually configures.
// src/utils/brandIcon.ts imports the handful it maps by name, so the component receives a ready
// definition and never needs the library to resolve a brand string.
library.add(
  faFileImage,
  faFilePdf,
  faFileWord,
  faFilePowerpoint,
  faFileExcel,
  faFileAudio,
  faFileVideo,
  faFileArchive,
  faFileCode,
  faFileAlt,
  faFile,
  faFlag,
  faFolder,
  faMusic,
  faArrowLeft,
  faArrowRight,
  faAngleRight,
  faFileDownload,
  faCopy,
  faCopySolid,
  faPlus,
  faMinus,
  faDownload,
  faLink,
  faUndo,
  faBook,
  faArrowAltCircleDown,
  faKey,
  faTrashAlt,
  faSignOutAlt,
  faEnvelope,
  faCloud,
  faChevronCircleDown,
  faExternalLinkAlt,
  faExclamationCircle,
  faExclamationTriangle,
  faHome,
  faCheck,
  faCheckCircle,
  faSearch,
  faChevronDown,
  faTh,
  faThLarge,
  faThList,
  faLanguage,
  faPen
)

function MyApp({ Component, pageProps }: AppProps) {
  // The locale is decided per request by next.config's i18n routing and carried in pageProps
  // by getServerSideProps. Arming the shared instance during render, not in an effect, keeps
  // the very first paint translated: an effect runs after the markup exists.
  const locale = pageProps?.i18n?.locale
  const bundles = pageProps?.i18n?.bundles
  const i18n = getI18n()
  if (bundles && locale) {
    for (const [namespace, bundle] of Object.entries(bundles)) {
      if (!i18n.hasResourceBundle(locale, namespace)) i18n.addResourceBundle(locale, namespace, bundle, true, true)
    }
  }
  activateLocale(locale)

  return (
    <I18nextProvider i18n={i18n}>
      <NextNProgress height={2} color="var(--mi-primary)" options={{ showSpinner: false }} />
      <Component {...pageProps} />
    </I18nextProvider>
  )
}

export default MyApp
