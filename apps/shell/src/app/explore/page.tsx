'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { config } from '@/lib/config'
import { apiFetch } from '@/lib/api'
import { sendFollow } from '@/lib/follow'
import { buttonPrimary, buttonSecondary, errorBox, field, focusRing, textLink } from '@/lib/ui'
import { LoadError } from '@/components/LoadError'
import { ThreadCover } from '@/components/ThreadCover'
import { SiteNav } from '@/components/SiteNav'
import { SkeletonGrid } from '@/components/LoadingState'
import { EmptyState } from '@/components/EmptyState'
import { OptimizedImage } from '@/components/OptimizedImage'
import { UserBadges } from '@/components/UserBadges'
import { useInfiniteScrollSentinel } from '@/hooks/useInfiniteScrollSentinel'

interface DiscoverProject {
  id: string
  name: string
  description: string | null
  coverImage: string | null
  shortUrl: string | null
  updatedAt: string
  authorId: string
  authorUsername: string | null
  authorDisplayName: string
  authorAvatarUrl: string | null
  tags: string[]
  tagDetails: Array<{ name: string; category: string }>
  chapterCount: number
  totalViews: number
  authorBadges?: string[]
  subscriberOnly?: boolean
  collectionId?: string | null
  collectionName?: string | null
}

interface DiscoverAuthor {
  userId: string
  username: string | null
  displayName: string
  bio: string | null
  avatarUrl: string | null
  followerCount: number
  publishedProjectCount: number
  badges?: string[]
}

interface Tag {
  name: string
  category: string
  projectCount: number
}

type ActiveTab = 'stories' | 'authors'
type StorySort = 'recent' | 'popular' | 'trending' | 'most_liked'
type AuthorSort = 'popular' | 'recent' | 'alphabetical'

export default function ExplorePage() {
  const { data: session } = useSession()
  const [activeTab, setActiveTab] = useState<ActiveTab>('stories')
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [selectedGenre, setSelectedGenre] = useState<string | null>(null)
  const [storySort, setStorySort] = useState<StorySort>('recent')
  const [authorSort, setAuthorSort] = useState<AuthorSort>('popular')

  const [projects, setProjects] = useState<DiscoverProject[]>([])
  const [authors, setAuthors] = useState<DiscoverAuthor[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [followedAuthors, setFollowedAuthors] = useState<Set<string>>(new Set())
  const [followedProjects, setFollowedProjects] = useState<Set<string>>(new Set())
  const [followError, setFollowError] = useState<string | null>(null)
  // Ids the viewer has toggled this session ("a:<id>" / "p:<id>"), and those with a
  // request in flight. The initial follow-state load must not overwrite the former,
  // and clicks on the latter are ignored.
  const touchedFollowsRef = useRef<Set<string>>(new Set())
  const inFlightFollowsRef = useRef<Set<string>>(new Set())

  const [projectsTotal, setProjectsTotal] = useState(0)
  const [authorsTotal, setAuthorsTotal] = useState(0)
  const [projectsHasMore, setProjectsHasMore] = useState(false)
  const [authorsHasMore, setAuthorsHasMore] = useState(false)
  const [loadingProjects, setLoadingProjects] = useState(true)
  const [loadingAuthors, setLoadingAuthors] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  // 'list' is the first page; 'more' keeps what is already shown.
  const [projectsFailed, setProjectsFailed] = useState<'list' | 'more' | null>(null)
  const [authorsFailed, setAuthorsFailed] = useState<'list' | 'more' | null>(null)
  const [genresExpanded, setGenresExpanded] = useState(false)
  const genreContainerRef = useRef<HTMLDivElement>(null)
  const [genresOverflow, setGenresOverflow] = useState(false)

  const apiToken = session?.apiToken
  const userId = session?.user?.id

  // Detect if genre pills overflow one row
  useEffect(() => {
    const el = genreContainerRef.current
    if (!el || tags.length === 0) return
    // One row is one pill high; anything taller has wrapped.
    const checkOverflow = () => setGenresOverflow(el.scrollHeight > 48)
    checkOverflow()
    window.addEventListener('resize', checkOverflow)
    return () => window.removeEventListener('resize', checkOverflow)
  }, [tags])

  // Library links to /explore?tab=authors; read it after mount to avoid a hydration mismatch.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tab') === 'authors') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL
      setActiveTab('authors')
    }
  }, [])

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery), 300)
    return () => clearTimeout(timer)
  }, [searchQuery])

  // Load genre tags on mount
  useEffect(() => {
    fetch(`${config.apiUrl}/api/discover/tags?category=genre&limit=30`)
      .then(r => r.json())
      .then(data => setTags(data.tags || []))
      .catch(() => {})
  }, [])

  // Load projects when filters change
  const loadProjects = useCallback(async (append = false) => {
    if (append) setLoadingMore(true)
    else setLoadingProjects(true)
    setProjectsFailed(null)

    try {
      const params = new URLSearchParams()
      if (debouncedQuery) params.set('q', debouncedQuery)
      if (selectedGenre) params.set('genre', selectedGenre)
      params.set('sort', storySort)
      params.set('limit', '18')
      if (append) params.set('offset', String(projects.length))

      const res = await fetch(`${config.apiUrl}/api/discover/projects?${params}`)
      if (!res.ok) throw new Error(`Failed to load projects (${res.status})`)
      const data = await res.json()

      if (append) {
        setProjects(prev => [...prev, ...(data.projects || [])])
      } else {
        setProjects(data.projects || [])
      }
      setProjectsTotal(data.total || 0)
      setProjectsHasMore(data.hasMore || false)
    } catch {
      if (!append) setProjects([])
      setProjectsFailed(append ? 'more' : 'list')
    } finally {
      setLoadingProjects(false)
      setLoadingMore(false)
    }
  }, [debouncedQuery, selectedGenre, storySort, projects.length])

  // Load authors when filters change
  const loadAuthors = useCallback(async (append = false) => {
    if (append) setLoadingMore(true)
    else setLoadingAuthors(true)
    setAuthorsFailed(null)

    try {
      const params = new URLSearchParams()
      if (debouncedQuery) params.set('q', debouncedQuery)
      params.set('sort', authorSort)
      params.set('limit', '18')
      if (append) params.set('offset', String(authors.length))

      const res = await fetch(`${config.apiUrl}/api/discover/authors?${params}`)
      if (!res.ok) throw new Error(`Failed to load authors (${res.status})`)
      const data = await res.json()

      if (append) {
        setAuthors(prev => [...prev, ...(data.authors || [])])
      } else {
        setAuthors(data.authors || [])
      }
      setAuthorsTotal(data.total || 0)
      setAuthorsHasMore(data.hasMore || false)
    } catch {
      if (!append) setAuthors([])
      setAuthorsFailed(append ? 'more' : 'list')
    } finally {
      setLoadingAuthors(false)
      setLoadingMore(false)
    }
  }, [debouncedQuery, authorSort, authors.length])

  // Fetch projects on filter change
  useEffect(() => {
    if (activeTab === 'stories') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
      loadProjects(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, selectedGenre, storySort, activeTab])

  // Fetch authors on filter change
  useEffect(() => {
    if (activeTab === 'authors') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
      loadAuthors(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, authorSort, activeTab])

  // The viewer's follow state, in one batched call for every card on the page
  // (authors and projects, current and future pages) rather than one per card.
  useEffect(() => {
    if (!userId || !apiToken) return
    let cancelled = false
    apiFetch(`/api/users/${userId}/following`, apiToken)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled || !data) return
        // Server state (muted follows included) for everything the viewer has not
        // touched since this page loaded; local optimistic state wins for the rest.
        const merge = (prefix: 'a' | 'p', serverIds: string[]) => (prev: Set<string>) => {
          const next = new Set(serverIds)
          for (const id of touchedFollowsRef.current) {
            if (!id.startsWith(`${prefix}:`)) continue
            const raw = id.slice(2)
            if (prev.has(raw)) next.add(raw)
            else next.delete(raw)
          }
          return next
        }
        setFollowedAuthors(merge('a', (data.authors || []).map((a: { id: string }) => a.id)))
        setFollowedProjects(merge('p', (data.projects || []).map((p: { id: string }) => p.id)))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [userId, apiToken])

  const storySentinelRef = useInfiniteScrollSentinel({
    // A failed page waits for "Try again" instead of firing on every scroll.
    enabled: activeTab === 'stories' && !projectsFailed,
    hasMore: projectsHasMore,
    loading: loadingMore,
    onLoadMore: () => void loadProjects(true),
  })

  const authorSentinelRef = useInfiniteScrollSentinel({
    enabled: activeTab === 'authors' && !authorsFailed,
    hasMore: authorsHasMore,
    loading: loadingMore,
    onLoadMore: () => void loadAuthors(true),
  })

  // Optimistic: flip the card first, restore it if the API refuses.
  const handleFollow = async (authorId: string) => {
    if (!userId || !apiToken) return

    const key = `a:${authorId}`
    if (inFlightFollowsRef.current.has(key)) return
    const wasFollowing = followedAuthors.has(authorId)
    const apply = (following: boolean) => {
      setFollowedAuthors(prev => {
        const next = new Set(prev)
        if (following) next.add(authorId)
        else next.delete(authorId)
        return next
      })
      setAuthors(prev => prev.map(a =>
        a.userId === authorId
          ? { ...a, followerCount: Math.max(0, a.followerCount + (following ? 1 : -1)) }
          : a
      ))
    }

    setFollowError(null)
    inFlightFollowsRef.current.add(key)
    touchedFollowsRef.current.add(key)
    apply(!wasFollowing)
    const failure = wasFollowing
      ? await sendFollow(`/api/users/${userId}/follow/${authorId}`, apiToken, { method: 'DELETE' }, false)
      : await sendFollow(`/api/users/${userId}/follow`, apiToken, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ followingId: authorId })
        }, true)
    if (failure) {
      apply(wasFollowing)
      setFollowError(failure)
    }
    inFlightFollowsRef.current.delete(key)
  }

  const handleFollowProject = async (projectId: string) => {
    if (!apiToken) return

    const key = `p:${projectId}`
    if (inFlightFollowsRef.current.has(key)) return
    const wasFollowing = followedProjects.has(projectId)
    const apply = (following: boolean) => setFollowedProjects(prev => {
      const next = new Set(prev)
      if (following) next.add(projectId)
      else next.delete(projectId)
      return next
    })

    setFollowError(null)
    inFlightFollowsRef.current.add(key)
    touchedFollowsRef.current.add(key)
    apply(!wasFollowing)
    const failure = await sendFollow(
      `/api/projects/${projectId}/follow`,
      apiToken,
      { method: wasFollowing ? 'DELETE' : 'POST' },
      !wasFollowing
    )
    if (failure) {
      apply(wasFollowing)
      setFollowError(failure)
    }
    inFlightFollowsRef.current.delete(key)
  }

  function formatNumber(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
    return String(n)
  }

  function getProjectUrl(project: DiscoverProject): string {
    const authorSlug = project.authorUsername || project.authorId
    if (authorSlug && project.shortUrl) return `/read/${authorSlug}/${project.shortUrl}`
    return '#'
  }

  const tabClass = (tab: ActiveTab) =>
    `min-h-11 shrink-0 cursor-pointer px-3 sm:px-4 text-sm font-medium border-b-2 -mb-px transition-colors focus-visible:ring-inset ${focusRing} ${
      activeTab === tab
        ? 'border-blue-500 text-blue-700 dark:text-blue-400'
        : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
    }`
  const countClass = 'ml-1.5 text-xs bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 px-1.5 py-0.5 rounded-full'
  const genreClass = (selected: boolean) =>
    `min-h-10 sm:min-h-8 cursor-pointer px-3 text-sm rounded-full transition-colors focus-visible:ring-inset ${focusRing} ${
      selected
        ? 'bg-blue-600 text-white dark:bg-blue-700'
        : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
    }`
  const cardClass = 'bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 hover:border-blue-300 dark:hover:border-blue-700 transition-colors'
  const moreSpinner = (what: string) => (
    <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
      <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
      </svg>
      Loading more {what}...
    </div>
  )

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <SiteNav />

      <div className="max-w-6xl mx-auto px-4 py-8">
        {/* Search */}
        <div className="text-center mb-6">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-4">
            Find stories and authors
          </h1>

          <div className="max-w-2xl mx-auto relative">
            <svg
              className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500 dark:text-gray-400 pointer-events-none"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              aria-label={activeTab === 'stories' ? 'Search stories' : 'Search authors'}
              placeholder={activeTab === 'stories' ? 'Search stories' : 'Search authors'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={`${field} w-full min-h-11 sm:min-h-11 pl-11 pr-11`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className={`absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-md text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 ${focusRing}`}
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Genre filters */}
        {activeTab === 'stories' && tags.length > 0 && (
          <div className="mb-4 text-center">
            <div
              ref={genreContainerRef}
              className={`flex flex-wrap justify-center gap-2 overflow-hidden ${
                genresExpanded || !genresOverflow ? 'max-h-96' : 'max-h-[40px] sm:max-h-[32px]'
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedGenre(null)}
                aria-pressed={!selectedGenre}
                className={genreClass(!selectedGenre)}
              >
                All genres
              </button>
              {tags.map(tag => (
                <button
                  key={tag.name}
                  type="button"
                  onClick={() => setSelectedGenre(selectedGenre === tag.name ? null : tag.name)}
                  aria-pressed={selectedGenre === tag.name}
                  className={genreClass(selectedGenre === tag.name)}
                >
                  {tag.name} ({tag.projectCount})
                </button>
              ))}
            </div>
            {genresOverflow && (
              <button
                type="button"
                onClick={() => setGenresExpanded(!genresExpanded)}
                className={`${textLink} mt-1 min-h-10 sm:min-h-8 cursor-pointer text-sm`}
              >
                {genresExpanded ? 'Show fewer genres' : `Show all ${tags.length} genres`}
              </button>
            )}
          </div>
        )}

        {followError && (
          <div role="alert" className={`${errorBox} mb-4 flex items-center justify-between gap-3`}>
            <span>{followError}</span>
            <button
              type="button"
              onClick={() => setFollowError(null)}
              aria-label="Dismiss"
              className={`inline-flex h-10 w-10 sm:h-8 sm:w-8 shrink-0 cursor-pointer items-center justify-center rounded-md ${focusRing}`}
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* Tabs + sort, on one row */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 mb-6 border-b border-gray-200 dark:border-gray-800">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('stories')}
              aria-current={activeTab === 'stories' ? 'page' : undefined}
              className={tabClass('stories')}
            >
              Stories
              {projectsTotal > 0 && activeTab === 'stories' && <span className={countClass}>{projectsTotal}</span>}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('authors')}
              aria-current={activeTab === 'authors' ? 'page' : undefined}
              className={tabClass('authors')}
            >
              Authors
              {authorsTotal > 0 && activeTab === 'authors' && <span className={countClass}>{authorsTotal}</span>}
            </button>
          </div>

          <div className="ml-auto py-1">
            {activeTab === 'stories' ? (
              <select
                value={storySort}
                onChange={(e) => setStorySort(e.target.value as StorySort)}
                aria-label="Sort stories"
                className={`${field} cursor-pointer`}
              >
                <option value="recent">Recent</option>
                <option value="popular">Popular</option>
                <option value="trending">Trending</option>
                <option value="most_liked">Most liked</option>
              </select>
            ) : (
              <select
                value={authorSort}
                onChange={(e) => setAuthorSort(e.target.value as AuthorSort)}
                aria-label="Sort authors"
                className={`${field} cursor-pointer`}
              >
                <option value="popular">Popular</option>
                <option value="recent">Recent</option>
                <option value="alphabetical">A to Z</option>
              </select>
            )}
          </div>
        </div>

        {/* Stories tab */}
        {activeTab === 'stories' && (
          <div>
            {loadingProjects ? (
              <SkeletonGrid count={6} />
            ) : projectsFailed === 'list' ? (
              <LoadError message="Couldn't load stories." onRetry={() => void loadProjects(false)} />
            ) : projects.length === 0 ? (
              <EmptyState
                title="No published stories found"
                description={searchQuery || selectedGenre ? 'Try adjusting your search or filters.' : 'Check back later for new content.'}
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {projects.map(project => (
                    // The title's link covers the card; other controls sit above it.
                    <article key={project.id} className={`relative flex flex-col overflow-hidden ${cardClass}`}>
                      <div className="aspect-[16/9] bg-gray-100 dark:bg-gray-800 relative overflow-hidden">
                        {project.coverImage ? (
                          <OptimizedImage
                            src={project.coverImage}
                            variant="thumb"
                            alt={project.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ThreadCover title={project.name} shape="wide" decorative />
                        )}
                      </div>

                      <div className="flex flex-1 flex-col p-4">
                        <h2 className="font-story font-semibold leading-snug text-gray-900 dark:text-gray-100">
                          <Link
                            href={getProjectUrl(project)}
                            className={`rounded-sm line-clamp-2 after:absolute after:inset-0 ${focusRing}`}
                          >
                            {project.name}
                          </Link>
                        </h2>

                        {project.subscriberOnly && (
                          <span
                            className="mt-1 self-start inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300 font-medium"
                            title="Chapters require a subscription"
                          >
                            Subscribers
                          </span>
                        )}

                        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 flex flex-wrap items-center gap-1.5">
                          <span>by {project.authorDisplayName}</span>
                          {project.authorBadges && project.authorBadges.length > 0 && (
                            <UserBadges badges={project.authorBadges} />
                          )}
                        </p>

                        {project.collectionName && project.collectionId && (
                          <Link
                            href={`/read/${project.authorUsername}/collection/${project.collectionId}`}
                            className={`relative z-10 self-start inline-flex min-h-10 sm:min-h-6 items-center rounded-sm text-xs text-gray-500 dark:text-gray-400 hover:underline ${focusRing}`}
                          >
                            Part of {project.collectionName}
                          </Link>
                        )}

                        {project.description && (
                          <p className="font-story text-sm text-gray-600 dark:text-gray-400 mt-2 line-clamp-2">
                            {project.description}
                          </p>
                        )}

                        {project.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-3">
                            {project.tags.slice(0, 3).map(tag => (
                              <span
                                key={tag}
                                className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400"
                              >
                                {tag}
                              </span>
                            ))}
                            {project.tags.length > 3 && (
                              <span className="text-xs text-gray-500 dark:text-gray-400">+{project.tags.length - 3}</span>
                            )}
                          </div>
                        )}

                        <div className="mt-auto pt-3 flex items-center justify-between gap-3">
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {formatNumber(project.totalViews)} view{project.totalViews === 1 ? '' : 's'}, {project.chapterCount} chapter{project.chapterCount === 1 ? '' : 's'}
                          </p>
                          {!session ? (
                            <Link
                              href="/login?callbackUrl=%2Fexplore"
                              className={`${textLink} relative z-10 inline-flex min-h-10 sm:min-h-8 items-center text-sm`}
                            >
                              Sign in to follow
                            </Link>
                          ) : userId !== project.authorId ? (
                            <button
                              type="button"
                              aria-pressed={followedProjects.has(project.id)}
                              onClick={() => void handleFollowProject(project.id)}
                              className={`${followedProjects.has(project.id) ? buttonSecondary : buttonPrimary} relative z-10`}
                            >
                              {followedProjects.has(project.id) ? 'Following' : 'Follow'}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>

                {projectsFailed === 'more' && (
                  <LoadError message="Couldn't load more stories." onRetry={() => void loadProjects(true)} className="mt-6" />
                )}

                {/* Infinite scroll sentinel */}
                {projectsHasMore && (
                  <div ref={storySentinelRef} className="flex justify-center py-8">
                    {loadingMore && moreSpinner('stories')}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Authors tab */}
        {activeTab === 'authors' && (
          <div>
            {loadingAuthors ? (
              <SkeletonGrid count={6} />
            ) : authorsFailed === 'list' ? (
              <LoadError message="Couldn't load authors." onRetry={() => void loadAuthors(false)} />
            ) : authors.length === 0 ? (
              <EmptyState
                title="No authors found"
                description={searchQuery ? 'Try a different search term.' : 'Check back later for new authors.'}
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {authors.map(author => (
                    <div key={author.userId} className={`flex flex-col p-5 ${cardClass}`}>
                      <div className="flex items-start gap-4">
                        {/* The name beside it is the link's name; this is a larger target. */}
                        <Link href={`/u/${author.username || author.userId}`} className="shrink-0" tabIndex={-1} aria-hidden="true">
                          {author.avatarUrl ? (
                            <OptimizedImage
                              src={author.avatarUrl}
                              variant="thumb"
                              alt={author.displayName}
                              className="w-14 h-14 rounded-full object-cover"
                            />
                          ) : (
                            <div className="w-14 h-14 rounded-full bg-blue-600 dark:bg-blue-700 flex items-center justify-center text-white font-bold text-xl">
                              {author.displayName.charAt(0).toUpperCase()}
                            </div>
                          )}
                        </Link>

                        <div className="flex-1 min-w-0">
                          <Link
                            href={`/u/${author.username || author.userId}`}
                            className={`block truncate rounded-sm py-1 font-semibold text-gray-900 dark:text-gray-100 hover:text-blue-700 dark:hover:text-blue-400 ${focusRing}`}
                          >
                            {author.displayName}
                          </Link>
                          {author.username && (
                            <p className="text-sm text-gray-500 dark:text-gray-400 truncate">@{author.username}</p>
                          )}
                          {author.badges && author.badges.length > 0 && (
                            <UserBadges badges={author.badges} className="mt-0.5" />
                          )}
                        </div>
                      </div>

                      {author.bio && (
                        <p className="text-sm text-gray-600 dark:text-gray-400 mt-3 line-clamp-2">
                          {author.bio}
                        </p>
                      )}

                      <div className="mt-auto pt-4 flex items-center justify-between gap-3">
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          {formatNumber(author.followerCount)} follower{author.followerCount === 1 ? '' : 's'}, {author.publishedProjectCount} work{author.publishedProjectCount === 1 ? '' : 's'}
                        </p>

                        {userId && userId !== author.userId ? (
                          <button
                            type="button"
                            onClick={() => handleFollow(author.userId)}
                            aria-pressed={followedAuthors.has(author.userId)}
                            className={followedAuthors.has(author.userId) ? buttonSecondary : buttonPrimary}
                          >
                            {followedAuthors.has(author.userId) ? 'Following' : 'Follow'}
                          </button>
                        ) : !session ? (
                          <Link
                            href="/login?callbackUrl=%2Fexplore%3Ftab%3Dauthors"
                            className={`${textLink} inline-flex min-h-10 sm:min-h-8 items-center text-sm`}
                          >
                            Sign in to follow
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>

                {authorsFailed === 'more' && (
                  <LoadError message="Couldn't load more authors." onRetry={() => void loadAuthors(true)} className="mt-6" />
                )}

                {/* Infinite scroll sentinel */}
                {authorsHasMore && (
                  <div ref={authorSentinelRef} className="flex justify-center py-8">
                    {loadingMore && moreSpinner('authors')}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
