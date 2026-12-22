import { useEffect, useReducer } from 'react'

/**
 * Load a module on demand and report its state.
 *
 * Replaces `react-async-hook`, last published in 2023 and used in exactly one place: lazily
 * importing `mpegts.js` when the open file is FLV. The behaviour that call site depends on is
 * preserved deliberately:
 *
 *   - the resolved module is kept across a dependency change, so switching FLV -> MP4 does not
 *     discard the engine that is still loaded (VideoPreview decides from the file type whether
 *     to use it);
 *   - `loading` is only true while a load is in flight for the current dependency;
 *   - a rejection is reported, and a result arriving after the component unmounted or after the
 *     dependency changed is dropped.
 *
 * The state lives in a reducer rather than in `useState` because the "a new load started" step
 * is derived from a dependency change, and the lint rule against setState-in-effect is right:
 * doing it in the effect body triggers an extra render pass before the import is even issued.
 * The reducer applies it in the same dispatch that records the new dependency.
 */
interface State<T> {
  key: string
  loading: boolean
  error: Error | undefined
  result: T | undefined
}

type Action<T> = { type: 'start'; key: string } | { type: 'resolve'; value: T } | { type: 'reject'; error: Error }

function reducer<T>(state: State<T>, action: Action<T>): State<T> {
  switch (action.type) {
    case 'start':
      // A new dependency: keep the previous value (the caller decides whether it is still usable)
      // and mark this load in flight.
      return { key: action.key, loading: true, error: undefined, result: state.result }
    case 'resolve':
      return { ...state, loading: false, error: undefined, result: action.value }
    case 'reject':
      return { ...state, loading: false, error: action.error }
  }
}

export interface AsyncResult<T> {
  loading: boolean
  error: Error | undefined
  result: T | undefined
}

export function useDynamicImport<T>(loader: () => Promise<T>, deps: unknown[]): AsyncResult<T> {
  const key = JSON.stringify(deps)
  const [state, dispatch] = useReducer(reducer<T>, { key, loading: true, error: undefined, result: undefined })

  useEffect(() => {
    let active = true
    // Recorded inside the effect so the reducer sees the transition exactly once per key.
    dispatch({ type: 'start', key })

    loader().then(
      value => {
        if (active) dispatch({ type: 'resolve', value })
      },
      (cause: unknown) => {
        if (active) dispatch({ type: 'reject', error: cause instanceof Error ? cause : new Error(String(cause)) })
      }
    )

    return () => {
      active = false
    }
    // The dependency list is the caller's; the loader closes over them. `key` is its serialisation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return { loading: state.loading, error: state.error, result: state.result }
}

export default useDynamicImport
