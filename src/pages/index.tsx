import DriveShell from '../components/DriveShell'
import { serverSideTranslations } from '../utils/i18nServer'

export default DriveShell

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ['common'])) } }
}
