'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { config } from '@/lib/config'
import { apiFetch } from '@/lib/api'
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
  const router = useRouter()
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
  const [genresExpanded, setGenresExpanded] = useState(false)
  const genreContainerRef = useRef<HTMLDivElement>(null)
  const [genresOverflow, setGenresOverflow] = useState(false)

  const apiToken = session?.apiToken
  const userId = session?.user?.id

  // Detect if genre pills overflow one row
  useEffect(() => {
    const el = genreContainerRef.current
    if (!el || tags.length === 0) return
    // A single row is ~40px; if scrollHeight exceeds that, we have overflow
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

    try {
      const params = new URLSearchParams()
      if (debouncedQuery) params.set('q', debouncedQuery)
      if (selectedGenre) params.set('genre', selectedGenre)
      params.set('sort', storySort)
      params.set('limit', '18')
      if (append) params.set('offset', String(projects.length))

      const res = await fetch(`${config.apiUrl}/api/discover/projects?${params}`)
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
    } finally {
      setLoadingProjects(false)
      setLoadingMore(false)
    }
  }, [debouncedQuery, selectedGenre, storySort, projects.length])

  // Load authors when filters change
  const loadAuthors = useCallback(async (append = false) => {
    if (append) setLoadingMore(true)
    else setLoadingAuthors(true)

    try {
      const params = new URLSearchParams()
      if (debouncedQuery) params.set('q', debouncedQuery)
      params.set('sort', authorSort)
      params.set('limit', '18')
      if (append) params.set('offset', String(authors.length))

      const res = await fetch(`${config.apiUrl}/api/discover/authors?${params}`)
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
    enabled: activeTab === 'stories',
    hasMore: projectsHasMore,
    loading: loadingMore,
    onLoadMore: () => void loadProjects(true),
  })

  const authorSentinelRef = useInfiniteScrollSentinel({
    enabled: activeTab === 'authors',
    hasMore: authorsHasMore,
    loading: loadingMore,
    onLoadMore: () => void loadAuthors(true),
  })

  const failFollow = async (res: Response | null, fallback: string) => {
    const data = res ? await res.json().catch(() => ({})) : {}
    setFollowError(data.error || fallback)
  }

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
    try {
      const res = wasFollowing
        ? await apiFetch(`/api/users/${userId}/follow/${authorId}`, apiToken, { method: 'DELETE' })
        : await apiFetch(`/api/users/${userId}/follow`, apiToken, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ followingId: authorId })
          })
      if (!res.ok) {
        // Already in the state we wanted (stale view): keep it rather than flip back.
        const data = await res.clone().json().catch(() => ({}))
        if (!(res.status === 400 && /already following/i.test(data.error || ''))) {
          apply(wasFollowing)
          await failFollow(res, 'Unable to update follow.')
        }
      }
    } catch {
      apply(wasFollowing)
      setFollowError('Unable to update follow.')
    } finally {
      inFlightFollowsRef.current.delete(key)
    }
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
    try {
      const res = await apiFetch(`/api/projects/${projectId}/follow`, apiToken, {
        method: wasFollowing ? 'DELETE' : 'POST'
      })
      if (!res.ok) {
        const data = await res.clone().json().catch(() => ({}))
        if (!(res.status === 400 && /already following/i.test(data.error || ''))) {
          apply(wasFollowing)
          await failFollow(res, 'Unable to update follow.')
        }
      }
    } catch {
      apply(wasFollowing)
      setFollowError('Unable to update follow.')
    } finally {
      inFlightFollowsRef.current.delete(key)
    }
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

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <SiteNav />

      <div className="max-w-6xl mx-auto px-4 py-8">
        {/* Hero search area */}
        <div className="text-center mb-8">
          <h1 className="font-display text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">
            Discover Stories & Authors
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mb-6">
            Find your next favorite read or follow new authors
          </p>

          {/* Search bar */}
          <div className="max-w-2xl mx-auto relative">
            <svg
              className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500 dark:text-gray-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              placeholder={activeTab === 'stories' ? 'Search stories by title or description...' : 'Search authors by name or bio...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-12 pr-4 py-3 text-base border border-gray-300 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent shadow-sm"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Genre tag pills */}
        {activeTab === 'stories' && tags.length > 0 && (
          <div className="mb-6">
            <div
              ref={genreContainerRef}
              className={`flex flex-wrap justify-center gap-2 overflow-hidden transition-[max-height] duration-300 ${
                genresExpanded || !genresOverflow ? 'max-h-96' : 'max-h-[40px]'
              }`}
            >
              <button
                onClick={() => setSelectedGenre(null)}
                className={`px-3 py-1.5 text-sm rounded-full transition-colors ${
                  !selectedGenre
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
              >
                All Genres
              </button>
              {tags.map(tag => (
                <button
                  key={tag.name}
                  onClick={() => setSelectedGenre(selectedGenre === tag.name ? null : tag.name)}
                  className={`px-3 py-1.5 text-sm rounded-full transition-colors ${
                    selectedGenre === tag.name
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                  }`}
                >
                  {tag.name}
                  <span className="ml-1 opacity-60">({tag.projectCount})</span>
                </button>
              ))}
            </div>
            {genresOverflow && (
              <button
                onClick={() => setGenresExpanded(!genresExpanded)}
                className="mt-2 text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
              >
                {genresExpanded ? 'Show fewer genres' : `Show all ${tags.length} genres`}
              </button>
            )}
          </div>
        )}

        {followError && (
          <div role="alert" className="mb-4 p-3 rounded text-sm bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 flex items-center justify-between">
            <span>{followError}</span>
            <button onClick={() => setFollowError(null)} className="ml-3 text-red-600 hover:text-red-700 dark:hover:text-red-200" aria-label="Dismiss">
              &times;
            </button>
          </div>
        )}

        {/* Tab bar + sort controls */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-6 border-b border-gray-200 dark:border-gray-800">
          <div className="flex gap-1">
            <button
              onClick={() => setActiveTab('stories')}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                activeTab === 'stories'
                  ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              Stories
              {projectsTotal > 0 && activeTab === 'stories' && (
                <span className="ml-1.5 text-xs bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded-full">
                  {projectsTotal}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('authors')}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                activeTab === 'authors'
                  ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              Authors
              {authorsTotal > 0 && activeTab === 'authors' && (
                <span className="ml-1.5 text-xs bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded-full">
                  {authorsTotal}
                </span>
              )}
            </button>
          </div>

          {/* Sort dropdown */}
          <div className="flex items-center gap-2 pb-2 sm:pb-2 -mt-1 sm:mt-0">
            <svg className="w-4 h-4 text-gray-500 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4h13M3 8h9m-9 4h6m4 0l4-4m0 0l4 4m-4-4v12" />
            </svg>
            {activeTab === 'stories' ? (
              <select
                value={storySort}
                onChange={(e) => setStorySort(e.target.value as StorySort)}
                aria-label="Sort stories"
                className="text-sm font-medium border border-gray-300 dark:border-gray-700 rounded-lg px-3 py-1.5 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 cursor-pointer"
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
                className="text-sm font-medium border border-gray-300 dark:border-gray-700 rounded-lg px-3 py-1.5 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 cursor-pointer"
              >
                <option value="popular">Popular</option>
                <option value="recent">Recent</option>
                <option value="alphabetical">A-Z</option>
              </select>
            )}
          </div>
        </div>

        {/* Stories tab */}
        {activeTab === 'stories' && (
          <div>
            {loadingProjects ? (
              <SkeletonGrid count={6} />
            ) : projects.length === 0 ? (
              <EmptyState
                icon={
                  <svg className="w-12 h-12 text-gray-300 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                }
                title="No published stories found"
                description={searchQuery || selectedGenre ? 'Try adjusting your search or filters.' : 'Check back later for new content.'}
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {projects.map(project => (
                    <Link
                      key={project.id}
                      href={getProjectUrl(project)}
                      className="group bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden"
                    >
                      {/* Cover image or placeholder */}
                      <div className="aspect-[16/9] bg-gradient-to-br from-blue-100 to-purple-100 dark:from-blue-900/30 dark:to-purple-900/30 relative overflow-hidden">
                        {project.coverImage ? (
                          <OptimizedImage
                            src={project.coverImage}
                            variant="thumb"
                            alt={project.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <span className="text-4xl font-bold text-blue-300 dark:text-blue-700 opacity-50">
                              {project.name.charAt(0).toUpperCase()}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-4">
                        {/* Title */}
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-semibold text-gray-900 dark:text-gray-100 truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                            {project.name}
                          </h3>
                          {project.subscriberOnly && (
                            <span
                              className="flex-shrink-0 inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400 font-medium"
                              title="Chapters require a subscription"
                            >
                              <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4" />
                              </svg>
                              Subscribers
                            </span>
                          )}
                        </div>

                        {/* Collection */}
                        {project.collectionName && project.collectionId && (
                          <span
                            role="link"
                            tabIndex={0}
                            onClick={(e) => {
                              e.preventDefault()
                              e.stopPropagation()
                              router.push(`/read/${project.authorUsername}/collection/${project.collectionId}`)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                e.stopPropagation()
                                router.push(`/read/${project.authorUsername}/collection/${project.collectionId}`)
                              }
                            }}
                            className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 flex items-center gap-1 hover:text-blue-500 dark:hover:text-blue-400 transition-colors cursor-pointer"
                          >
                            <svg className="w-3 h-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                            </svg>
                            <span className="truncate">{project.collectionName}</span>
                          </span>
                        )}

                        {/* Author */}
                        <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5 flex items-center gap-1.5">
                          <span>by {project.authorDisplayName}</span>
                          {project.authorBadges && project.authorBadges.length > 0 && (
                            <UserBadges badges={project.authorBadges} />
                          )}
                        </p>

                        {/* Description */}
                        {project.description && (
                          <p className="text-sm text-gray-600 dark:text-gray-400 mt-2 line-clamp-2">
                            {project.description}
                          </p>
                        )}

                        {/* Genre tags */}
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

                        {/* Stats row */}
                        <div className="flex items-center gap-3 mt-3 text-xs text-gray-500 dark:text-gray-400">
                          <span className="flex items-center gap-1">
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                            </svg>
                            {formatNumber(project.totalViews)}
                          </span>
                          <span className="flex items-center gap-1">
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                            {project.chapterCount} ch.
                          </span>
                          {!session ? (
                            <span
                              role="link"
                              tabIndex={0}
                              onClick={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                router.push('/login?callbackUrl=%2Fexplore')
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  e.stopPropagation()
                                  router.push('/login?callbackUrl=%2Fexplore')
                                }
                              }}
                              className="ml-auto text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              Sign in to Follow
                            </span>
                          ) : userId !== project.authorId ? (
                            <button
                              type="button"
                              aria-pressed={followedProjects.has(project.id)}
                              onClick={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                void handleFollowProject(project.id)
                              }}
                              className={`ml-auto text-xs px-3 py-1 rounded-full transition-colors ${
                                followedProjects.has(project.id)
                                  ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400'
                                  : 'bg-blue-600 text-white hover:bg-blue-700'
                              }`}
                            >
                              {followedProjects.has(project.id) ? 'Following' : 'Follow'}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>

                {/* Infinite scroll sentinel */}
                {projectsHasMore && (
                  <div ref={storySentinelRef} className="flex justify-center py-8">
                    {loadingMore && (
                      <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                        <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        Loading more stories...
                      </div>
                    )}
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
            ) : authors.length === 0 ? (
              <EmptyState
                icon={
                  <svg className="w-12 h-12 text-gray-300 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                }
                title="No authors found"
                description={searchQuery ? 'Try a different search term.' : 'Check back later for new authors.'}
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {authors.map(author => (
                    <div
                      key={author.userId}
                      className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 p-5"
                    >
                      <div className="flex items-start gap-4">
                        {/* Avatar */}
                        <Link href={`/u/${author.username || author.userId}`} className="flex-shrink-0">
                          {author.avatarUrl ? (
                            <OptimizedImage
                              src={author.avatarUrl}
                              variant="thumb"
                              alt={author.displayName}
                              className="w-14 h-14 rounded-full object-cover"
                            />
                          ) : (
                            <div className="w-14 h-14 rounded-full bg-gradient-to-br from-purple-400 to-blue-500 flex items-center justify-center text-white font-bold text-xl">
                              {author.displayName.charAt(0).toUpperCase()}
                            </div>
                          )}
                        </Link>

                        <div className="flex-1 min-w-0">
                          <Link
                            href={`/u/${author.username || author.userId}`}
                            className="font-semibold text-gray-900 dark:text-gray-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors truncate block"
                          >
                            {author.displayName}
                          </Link>
                          {author.username && (
                            <p className="text-sm text-gray-500 dark:text-gray-400">@{author.username}</p>
                          )}
                          {author.badges && author.badges.length > 0 && (
                            <UserBadges badges={author.badges} className="mt-0.5" />
                          )}
                        </div>
                      </div>

                      {/* Bio */}
                      {author.bio && (
                        <p className="text-sm text-gray-600 dark:text-gray-400 mt-3 line-clamp-2">
                          {author.bio}
                        </p>
                      )}

                      {/* Stats + follow */}
                      <div className="flex items-center justify-between mt-4">
                        <div className="flex items-center gap-4 text-xs text-gray-500 dark:text-gray-400">
                          <span>{formatNumber(author.followerCount)} followers</span>
                          <span>{author.publishedProjectCount} works</span>
                        </div>

                        {/* Follow button */}
                        {userId && userId !== author.userId ? (
                          <button
                            onClick={() => handleFollow(author.userId)}
                            aria-pressed={followedAuthors.has(author.userId)}
                            className={`text-xs px-3 py-1.5 rounded-full transition-colors ${
                              followedAuthors.has(author.userId)
                                ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400'
                                : 'bg-blue-600 text-white hover:bg-blue-700'
                            }`}
                          >
                            {followedAuthors.has(author.userId) ? 'Following' : 'Follow'}
                          </button>
                        ) : !session ? (
                          <Link
                            href="/login?callbackUrl=%2Fexplore%3Ftab%3Dauthors"
                            className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            Sign in to Follow
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Infinite scroll sentinel */}
                {authorsHasMore && (
                  <div ref={authorSentinelRef} className="flex justify-center py-8">
                    {loadingMore && (
                      <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                        <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        Loading more authors...
                      </div>
                    )}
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
