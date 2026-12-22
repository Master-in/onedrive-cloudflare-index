import Link from 'next/link'
import { Trans, useTranslation } from 'react-i18next'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faExclamationCircle } from '@fortawesome/free-solid-svg-icons'
import styles from './FileBrowser.module.css'

export default function FourOhFour({ errorMsg }: { errorMsg: string }) {
  const { t } = useTranslation()
  return (
    <section className={styles.state} role="alert">
      <span className={styles.stateIcon}>
        <FontAwesomeIcon icon={faExclamationCircle} />
      </span>
      <h2>
        <Trans i18nKey="Oops, that's a <1>four-oh-four</1>." components={{ 1: <span /> }} />
      </h2>
      <code>{errorMsg}</code>
      <p>
        <Trans
          i18nKey="Press <2>F12</2> and open devtools for more details, or seek help at <6>onedrive-vercel-index discussions</6>."
          components={{
            2: <kbd />,
            6: (
              <a
                href="https://github.com/spencerwooo/onedrive-vercel-index/discussions"
                target="_blank"
                rel="noopener noreferrer"
              />
            ),
          }}
        />
      </p>
      <Link href="/" className={styles.button}>
        {t('Home')}
      </Link>
    </section>
  )
}
