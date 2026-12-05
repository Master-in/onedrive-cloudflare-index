import Link from 'next/link'
import { formatModifiedDateTime, humanFileSize } from '../utils/fileDetails'
import { FolderBrowser, FolderLayoutProps, ItemIcon, ItemName } from './FolderBrowser'
import styles from './FileBrowser.module.css'

export default function FolderListLayout(model: FolderLayoutProps) {
  return (
    <FolderBrowser
      model={model}
      renderLink={(item, path) => (
        <Link href={path} className={styles.rowLink} title={item.name}>
          <span aria-hidden="true" className={styles.itemIcon}>
            <ItemIcon item={item} />
          </span>
          <span className={styles.itemDetails}>
            <ItemName item={item} />
            <span className={styles.meta}>
              <time dateTime={item.lastModifiedDateTime}>{formatModifiedDateTime(item.lastModifiedDateTime)}</time>
              {' · '}
              {humanFileSize(item.size)}
            </span>
          </span>
        </Link>
      )}
    />
  )
}
