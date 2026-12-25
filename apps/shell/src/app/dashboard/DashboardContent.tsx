'use client'

/**
 * Dashboard Content Component
 *
 * Where you left off, your projects as a shelf of covers, and recent activity
 */

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { ProjectCard } from './ProjectCard'
import { RecentActivityPanel } from './RecentActivityPanel'
import { SortableCollection } from './SortableCollection'
import { CreateCollectionModal } from './CreateCollectionModal'
import { DashboardLoadingState } from '@/components/LoadingState'
import { EmptyState } from '@/components/EmptyState'
import { SiteNav } from '@/components/SiteNav'
import { apiFetch } from '@/lib/api'
import { buttonPrimary, buttonQuiet, buttonSecondary, errorBox, field, focusRing } from '@/lib/ui'
import { ContinueWriting } from './ContinueWriting'
import { shelfGrid } from './shelf'
import type { Activity } from './activity'
import type { Collection, Project } from './types'

interface User {
  id: string
  email: string
  name?: string | null
  emailVerified?: boolean
}

interface DashboardData {
  collections: Collection[]
  uncategorized: Project[]
}

interface DashboardStats {
  trashed?: { total: string }
}

function EmailVerificationBanner({ apiToken }: { apiToken: string }) {
  const [resending, setResending] = useState(false)
  const [sent, setSent] = useState(false)
  const [failed, setFailed] = useState(false)

  const handleResend = async () => {
    setResending(true)
    setFailed(false)
    try {
      const res = await apiFetch('/api/auth/resend-verification', apiToken, { method: 'POST' })
      if (res.ok) setSent(true)
      else setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setResending(false)
    }
  }

  return (
    <div className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-x-4">
        <p className="text-sm text-amber-800 dark:text-amber-200">
          Please verify your email to unlock all features.
        </p>
        {sent ? (
          <span role="status" className="text-sm text-green-700 dark:text-green-400">Verification email sent</span>
        ) : (
          <button
            onClick={handleResend}
            disabled={resending}
            className={`min-h-10 sm:min-h-9 rounded-md text-sm font-medium text-amber-800 dark:text-amber-200 underline underline-offset-2 disabled:opacity-50 ${focusRing}`}
          >
            {resending ? 'Sending…' : 'Resend verification email'}
          </button>
        )}
        {failed && (
          <p role="alert" className="w-full pb-1 text-sm text-red-700 dark:text-red-400">
            The email wasn&apos;t sent. Wait a minute and try again.
          </p>
        )}
      </div>
    </div>
  )
}

function getGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export function DashboardContent({ user, apiToken }: { user: User; apiToken: string }) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [lastChapter, setLastChapter] = useState<Activity | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [showCreateCollection, setShowCreateCollection] = useState(false)
  const [sortBy, setSortBy] = useState<'recent' | 'alphabetical' | 'created'>('recent')

  const loadDashboard = useCallback(async () => {
    // Each part is applied on its own, so one failure doesn't blank the others.
    const load = async (path: string, apply: (body: any) => void) => {
      const res = await apiFetch(path, apiToken)
      if (!res.ok) throw new Error(`${path} failed (${res.status})`)
      apply(await res.json())
    }
    const results = await Promise.allSettled([
      load('/api/users/me/projects/grouped?includeArchived=true', setData),
      load('/api/dashboard/stats', body => setStats(body.stats)),
      load('/api/users/me/recent-activity?bobbinId=manuscript&collection=content&limit=1',
        body => setLastChapter(body.activity?.[0] ?? null)),
    ])
    const failures = results.filter(r => r.status === 'rejected')
    failures.forEach(f => console.error('Failed to load dashboard:', f.reason))
    setLoadFailed(failures.length > 0)
    setLoading(false)
  }, [apiToken])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    loadDashboard()
  }, [loadDashboard])

  const filteredProjects = (projects: Project[]) => {
    return projects.filter(p => {
      const matchesSearch = !searchQuery ||
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.description?.toLowerCase().includes(searchQuery.toLowerCase())
      const matchesArchived = showArchived || !p.isArchived
      return matchesSearch && matchesArchived
    })
  }

  const sortedProjects = (projects: Project[]) => {
    return [...projects].sort((a, b) => {
      switch (sortBy) {
        case 'alphabetical':
          return a.name.localeCompare(b.name)
        case 'created':
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        case 'recent':
        default:
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      }
    })
  }

  const setCollectionProjects = (collectionId: string, projects: (current: Project[]) => Project[]) => {
    setData(prev => prev && {
      ...prev,
      collections: prev.collections.map(c => c.id === collectionId ? { ...c, projects: projects(c.projects) } : c),
    })
  }

  /** Put `ids` in that order, leaving any project not named where it was. */
  const inOrder = (ids: string[]) => (current: Project[]) => {
    const queue = ids.map(id => current.find(p => p.id === id)!)
    return current.map(p => ids.includes(p.id) ? queue.shift()! : p)
  }

  /** Run a collection change and say so when it doesn't stick. */
  const change = async (
    failure: string,
    request: () => Promise<Response>,
    onSuccess: () => void,
    rollback?: () => void,
    accept: number[] = [],
  ) => {
    setActionError(null)
    try {
      const res = await request()
      if (!res.ok && !accept.includes(res.status)) throw new Error(`Request failed (${res.status})`)
      onSuccess()
    } catch (error) {
      console.error(failure, error)
      rollback?.()
      setActionError(`${failure} Check your connection and try again.`)
    }
  }

  const handleReorder = (collectionId: string, projectIds: string[]) => {
    const before = data?.collections.find(c => c.id === collectionId)?.projects.map(p => p.id) ?? []
    setCollectionProjects(collectionId, inOrder(projectIds))
    void change(
      'The new order was not saved.',
      () => apiFetch(`/api/collections/${collectionId}/projects/reorder`, apiToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectIds }),
      }),
      () => {},
      () => setCollectionProjects(collectionId, inOrder(before)),
    )
  }

  const handleAddToCollection = (collectionId: string, projectId: string) => change(
    'The project was not added to the collection.',
    () => apiFetch(`/api/collections/${collectionId}/projects/${projectId}`, apiToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderIndex: 0 }),
    }),
    () => void loadDashboard(),
    undefined,
    [409], // already there
  )

  const handleRemoveFromCollection = (collectionId: string, projectId: string) => change(
    'The project was not removed from the collection.',
    () => apiFetch(`/api/collections/${collectionId}/projects/${projectId}`, apiToken, { method: 'DELETE' }),
    () => void loadDashboard(),
  )

  const handleDeleteCollection = (collectionId: string) => change(
    'The collection was not moved to the trash.',
    () => apiFetch(`/api/collections/${collectionId}`, apiToken, { method: 'DELETE' }),
    () => void loadDashboard(),
  )

  const collectionsList = data?.collections.map(c => ({ id: c.id, name: c.name })) ?? []
  const allProjects = data ? [...data.uncategorized, ...data.collections.flatMap(c => c.projects)] : []
  const uncategorized = data ? sortedProjects(filteredProjects(data.uncategorized)) : []
  const showSearch = searchQuery !== '' || allProjects.filter(p => showArchived || !p.isArchived).length > 6
  const trashedTotal = parseInt(stats?.trashed?.total ?? '0')
  const lastChapterCover = allProjects.find(p => p.id === lastChapter?.projectId)?.coverImage ?? null

  if (loading) {
    return <DashboardLoadingState />
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <SiteNav />

      {!user.emailVerified && <EmailVerificationBanner apiToken={apiToken} />}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 sm:space-y-8">
        <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-gray-100 break-words">
          {getGreeting()}, {user.name || user.email}
        </h1>

        {loadFailed && (
          <div role="alert" className={`${errorBox} flex flex-wrap items-center justify-between gap-3`}>
            <p>Your dashboard didn&apos;t load completely. Check your connection and try again.</p>
            <button type="button" onClick={() => void loadDashboard()} className={buttonSecondary}>
              Try again
            </button>
          </div>
        )}
        {actionError && (
          <div role="alert" className={`${errorBox} flex items-center justify-between gap-3`}>
            <p>{actionError}</p>
            <button type="button" onClick={() => setActionError(null)} className={buttonQuiet}>
              Dismiss
            </button>
          </div>
        )}

        {lastChapter && <ContinueWriting chapter={lastChapter} coverImage={lastChapterCover} />}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_16rem] gap-10">
          <div className="min-w-0 space-y-8">
            {/* Toolbar: on phones the two create buttons sit under the heading, above the filters. */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <h2 className="w-full sm:w-auto sm:mr-auto font-display text-lg font-semibold text-gray-900 dark:text-gray-100">Your projects</h2>
              <div className="flex flex-wrap items-center gap-2 sm:order-last">
                <button type="button" onClick={() => setShowCreateCollection(true)} className={buttonSecondary}>
                  New collection
                </button>
                <Link href="/projects/new" className={buttonPrimary}>
                  New project
                </Link>
              </div>
              {data && (
                <div className="flex w-full sm:w-auto flex-wrap items-center gap-x-4 gap-y-2">
                  {showSearch && (
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search projects"
                      aria-label="Search projects"
                      className={`${field} w-full sm:w-44`}
                    />
                  )}
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    aria-label="Sort projects"
                    className={`${field} cursor-pointer`}
                  >
                    <option value="recent">Recently modified</option>
                    <option value="alphabetical">Alphabetical</option>
                    <option value="created">Newest first</option>
                  </select>
                  <label className="flex min-h-10 sm:min-h-9 items-center gap-2 text-sm text-gray-600 dark:text-gray-400 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showArchived}
                      onChange={(e) => setShowArchived(e.target.checked)}
                      className={`h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 ${focusRing}`}
                    />
                    Show archived
                  </label>
                  {trashedTotal > 0 && (
                    <Link href="/dashboard/trash" className={buttonQuiet}>
                      Trash ({trashedTotal})
                    </Link>
                  )}
                </div>
              )}
            </div>

            {/* Collections */}
            {data?.collections.map((collection) => {
              const filtered = filteredProjects(collection.projects)
              if (filtered.length === 0 && searchQuery) return null

              return (
                <SortableCollection
                  key={collection.id}
                  collection={{ ...collection, projects: filtered }}
                  searchQuery={searchQuery}
                  onReorder={handleReorder}
                  onDeleteCollection={handleDeleteCollection}
                  onRemoveFromCollection={handleRemoveFromCollection}
                />
              )
            })}

            {/* Uncategorized projects */}
            {uncategorized.length > 0 && (
              <section aria-label={collectionsList.length > 0 ? 'Other projects' : 'Projects'}>
                {collectionsList.length > 0 && (
                  <h3 className="mb-4 border-b border-gray-200 dark:border-gray-700 pb-2 font-display text-base font-semibold text-gray-900 dark:text-gray-100">
                    Other projects
                  </h3>
                )}
                <div className={shelfGrid}>
                  {uncategorized.map((project) => (
                    <ProjectCard
                      key={project.id}
                      project={project}
                      collections={collectionsList}
                      searchQuery={searchQuery}
                      onAddToCollection={handleAddToCollection}
                    />
                  ))}
                </div>
              </section>
            )}

            {data && filteredProjects(allProjects).length === 0 && (
              <EmptyState
                title={searchQuery ? 'No results found' : 'Your story begins here'}
                description={searchQuery ? `No projects matching "${searchQuery}"` : 'Create a project to start writing, or organize with a collection'}
                {...(!searchQuery && {
                  action: { label: 'New project', href: '/projects/new' },
                  secondaryAction: { label: 'New collection', onClick: () => setShowCreateCollection(true) },
                })}
              />
            )}
          </div>

          <aside className="min-w-0">
            <RecentActivityPanel userId={user.id} apiToken={apiToken} />
          </aside>
        </div>
      </main>

      {/* Create Collection Modal */}
      {showCreateCollection && (
        <CreateCollectionModal
          apiToken={apiToken}
          onCreated={() => {
            setShowCreateCollection(false)
            loadDashboard()
          }}
          onClose={() => setShowCreateCollection(false)}
        />
      )}
    </div>
  )
}
