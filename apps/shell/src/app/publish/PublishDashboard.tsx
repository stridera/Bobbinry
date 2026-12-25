'use client'

import { useState, useEffect, useCallback } from 'react'
import { UsernameNudge } from '@/components/UsernameNudge'
import Link from 'next/link'
import { useSearchParams, useRouter } from 'next/navigation'
import { SiteNav } from '@/components/SiteNav'
import { SkeletonList } from '@/components/LoadingState'
import { EmptyState } from '@/components/EmptyState'
import { ThreadCover } from '@/components/ThreadCover'
import { OptimizedImage } from '@/components/OptimizedImage'
import { buttonDanger, buttonPrimary, buttonQuiet, buttonSecondary, errorBox, field, focusRing } from '@/lib/ui'
import { publishProject, unpublishProject } from './publishing'
import { config } from '@/lib/config'
import { apiFetch } from '@/lib/api'

interface User {
  id: string
  email: string
  name?: string | null
}

interface Project {
  id: string
  name: string
  description: string | null
  coverImage?: string | null
  shortUrl: string | null
  isArchived: boolean
  createdAt: string
  updatedAt: string
}

interface ChapterPublication {
  chapterId: string
  publishStatus: string
  viewCount?: number
}

export function PublishDashboard({ user, apiToken }: { user: User; apiToken: string }) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [actionInProgress, setActionInProgress] = useState<string | null>(null)
  const [confirmingUnpublish, setConfirmingUnpublish] = useState<string | null>(null)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [publications, setPublications] = useState<Record<string, Record<string, ChapterPublication>>>({})
  const [slugInputs, setSlugInputs] = useState<Record<string, string>>({})
  const [slugAvailability, setSlugAvailability] = useState<Record<string, boolean | null>>({})
  const [slugChecking, setSlugChecking] = useState<Record<string, boolean>>({})
  // New setups default to private so authors can verify before anyone else sees it
  const [visibilityInputs, setVisibilityInputs] = useState<Record<string, string>>({})
  const [username, setUsername] = useState<string>('')
  const [profileLoaded, setProfileLoaded] = useState(false)

  const authorId = username || user.id

  const slugify = (text: string) =>
    text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

  const generateDefaultSlug = (projectName: string) => slugify(projectName)

  const loadProjects = useCallback(async () => {
    try {
      const res = await apiFetch('/api/users/me/projects/grouped', apiToken)
      if (!res.ok) throw new Error(`Projects failed (${res.status})`)
      const data = await res.json()
      const allProjects: Project[] = [
        ...(data.uncategorized || []),
        ...(data.collections || []).flatMap((collection: any) => collection.projects || []),
      ]
      const activeProjects = allProjects.filter((project) => !project.isArchived)
      setProjects(activeProjects)

      // Load publication counts for live projects
      const published = activeProjects.filter((project) => project.shortUrl)
      const pubResults = await Promise.allSettled(
        published.map((project) =>
          apiFetch(`/api/projects/${project.id}/publications?status=all`, apiToken)
            .then((response) => response.json())
            .then((data) => ({ projectId: project.id, publications: data.publications || [] }))
        )
      )

      const pubMap: Record<string, Record<string, ChapterPublication>> = {}
      for (const result of pubResults) {
        if (result.status === 'fulfilled') {
          const { projectId, publications: projectPublications } = result.value
          pubMap[projectId] = {}
          for (const publication of projectPublications) {
            pubMap[projectId][publication.chapterId] = publication
          }
        }
      }
      setPublications(pubMap)
      setLoadFailed(false)
    } catch (err) {
      console.error('Failed to load projects:', err)
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [apiToken])

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const response = await apiFetch(`/api/users/${user.id}/profile`, apiToken)
        if (response.ok) {
          const data = await response.json()
          setUsername(data.profile?.username || '')
          setProfileLoaded(true)
        }
      } catch {
        // ignore
      }
    }
    void loadProfile()
  }, [user.id, apiToken])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void loadProjects()
  }, [loadProjects])

  // Backward compat: redirect ?project=X to /publish/X
  useEffect(() => {
    if (loading) return
    const projectId = searchParams.get('project')
    if (projectId) {
      router.replace(`/publish/${projectId}`)
    }
  }, [loading, searchParams, router])

  const checkSlugAvailability = async (slug: string) => {
    if (!slug || slug.length < 2) {
      setSlugAvailability((current) => ({ ...current, [slug]: null }))
      return
    }
    setSlugChecking((current) => ({ ...current, [slug]: true }))
    try {
      const response = await fetch(`${config.apiUrl}/api/short-urls/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shortUrl: slug, type: 'project' }),
      })
      if (response.ok) {
        const data = await response.json()
        setSlugAvailability((current) => ({ ...current, [slug]: data.available }))
      }
    } catch {
      // ignore
    } finally {
      setSlugChecking((current) => ({ ...current, [slug]: false }))
    }
  }

  const enablePublishing = async (projectId: string) => {
    const project = projects.find((item) => item.id === projectId)
    if (!project) return

    setActionInProgress(projectId)
    setMessage(null)

    try {
      await publishProject(
        projectId,
        apiToken,
        slugInputs[projectId] || generateDefaultSlug(project.name),
        visibilityInputs[projectId] || 'private',
      )
      router.push(`/publish/${projectId}`)
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'The project was not published. Try again.',
      })
      // Show what the server actually has now.
      await loadProjects()
    } finally {
      setActionInProgress(null)
    }
  }

  const disablePublishing = async (projectId: string) => {
    setActionInProgress(projectId)
    setMessage(null)

    try {
      await unpublishProject(projectId, apiToken)
      setConfirmingUnpublish(null)
      setMessage({ type: 'success', text: 'Project unpublished.' })
      await loadProjects()
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'The project is still published. Try again.',
      })
      // Show what the server actually has now.
      await loadProjects()
    } finally {
      setActionInProgress(null)
    }
  }

  const publishedProjects = projects.filter((project) => project.shortUrl)
  const draftProjects = projects.filter((project) => !project.shortUrl)

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <SiteNav />
        <header className="border-b border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
          <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 animate-pulse">
            <div className="mb-2 h-7 w-48 rounded bg-gray-100 dark:bg-gray-700" />
            <div className="h-4 w-72 rounded bg-gray-100 dark:bg-gray-700" />
          </div>
        </header>
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <SkeletonList count={3} />
        </div>
      </div>
    )
  }

  const cover = (project: Project) => (
    <div className="h-[72px] w-12 shrink-0 overflow-hidden rounded" aria-hidden="true">
      {project.coverImage ? (
        <OptimizedImage src={project.coverImage} variant="thumb" alt="" className="h-full w-full object-cover" />
      ) : (
        <ThreadCover title={project.name} shape="swatch" decorative />
      )}
    </div>
  )

  const list = 'divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white dark:divide-gray-700 dark:border-gray-700 dark:bg-gray-800'

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <SiteNav />

      <header className="border-b border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div>
              <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-gray-100">
                Publisher
              </h1>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Select a project to manage its publishing workflow.
              </p>
            </div>
            <Link href="/settings/monetization" className={`${buttonQuiet} -ml-2.5 sm:ml-0`}>
              Monetization
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {profileLoaded && !username && <UsernameNudge className="mb-6" />}
        {message ? (
          <div
            role={message.type === 'error' ? 'alert' : 'status'}
            className={`mb-6 rounded-lg border p-3 text-sm ${
              message.type === 'success'
                ? 'border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300'
                : 'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300'
            }`}
          >
            {message.text}
          </div>
        ) : null}

        {loadFailed && (
          <div role="alert" className={`${errorBox} mb-6 flex flex-wrap items-center justify-between gap-3`}>
            <p>Your projects didn&apos;t load. Check your connection and try again.</p>
            <button type="button" onClick={() => void loadProjects()} className={buttonSecondary}>
              Try again
            </button>
          </div>
        )}

        {projects.length === 0 ? (
          !loadFailed && (
            <EmptyState
              title="No projects yet"
              description="Create a project first, then come back here to publish it."
              action={{ label: 'New project', href: '/projects/new' }}
            />
          )
        ) : (
          <div className="space-y-8">
            {publishedProjects.length > 0 ? (
              <section>
                <h2 className="mb-3 font-display text-lg font-semibold text-gray-900 dark:text-gray-100">
                  Live projects ({publishedProjects.length})
                </h2>
                <ul className={list}>
                  {publishedProjects.map((project) => {
                    const projectPublications = publications[project.id] || {}
                    const publishedCount = Object.values(projectPublications).filter(
                      (p) => p.publishStatus === 'published'
                    ).length
                    const totalViews = Object.values(projectPublications).reduce(
                      (sum, p) => sum + Number(p.viewCount || 0), 0
                    )

                    return (
                      <li key={project.id} className="relative flex flex-wrap items-start gap-x-4 gap-y-2 p-4 hover:bg-gray-50 dark:hover:bg-gray-700/30">
                        {cover(project)}
                        <div className="min-w-0 flex-1">
                          <h3 className="font-story text-lg font-semibold leading-snug text-gray-900 dark:text-gray-100 break-words">
                            {/* The link covers the row; the button below sits above it. */}
                            <Link href={`/publish/${project.id}`} className={`rounded-sm after:absolute after:inset-0 ${focusRing}`}>
                              {project.name}
                            </Link>
                          </h3>
                          {project.description ? (
                            <p className="font-story text-sm text-gray-500 dark:text-gray-400 line-clamp-2 sm:line-clamp-1">
                              {project.description}
                            </p>
                          ) : null}
                          <p className="mt-1 break-all font-mono text-xs text-gray-500 dark:text-gray-400">/read/{authorId}/{project.shortUrl}</p>
                          <div className="flex flex-wrap gap-x-4 text-xs text-gray-500 dark:text-gray-400">
                            <span>{publishedCount} published</span>
                            {totalViews > 0 && <span>{totalViews.toLocaleString()} views</span>}
                          </div>
                        </div>
                        {confirmingUnpublish === project.id ? (
                          <div role="group" aria-label={`Unpublish ${project.name}`} className="relative w-full rounded-md border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/20">
                            <p className="text-sm text-red-800 dark:text-red-200">
                              Readers will lose access right away and the reader address is released. Your chapters are kept.
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => void disablePublishing(project.id)}
                                disabled={actionInProgress === project.id}
                                className={buttonDanger}
                              >
                                {actionInProgress === project.id ? 'Unpublishing…' : 'Unpublish project'}
                              </button>
                              <button type="button" autoFocus onClick={() => setConfirmingUnpublish(null)} className={buttonSecondary}>
                                Keep published
                              </button>
                            </div>
                          </div>
                        ) : (
                          // Under the text on phones, so the title keeps the row's width.
                          <div className="w-full pl-[3.375rem] sm:w-auto sm:pl-0">
                            <button
                              type="button"
                              onClick={() => setConfirmingUnpublish(project.id)}
                              aria-label={`Unpublish project ${project.name}`}
                              className={`${buttonQuiet} relative !text-red-700 dark:!text-red-400`}
                            >
                              Unpublish project
                            </button>
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            ) : null}

            {draftProjects.length > 0 ? (
              <section>
                <h2 className="mb-3 font-display text-lg font-semibold text-gray-900 dark:text-gray-100">
                  Not yet published ({draftProjects.length})
                </h2>
                <ul className={list}>
                  {draftProjects.map((project) => {
                    const currentSlug = slugInputs[project.id] ?? generateDefaultSlug(project.name)
                    const availability = slugAvailability[currentSlug]
                    const checking = slugChecking[currentSlug]

                    return (
                      <li key={project.id} className="p-4">
                        <div className="flex items-start gap-4">
                          {cover(project)}
                          <div className="min-w-0 flex-1">
                            <h3 className="font-story text-lg font-semibold leading-snug text-gray-900 dark:text-gray-100 break-words">
                              {project.name}
                            </h3>
                            {project.description ? (
                              <p className="font-story text-sm text-gray-500 dark:text-gray-400">
                                {project.description}
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="mt-3 grid gap-3 sm:pl-16 sm:max-w-xl">
                          <div>
                            <label htmlFor={`slug-${project.id}`} className="block text-sm text-gray-700 dark:text-gray-300 mb-1">
                              Reader address
                            </label>
                            <div className="flex flex-wrap items-center gap-x-2">
                              <span className="break-all font-mono text-xs text-gray-500 dark:text-gray-400">
                                /read/{authorId}/
                              </span>
                              <input
                                id={`slug-${project.id}`}
                                type="text"
                                value={currentSlug}
                                onChange={(event) => {
                                  const nextValue = slugify(event.target.value)
                                  setSlugInputs((current) => ({ ...current, [project.id]: nextValue }))
                                }}
                                onBlur={() => void checkSlugAvailability(currentSlug)}
                                placeholder={generateDefaultSlug(project.name)}
                                className={`${field} min-w-[12rem] flex-1 font-mono`}
                              />
                            </div>
                            <p role="status" className={`text-xs ${availability === false ? 'text-red-700 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
                              {checking ? 'Checking…' : availability === true ? 'Available' : availability === false ? 'Taken. Choose another address.' : ''}
                            </p>
                          </div>
                          <label className="block text-sm text-gray-700 dark:text-gray-300">
                            <span className="mb-1 block">Visibility</span>
                            <select
                              value={visibilityInputs[project.id] ?? 'private'}
                              onChange={(event) =>
                                setVisibilityInputs((current) => ({ ...current, [project.id]: event.target.value }))
                              }
                              className={`${field} w-full cursor-pointer`}
                            >
                              <option value="private">Beta readers only</option>
                              <option value="unlisted">Unlisted, anyone with the link</option>
                              <option value="public">Public, listed on Explore</option>
                            </select>
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => void enablePublishing(project.id)}
                              disabled={actionInProgress === project.id || availability === false}
                              className={buttonPrimary}
                            >
                              {actionInProgress === project.id ? 'Publishing…' : 'Publish project'}
                            </button>
                            <Link href={`/projects/${project.id}`} className={buttonQuiet}>
                              Project dashboard
                            </Link>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ) : null}
          </div>
        )}
      </main>
    </div>
  )
}
