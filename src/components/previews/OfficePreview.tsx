import type { OdFileObject } from '../../types'
import { FC, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/router'

import DownloadButtonGroup from '../DownloadBtnGtoup'
import { DownloadBtnContainer } from './Containers'
import { getBaseUrl } from '../../utils/getBaseUrl'
import { getStoredToken } from '../../utils/protectedRouteHandler'

/**
 * Office documents are rendered by Microsoft's own viewer, not by anything this app can bundle.
 *
 * The previous implementation used `preview-office-docs`, which declares `react ^16.0.0` as its
 * peer: it was installed against React 19, unpublished since 2022, and its only job was to put an
 * iframe around `view.officeapps.live.com`. Building that URL here removes a dead dependency whose
 * peer range can never be satisfied, and makes the contract visible: the viewer needs a publicly
 * reachable URL, which is why the source is built from `getBaseUrl()` rather than from a relative
 * path.
 *
 * `src` has to be absolute and URL-encoded. A protected file's token travels in the query string
 * exactly as it does for the other previews, so the viewer fetches the same bytes the page would.
 */
const OfficePreview: FC<{ file: OdFileObject }> = ({ file }) => {
  const { asPath } = useRouter()
  const hashedToken = getStoredToken(asPath)

  const docContainer = useRef<HTMLDivElement>(null)
  const [docContainerWidth, setDocContainerWidth] = useState(600)

  const docUrl = encodeURIComponent(
    `${getBaseUrl()}/api/raw/?path=${asPath}${hashedToken ? `&odpt=${hashedToken}` : ''}`
  )
  const viewerUrl = `https://view.officeapps.live.com/op/view.aspx?src=${docUrl}`

  useEffect(() => {
    setDocContainerWidth(docContainer.current ? docContainer.current.offsetWidth : 600)
  }, [])

  return (
    <div>
      <div className="overflow-scroll" ref={docContainer} style={{ maxHeight: '90vh' }}>
        <iframe
          // Keyed by the source so switching files reloads the viewer instead of showing the
          // previous document while the new one loads.
          key={viewerUrl}
          src={viewerUrl}
          title={file.name}
          width={docContainerWidth}
          height={600}
          // The viewer is a different origin and needs no access back into this page.
          sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
          referrerPolicy="no-referrer"
          style={{ border: 0, width: '100%', maxWidth: '100%' }}
        />
      </div>
      <DownloadBtnContainer>
        <DownloadButtonGroup />
      </DownloadBtnContainer>
    </div>
  )
}

export default OfficePreview
