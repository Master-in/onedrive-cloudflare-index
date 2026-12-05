import Link from 'next/link'
import { useState } from 'react'
import type { OdFolderChildren } from '../types'
import { formatModifiedDateTime } from '../utils/fileDetails'
import { getStoredToken } from '../utils/protectedRouteHandler'
import { FolderBrowser, FolderLayoutProps, ItemIcon, ItemName } from './FolderBrowser'
import styles from './FileBrowser.module.css'

function Thumbnail({ item, path }: { item: OdFolderChildren; path: string }) {
  const [broken, setBroken] = useState(false)
  const token = getStoredToken(path)
  return (
    <span aria-hidden="true" className={styles.thumbnail}>
      {item.folder || broken ? (
        <>
          <ItemIcon item={item} />
          {item.folder && <small>{item.folder.childCount}</small>}
        </>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={'/api/thumbnail/?path=' + path + '&size=medium' + (token ? '&odpt=' + token : '')}
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
        />
      )}
    </span>
  )
}

export default function FolderGridLayout(model: FolderLayoutProps) {
  return (
    <FolderBrowser
      model={model}
      grid
      renderLink={(item, path) => (
        <Link href={path} className={styles.tileLink} title={item.name}>
          <Thumbnail item={item} path={path} />
          <span className={styles.itemDetails}>
            <ItemName item={item} />
            <time className={styles.meta} dateTime={item.lastModifiedDateTime}>
              {formatModifiedDateTime(item.lastModifiedDateTime)}
            </time>
          </span>
        </Link>
      )}
    />
  )
}
