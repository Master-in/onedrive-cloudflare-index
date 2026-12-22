import type { OdFileObject } from '../../types'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { useTranslation } from 'react-i18next'
import { getFileIcon } from '../../utils/getFileIcon'
import { formatModifiedDateTime, humanFileSize } from '../../utils/fileDetails'
import DownloadButtonGroup from '../DownloadBtnGtoup'
import { DownloadBtnContainer, PreviewContainer } from './Containers'
import styles from '../FileBrowser.module.css'

export default function DefaultPreview({ file }: { file: OdFileObject }) {
  const { t } = useTranslation()
  const hashes = file.file.hashes
  return (
    <div>
      <PreviewContainer>
        <header className="mb-5 flex items-center gap-3">
          <span className={styles.itemIcon}>
            <FontAwesomeIcon icon={getFileIcon(file.name, { video: !!file.video })} />
          </span>
          <h2 className="min-w-0 text-lg font-semibold">{file.name}</h2>
        </header>
        <dl className="grid gap-4 sm:grid-cols-3">
          {[
            [t('Last modified'), formatModifiedDateTime(file.lastModifiedDateTime)],
            [t('File size'), humanFileSize(file.size)],
            [t('MIME type'), file.file.mimeType ?? t('Unavailable')],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className={styles.meta}>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <h3 className="mt-5 mb-2 font-semibold">{t('Hashes')}</h3>
        <dl className="grid gap-2">
          {[
            ['Quick XOR', hashes?.quickXorHash],
            ['SHA1', hashes?.sha1Hash],
            ['SHA256', hashes?.sha256Hash],
          ].map(([label, value]) => (
            <div key={label} className={styles.linkBox}>
              <dt>{label}</dt>
              <dd className="min-w-0 font-mono text-sm">{value ?? t('Unavailable')}</dd>
            </div>
          ))}
        </dl>
      </PreviewContainer>
      <DownloadBtnContainer>
        <DownloadButtonGroup />
      </DownloadBtnContainer>
    </div>
  )
}
