import type { OdFileObject, OdFolderObject } from '../types'
import { ParsedUrlQuery } from 'querystring'
import { FC, useEffect, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faChevronCircleDown } from '@fortawesome/free-solid-svg-icons'
import toast, { Toaster } from 'react-hot-toast'
import styles from './FileBrowser.module.css'
import type { FolderLayoutProps } from './FolderBrowser'
import { getItemPath, getRawLink } from './fileBrowserLinks'

import dynamic from 'next/dynamic'
import { useRouter } from 'next/router'
import { useTranslation } from 'react-i18next'

import useLocalStorage from '../utils/useLocalStorage'
import { getPreviewType, preview } from '../utils/getPreviewType'
import { classifyDirectoryError } from '../utils/requestError'
import { useProtectedSWRInfinite } from '../utils/fetchWithSWR'
import { getExtension } from '../utils/getFileIcon'
import { getStoredToken } from '../utils/protectedRouteHandler'
// The zip plumbing pulls jszip (about 460 KB of library) for the "download several files" path,
// which most visits never touch. Keeping it behind dynamic() moves it out of the first load of
// every directory listing; the handlers below await the import only when a download starts.
const loadDownloader = () => import('./MultiFileDownloader')

import { layouts } from './SwitchLayout'
import Loading, { LoadingIcon } from './Loading'
import FourOhFour from './FourOhFour'
import DirectoryErrorState from './DirectoryErrorState'
import Auth from './Auth'
import TextPreview from './previews/TextPreview'
import AudioPreview from './previews/AudioPreview'
import URLPreview from './previews/URLPreview'
import ImagePreview from './previews/ImagePreview'
import DefaultPreview from './previews/DefaultPreview'
import { PreviewContainer } from './previews/Containers'

// These previews carry most of the JavaScript this site ships: the markdown renderer drags in
// markdown-it's parser chain, KaTeX and a syntax highlighter (about 680 KB raw), and the office
// and PDF previews bring their own viewers. A directory listing renders none of them unless a
// matching file is opened, and a README is the only one that appears on a listing - so they are
// split behind dynamic() and fetched when a route actually needs them.
const MarkdownPreview = dynamic(() => import('./previews/MarkdownPreview'), { ssr: false })
const CodePreview = dynamic(() => import('./previews/CodePreview'), { ssr: false })
const OfficePreview = dynamic(() => import('./previews/OfficePreview'), { ssr: false })
const PDFPreview = dynamic(() => import('./previews/PDFPreview'), { ssr: false })

import FolderListLayout from './FolderListLayout'
import FolderGridLayout from './FolderGridLayout'

// Disabling SSR for some previews
const EPUBPreview = dynamic(() => import('./previews/EPUBPreview'), {
  ssr: false,
})

// @videojs/react/video mounts layout hooks that need a DOM and ships its own stylesheet, and
// mpegts.js reads window at module scope, so the player must stay out of the server render graph
const VideoPreview = dynamic(() => import('./previews/VideoPreview'), {
  ssr: false,
})

/**
 * Convert url query into path string
 *
 * @param query Url query property
 * @returns Path string
 */
const queryToPath = (query?: ParsedUrlQuery) => {
  if (query) {
    const { path } = query
    if (!path) return '/'
    if (typeof path === 'string') return `/${encodeURIComponent(path)}`
    return `/${path.map(p => encodeURIComponent(p)).join('/')}`
  }
  return '/'
}

const FileListing: FC<{ query?: ParsedUrlQuery }> = ({ query }) => {
  const [selected, setSelected] = useState<{ [key: string]: boolean }>({})
  const [totalGenerating, setTotalGenerating] = useState<boolean>(false)
  const [folderGenerating, setFolderGenerating] = useState<{
    [key: string]: boolean
  }>({})

  const router = useRouter()
  const hashedToken = getStoredToken(router.asPath)
  const [layout] = useLocalStorage('preferredLayout', layouts[0])

  const { t } = useTranslation()

  const path = queryToPath(query)

  const { data, error, size, setSize, mutate } = useProtectedSWRInfinite(path)

  useEffect(() => {
    // 403: no token yet. setup: the deployment itself is incomplete (missing secret or REDIS_URL).
    // Both mean the visitor has to go through the setup guide, and the second one used to stall on
    // a generic error page because it answers 503 rather than 403.
    const setupNeeded =
      error?.status === 403 || error?.apiCode === 'setup-incomplete' || error?.apiCode === 'storage-unavailable'
    if (setupNeeded) void router.push('/onedrive-cloudflare-index-oauth/step-1')
  }, [error, router])

  if (error) {
    const directoryError = classifyDirectoryError(error)

    // Not authorised yet (403), or a deployment that is not configured (setup). Both redirect to
    // the setup guide; rendering an error page first would only flash before the navigation.
    if (directoryError.kind === 'forbidden' || directoryError.kind === 'setup') {
      return <div />
    }

    // A password-protected route keeps asking for its password.
    if (directoryError.kind === 'unauthorized') {
      return (
        <PreviewContainer>
          <Auth redirect={path} />
        </PreviewContainer>
      )
    }

    // Described by kind only: the upstream payload is never rendered. A gateway 500
    // arrives as an HTML page, and the old code printed it into the DOM verbatim.
    return (
      <PreviewContainer>
        <DirectoryErrorState error={directoryError} onRetry={() => void mutate()} />
      </PreviewContainer>
    )
  }
  if (!data) {
    return (
      <PreviewContainer>
        <Loading loadingText={t('Loading ...')} />
      </PreviewContainer>
    )
  }

  const responses: any[] = data ? [].concat(...data) : []

  const isLoadingInitialData = !data && !error
  const isLoadingMore = isLoadingInitialData || (size > 0 && data && typeof data[size - 1] === 'undefined')
  const isEmpty = data?.[0]?.length === 0
  const isReachingEnd = isEmpty || (data && typeof data[data.length - 1]?.next === 'undefined')
  const onlyOnePage = data && typeof data[0].next === 'undefined'

  if (responses[0]?.folder) {
    // Expand list of API returns into flattened file data
    const folderChildren = [].concat(...responses.map(r => r.folder.value)) as OdFolderObject['value']

    // Find README.md file to render
    const readmeFile = folderChildren.find(c => c.name.toLowerCase() === 'readme.md')

    const selectable = folderChildren.filter(c => !c.folder && c.name !== '.password')
    const chosen = selectable.filter(c => selected[c.id])
    const totalSelected = !chosen.length ? 0 : chosen.length === selectable.length ? 2 : 1
    const toggleItemSelected = (id: string) => setSelected(current => ({ ...current, [id]: !current[id] }))
    const toggleTotalSelected = () =>
      setSelected(totalSelected === 2 ? {} : Object.fromEntries(selectable.map(c => [c.id, true])))

    // Selected file download
    const handleSelectedDownload = () => {
      const folderName = path.substring(path.lastIndexOf('/') + 1)
      const folder = folderName ? decodeURIComponent(folderName) : undefined
      const files = chosen.map(c => ({
        name: c.name,
        url: getRawLink(getItemPath(path, c.name), hashedToken),
      }))

      if (files.length == 1) {
        const el = document.createElement('a')
        el.style.display = 'none'
        document.body.appendChild(el)
        el.href = files[0].url
        el.click()
        el.remove()
      } else if (files.length > 1) {
        setTotalGenerating(true)

        void loadDownloader().then(({ DownloadingToast, downloadMultipleFiles }) => {
          const toastId = toast.loading(<DownloadingToast router={router} />)
          return downloadMultipleFiles({ toastId, router, files, folder })
            .then(() => {
              toast.success(t('Finished downloading selected files.'), { id: toastId })
            })
            .catch(() => {
              toast.error(t('Failed to download selected files.'), { id: toastId })
            })
            .finally(() => setTotalGenerating(false))
        })
      }
    }

    // Get selected file permalink
    const handleSelectedPermalink = (baseUrl: string) => {
      return chosen.map(c => getRawLink(getItemPath(path, c.name), hashedToken, baseUrl)).join('\n')
    }

    // Folder recursive download
    const handleFolderDownload = (path: string, id: string, name?: string) => () => {
      setFolderGenerating(current => ({ ...current, [id]: true }))
      void loadDownloader().then(async ({ DownloadingToast, downloadTreelikeMultipleFiles, traverseFolder }) => {
        const files = (async function* () {
          for await (const { meta: c, path: p, isFolder, error } of traverseFolder(path)) {
            if (error) {
              toast.error(
                t('Failed to download folder {{path}}: {{status}} {{message}} Skipped it to continue.', {
                  path: p,
                  status: error.status,
                  message: error.message,
                })
              )
              continue
            }
            const hashedTokenForPath = getStoredToken(p)
            yield {
              name: c?.name,
              url: getRawLink(p, hashedTokenForPath),
              path: p,
              isFolder,
            }
          }
        })()

        const toastId = toast.loading(<DownloadingToast router={router} />)

        return downloadTreelikeMultipleFiles({
          toastId,
          router,
          files,
          basePath: path,
          folder: name,
        })
          .then(() => {
            toast.success(t('Finished downloading folder.'), { id: toastId })
          })
          .catch(() => {
            toast.error(t('Failed to download folder.'), { id: toastId })
          })
          .finally(() => setFolderGenerating(current => ({ ...current, [id]: false })))
      })
    }

    // Folder layout component props
    const folderProps: FolderLayoutProps = {
      token: hashedToken,
      path,
      folderChildren,
      selected,
      toggleItemSelected,
      totalSelected,
      toggleTotalSelected,
      totalGenerating,
      handleSelectedDownload,
      folderGenerating,
      handleSelectedPermalink,
      handleFolderDownload,
    }

    return (
      <>
        <Toaster />

        {layout.name === 'Grid' ? <FolderGridLayout {...folderProps} /> : <FolderListLayout {...folderProps} />}

        {!onlyOnePage && (
          <div className={styles.pagination}>
            <div className={styles.meta} role="status">
              {t('- showing {{count}} page(s) ', {
                count: size,
                totalFileNum: isLoadingMore ? '...' : folderChildren.length,
              }) +
                (isLoadingMore
                  ? t('of {{count}} file(s) -', { count: folderChildren.length, context: 'loading' })
                  : t('of {{count}} file(s) -', { count: folderChildren.length, context: 'loaded' }))}
            </div>
            <button
              className={styles.button}
              onClick={() => setSize(size + 1)}
              disabled={isLoadingMore || isReachingEnd}
            >
              {isLoadingMore ? (
                <>
                  <LoadingIcon className="inline-block h-4 w-4 animate-spin" />
                  <span>{t('Loading ...')}</span>{' '}
                </>
              ) : isReachingEnd ? (
                <span>{t('No more files')}</span>
              ) : (
                <>
                  <span>{t('Load more')}</span>
                  <FontAwesomeIcon icon={faChevronCircleDown} />
                </>
              )}
            </button>
          </div>
        )}

        {readmeFile && (
          <div className="mt-4">
            <MarkdownPreview file={readmeFile} path={path} standalone={false} />
          </div>
        )}
      </>
    )
  }

  if (responses[0]?.file && responses.length === 1) {
    const file = responses[0].file as OdFileObject
    const previewType = getPreviewType(getExtension(file.name), { video: Boolean(file.video) })

    if (previewType) {
      switch (previewType) {
        case preview.image:
          return <ImagePreview file={file} />

        case preview.text:
          return <TextPreview file={file} />

        case preview.code:
          return <CodePreview file={file} />

        case preview.markdown:
          return <MarkdownPreview file={file} path={path} />

        case preview.video:
          return <VideoPreview file={file} />

        case preview.audio:
          return <AudioPreview file={file} />

        case preview.pdf:
          return <PDFPreview file={file} />

        case preview.office:
          return <OfficePreview file={file} />

        case preview.epub:
          return <EPUBPreview file={file} />

        case preview.url:
          return <URLPreview file={file} />

        default:
          return <DefaultPreview file={file} />
      }
    } else {
      return <DefaultPreview file={file} />
    }
  }

  return (
    <PreviewContainer>
      <FourOhFour errorMsg={t('Cannot preview {{path}}', { path })} />
    </PreviewContainer>
  )
}
export default FileListing
