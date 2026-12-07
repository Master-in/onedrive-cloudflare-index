import { Dispatch, SetStateAction, useCallback, useRef, useSyncExternalStore } from 'react'

type SetValue<T> = Dispatch<SetStateAction<T>>
type Cache<T> = { raw: string | null; value: T }

const hasWindow = () => typeof window !== 'undefined'

const subscribeToStorage = (onChange: () => void) => {
  // this only works for other documents, not the current one
  window.addEventListener('storage', onChange)

  // this is a custom event, triggered by the setter below
  window.addEventListener('local-storage', onChange)

  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener('local-storage', onChange)
  }
}

// Hydration gate: the server cannot read localStorage, so the stored value only becomes
// the rendered value after the client tree is hydrated. useSyncExternalStore re-renders
// once the client snapshot disagrees with the server snapshot, which removes the
// setState-in-effect without introducing a hydration mismatch.
const subscribeNothing = () => () => {}
const isClient = () => true
const isServer = () => false

function useLocalStorage<T>(key: string, initialValue: T): [T, SetValue<T>] {
  // useSyncExternalStore compares snapshots by identity, so the parsed value is cached
  // until the stored text changes. The cache starts at initialValue, which is exactly
  // what the server rendered.
  const cache = useRef<Cache<T>>({ raw: null, value: initialValue })

  // Get from local storage then
  // parse stored json or return initialValue
  const readStored = useCallback((): T => {
    // Prevent build error "window is undefined" but keep keep working
    if (!hasWindow()) {
      return initialValue
    }

    try {
      const raw = window.localStorage.getItem(key)

      if (cache.current.raw === raw) {
        return cache.current.value
      }

      const value = raw === null ? initialValue : (JSON.parse(raw) as T)
      cache.current = { raw, value }

      return value
    } catch (error) {
      console.warn(`Error reading localStorage key “${key}”:`, error)
      // Keep the returning value referentially stable so the warning above is not
      // repeated on every render.
      cache.current = { raw: cache.current.raw, value: initialValue }

      return initialValue
    }
  }, [key, initialValue])

  const hydrated = useSyncExternalStore(subscribeNothing, isClient, isServer)
  const storedValue = useSyncExternalStore(subscribeToStorage, readStored, () => initialValue)
  const value = hydrated ? storedValue : initialValue

  // Return a wrapped version of useState's setter function that ...
  // ... persists the new value to localStorage.
  const setValue: SetValue<T> = next => {
    // Prevent build error "window is undefined" but keeps working
    if (!hasWindow()) {
      console.warn(`Tried setting localStorage key “${key}” even though environment is not a client`)
      return
    }

    try {
      // Allow value to be a function so we have the same API as useState
      const newValue = next instanceof Function ? next(readStored()) : next

      // Save to local storage
      const raw = JSON.stringify(newValue)

      window.localStorage.setItem(key, raw)
      cache.current = { raw, value: newValue }

      // We dispatch a custom event so every useLocalStorage hook are notified
      window.dispatchEvent(new Event('local-storage'))
    } catch (error) {
      console.warn(`Error setting localStorage key “${key}”:`, error)
    }
  }

  return [value, setValue]
}

export default useLocalStorage
