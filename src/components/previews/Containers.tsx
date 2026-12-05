import type { ReactNode } from 'react'
import styles from '../FileBrowser.module.css'

export function PreviewContainer({ children }: { children: ReactNode }) {
  return <div className={styles.preview}>{children}</div>
}

export function DownloadBtnContainer({ children }: { children: ReactNode }) {
  return <div className={styles.dock}>{children}</div>
}
