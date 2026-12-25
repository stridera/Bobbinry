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

export async function publishProject(projectId: string, apiToken: string, slug: string, visibility: string) {
  const claim = await apiFetch(`/api/projects/${projectId}/short-url`, apiToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customUrl: slug }),
  })
  if (!claim.ok) {
    throw await failureFrom(claim, 'The project was not published. Choose another reader address or try again.')
  }

  const release = () => apiFetch(`/api/projects/${projectId}/short-url`, apiToken, { method: 'DELETE' }).catch(() => {})
  let saved: Response
  try {
    saved = await setMode(projectId, apiToken, {
      publishingMode: 'live',
      defaultVisibility: 'public',
      projectVisibility: visibility,
    })
  } catch (error) {
    await release()
    throw error
  }
  if (!saved.ok) {
    // A claimed address is what marks a project as live, so give it back.
    await release()
    throw await failureFrom(saved, 'The project was not published. Try again.')
  }
}

export async function unpublishProject(projectId: string, apiToken: string) {
  const saved = await setMode(projectId, apiToken, { publishingMode: 'draft' })
  if (!saved.ok) {
    throw await failureFrom(saved, 'The project is still published. Try again.')
  }
  const released = await apiFetch(`/api/projects/${projectId}/short-url`, apiToken, { method: 'DELETE' })
  if (!released.ok) {
    throw await failureFrom(released, 'Readers can no longer open the project, but its address was not released. Unpublish it again to finish.')
  }
}
