import DriveShell from '../components/DriveShell'
import { serverSideTranslations } from '../utils/i18nServer'
import { configHealth } from '../utils/configHealth'

export default DriveShell

export async function getServerSideProps({ locale }) {
  // If the deployment is missing required settings, send the visitor to the setup guide rather than
  // rendering a listing whose every request would fail. redirect, not an error page: the guide is
  // where the fix lives, and src/utils/configHealth.ts lists exactly what is missing.
  //
  // This is a redirect rather than a 503 so the browser address bar ends up at the guide, which is
  // also what a bookmark or a shared link benefits from. The full check runs on the guide itself,
  // so a deployment that is mid-setup still gets the checklist there.
  if (!configHealth().ready) {
    return { redirect: { destination: '/onedrive-cloudflare-index-oauth/step-1', permanent: false } }
  }
  return { props: { ...(await serverSideTranslations(locale, ['common'])) } }
}
