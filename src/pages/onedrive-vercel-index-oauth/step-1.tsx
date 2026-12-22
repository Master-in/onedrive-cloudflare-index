import Head from 'next/head'
import Image from 'next/image'
import { useRouter } from 'next/router'
import { useTranslation, Trans } from 'react-i18next'
import { serverSideTranslations } from '../../utils/i18nServer'

import siteConfig from '../../../config/site.config'
import apiConfig from '../../../config/api.config'
import Navbar from '../../components/Navbar'
import Footer from '../../components/Footer'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRight, faExclamationCircle, faExclamationTriangle } from '@fortawesome/free-solid-svg-icons'

export default function OAuthStep1() {
  const router = useRouter()

  const { t } = useTranslation()

  return (
    <div className="mi-shell">
      <Head>
        <title>{t('OAuth Step 1 - {{title}}', { title: siteConfig.title })}</title>
      </Head>

      <Navbar />
      <main className="mi-wrap mi-main mi-setup">
        <div className="w-full">
          <div className="mi-setup-card">
            <div className="mx-auto w-52">
              <Image src="/images/fabulous-fireworks.png" width={912} height={912} alt="fabulous fireworks" priority />
            </div>
            <h1 className="mb-4 text-center text-2xl font-bold">{t('Welcome to your new onedrive-vercel-index 🎉')}</h1>

            <h3 className="mt-4 mb-2 text-lg font-medium">{t('Step 1/3: Preparations')}</h3>

            <p className="py-1 text-sm font-medium text-yellow-400">
              <Trans>
                <FontAwesomeIcon icon={faExclamationTriangle} className="mr-1" /> If you have not specified a REDIS_URL
                inside your Vercel env variable, go initialise one at{' '}
                <a href="https://upstash.com/" target="_blank" rel="noopener noreferrer" className="underline">
                  Upstash
                </a>
                . Docs:{' '}
                <a
                  href="https://docs.upstash.com/redis/howto/vercelintegration"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  Vercel Integration - Upstash
                </a>
                .
              </Trans>
            </p>

            <p className="py-1">
              <Trans>
                Authorisation is required as no valid{' '}
                <code className="font-mono text-sm underline decoration-pink-600 decoration-wavy">access_token</code> or{' '}
                <code className="font-mono text-sm underline decoration-green-600 decoration-wavy">refresh_token</code>{' '}
                is present on this deployed instance. Check the following configurations before proceeding with
                authorising onedrive-vercel-index with your own Microsoft account.
              </Trans>
            </p>

            {!apiConfig.clientId && (
              <p className="py-1 text-sm font-medium text-red-400">
                <FontAwesomeIcon icon={faExclamationCircle} className="mr-1" />
                {t(
                  'No app ID is configured yet. Set NEXT_PUBLIC_MS_CLIENT_ID and MS_CLIENT_SECRET, redeploy, then restart this setup.'
                )}
              </p>
            )}

            <div className="my-4 overflow-x-auto">
              <table className="min-w-full table-auto">
                <tbody>
                  <tr className="border-y bg-white dark:border-gray-700 dark:bg-gray-900">
                    <td className="bg-gray-50 px-3 py-1 text-left text-xs font-medium tracking-wider text-gray-700 uppercase dark:bg-gray-800 dark:text-gray-400">
                      CLIENT_ID
                    </td>
                    <td className="px-3 py-1 whitespace-nowrap text-gray-500 dark:text-gray-400">
                      <code className="font-mono text-sm">{apiConfig.clientId}</code>
                    </td>
                  </tr>
                  <tr className="border-y bg-white dark:border-gray-700 dark:bg-gray-900">
                    <td className="bg-gray-50 px-3 py-1 text-left text-xs font-medium tracking-wider text-gray-700 uppercase dark:bg-gray-800 dark:text-gray-400">
                      CLIENT_SECRET*
                    </td>
                    <td className="px-3 py-1 whitespace-nowrap text-gray-500 dark:text-gray-400">
                      <code className="font-mono text-sm">
                        {t('server-side only, never shown to the browser (MS_CLIENT_SECRET)')}
                      </code>
                    </td>
                  </tr>
                  <tr className="border-y bg-white dark:border-gray-700 dark:bg-gray-900">
                    <td className="bg-gray-50 px-3 py-1 text-left text-xs font-medium tracking-wider text-gray-700 uppercase dark:bg-gray-800 dark:text-gray-400">
                      OWNER
                    </td>
                    <td className="px-3 py-1 whitespace-nowrap text-gray-500 dark:text-gray-400">
                      <code className="font-mono text-sm">{siteConfig.userPrincipalName}</code>
                    </td>
                  </tr>
                  <tr className="border-y bg-white dark:border-gray-700 dark:bg-gray-900">
                    <td className="bg-gray-50 px-3 py-1 text-left text-xs font-medium tracking-wider text-gray-700 uppercase dark:bg-gray-800 dark:text-gray-400">
                      REDIRECT_URI
                    </td>
                    <td className="px-3 py-1 whitespace-nowrap text-gray-500 dark:text-gray-400">
                      <code className="font-mono text-sm">{apiConfig.redirectUri}</code>
                    </td>
                  </tr>
                  <tr className="border-y bg-white dark:border-gray-700 dark:bg-gray-900">
                    <td className="bg-gray-50 px-3 py-1 text-left text-xs font-medium tracking-wider text-gray-700 uppercase dark:bg-gray-800 dark:text-gray-400">
                      Auth API URL
                    </td>
                    <td className="px-3 py-1 whitespace-nowrap text-gray-500 dark:text-gray-400">
                      <code className="font-mono text-sm">{apiConfig.authApi}</code>
                    </td>
                  </tr>
                  <tr className="border-y bg-white dark:border-gray-700 dark:bg-gray-900">
                    <td className="bg-gray-50 px-3 py-1 text-left text-xs font-medium tracking-wider text-gray-700 uppercase dark:bg-gray-800 dark:text-gray-400">
                      Drive API URL
                    </td>
                    <td className="px-3 py-1 whitespace-nowrap text-gray-500 dark:text-gray-400">
                      <code className="font-mono text-sm">{apiConfig.driveApi}</code>
                    </td>
                  </tr>
                  <tr className="border-y bg-white dark:border-gray-700 dark:bg-gray-900">
                    <td className="bg-gray-50 px-3 py-1 text-left text-xs font-medium tracking-wider text-gray-700 uppercase dark:bg-gray-800 dark:text-gray-400">
                      API Scope
                    </td>
                    <td className="px-3 py-1 whitespace-nowrap text-gray-500 dark:text-gray-400">
                      <code className="font-mono text-sm">{apiConfig.scope}</code>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p className="py-1 text-sm font-medium">
              <Trans>
                <FontAwesomeIcon icon={faExclamationTriangle} className="mr-1 text-yellow-400" /> If anything is missing
                or incorrect, set the matching environment variables in your deployment (public values must be rebuilt,
                the secret must stay server-side) and redeploy this instance.
              </Trans>
            </p>

            <div className="mt-6 mb-2 text-right">
              <button
                className="mi-button mi-primary ml-auto"
                onClick={() => {
                  router.push('/onedrive-vercel-index-oauth/step-2')
                }}
              >
                <span>{t('Proceed to OAuth')}</span> <FontAwesomeIcon icon={faArrowRight} />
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
      ...(await serverSideTranslations(locale, ['common'])),
    },
  }
}
