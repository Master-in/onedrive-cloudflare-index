import Head from 'next/head'
import Image from 'next/image'
import { useRouter } from 'next/router'
import { useTranslation, Trans } from 'react-i18next'
import { serverSideTranslations } from '../../utils/i18nServer'

import siteConfig from '../../../config/site.config'
import apiConfig from '../../../config/api.config'
import { configHealth, type ConfigHealth, type HealthItem } from '../../utils/configHealth'
import { resolveRedirectUri } from '../../utils/redirectUri'
import Navbar from '../../components/Navbar'
import Footer from '../../components/Footer'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRight, faExclamationCircle, faExclamationTriangle } from '@fortawesome/free-solid-svg-icons'

/**
 * One row per required variable, marked with its state and where it belongs.
 *
 * The build/runtime distinction is the part people get wrong: a NEXT_PUBLIC_* value set only at
 * runtime leaves the built bundle empty, and the only cure is a rebuild. Naming that here, next to
 * the missing variable, is the whole point of this block.
 */
function DeploymentChecklist({ health }: { health: ConfigHealth }) {
  const { t } = useTranslation()
  const mark = (item: HealthItem) =>
    item.state === 'ok' ? '✅' : item.state === 'auto' ? 'ℹ️' : item.state === 'invalid' ? '⚠️' : '❌'

  return (
    <div className="my-4">
      <p className={'py-1 text-sm font-medium ' + (health.ready ? 'text-green-500' : 'text-red-400')}>
        <FontAwesomeIcon icon={health.ready ? faExclamationCircle : faExclamationCircle} className="mr-1" />
        {health.ready
          ? t('All required settings are present. Continue to authorise.')
          : t('Some required settings are missing. Fix them before authorising, or the next step will fail.')}
      </p>
      <ul className="my-2 space-y-1">
        {health.items.map(item => (
          <li key={item.variable} className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span aria-hidden>{mark(item)}</span>
            <code className="font-mono text-[0.8rem] font-medium">{item.variable}</code>
            <span className="text-xs opacity-70">[{item.scope === 'build' ? t('build') : t('runtime')}]</span>
            {item.state === 'invalid' && (
              <span className="text-xs text-red-400">{t('must be an absolute http(s) URL')}</span>
            )}
            {item.state === 'missing' && (
              <span className="text-xs text-red-400">{t('not set - see the label below')}</span>
            )}
            {item.state === 'auto' && (
              <span className="text-xs opacity-60">{t('derived from the request host - leave unset')}</span>
            )}
            {/* label is the English source text, so t() translates it like every other key. */}
            <span className="w-full text-xs opacity-60">{t(item.label)}</span>
          </li>
        ))}
      </ul>
      {!health.ready && (
        <p className="py-1 text-xs opacity-70">
          {t(
            'Build variables are inlined when the site is compiled, so after changing one the site must be rebuilt. Runtime secrets take effect on the next request.'
          )}
        </p>
      )}
    </div>
  )
}

export default function OAuthStep1({
  health,
  effectiveRedirectUri,
}: {
  health: ConfigHealth
  effectiveRedirectUri: string
}) {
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
            <h1 className="mb-4 text-center text-2xl font-bold">
              {t('Welcome to your new onedrive-cloudflare-index 🎉')}
            </h1>

            <h3 className="mt-4 mb-2 text-lg font-medium">{t('Step 1/3: Preparations')}</h3>

            <p className="py-1 text-sm font-medium text-yellow-400">
              <Trans>
                <FontAwesomeIcon icon={faExclamationTriangle} className="mr-1" /> If you have not specified a REDIS_URL
                in the environment variables of this deployment, go initialise one at{' '}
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
                  Upstash Redis - getting started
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
                authorising onedrive-cloudflare-index with your own Microsoft account.
              </Trans>
            </p>

            {/* The full checklist, not just the client id. A missing secret or REDIS_URL used to go
                unnoticed here and only surfaced as an ambiguous failure after Microsoft had already
                handed back a code, which reads like an app-registration problem rather than a
                deployment one. */}
            <DeploymentChecklist health={health} />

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
                      {/* The value actually used: the configured override, or the one derived from
                          this request. Showing it lets the operator copy the exact string into Entra,
                          which is the step no code can skip. */}
                      <code className="font-mono text-sm">
                        {effectiveRedirectUri || t('could not be derived from this request')}
                      </code>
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
                  router.push('/onedrive-cloudflare-index-oauth/step-2')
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

export async function getServerSideProps({ locale, req }) {
  return {
    props: {
      // Computed per request on the server, so it reflects the deployed environment rather than
      // whatever the browser happens to hold.
      health: configHealth(),
      // The exact URI an authorisation would use, so the checklist can show what to register in
      // Entra instead of making the operator reconstruct it from the domain.
      effectiveRedirectUri: resolveRedirectUri(req.headers, apiConfig.redirectUri),
      ...(await serverSideTranslations(locale, ['common'])),
    },
  }
}
