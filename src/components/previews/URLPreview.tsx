import { useRouter } from 'next/router'
import { useTranslation } from 'react-i18next'

import FourOhFour from '../FourOhFour'
import Loading from '../Loading'
import { DownloadButton } from '../DownloadBtnGtoup'
import useFileContent from '../../utils/fetchOnMount'
import { DownloadBtnContainer, PreviewContainer } from './Containers'

/**
 * A .url file is an Internet shortcut: a "[InternetShortcut]" header and one `URL=` line.
 * Split on the first '=' only - a link such as `https://example.com/watch?v=1&t=30` has its own
 * '=' and would otherwise be cut short. The trailing CR of a CRLF file is not part of the link.
 */
const parseDotUrl = (content: string): string | undefined => {
  const line = content
    .split('\n')
    .map(entry => entry.replace(/\r$/, ''))
    .find(entry => entry.startsWith('URL='))
  return line?.slice('URL='.length)
}

const TextPreview = ({ file }) => {
  const { asPath } = useRouter()
  const { t } = useTranslation()

  const { response: content, error, validating } = useFileContent(`/api/raw/?path=${asPath}`, asPath)
  const dotUrl = parseDotUrl(content)
  if (error) {
    return (
      <PreviewContainer>
        <FourOhFour errorMsg={error} />
      </PreviewContainer>
    )
  }

  if (validating) {
    return (
      <PreviewContainer>
        <Loading loadingText={t('Loading file content...')} />
      </PreviewContainer>
    )
  }

  if (!content) {
    return (
      <PreviewContainer>
        <FourOhFour errorMsg={t('File is empty.')} />
      </PreviewContainer>
    )
  }

  return (
    <div>
      <PreviewContainer>
        <pre className="overflow-x-scroll p-0 text-sm md:p-3">{content}</pre>
      </PreviewContainer>
      <DownloadBtnContainer>
        <div className="flex justify-center">
          <DownloadButton
            // A shortcut with no URL line - or an empty `URL=` - has nothing to open; an empty
            // window would only leave a blank tab behind.
            onClickCallback={() => {
              if (dotUrl) window.open(dotUrl)
            }}
            btnColor="blue"
            btnText={t('Open URL')}
            btnIcon="external-link-alt"
            btnTitle={t('Open URL{{url}}', { url: ' ' + (dotUrl ?? '') })}
          />
        </div>
      </DownloadBtnContainer>
    </div>
  )
}

export default TextPreview
