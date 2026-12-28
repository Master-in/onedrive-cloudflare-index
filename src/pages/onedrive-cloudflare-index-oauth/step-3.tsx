import Head from 'next/head'
import Image from 'next/image'
import { useRouter } from 'next/router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheckCircle } from '@fortawesome/free-regular-svg-icons'
import { faArrowLeft, faExclamationCircle, faHome } from '@fortawesome/free-solid-svg-icons'
import { useTranslation, Trans } from 'react-i18next'
import { serverSideTranslations } from '../../utils/i18nServer'

import siteConfig from '../../../config/site.config'
import Navbar from '../../components/Navbar'
import Footer from '../../components/Footer'

export default function OAuthStep3({ completed }: { completed: boolean }) {
  const router = useRouter()

  const { t } = useTranslation()

  return (
    <div className="mi-shell">
      <Head>
        <title>{t('OAuth Step 3 - {{title}}', { title: siteConfig.title })}</title>
      </Head>

      <Navbar />
      <main className="mi-wrap mi-main mi-setup">
        <div className="w-full">
          <div className="mi-setup-card">
            <div className="mx-auto w-52">
              <Image
                src="/images/fabulous-celebration.png"
                width={912}
                height={912}
                alt="fabulous celebration"
                priority
              />
            </div>
            <h1 className="mb-4 text-center text-2xl font-bold">
              {t('Welcome to your new onedrive-cloudflare-index 🎉')}
            </h1>

            <h3 className="mt-4 mb-2 text-lg font-medium">{t('Step 3/3: Setup complete')}</h3>

            {completed ? (
              <div>
                <p className="py-1 font-medium">
                  <FontAwesomeIcon icon={faCheckCircle} className="mr-1 text-green-500" />
                  {t('Success! The server exchanged the code and stored the tokens.')}
                </p>
                <p className="py-1 text-sm">
                  {t(
                    'The access and refresh tokens stay on the server. This page and this browser received no token, code or client secret. Your drive is ready when the home page loads without asking you to sign in again.'
                  )}
                </p>
                <div className="mt-6 mb-2 text-right">
                  <button className="mi-button mi-primary ml-auto" onClick={() => router.push('/')}>
                    <span>{t('Return home')}</span> <FontAwesomeIcon icon={faHome} />
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <p className="py-1 font-medium text-red-500">
                  <FontAwesomeIcon icon={faExclamationCircle} className="mr-1" />
                  {t('Setup was not completed.')}
                </p>
                <p className="py-1 text-sm">
                  {t(
                    'Open step 2 again and paste the address your browser was redirected to. If the sign-in window closed, start the flow from the beginning so a fresh state is issued.'
                  )}
                </p>
                <div className="mt-6 mb-2 text-right">
                  <button
                    className="mi-button mi-primary ml-auto"
                    onClick={() => router.push('/onedrive-cloudflare-index-oauth/step-2')}
                  >
                    <FontAwesomeIcon icon={faArrowLeft} /> <span>{t('Restart')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      <Footer />
    </div>
  )
}

export async function getServerSideProps({ query, locale }) {
  return {
    props: {
      completed: query?.status === 'done',
      ...(await serverSideTranslations(locale, ['common'])),
    },
  }
}
