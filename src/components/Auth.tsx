import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRight, faKey } from '@fortawesome/free-solid-svg-icons'
import { useRouter } from 'next/router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { matchProtectedRoute } from '../utils/protectedRouteHandler'
import useLocalStorage from '../utils/useLocalStorage'
import styles from './FileBrowser.module.css'

export default function Auth({ redirect }: { redirect: string }) {
  const router = useRouter()
  const [token, setToken] = useState('')
  const [, setPersistedToken] = useLocalStorage(matchProtectedRoute(redirect), '')
  const { t } = useTranslation()
  return (
    <section className={styles.state}>
      <span className={styles.stateIcon}>
        <FontAwesomeIcon icon={faKey} />
      </span>
      <h2>
        <label htmlFor="folder-password">{t('Enter Password')}</label>
      </h2>
      <p id="password-hint">
        {t('This route (the folder itself and the files inside) is password protected. ')}
        {t('If you know the password, please enter it below.')}
      </p>
      <form
        className={styles.authForm}
        onSubmit={event => {
          event.preventDefault()
          setPersistedToken(token)
          router.reload()
        }}
      >
        <input
          className={styles.input}
          id="folder-password"
          aria-describedby="password-hint"
          autoComplete="current-password"
          required
          type="password"
          value={token}
          onChange={event => setToken(event.target.value)}
        />
        <button className={[styles.button, styles.primary].join(' ')} type="submit" aria-label={t('Enter Password')}>
          <FontAwesomeIcon icon={faArrowRight} />
        </button>
      </form>
    </section>
  )
}
