import Head from 'next/head'
import Image from 'next/image'
import { useRouter } from 'next/router'
import { useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faArrowRight,
  faExclamationCircle,
  faExclamationTriangle,
  faExternalLinkAlt,
} from '@fortawesome/free-solid-svg-icons'
import { useTranslation, Trans } from 'react-i18next'
import { serverSideTranslations } from '../../utils/i18nServer'

import siteConfig from '../../../config/site.config'
import apiConfig from '../../../config/api.config'
import Navbar from '../../components/Navbar'
import Footer from '../../components/Footer'
import { LoadingIcon } from '../../components/Loading'
import { OAUTH_ENDPOINT, checkCallbackUrl, submitRedirectUrl } from '../../utils/oauthSetup'

export default function OAuthStep2({ configured, redirectUri }: { configured: boolean; redirectUri: string }) {
  const router = useRouter()

  const [redirectedUrl, setRedirectedUrl] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const { t } = useTranslation()

  const callback = checkCallbackUrl(redirectedUrl, redirectUri)

  const finish = async () => {
    if (!callback.ok) {
      setMessage(callback.message)
      return
    }
    setMessage(null)
    setSubmitting(true)
    const outcome = await submitRedirectUrl(redirectedUrl.trim())
    if (outcome.ok) {
      router.push('/onedrive-cloudflare-index-oauth/step-3?status=done')
      return
    }
    setSubmitting(false)
    setMessage(outcome.message)
  }

  return (
    <div className="mi-shell">
      <Head>
        <title>{t('OAuth Step 2 - {{title}}', { title: siteConfig.title })}</title>
      </Head>

      <Navbar />
      <main className="mi-wrap mi-main mi-setup">
        <div className="w-full">
          <div className="mi-setup-card">
            <div className="mx-auto w-52">
              <Image
                src="/images/fabulous-come-back-later.png"
                width={912}
                height={912}
                alt="fabulous come back later"
                priority
              />
            </div>
            <h1 className="mb-4 text-center text-2xl font-bold">
              {t('Welcome to your new onedrive-cloudflare-index 🎉')}
            </h1>

            <h3 className="mt-4 mb-2 text-lg font-medium">{t('Step 2/3: Authorise with Microsoft')}</h3>

            <p className="py-1 text-sm font-medium text-red-400">
              <Trans>
                <FontAwesomeIcon icon={faExclamationCircle} className="mr-1" /> If you are not the owner of this
                website, stop now, as continuing with this process may expose your personal files in OneDrive.
              </Trans>
            </p>

            {!configured && (
              <p className="py-1 text-sm font-medium text-yellow-400">
                <FontAwesomeIcon icon={faExclamationTriangle} className="mr-1" />
                {t(
                  'This deployment has no app ID yet. Set NEXT_PUBLIC_MS_CLIENT_ID and MS_CLIENT_SECRET, then redeploy before authorising.'
                )}
              </p>
            )}

            <p className="py-1">
              {t(
                'The sign-in runs on the server: it creates a one-time state and PKCE verifier, redirects to Microsoft, and keeps the whole exchange out of this page.'
              )}
            </p>

            <a
              href={OAUTH_ENDPOINT}
              target="_blank"
              rel="noopener noreferrer"
              className="relative my-2 block cursor-pointer rounded border border-gray-500/50 bg-gray-50 font-mono text-sm hover:opacity-80 dark:bg-gray-800"
            >
              <div className="absolute top-0 right-0 p-1 opacity-60">
                <FontAwesomeIcon icon={faExternalLinkAlt} />
              </div>
              <pre className="overflow-x-auto p-2 whitespace-pre-wrap">
                <code>{OAUTH_ENDPOINT}</code>
              </pre>
            </a>

            <p className="py-1">
              {t(
                'Open the link to sign in with the Microsoft account that owns this drive. Your browser leaves this site, so keep this tab open: after consent it lands on the redirect address, which you paste below.'
              )}
            </p>

            <div className="mx-auto my-4 w-2/3 overflow-hidden rounded">
              <Image src="/images/step-2-screenshot.png" width={1466} height={607} alt="step 2 screenshot" />
            </div>

            <input
              className={`my-2 w-full flex-1 rounded border bg-gray-50 p-2 font-mono text-sm font-medium focus:ring-3 focus:outline-none dark:bg-gray-800 dark:text-white ${
                callback.ok
                  ? 'border-green-500/50 focus:ring-green-500/30 dark:focus:ring-green-500/40'
                  : 'border-red-500/50 focus:ring-red-500/30 dark:focus:ring-red-500/40'
              }`}
              autoFocus
              type="text"
              placeholder={redirectUri + '/?code=...'}
              value={redirectedUrl}
              onChange={e => {
                setRedirectedUrl(e.target.value)
                setMessage(null)
              }}
            />

            <p className="py-1">{t('The redirect address you pasted is:')}</p>
            <p className="my-2 truncate overflow-hidden rounded border border-gray-400/20 bg-gray-50 p-2 font-mono text-sm opacity-80 dark:bg-gray-800">
              {callback.ok ? t('✅ Address accepted, it can be submitted.') : t('❌ Paste the full redirect address.')}
            </p>

            {message && (
              <p className="py-1 text-sm font-medium text-red-400" role="alert">
                <FontAwesomeIcon icon={faExclamationCircle} className="mr-1" /> {t(message)}
              </p>
            )}

            <div className="mt-6 mb-2 text-right">
              <button className="mi-button mi-primary ml-auto" disabled={!callback.ok || submitting} onClick={finish}>
                {submitting ? (
                  <>
                    <span>{t('Authorising')}</span> <LoadingIcon className="ml-1 inline h-4 w-4 animate-spin" />
                  </>
                ) : (
                  <>
                    <span>{t('Finish setup')}</span> <FontAwesomeIcon icon={faArrowRight} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  )
}

export async function getServerSideProps({ locale }) {
  return {
    props: {
      // Read on the server, not in the browser. config/api.config.js is a CommonJS module and webpack
      // leaves its `process.env.NEXT_PUBLIC_*` reads untouched, so the client bundle gets an empty
      // value and a client-side `Boolean(apiConfig.clientId)` would always be false - the page would
      // claim the deployment is unconfigured even when it is. The OAuth exchange runs on the server
      // anyway, so the server's value is the authoritative one.
      configured: Boolean(apiConfig.clientId),
      redirectUri: apiConfig.redirectUri,
      ...(await serverSideTranslations(locale, ['common'])),
    },
  }
}
