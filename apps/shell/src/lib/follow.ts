import { apiFetch } from '@/lib/api'

/**
 * Send a follow or unfollow. Resolves to null when the server now agrees with
 * the reader, or to what to tell them when it doesn't. Never throws, so callers
 * only have to roll their optimistic state back.
 */
export async function sendFollow(
  path: string,
  apiToken: string,
  init: RequestInit,
  following: boolean
): Promise<string | null> {
  const fallback = `Couldn't ${following ? 'follow' : 'unfollow'}. Check your connection and try again.`
  try {
    const res = await apiFetch(path, apiToken, init)
    if (res.ok) return null
    const data = await res.json().catch(() => ({}))
    // A stale view: they already follow, which is what they asked for.
    if (res.status === 400 && /already following/i.test(data.error || '')) return null
    return res.status < 500 && data.error ? data.error : fallback
  } catch {
    return fallback
  }
}
