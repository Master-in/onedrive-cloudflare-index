import { ComponentPropsWithoutRef, FC } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import { useTranslation } from 'react-i18next'
import { LightAsync as SyntaxHighlighter } from 'react-syntax-highlighter'
import { tomorrowNight } from 'react-syntax-highlighter/dist/cjs/styles/hljs'

import 'katex/dist/katex.min.css'

import { getItemPath, getRawLink } from '../fileBrowserLinks'
import { getStoredToken } from '../../utils/protectedRouteHandler'
import useFileContent from '../../utils/fetchOnMount'
import FourOhFour from '../FourOhFour'
import Loading from '../Loading'
import DownloadButtonGroup from '../DownloadBtnGtoup'
import { DownloadBtnContainer, PreviewContainer } from './Containers'

const MarkdownPreview: FC<{
  file: any
  path: string
  standalone?: boolean
}> = ({ file, path, standalone = true }) => {
  // The parent folder of the markdown file, which is also the relative image folder
  const parentPath = standalone ? path.substring(0, path.lastIndexOf('/')) : path

  const {
    response: content,
    error,
    validating,
  } = useFileContent(getRawLink(standalone ? path : getItemPath(path, file.name), null), path)
  const { t } = useTranslation()
  // Relative images load through /api/raw; a protected folder needs the same hashed
  // token the other subresource previews append, because an <img> cannot send a header.
  const hashedToken = getStoredToken(path)

  // Check if the image is relative path instead of a absolute url
  const isUrlAbsolute = (url: string | string[]) => url.indexOf('://') > 0 || url.indexOf('//') === 0
  // Custom renderer:
  // react-markdown v8 hands each renderer the intrinsic element attributes together with
  // its own node metadata, and the img src attribute is typed to allow a Blob as well.
  const customRenderer = {
    // img: to render images in markdown with relative file paths
    img: ({ alt, src, title, width, height, style }: ComponentPropsWithoutRef<'img'> & { node?: unknown }) => {
      const imageSrc =
        typeof src !== 'string' ? undefined : isUrlAbsolute(src) ? src : getRawLink(`${parentPath}/${src}`, hashedToken)
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt={alt} src={imageSrc} title={title} width={width} height={height} style={style} />
      )
    },
    // code: to render code blocks with react-syntax-highlighter.
    // react-markdown 9 removed the `inline` flag that used to answer this question, so the
    // renderer decides from what the node itself carries: a fenced block is either tagged with a
    // `language-` class or spans more than one source line, while an inline span is always a
    // single line and never has that class.
    code({
      className,
      children,
      node,
    }: ComponentPropsWithoutRef<'code'> & {
      node?: { position?: { start?: { line?: number }; end?: { line?: number } } }
    }) {
      const startLine = node?.position?.start?.line
      const endLine = node?.position?.end?.line
      const singleLine = typeof startLine === 'number' && startLine === endLine
      const inline = !(className || '').startsWith('language-') && singleLine
      if (inline) {
        return <code className={className}>{children}</code>
      }

      const match = /language-(\w+)/.exec(className || '')
      return (
        <SyntaxHighlighter language={match ? match[1] : 'language-text'} style={tomorrowNight} PreTag="div">
          {String(children).replace(/\n$/, '')}
        </SyntaxHighlighter>
      )
    },
  }

  if (error) {
    return (
      <PreviewContainer>
        <FourOhFour errorMsg={error} />
      </PreviewContainer>
    )
  }
  if (validating) {
    return (
      <>
        <PreviewContainer>
          <Loading loadingText={t('Loading file content...')} />
        </PreviewContainer>
        {standalone && (
          <DownloadBtnContainer>
            <DownloadButtonGroup />
          </DownloadBtnContainer>
        )}
      </>
    )
  }

  return (
    <div>
      <PreviewContainer>
        <div className="markdown-body">
          {/* Using rehypeRaw to render HTML inside Markdown is potentially dangerous, use under safe environments. (#18) */}
          <ReactMarkdown
            // @ts-ignore
            remarkPlugins={[remarkGfm, remarkMath]}
            // The type error is introduced by caniuse-lite upgrade.
            // Since type errors occur often in remark toolchain and the use is so common,
            // ignoring it shoudld be safe enough.
            // @ts-ignore
            rehypePlugins={[rehypeKatex, rehypeRaw]}
            components={customRenderer}
          >
            {content}
          </ReactMarkdown>
        </div>
      </PreviewContainer>
      {standalone && (
        <DownloadBtnContainer>
          <DownloadButtonGroup />
        </DownloadBtnContainer>
      )}
    </div>
  )
}

export default MarkdownPreview
