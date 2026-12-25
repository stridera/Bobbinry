/**
 * Taking a project live and back. Both take two requests, and either one can
 * fail, so the callers only report success when both went through.
 */

import { apiFetch } from '@/lib/api'

async function failureFrom(res: Response, fallback: string): Promise<Error> {
  const body = await res.json().catch(() => ({}))
  return new Error(body.error ? `${body.error}. ${fallback}` : fallback)
}

function setMode(projectId: string, apiToken: string, config: Record<string, string>) {
  return apiFetch(`/api/projects/${projectId}/publish-config`, apiToken, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  })
}

const shortUrl = (projectId: string) => `/api/projects/${projectId}/short-url`

export async function publishProject(projectId: string, apiToken: string, slug: string, visibility: string) {
  const claim = await apiFetch(shortUrl(projectId), apiToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customUrl: slug }),
  })
  if (!claim.ok) {
    throw await failureFrom(claim, 'The project was not published. Choose another reader address or try again.')
  }

  const saved = await setMode(projectId, apiToken, {
    publishingMode: 'live',
    defaultVisibility: 'public',
    projectVisibility: visibility,
  }).catch(() => null)
  if (saved?.ok) return

  if (saved && saved.status < 500) {
    // Refused, so nothing was saved: only the address needs undoing.
    const released = await apiFetch(shortUrl(projectId), apiToken, { method: 'DELETE' }).catch(() => null)
    throw await failureFrom(saved, released?.ok
      ? 'The project was not published. Try again.'
      : 'The project was not published, but its address is still reserved. Refresh the page and unpublish it to finish.')
  }

  // No answer, or a server error: the project may have gone live anyway. Close
  // it before releasing the address, because the address is what lists it as
  // published and so what lets the author unpublish it if this fails too.
  try {
    await unpublishProject(projectId, apiToken)
  } catch {
    throw new Error('Something went wrong and the project may be published. Refresh the page to check, then unpublish it or try again.')
  }
  throw new Error('The project was not published. Try again.')
}

export async function unpublishProject(projectId: string, apiToken: string) {
  const saved = await setMode(projectId, apiToken, { publishingMode: 'draft' })
  if (!saved.ok) {
    throw await failureFrom(saved, 'The project is still published. Try again.')
  }
  const released = await apiFetch(shortUrl(projectId), apiToken, { method: 'DELETE' })
  if (!released.ok) {
    throw await failureFrom(released, 'Readers can no longer open the project, but its address was not released. Unpublish it again to finish.')
  }
}
