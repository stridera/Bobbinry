import { useSyncExternalStore } from 'react'

const QUERY = '(max-width: 1023px)'

function subscribe(onChange: () => void) {
  const mq = window.matchMedia?.(QUERY)
  mq?.addEventListener('change', onChange)
  return () => mq?.removeEventListener('change', onChange)
}

/**
 * True when the window is too narrow for side panels beside the page. Unlike
 * useIsDesktop it is right on the first paint, so the editor never flashes the
 * wrong layout.
 */
export function useCompactLayout(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(QUERY).matches ?? false, () => false)
}
