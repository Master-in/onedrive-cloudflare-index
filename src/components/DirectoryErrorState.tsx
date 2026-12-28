import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCloud, faFolderOpen, faTriangleExclamation, faWifi } from '@fortawesome/free-solid-svg-icons'
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons'
import styles from './FileBrowser.module.css'

import type { DirectoryError } from '../utils/requestError'

// IconDefinition, not a string: a string is not assignable to the IconProp the
// component expects and would additionally need library.add() registration.
const COPY: Record<DirectoryError['kind'], { icon: IconDefinition; title: string }> = {
  'not-found': { icon: faFolderOpen, title: "We couldn't find this folder." },
  server: { icon: faCloud, title: "The server couldn't load this folder." },
  // Reuses an existing, already-translated string: this case is a deployment or
  // connectivity problem, not a missing folder.
  network: { icon: faWifi, title: 'Could not reach the server. Check the deployment and try again.' },
  // A populated deployment that never finished setup. The copy must name the kind of problem, not
  // the folder, because that is what the visitor has to act on.
  setup: {
    icon: faTriangleExclamation,
    title: 'This site has not finished being set up. Open the setup guide to see what is missing.',
  },
  unknown: { icon: faTriangleExclamation, title: "The server couldn't load this folder." },
  unauthorized: { icon: faTriangleExclamation, title: "The server couldn't load this folder." },
  forbidden: { icon: faTriangleExclamation, title: "The server couldn't load this folder." },
}

/**
 * Error surface for a directory request.
 *
 * Only the classified kind is used, never the upstream message, so a gateway HTML
 * page can never be echoed into the page. Retry is offered only when retrying can
 * plausibly help, and a genuine 404 is never presented as a retryable fault.
 */
export default function DirectoryErrorState({ error, onRetry }: { error: DirectoryError; onRetry?: () => void }) {
  const { t } = useTranslation()
  const copy = COPY[error.kind] ?? COPY.unknown

  return (
    <section className={styles.state} role="alert" data-error-kind={error.kind}>
      <span className={styles.stateIcon}>
        <FontAwesomeIcon icon={copy.icon} />
      </span>
      <h2>{t(copy.title)}</h2>
      {error.retryable && onRetry && (
        <button type="button" className={styles.button} onClick={onRetry}>
          {t('Try again')}
        </button>
      )}
      {/* The actionable control for an unconfigured deployment: not a retry (retrying changes
          nothing) and not Home (which lands right back here). */}
      {error.kind === 'setup' && (
        <Link href="/onedrive-cloudflare-index-oauth/step-1" className={styles.button}>
          {t('Open setup guide')}
        </Link>
      )}
      <Link href="/" className={styles.button}>
        {t('Home')}
      </Link>
    </section>
  )
}
