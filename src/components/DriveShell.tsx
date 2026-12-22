import type { ParsedUrlQuery } from 'querystring'
import Head from 'next/head'
import { useTranslation } from 'react-i18next'
import { useRouter } from 'next/router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCloud } from '@fortawesome/free-solid-svg-icons'

import siteConfig from '../../config/site.config'
import Breadcrumb from './Breadcrumb'
import FileListing from './FileListing'
import Footer from './Footer'
import Navbar from './Navbar'
import SwitchLayout from './SwitchLayout'

export function pathSegments(query: ParsedUrlQuery): string[] {
  return Array.isArray(query.path) ? query.path : query.path ? [query.path] : []
}

export default function DriveShell() {
  const { query } = useRouter()
  const { t } = useTranslation()
  const segments = pathSegments(query)
  const current = segments[segments.length - 1]
  return (
    <div className="mi-shell">
      <Head>
        <title>{current ? current + ' · ' + siteConfig.title : siteConfig.title}</title>
      </Head>
      <a className="mi-skip" href="#drive-content">
        {t('Skip to content')}
      </a>
      <Navbar />
      <main id="drive-content" className="mi-wrap mi-main" tabIndex={-1}>
        <header className="mi-page-heading">
          <p className="mi-overline">
            <FontAwesomeIcon icon={faCloud} /> OneDrive
          </p>
          <h1>{current || t('All files')}</h1>
        </header>
        <div className="mi-toolbar">
          <Breadcrumb segments={segments} />
          <SwitchLayout />
        </div>
        <FileListing key={JSON.stringify(segments)} query={current ? query : undefined} />
      </main>
      <Footer />
    </div>
  )
}
