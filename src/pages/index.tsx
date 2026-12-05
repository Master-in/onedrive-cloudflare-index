import { serverSideTranslations } from 'next-i18next/serverSideTranslations'
import DriveShell from '../components/DriveShell'

export default DriveShell

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ['common'])) } }
}
