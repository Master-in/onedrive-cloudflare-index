import { useSyncExternalStore } from 'react'

function detectOS(): string {
  const userAgent = window.navigator.userAgent

  if (userAgent.indexOf('Windows') > -1) {
    return 'windows'
  } else if (userAgent.indexOf('Mac OS') > -1) {
    return 'mac'
  } else if (userAgent.indexOf('Linux') > -1) {
    return 'linux'
  } else {
    return 'other'
  }
}

// The user agent is not an event source: it cannot change while a document is alive,
// so there is nothing to subscribe to. Reading it through useSyncExternalStore keeps
// the server render ('') and the hydrated client render in step without a
// setState-in-effect and without a hydration mismatch.
const subscribe = () => () => {}

const getServerSnapshot = () => ''

export default function useDeviceOS(): string {
  return useSyncExternalStore(subscribe, detectOS, getServerSnapshot)
}
