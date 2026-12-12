import axios from 'axios'
import useSWR from 'swr'

import { getStoredToken } from './protectedRouteHandler'

/**
 * Raw file body for a preview, cached and de-duplicated by SWR.
 *
 * The previous version ran a bare axios call inside useEffect: every mount refetched, two
 * components opening the same file fetched twice, and a remount threw the body away. SWR keys the
 * request by the URL (plus the token, which changes the response) and keeps it in its cache, so
 * navigating back to a file reuses what is already there. revalidateOnFocus stays off to keep the
 * read-only semantics the old hook had.
 *
 * The response is requested as a Blob because axios would otherwise parse JSON bodies; a .json
 * preview has to reach the caller as its own text, not as a re-serialized object.
 *
 * @param fetchUrl The URL pointing to the raw file content
 * @param path The path of the file, used for determining whether path is protected
 */
export default function useFileContent(
  fetchUrl: string,
  path: string
): { response: any; error: string; validating: boolean } {
  const hashedToken = getStoredToken(path)
  const url = fetchUrl + (hashedToken ? `&odpt=${hashedToken}` : '')

  const { data, error, isLoading } = useSWR(
    [`raw:${url}`, hashedToken],
    async ([key]) => {
      const target = key.slice('raw:'.length)
      const res = await axios.get(target, { responseType: 'blob' })
      return (await (res.data as Blob).text()) as string
    },
    { revalidateOnFocus: false, revalidateIfStale: false, shouldRetryOnError: false }
  )

  return {
    response: data ?? '',
    // The shape stays a message string: every caller renders it in FourOhFour as text.
    error: error ? (error as Error).message : '',
    validating: isLoading,
  }
}
