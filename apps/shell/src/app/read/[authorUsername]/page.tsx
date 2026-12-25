'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { config } from '@/lib/config'
import { loginHref } from '@/lib/auth-redirect'
import { apiFetch } from '@/lib/api'
import { sendFollow } from '@/lib/follow'
import { buttonPrimary, buttonSecondary, textLink } from '@/lib/ui'
import { LoadError } from '@/components/LoadError'
import { ReaderNav } from '@/components/ReaderNav'
import { OptimizedImage } from '@/components/OptimizedImage'
import { ReaderProjectCard } from '@/components/ReaderProjectCard'

interface AuthorInfo {
  userId: string
  username: string
  displayName: string | null
  avatarUrl: string | null
  bio?: string | null
  userName: string | null
}

interface PublishedProject {
  id: string
  name: string
  description: string | null
  coverImage: string | null
  shortUrl: string | null
  createdAt: string
}

interface CollectionGroup {
  id: string
  name: string
  description: string | null
  coverImage: string | null
  colorTheme: string | null
  shortUrl: string | null
  projectIds: string[]
}

export default function AuthorReadPage() {
  const params = useParams()
  const authorUsername = params.authorUsername as string
  const router = useRouter()
  const { data: session, status: sessionStatus, update: updateSession } = useSession()

  const [author, setAuthor] = useState<AuthorInfo | null>(null)
  const [projects, setProjects] = useState<PublishedProject[]>([])
  const [collections, setCollections] = useState<CollectionGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [followedProjects, setFollowedProjects] = useState<Set<string>>(new Set())
  const [isSubscribed, setIsSubscribed] = useState(false)
  const [hasPaidTiers, setHasPaidTiers] = useState(false)
  const [followStatusFailed, setFollowStatusFailed] = useState(false)
  // Per project: what went wrong with the last Follow or Unfollow.
  const [followErrors, setFollowErrors] = useState<Record<string, string>>({})
  const [pendingFollows, setPendingFollows] = useState<Set<string>>(new Set())

  const apiToken = session?.apiToken as string | undefined
  const userId = session?.user?.id

  const loadAuthor = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(
        `${config.apiUrl}/api/public/authors/${encodeURIComponent(authorUsername)}/projects`
      )
      if (!res.ok) {
        setError(res.status === 404 ? 'Author not found' : 'Failed to load author')
        return
      }
      const data = await res.json()
      setAuthor(data.author)
      setProjects(data.projects || [])
      setCollections(data.collections || [])
    } catch {
      setError('Failed to load author')
    } finally {
      setLoading(false)
    }
  }, [authorUsername])

  const checkFollowStatuses = useCallback(async () => {
    if (!apiToken || projects.length === 0) return
    const headers: Record<string, string> = { 'Authorization': `Bearer ${apiToken}` }
    setFollowStatusFailed(false)
    const results = await Promise.all(
      projects.map(async (p) => {
        try {
          const res = await fetch(
            `${config.apiUrl}/api/projects/${p.id}/follow-status`,
            { headers }
          )
          if (res.ok) {
            const data = await res.json()
            return { id: p.id, following: !!data.isFollowing }
          }
        } catch {}
        return null
      })
    )
    if (results.some(r => r === null)) setFollowStatusFailed(true)
    setFollowedProjects(new Set(results.flatMap(r => (r?.following ? [r.id] : []))))
  }, [apiToken, projects])

  const authorUserId = author?.userId

  const checkSubscription = useCallback(async () => {
    if (!userId || !authorUserId || !apiToken) return
    try {
      const res = await apiFetch(`/api/users/${userId}/subscriptions?status=active`, apiToken)
      if (res.ok) {
        const data = await res.json()
        const subs = data.subscriptions || []
        setIsSubscribed(subs.some((s: any) => s.subscription?.authorId === authorUserId))
      }
    } catch {}
  }, [userId, authorUserId, apiToken])

  const checkTiers = useCallback(async () => {
    if (!authorUserId) return
    try {
      const res = await fetch(
        `${config.apiUrl}/api/users/${authorUserId}/subscription-tiers`
      )
      if (res.ok) {
        const data = await res.json()
        const paidTiers = (data.tiers || []).filter((t: any) => t.tierLevel > 0)
        setHasPaidTiers(paidTiers.length > 0)
      }
    } catch {}
  }, [authorUserId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    loadAuthor()
  }, [loadAuthor])

  // Check follow status and subscription when data is ready
  useEffect(() => {
    if (!author || projects.length === 0) return
    /* eslint-disable react-hooks/set-state-in-effect -- initial fetch */
    checkFollowStatuses()
    checkSubscription()
    checkTiers()
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [author, projects.length, checkFollowStatuses, checkSubscription, checkTiers])

  // `tokenOverride` lets the signed-out click path follow with a token it just
  // fetched, before React has re-rendered with the refreshed session.
  const handleFollowProject = async (projectId: string, tokenOverride?: string) => {
    const token = tokenOverride || apiToken
    if (!token || pendingFollows.has(projectId)) return
    const wasFollowing = followedProjects.has(projectId)
    const apply = (following: boolean) => setFollowedProjects(prev => {
      const next = new Set(prev)
      if (following) next.add(projectId)
      else next.delete(projectId)
      return next
    })

    setFollowErrors(prev => ({ ...prev, [projectId]: '' }))
    setPendingFollows(prev => new Set(prev).add(projectId))
    apply(!wasFollowing)
    const failure = await sendFollow(
      `/api/projects/${projectId}/follow`,
      token,
      { method: wasFollowing ? 'DELETE' : 'POST' },
      !wasFollowing
    )
    if (failure) {
      apply(wasFollowing)
      setFollowErrors(prev => ({ ...prev, [projectId]: failure }))
    }
    setPendingFollows(prev => {
      const next = new Set(prev)
      next.delete(projectId)
      return next
    })
  }

  // The client session can lag the server cookie (a failed /api/auth/session
  // refetch flips useSession to unauthenticated), so re-check before sending a
  // signed-in user to /login, where middleware would bounce them away.
  const handleSignedOutFollowClick = async (projectId: string) => {
    if (sessionStatus === 'loading') return
    let fresh: Awaited<ReturnType<typeof updateSession>> = null
    try {
      fresh = await updateSession()
    } catch {}
    const freshToken = (fresh as { apiToken?: string } | null | undefined)?.apiToken
    if (freshToken && fresh?.user?.id) {
      await handleFollowProject(projectId, freshToken)
      return
    }
    router.push(loginHref(window.location.pathname + window.location.search))
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <ReaderNav crumbs={[{ label: 'Explore', href: '/explore' }]} />
        <div className="flex items-center justify-center py-32">
          <p className="text-gray-500 dark:text-gray-400">Loading...</p>
        </div>
      </div>
    )
  }

  if (error || !author) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <ReaderNav crumbs={[{ label: 'Explore', href: '/explore' }]} />
        <div className="max-w-md mx-auto px-4 py-24 text-center">
          {error && error !== 'Author not found' ? (
            <LoadError message="Couldn't load this author. Check your connection and try again." onRetry={() => void loadAuthor()} />
          ) : (
            <>
              <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">
                Author not found
              </h1>
              <p className="text-gray-500 dark:text-gray-400 mb-4">Check the address, or look for them on Explore.</p>
              <Link href="/explore" className={buttonSecondary}>
                Browse stories
              </Link>
            </>
          )}
        </div>
      </div>
    )
  }
  const displayName = author.displayName || author.userName || author.username
  const isOwnPage = userId === author.userId

  // Split projects into collection-grouped and uncategorized
  const collectionProjectIds = new Set(collections.flatMap(c => c.projectIds))
  const uncategorizedProjects = projects.filter(p => !collectionProjectIds.has(p.id))

  const renderProjectCard = (project: PublishedProject, badge?: string) => {
    const following = followedProjects.has(project.id)
    return (
      <ReaderProjectCard
        key={project.id}
        href={`/read/${author.username}/${project.shortUrl}`}
        name={project.name}
        coverImage={project.coverImage}
        description={project.description}
        badge={badge}
      >
        {!isOwnPage && (
          <div className="mt-auto pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {isSubscribed ? (
                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300">
                  Subscribed
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => (userId ? handleFollowProject(project.id) : handleSignedOutFollowClick(project.id))}
                    disabled={pendingFollows.has(project.id) || (!userId && sessionStatus === 'loading')}
                    aria-pressed={following}
                    className={following ? buttonSecondary : buttonPrimary}
                  >
                    {following ? 'Following' : 'Follow'}
                  </button>
                  {hasPaidTiers && (
                    <Link href={`/read/${author.username}/${project.shortUrl}?tab=support`} className={buttonSecondary}>
                      Subscribe
                    </Link>
                  )}
                </>
              )}
            </div>
            {followErrors[project.id] && (
              <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
                {followErrors[project.id]}
              </p>
            )}
          </div>
        )}
      </ReaderProjectCard>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <ReaderNav crumbs={[{ label: displayName, href: `/u/${author.username}` }, { label: 'Works' }]} />

      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Author header */}
        <div className="flex items-start gap-4 mb-8">
          {author.avatarUrl ? (
            <OptimizedImage
              src={author.avatarUrl}
              variant="thumb"
              alt={displayName}
              className="w-16 h-16 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-16 h-16 shrink-0 rounded-full bg-blue-600 dark:bg-blue-700 flex items-center justify-center text-white font-bold text-2xl" aria-hidden="true">
              {displayName.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-gray-100 break-words">
              {displayName}
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              @{author.username}, {projects.length} published work{projects.length !== 1 ? 's' : ''}
            </p>
            {author.bio && (
              <p className="mt-2 max-w-prose whitespace-pre-line text-gray-700 dark:text-gray-300">{author.bio}</p>
            )}
            <Link href={`/u/${author.username}`} className={`${textLink} inline-flex min-h-10 sm:min-h-8 items-center text-sm`}>
              View full profile
            </Link>
          </div>
        </div>

        {followStatusFailed && !isOwnPage && (
          <LoadError
            message="Couldn't check which of these you follow."
            onRetry={() => void checkFollowStatuses()}
            className="mb-6"
          />
        )}

        {projects.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-gray-500 dark:text-gray-400">
              This author hasn&apos;t published any stories yet.
            </p>
          </div>
        ) : (
          <div className="space-y-10">
            {/* Collection sections */}
            {collections.map(collection => {
              const collProjects = collection.projectIds
                .map(id => projects.find(p => p.id === id))
                .filter((p): p is PublishedProject => !!p)

              return (
                <section key={collection.id}>
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <svg className="w-5 h-5 text-gray-500 dark:text-gray-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                        </svg>
                        <h2 className="font-story text-lg font-semibold text-gray-900 dark:text-gray-100 truncate">
                          {collection.name}
                        </h2>
                        <span className="text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">
                          {collProjects.length} book{collProjects.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                    </div>
                    <Link
                      href={`/read/${author.username}/collection/${collection.shortUrl ?? collection.id}`}
                      className={`${textLink} inline-flex min-h-10 sm:min-h-8 items-center text-sm shrink-0`}
                    >
                      View series
                    </Link>
                  </div>
                  {collection.description && (
                    <p className="font-story text-sm text-gray-600 dark:text-gray-400 mb-4">
                      {collection.description}
                    </p>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    {collProjects.map((project, index) =>
                      renderProjectCard(project, `Book ${index + 1}`)
                    )}
                  </div>
                </section>
              )
            })}

            {/* Uncategorized projects */}
            {uncategorizedProjects.length > 0 && (
              <section>
                {collections.length > 0 && (
                  <h2 className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
                    Standalone works
                  </h2>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  {uncategorizedProjects.map(project => renderProjectCard(project))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
