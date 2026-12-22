import { MouseEventHandler, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCopy, faFileDownload, faPen } from '@fortawesome/free-solid-svg-icons'
import { IconProp } from '@fortawesome/fontawesome-svg-core'
import toast from 'react-hot-toast'
import { useCopyToClipboard } from '../utils/useCopyToClipboard'
import { useTranslation } from 'react-i18next'

import Image from 'next/image'
import { useRouter } from 'next/router'

import { getBaseUrl } from '../utils/getBaseUrl'
import { getStoredToken } from '../utils/protectedRouteHandler'
import CustomEmbedLinkMenu from './CustomEmbedLinkMenu'

import styles from './FileBrowser.module.css'
import { getRawLink } from './fileBrowserLinks'

export const DownloadButton = ({
  onClickCallback,
  btnColor,
  btnText,
  btnIcon,
  btnImage,
  btnTitle,
}: {
  onClickCallback: MouseEventHandler<HTMLButtonElement>
  btnColor?: string
  btnText: string
  btnIcon?: IconProp
  btnImage?: string
  btnTitle?: string
}) => {
  return (
    <button
      className={[styles.button, btnColor === 'blue' ? styles.primary : ''].join(' ')}
      type="button"
      title={btnTitle}
      onClick={onClickCallback}
    >
      {btnIcon && <FontAwesomeIcon icon={btnIcon} />}
      {btnImage && <Image src={btnImage} alt="" width={20} height={20} priority />}
      <span>{btnText}</span>
    </button>
  )
}

const DownloadButtonGroup = () => {
  const { asPath } = useRouter()
  const hashedToken = getStoredToken(asPath)

  const clipboard = useCopyToClipboard()
  const [menuOpen, setMenuOpen] = useState(false)

  const { t } = useTranslation()

  return (
    <>
      <CustomEmbedLinkMenu key={asPath} menuOpen={menuOpen} setMenuOpen={setMenuOpen} path={asPath} />
      <div className="flex flex-wrap justify-center gap-2">
        <DownloadButton
          onClickCallback={() => window.open(getRawLink(asPath, hashedToken))}
          btnColor="blue"
          btnText={t('Download')}
          btnIcon={faFileDownload}
          btnTitle={t('Download the file directly through OneDrive')}
        />
        <DownloadButton
          onClickCallback={() => {
            clipboard.copy(getRawLink(asPath, hashedToken, getBaseUrl()))
            toast.success(t('Copied direct link to clipboard.'))
          }}
          btnColor="pink"
          btnText={t('Copy direct link')}
          btnIcon={faCopy}
          btnTitle={t('Copy the permalink to the file to the clipboard')}
        />
        <DownloadButton
          onClickCallback={() => setMenuOpen(true)}
          btnColor="teal"
          btnText={t('Customise link')}
          btnIcon={faPen}
        />
      </div>
    </>
  )
}

export default DownloadButtonGroup
