'use client'

import { Suspense, useEffect, useState } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { config } from '@/lib/config'
import { ReaderNav } from '@/components/ReaderNav'
import { LoadError } from '@/components/LoadError'
import EntityView from '../../EntityView'
import ViewAsBar from '../../ViewAsBar'
import { withViewAs } from '../../view-as'
import type { PublishedEntity, PublishedType } from '../../entities-data'

interface EntityPayload {
  type: PublishedType
  entity: PublishedEntity
  callerTierLevel: number
}

export default function EntitySubpage() {
  return (
    <Suspense fallback={<Loader />}>
      <EntitySubpageContent />
    </Suspense>
  )
}

function EntitySubpageContent() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const authorUsername = params.authorUsername as string
  const projectSlug = params.projectSlug as string
  // Slug, old-slug alias, or legacy UUID — the API resolves all three.
  const entityId = params.entityId as string
  const { data: session, status: sessionStatus } = useSession()
  const apiToken = session?.apiToken as string | undefined
  const userId = session?.user?.id
  // Owner-only audience preview, carried in from the codex tab. Without it the
  // API hands the owner their full-access view and the preview ends here.
  const viewAs = searchParams.get('viewAs') || ''
  /** Project links that keep the preview alive. */
  const projectHref = (query: string) => withViewAs(`/read/${authorUsername}/${projectSlug}?${query}`, viewAs)

  const [authorName, setAuthorName] = useState<string>('')
  const [projectName, setProjectName] = useState<string>('')
  const [projectId, setProjectId] = useState<string>('')
  const [ownerId, setOwnerId] = useState<string>('')
  const [payload, setPayload] = useState<EntityPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [tierRequired, setTierRequired] = useState<number | null>(null)
  // Bumped by "Try again".
  const [attempt, setAttempt] = useState(0)

  // Resolve project from slug/author first so we can hit the entities endpoint
  useEffect(() => {
    // Private and draft projects need the bearer token on the first lookup.
    if (sessionStatus === 'loading') return
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    setError(null)
    const headers: Record<string, string> = {}
    if (apiToken) headers['Authorization'] = `Bearer ${apiToken}`
    fetch(
      withViewAs(
        `${config.apiUrl}/api/public/projects/by-author-and-slug/${encodeURIComponent(authorUsername)}/${encodeURIComponent(projectSlug)}`,
        viewAs
      ),
      { headers }
    )
      .then(async r => (r.ok ? r.json() : Promise.reject(new Error(`Project not found (${r.status})`))))
      .then(data => {
        if (cancelled) return
        setAuthorName(data.author?.displayName || data.author?.username || authorUsername)
        setProjectName(data.project?.name || projectSlug)
        setProjectId(data.project?.id || '')
        setOwnerId(data.project?.ownerId || data.author?.userId || '')
      })
      .catch(err => {
        if (cancelled) return
        setError(err?.message ?? 'Project not found')
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [authorUsername, projectSlug, viewAs, apiToken, sessionStatus, attempt])

  useEffect(() => {
    if (!projectId) return
    let cancelled = false
    /* eslint-disable react-hooks/set-state-in-effect -- initial fetch */
    setLoading(true)
    setError(null)
    setTierRequired(null)
    /* eslint-enable react-hooks/set-state-in-effect */
    const headers: Record<string, string> = {}
    if (apiToken) headers['Authorization'] = `Bearer ${apiToken}`
    fetch(withViewAs(`${config.apiUrl}/api/public/projects/${projectId}/entities/${encodeURIComponent(entityId)}`, viewAs), { headers })
      .then(async r => {
        if (r.status === 403) {
          const body = await r.json().catch(() => ({}))
          if (!cancelled) setTierRequired(body.minimumTierLevel ?? 1)
          return null
        }
        if (!r.ok) throw new Error(`Failed to load entity (${r.status})`)
        return r.json() as Promise<EntityPayload>
      })
      .then(data => {
        if (!cancelled && data) {
          setPayload(data)
          // Canonicalize UUID / old-slug-alias URLs to the current slug.
          // Shallow replaceState so the route param doesn't change and
          // re-trigger this effect.
          if (data.entity.slug && entityId !== data.entity.slug) {
            window.history.replaceState(
              null,
              '',
              withViewAs(`/read/${authorUsername}/${projectSlug}/entity/${data.entity.slug}`, viewAs)
            )
          }
        }
      })
      .catch(err => {
        if (!cancelled) setError(err?.message ?? 'Failed to load entity')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [projectId, entityId, apiToken, viewAs, authorUsername, projectSlug, attempt])

  const crumbs = [
    { label: authorName || authorUsername, href: `/read/${authorUsername}` },
    { label: projectName || projectSlug, href: projectHref('tab=entities') },
    { label: payload?.entity.name || 'Entity' },
  ]

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <ReaderNav crumbs={crumbs} />

      {projectId && ownerId && (
        <div className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 lg:px-8">
          <ViewAsBar
            projectId={projectId}
            ownerId={ownerId}
            userId={userId}
            viewAs={viewAs}
            basePath={`/read/${authorUsername}/${projectSlug}/entity/${entityId}`}
          />
        </div>
      )}

      {(loading || error || tierRequired !== null) && (
        <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:px-8">
          <Link
            href={projectHref('tab=entities')}
            className="mb-4 inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
          >
            <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            Back to codex
          </Link>

          {loading && <Loader />}

          {!loading && error && (
            <LoadError message={error} onRetry={() => { setLoading(true); setAttempt(n => n + 1) }} />
          )}

          {!loading && tierRequired !== null && (
            <div className="rounded-lg border border-purple-200 bg-purple-50 p-6 text-sm text-purple-800 dark:border-purple-800 dark:bg-purple-900/20 dark:text-purple-200">
              <p className="font-medium">This entity is available to subscribers at tier {tierRequired} or higher.</p>
              <Link
                href={projectHref('tab=support')}
                className="mt-3 inline-flex items-center gap-1 rounded-md bg-purple-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-purple-700"
              >
                View subscription tiers
              </Link>
            </div>
          )}
        </div>
      )}

      {!loading && payload && (
        <EntityView
          type={payload.type}
          entity={payload.entity}
          projectId={projectId}
          apiToken={apiToken}
          viewAs={viewAs}
          entityHrefBase={`/read/${authorUsername}/${projectSlug}/entity`}
          onNavigateEntity={id => router.push(withViewAs(`/read/${authorUsername}/${projectSlug}/entity/${id}`, viewAs))}
          stickyHeaderTopClass="top-11"
          headerAction={
            <Link
              href={projectHref('tab=entities')}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
              title="Back to codex"
            >
              <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
              Back to codex
            </Link>
          }
        />
      )}
    </div>
  )
}

function Loader() {
  return (
    <div className="py-16 text-center text-sm text-gray-500 dark:text-gray-400">
      Loading…
    </div>
  )
}
