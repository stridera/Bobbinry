'use client'

/**
 * Reader Library
 *
 * Reader-facing dashboard showing:
 * - Continue Reading (in-progress chapters)
 * - My Subscriptions (active subscriptions)
 * - Feed (new chapters from followed authors and projects, with locked teasers)
 * - Following (manage followed authors and projects: unfollow, mute)
 * - Manage Billing (Stripe Customer Portal link)
 * - Reader Bobbins (installed reader/delivery bobbins)
 */

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { config } from '@/lib/config'
import { apiFetch } from '@/lib/api'
import { SiteNav } from '@/components/SiteNav'
import { SkeletonList } from '@/components/LoadingState'
import { EmptyState } from '@/components/EmptyState'
import { LoadError } from '@/components/LoadError'
import { Switch } from '@/components/Switch'
import { ThreadCover } from '@/components/ThreadCover'
import { buttonQuiet, buttonSecondary, errorBox, focusRing, textLink } from '@/lib/ui'

interface ProgressItem {
  viewId: string
  chapterId: string
  lastPositionPercent: number
  readTimeSeconds: number
  startedAt: string
  chapterTitle: string
  projectId: string | null
  projectName: string
  projectShortUrl: string | null
  authorUsername?: string | null
}

interface Subscription {
  id: string
  authorId: string
  tierId: string
  status: string
  currentPeriodEnd: string
  cancelAtPeriodEnd: boolean
}

interface SubscriptionTier {
  id: string
  name: string
}

interface SubscriptionRow {
  subscription: Subscription
  tier: SubscriptionTier | null
  author: { id: string; name: string | null } | null
}

interface FeedItem {
  publicationId: string
  projectId: string
  chapterId: string
  publishedAt: string
  /** Scheduled chapters: when everyone can read it. */
  publicReleaseDate?: string | null
  projectName: string
  projectShortUrl: string | null
  authorId: string
  chapterTitle: string
  authorName: string
  authorUsername?: string | null
  /** Chapter the viewer cannot open yet (subscribers-only, or in an early-access window). */
  locked?: boolean
  /** Cheapest tier that would open it now. */
  upsell?: { tierId: string; tierName: string; priceMonthly: string | null } | null
}

type ProjectAccessStatus = 'ok' | 'subscribers_only' | 'beta_only' | 'unavailable'

interface FollowedAuthor {
  id: string
  username: string | null
  displayName: string | null
  avatarUrl: string | null
}

interface FollowedProject {
  id: string
  /** Null (with slug and cover) when the viewer can no longer open the project. */
  name: string | null
  slug: string | null
  authorUsername: string | null
  coverImage: string | null
  muted: boolean
  accessStatus: ProjectAccessStatus
}

const ACCESS_NOTES: Record<Exclude<ProjectAccessStatus, 'ok'>, string> = {
  beta_only: 'Now beta readers only \u2014 you don\u2019t have access',
  subscribers_only: 'Subscribers only',
  unavailable: 'No longer available',
}

interface BetaReadingItem {
  project: {
    id: string
    name: string
    description: string | null
    coverImage: string | null
    shortUrl: string | null
  }
  author: {
    id: string
    username: string | null
    displayName: string | null
  }
  accessLevel: string
  isLive: boolean
  visibility: string
  publishedChapterCount: number
  authorWide: boolean
}

interface ReaderBobbin {
  id: string
  bobbinId: string
  bobbinType: string
  config: any
  isEnabled: boolean
  installedAt: string
}

type Tab = 'reading' | 'feed' | 'following' | 'beta' | 'subscriptions' | 'bobbins'

const LOAD_FAILED: Record<Tab, string> = {
  reading: "Couldn't load your reading progress.",
  feed: "Couldn't load your feed.",
  following: "Couldn't load who you follow.",
  beta: "Couldn't load your beta reading.",
  subscriptions: "Couldn't load your subscriptions.",
  bobbins: "Couldn't load your reader bobbins.",
}

const card = 'bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800'
const linkedCard = `${card} hover:border-blue-300 dark:hover:border-blue-700 transition-colors`
/** A title whose link covers its whole card. */
const stretched = `block rounded-sm after:absolute after:inset-0 ${focusRing}`
/** A second link inside such a card, kept above the stretched one. */
const inner = `relative z-10 inline-block rounded-sm py-1 hover:text-blue-700 dark:hover:text-blue-400 hover:underline ${focusRing}`

export default function LibraryPage() {
  const { data: session, status } = useSession()
  const [activeTab, setActiveTab] = useState<Tab>('reading')
  const [progress, setProgress] = useState<ProgressItem[]>([])
  const [feed, setFeed] = useState<FeedItem[]>([])
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([])
  const [readerBobbins, setReaderBobbins] = useState<ReaderBobbin[]>([])
  const [betaReading, setBetaReading] = useState<BetaReadingItem[]>([])
  const [authorProfiles, setAuthorProfiles] = useState<Record<string, { displayName: string; username: string }>>({})
  const [tierNames, setTierNames] = useState<Record<string, string>>({})
  const [followedAuthors, setFollowedAuthors] = useState<FollowedAuthor[]>([])
  const [followedProjects, setFollowedProjects] = useState<FollowedProject[]>([])
  const [followingError, setFollowingError] = useState<string | null>(null)
  // Sections whose last load failed. They say so rather than look empty.
  const [failed, setFailed] = useState<Set<Tab>>(new Set())
  const [bobbinError, setBobbinError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const userId = session?.user?.id
  const apiToken = session?.apiToken

  const loadData = useCallback(async () => {
    if (!userId || !apiToken) return
    setLoading(true)

    try {
      const get = async (path: string) => {
        const res = await apiFetch(path, apiToken)
        if (!res.ok) throw new Error(`${res.status} from ${path}`)
        return res.json()
      }
      const results = await Promise.allSettled([
        get(`/api/users/${userId}/reading-progress?limit=10`),
        get(`/api/users/${userId}/feed?limit=20`),
        get(`/api/users/${userId}/reader-bobbins`),
        get(`/api/users/${userId}/subscriptions?status=active`),
        get(`/api/users/${userId}/beta-reading`),
        get(`/api/users/${userId}/following`)
      ])
      const sections: Tab[] = ['reading', 'feed', 'bobbins', 'subscriptions', 'beta', 'following']
      setFailed(new Set(sections.filter((_, i) => results[i]?.status === 'rejected')))

      const progressItems: ProgressItem[] = results[0].status === 'fulfilled' ? (results[0].value.progress || []) : []
      const feedItems: FeedItem[] = results[1].status === 'fulfilled' ? (results[1].value.feed || []) : []
      const subscriptionItems: SubscriptionRow[] = results[3].status === 'fulfilled'
        ? (results[3].value.subscriptions || [])
        : []
      const betaItems: BetaReadingItem[] = results[4].status === 'fulfilled'
        ? (results[4].value.betaReading || [])
        : []

      if (results[5].status === 'fulfilled') {
        setFollowedAuthors(results[5].value.authors || [])
        setFollowedProjects(results[5].value.projects || [])
      }

      const authorIds = new Set<string>()
      for (const item of feedItems) {
        if (item.authorId) authorIds.add(item.authorId)
      }
      for (const row of subscriptionItems) {
        if (row.subscription?.authorId) authorIds.add(row.subscription.authorId)
      }

      const authorProfilesMap: Record<string, { displayName: string; username: string }> = {}
      if (authorIds.size > 0) {
        try {
          const res = await fetch(
            `${config.apiUrl}/api/users/profiles/batch?userIds=${encodeURIComponent([...authorIds].join(','))}`
          )
          if (res.ok) {
            const data = await res.json()
            for (const profile of data.profiles || []) {
              authorProfilesMap[profile.userId] = {
                displayName: profile.displayName || profile.username || profile.userName || 'Unknown',
                username: profile.username || ''
              }
            }
          }
        } catch {}
      }
      for (const authorId of authorIds) {
        if (!authorProfilesMap[authorId]) {
          authorProfilesMap[authorId] = { displayName: 'Unknown', username: '' }
        }
      }

      feedItems.forEach((item) => {
        const profile = authorProfilesMap[item.authorId]
        if (!item.authorUsername && profile?.username) {
          item.authorUsername = profile.username
        }
      })

      const slugsToResolve = [...new Set(progressItems
        .map((item) => item.projectShortUrl)
        .filter((slug): slug is string => Boolean(slug)))]

      const authorBySlug = new Map<string, string>()
      if (slugsToResolve.length > 0) {
        try {
          const res = await fetch(`${config.apiUrl}/api/public/projects/by-slugs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slugs: slugsToResolve })
          })
          if (res.ok) {
            const data = await res.json()
            for (const entry of data.projects || []) {
              if (entry.slug && entry.author?.username) {
                authorBySlug.set(entry.slug, entry.author.username)
              }
            }
          }
        } catch {}
      }

      progressItems.forEach((item) => {
        if (item.projectShortUrl) {
          const authorUsername = authorBySlug.get(item.projectShortUrl)
          if (authorUsername) {
            item.authorUsername = authorUsername
          }
        }
      })

      setProgress(progressItems)
      setFeed(feedItems)
      setBetaReading(betaItems)
      setAuthorProfiles(authorProfilesMap)

      if (results[2].status === 'fulfilled') {
        setReaderBobbins(results[2].value.bobbins || [])
      }

      setSubscriptions(subscriptionItems)
      const tiers: Record<string, string> = {}
      for (const row of subscriptionItems) {
        if (row.subscription?.tierId && row.tier?.name) {
          tiers[row.subscription.tierId] = row.tier.name
        }
      }
      setTierNames(tiers)
    } catch (err) {
      console.error('Failed to load library data:', err)
      setFailed(new Set(Object.keys(LOAD_FAILED) as Tab[]))
    } finally {
      setLoading(false)
    }
  }, [userId, apiToken])

  useEffect(() => {
    if (status === 'unauthenticated') {
      redirect('/login')
    }
    if (status === 'authenticated') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
      loadData()
    }
  }, [status, loadData])

  const [billingMessage, setBillingMessage] = useState<string | null>(null)

  const openBillingPortal = async () => {
    if (!apiToken || !userId) return
    setBillingMessage(null)
    try {
      const res = await apiFetch('/api/subscribe/portal-session', apiToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId })
      })
      const data = await res.json()
      if (res.ok && data.url) {
        window.location.href = data.url
      } else if (res.status === 503) {
        setBillingMessage('Billing is not configured yet. Stripe integration is pending.')
      } else if (res.status === 400) {
        setBillingMessage('No active subscriptions to manage.')
      } else {
        setBillingMessage(data.error || 'Unable to open billing portal.')
      }
    } catch (err) {
      console.error('Failed to open billing portal:', err)
      setBillingMessage('Unable to connect to billing service.')
    }
  }

  // Optimistic, like the Following tab: undo and say so if the API refuses.
  const toggleBobbin = async (bobbin: ReaderBobbin) => {
    if (!apiToken || !userId) return
    const apply = (isEnabled: boolean) => setReaderBobbins(prev => prev.map(b =>
      b.id === bobbin.id ? { ...b, isEnabled } : b
    ))
    setBobbinError(null)
    apply(!bobbin.isEnabled)
    try {
      const res = await apiFetch(`/api/users/${userId}/reader-bobbins/${bobbin.id}`, apiToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isEnabled: !bobbin.isEnabled })
      })
      if (!res.ok) throw new Error()
    } catch {
      apply(bobbin.isEnabled)
      setBobbinError(`Couldn't turn ${bobbin.bobbinId} ${bobbin.isEnabled ? 'off' : 'on'}. Try again.`)
    }
  }

  const removeBobbin = async (bobbin: ReaderBobbin) => {
    if (!apiToken || !userId) return
    const index = readerBobbins.findIndex(b => b.id === bobbin.id)
    setBobbinError(null)
    setReaderBobbins(prev => prev.filter(b => b.id !== bobbin.id))
    try {
      const res = await apiFetch(`/api/users/${userId}/reader-bobbins/${bobbin.id}`, apiToken, {
        method: 'DELETE'
      })
      if (!res.ok) throw new Error()
    } catch {
      setReaderBobbins(prev => prev.some(b => b.id === bobbin.id)
        ? prev
        : [...prev.slice(0, Math.max(0, index)), bobbin, ...prev.slice(Math.max(0, index))])
      setBobbinError(`Couldn't remove ${bobbin.bobbinId}. Try again.`)
    }
  }

  // Following tab actions. Optimistic: update the list first, restore the
  // previous one and show an inline message if the API refuses.
  const unfollowAuthor = async (author: FollowedAuthor) => {
    if (!apiToken || !userId) return
    const index = followedAuthors.findIndex(a => a.id === author.id)
    setFollowingError(null)
    setFollowedAuthors(prev => prev.filter(a => a.id !== author.id))
    try {
      const res = await apiFetch(`/api/users/${userId}/follow/${author.id}`, apiToken, { method: 'DELETE' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't unfollow. Try again.")
    } catch (err) {
      // Put back only this author, leaving any other concurrent change intact.
      setFollowedAuthors(prev => prev.some(a => a.id === author.id)
        ? prev
        : [...prev.slice(0, Math.max(0, index)), author, ...prev.slice(Math.max(0, index))])
      setFollowingError(err instanceof Error && !(err instanceof TypeError) ? err.message : "Couldn't unfollow. Try again.")
    }
  }

  const unfollowProject = async (project: FollowedProject) => {
    if (!apiToken) return
    const index = followedProjects.findIndex(p => p.id === project.id)
    setFollowingError(null)
    setFollowedProjects(prev => prev.filter(p => p.id !== project.id))
    try {
      const res = await apiFetch(`/api/projects/${project.id}/follow`, apiToken, { method: 'DELETE' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't unfollow. Try again.")
    } catch (err) {
      setFollowedProjects(prev => prev.some(p => p.id === project.id)
        ? prev
        : [...prev.slice(0, Math.max(0, index)), project, ...prev.slice(Math.max(0, index))])
      setFollowingError(err instanceof Error && !(err instanceof TypeError) ? err.message : "Couldn't unfollow. Try again.")
    }
  }

  const toggleMuteProject = async (project: FollowedProject) => {
    if (!apiToken) return
    const muted = !project.muted
    setFollowingError(null)
    setFollowedProjects(prev => prev.map(p => p.id === project.id ? { ...p, muted } : p))
    try {
      const res = await apiFetch(`/api/projects/${project.id}/follow`, apiToken, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ muted })
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't change mute. Try again.")
    } catch (err) {
      setFollowedProjects(prev => prev.map(p => p.id === project.id ? { ...p, muted: !muted } : p))
      setFollowingError(err instanceof Error && !(err instanceof TypeError) ? err.message : "Couldn't change mute. Try again.")
    }
  }

  function formatTimeAgo(dateStr: string): string {
    const date = new Date(dateStr)
    const diffMs = new Date().getTime() - date.getTime()
    // A future date (a scheduled chapter) is not "ago": clamp rather than print a negative.
    if (diffMs < 0) return 'just now'
    const diffMins = Math.floor(diffMs / 60000)
    if (diffMins < 1) return 'just now'
    if (diffMins < 60) return `${diffMins}m ago`
    const diffHours = Math.floor(diffMins / 60)
    if (diffHours < 24) return `${diffHours}h ago`
    const diffDays = Math.floor(diffHours / 24)
    if (diffDays < 30) return `${diffDays}d ago`
    return date.toLocaleDateString()
  }

  // "Public in 3 days" for a locked teaser whose chapter is not public yet.
  function formatPublicIn(dateStr: string): string {
    const diffMs = new Date(dateStr).getTime() - new Date().getTime()
    if (diffMs <= 0) return ''
    const hours = Math.ceil(diffMs / 3_600_000)
    if (hours < 24) return `Public in ${hours}h`
    const days = Math.ceil(hours / 24)
    if (days < 30) return `Public in ${days} day${days === 1 ? '' : 's'}`
    return `Public ${new Date(dateStr).toLocaleDateString()}`
  }

  const TABS: { id: Tab; label: string }[] = [
    { id: 'reading', label: 'Continue reading' },
    { id: 'feed', label: 'Feed' },
    { id: 'following', label: 'Following' },
    // Only readers with at least one active beta grant see the Beta reading tab,
    // or those for whom we couldn't find out.
    ...(betaReading.length > 0 || failed.has('beta') ? [{ id: 'beta' as Tab, label: 'Beta reading' }] : []),
    { id: 'subscriptions', label: 'Subscriptions' },
    { id: 'bobbins', label: 'Reader bobbins' }
  ]
  const tabFailed = failed.has(activeTab)

  if (status === 'loading' || loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <SiteNav />
        <div className="max-w-4xl mx-auto px-4 py-8">
          <div className="h-7 bg-gray-100 dark:bg-gray-700 rounded w-32 mb-6 animate-pulse" />
          <SkeletonList count={4} />
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <SiteNav />

      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Sub-header with billing */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-gray-100">Library</h1>
          <button type="button" onClick={openBillingPortal} className={buttonQuiet}>
            Manage billing
          </button>
        </div>

        {billingMessage && (
          <div role="alert" className={`${errorBox} mb-4 flex items-center justify-between gap-3`}>
            <span>{billingMessage}</span>
            <DismissButton onClick={() => setBillingMessage(null)} />
          </div>
        )}

        {/* Tabs scroll in their own strip when they don't fit */}
        <div className="flex gap-1 mb-6 overflow-x-auto border-b border-gray-200 dark:border-gray-800">
          {TABS.map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
              className={`min-h-11 shrink-0 whitespace-nowrap cursor-pointer px-3 sm:px-4 text-sm font-medium border-b-2 transition-colors focus-visible:ring-inset ${focusRing} ${
                activeTab === tab.id
                  ? 'border-blue-500 text-blue-700 dark:text-blue-400'
                  : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              {tab.label}
              {tab.id === 'reading' && progress.length > 0 && (
                <span className="ml-1.5 text-xs bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 px-1.5 py-0.5 rounded-full">
                  {progress.length}
                </span>
              )}
            </button>
          ))}
        </div>

        {tabFailed && (
          <LoadError message={LOAD_FAILED[activeTab]} onRetry={() => void loadData()} />
        )}

        {/* Continue Reading */}
        {activeTab === 'reading' && !tabFailed && (
          <div>
            {progress.length === 0 ? (
              <EmptyState
                title="No chapters in progress"
                description="Start reading something and your progress will appear here."
                action={{ label: 'Explore stories', href: '/explore' }}
              />
            ) : (
              <div className="space-y-3">
                {progress.map(item => (
                  (() => {
                    const projectHref = item.projectShortUrl
                      ? `/read/${item.authorUsername || item.projectId}/${item.projectShortUrl}`
                      : null
                    const chapterHref = projectHref ? `${projectHref}/${item.chapterId}` : null
                    const cardClasses = 'flex flex-col sm:flex-row sm:items-center gap-x-4 gap-y-2 p-4'

                    const meta = (
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="w-24">
                          <div className="h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-500 rounded-full"
                              style={{ width: `${item.lastPositionPercent}%` }}
                            />
                          </div>
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 text-right">{item.lastPositionPercent}%</p>
                        </div>
                        <span className="text-xs text-gray-500 dark:text-gray-400">{formatTimeAgo(item.startedAt)}</span>
                      </div>
                    )

                    if (!chapterHref || !projectHref) {
                      return (
                        <div key={item.viewId} className={`${card} ${cardClasses}`} aria-disabled="true">
                          <div className="flex-1 min-w-0">
                            <p className="font-story font-semibold text-gray-900 dark:text-gray-100 break-words">
                              {item.chapterTitle}
                            </p>
                            <p className="font-story text-sm text-gray-500 dark:text-gray-400">
                              {item.projectName}
                            </p>
                          </div>
                          {meta}
                        </div>
                      )
                    }

                    // Card stays fully clickable via the chapter title's stretched
                    // link; the project name is its own link layered above it.
                    return (
                      <div
                        key={item.viewId}
                        className={`relative ${linkedCard} ${cardClasses}`}
                      >
                        <div className="flex-1 min-w-0">
                          <Link
                            href={chapterHref}
                            className={`${stretched} font-story font-semibold text-gray-900 dark:text-gray-100 break-words`}
                          >
                            {item.chapterTitle}
                          </Link>
                          <Link href={projectHref} className={`${inner} font-story text-sm text-gray-500 dark:text-gray-400`}>
                            {item.projectName}
                          </Link>
                        </div>
                        {meta}
                      </div>
                    )
                  })()
                ))}
              </div>
            )}
          </div>
        )}

        {/* Feed */}
        {activeTab === 'feed' && !tabFailed && (
          <div>
            {feed.length === 0 ? (
              <EmptyState
                title="Your feed is empty"
                description="Follow authors to see their new chapters here."
                action={{ label: 'Find authors', href: '/explore?tab=authors' }}
              />
            ) : (
              <div className="space-y-3">
                {feed.map(item => (
                  (() => {
                    const projectHref = item.projectShortUrl
                      ? `/read/${item.authorUsername || item.authorId}/${item.projectShortUrl}`
                      : null
                    const chapterHref = projectHref ? `${projectHref}/${item.chapterId}` : null
                    const authorHref = item.authorUsername ? `/read/${item.authorUsername}` : null

                    // Not public yet (early access / scheduled): say when, not "-3840m ago".
                    const nowMs = new Date().getTime()
                    const publicAt = [item.publicReleaseDate, item.publishedAt]
                      .find(d => d && new Date(d).getTime() > nowMs)
                    const timestamp = item.publishedAt && (
                      <span className="text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">
                        {publicAt ? formatPublicIn(publicAt) : formatTimeAgo(item.publishedAt)}
                      </span>
                    )

                    if (item.locked) {
                      const lockedCard = (
                        <>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-story font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-1.5">
                                <svg className="w-4 h-4 shrink-0 text-purple-600 dark:text-purple-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4" />
                                </svg>
                                <span className="min-w-0 break-words">{item.chapterTitle}</span>
                              </p>
                              <p className="text-sm text-gray-500 dark:text-gray-400">
                                {item.projectName}, {item.authorName}
                              </p>
                              <p className="text-xs text-purple-700 dark:text-purple-300 mt-1">
                                {item.upsell ? `Subscribe at ${item.upsell.tierName} to read now` : 'Subscribers only'}
                              </p>
                            </div>
                            {timestamp}
                          </div>
                        </>
                      )
                      return projectHref ? (
                        <Link
                          key={item.publicationId}
                          href={projectHref}
                          className={`block p-4 ${linkedCard} ${focusRing}`}
                        >
                          {lockedCard}
                        </Link>
                      ) : (
                        <div key={item.publicationId} className={`block p-4 ${card}`} aria-disabled="true">
                          {lockedCard}
                        </div>
                      )
                    }

                    if (!chapterHref || !projectHref) {
                      return (
                        <div
                          key={item.publicationId}
                          className={`block p-4 ${card}`}
                          aria-disabled="true"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-story font-semibold text-gray-900 dark:text-gray-100 break-words">
                                {item.chapterTitle}
                              </p>
                              <p className="text-sm text-gray-500 dark:text-gray-400">
                                {item.projectName}, {item.authorName}
                              </p>
                            </div>
                            {timestamp}
                          </div>
                        </div>
                      )
                    }

                    // Card stays fully clickable via the chapter title's stretched
                    // link; project and author names are their own links above it.
                    return (
                      <div
                        key={item.publicationId}
                        className={`relative block p-4 ${linkedCard}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <Link
                              href={chapterHref}
                              className={`${stretched} font-story font-semibold text-gray-900 dark:text-gray-100 break-words`}
                            >
                              {item.chapterTitle}
                            </Link>
                            <p className="text-sm text-gray-500 dark:text-gray-400">
                              <Link
                                href={projectHref}
                                className={`${inner} font-story`}
                              >
                                {item.projectName}
                              </Link>
                              {', '}
                              {authorHref ? (
                                <Link
                                  href={authorHref}
                                  className={inner}
                                >
                                  {item.authorName}
                                </Link>
                              ) : (
                                item.authorName
                              )}
                            </p>
                          </div>
                          {timestamp}
                        </div>
                      </div>
                    )
                  })()
                ))}
              </div>
            )}
          </div>
        )}

        {/* Following */}
        {activeTab === 'following' && !tabFailed && (
          <div className="space-y-8">
            {followingError && (
              <div role="alert" className={`${errorBox} flex items-center justify-between gap-3`}>
                <span>{followingError}</span>
                <DismissButton onClick={() => setFollowingError(null)} />
              </div>
            )}

            <section>
              <h2 className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100 mb-3">Authors</h2>
              {followedAuthors.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  You&apos;re not following any authors yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {followedAuthors.map(author => {
                    const name = author.displayName || author.username || 'Unknown author'
                    return (
                      <div key={author.id} className="flex items-center gap-3 p-3 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800">
                        {author.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={author.avatarUrl} alt="" className="w-9 h-9 rounded-full object-cover flex-shrink-0" />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-gray-200 dark:bg-gray-700 flex items-center justify-center text-sm font-medium text-gray-600 dark:text-gray-300 flex-shrink-0" aria-hidden="true">
                            {name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          {author.username ? (
                            <Link href={`/read/${author.username}`} className={`block truncate rounded-sm py-1 font-medium text-gray-900 dark:text-gray-100 hover:text-blue-700 dark:hover:text-blue-400 ${focusRing}`}>
                              {name}
                            </Link>
                          ) : (
                            <p className="font-medium text-gray-900 dark:text-gray-100 truncate">{name}</p>
                          )}
                          {author.username && <p className="text-xs text-gray-500 dark:text-gray-400">@{author.username}</p>}
                        </div>
                        <button type="button" onClick={() => unfollowAuthor(author)} className={buttonSecondary}>
                          Unfollow
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
              <Link href="/explore?tab=authors" className={`${textLink} mt-2 inline-flex min-h-10 sm:min-h-8 items-center text-sm`}>
                Find more authors on Explore
              </Link>
            </section>

            <section>
              <h2 className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100 mb-3">Projects</h2>
              {followedProjects.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  You&apos;re not following any projects yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {followedProjects.map(project => {
                    const href = project.authorUsername && project.slug && project.name
                      ? `/read/${project.authorUsername}/${project.slug}`
                      : null
                    const displayName = project.name ?? 'A project you followed'
                    const note = project.accessStatus === 'ok' ? null : ACCESS_NOTES[project.accessStatus]
                    return (
                      <div key={project.id} className="flex items-center gap-3 p-3 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800">
                        <div className="flex-1 min-w-0">
                          {href && project.accessStatus !== 'unavailable' ? (
                            <Link href={href} className={`block rounded-sm py-1 font-story font-semibold break-words text-gray-900 dark:text-gray-100 hover:text-blue-700 dark:hover:text-blue-400 ${focusRing}`}>
                              {displayName}
                            </Link>
                          ) : (
                            <p className={`font-semibold break-words text-gray-900 dark:text-gray-100 ${project.name ? 'font-story' : ''}`}>{displayName}</p>
                          )}
                          {project.authorUsername && <p className="text-xs text-gray-500 dark:text-gray-400">by @{project.authorUsername}</p>}
                          {note && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{note}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleMuteProject(project)}
                          aria-pressed={project.muted}
                          title={project.muted ? 'Muted: hidden from your feed' : 'Hide this project from your feed'}
                          className={project.muted
                            ? `${buttonSecondary} bg-purple-50 dark:bg-purple-900/30 text-purple-800 dark:text-purple-200`
                            : buttonSecondary}
                        >
                          {project.muted ? 'Muted' : 'Mute'}
                        </button>
                        <button type="button" onClick={() => unfollowProject(project)} className={buttonSecondary}>
                          Unfollow
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
              <Link href="/explore" className={`${textLink} mt-2 inline-flex min-h-10 sm:min-h-8 items-center text-sm`}>
                Find more projects on Explore
              </Link>
            </section>
          </div>
        )}

        {/* Beta Reading */}
        {activeTab === 'beta' && !tabFailed && (
          <div className="space-y-3">
            {betaReading.map(item => {
              const accessLabels: Record<string, string> = {
                beta: 'Beta reader',
                arc: 'ARC reader',
                early_access: 'Early access'
              }
              const readerHref = item.project.shortUrl
                ? `/read/${item.author.username || item.author.id}/${item.project.shortUrl}`
                : null

              const content = (
                <div className="flex items-center gap-4">
                  {item.project.coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.project.coverImage}
                      alt=""
                      className="w-12 h-16 object-cover rounded flex-shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-16 overflow-hidden rounded shrink-0">
                      <ThreadCover title={item.project.name} shape="swatch" decorative />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-story font-semibold text-gray-900 dark:text-gray-100 break-words">
                        {item.project.name}
                      </p>
                      <span className="px-1.5 py-0.5 text-xs rounded shrink-0 bg-plum-100 dark:bg-plum-900/30 text-plum-700 dark:text-plum-300">
                        {accessLabels[item.accessLevel] || item.accessLevel}
                      </span>
                      {item.visibility === 'private' ? (
                        <span className="px-1.5 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-xs rounded flex-shrink-0">
                          Private
                        </span>
                      ) : item.visibility === 'unlisted' ? (
                        <span className="px-1.5 py-0.5 bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 text-xs rounded flex-shrink-0">
                          Unlisted
                        </span>
                      ) : !item.isLive ? (
                        <span className="px-1.5 py-0.5 bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 text-xs rounded flex-shrink-0">
                          Not publicly published
                        </span>
                      ) : null}
                    </div>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {item.author.displayName || (item.author.username ? `@${item.author.username}` : 'Unknown author')}
                      {', '}
                      {item.publishedChapterCount > 0
                        ? `${item.publishedChapterCount} chapter${item.publishedChapterCount === 1 ? '' : 's'}`
                        : 'No chapters available yet'}
                    </p>
                    {!readerHref && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        The author hasn&rsquo;t set up a reader link for this project yet.
                      </p>
                    )}
                  </div>
                </div>
              )

              const cardClasses = 'block p-4'

              if (!readerHref) {
                return (
                  <div key={item.project.id} className={`${card} ${cardClasses}`} aria-disabled="true">
                    {content}
                  </div>
                )
              }

              return (
                <Link
                  key={item.project.id}
                  href={readerHref}
                  className={`${linkedCard} ${cardClasses} ${focusRing}`}
                >
                  {content}
                </Link>
              )
            })}
          </div>
        )}

        {/* Subscriptions */}
        {activeTab === 'subscriptions' && !tabFailed && (
          <div>
            {subscriptions.length === 0 ? (
              <EmptyState
                title="No active subscriptions"
                description="Discover authors and subscribe to support their work."
                action={{ label: 'Find authors', href: '/explore?tab=authors' }}
              />
            ) : (
              <div className="space-y-3">
                {subscriptions.map((row) => {
                  const authorId = row.subscription.authorId
                  const profile = authorProfiles[authorId]
                  const authorName = profile?.displayName || row.author?.name || 'Unknown'
                  const username = profile?.username || ''
                  const tierName = row.tier?.name || tierNames[row.subscription.tierId] || 'Subscription'
                  const renewText = row.subscription.currentPeriodEnd
                    ? new Date(row.subscription.currentPeriodEnd).toLocaleDateString()
                    : null
                  const status = row.subscription.status.toLowerCase()
                  const statusClass = status === 'active'
                    ? 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300'
                    : status === 'past_due'
                      ? 'bg-purple-50 dark:bg-purple-900/20 text-purple-800 dark:text-purple-300'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                  const statusLabel = `${status.charAt(0).toUpperCase()}${status.slice(1).replace(/_/g, ' ')}`

                  return (
                    <div
                      key={row.subscription.id}
                      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 ${card}`}
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/u/${username || authorId}`}
                          className={`inline-block rounded-sm py-1 font-medium text-gray-900 dark:text-gray-100 hover:text-blue-700 dark:hover:text-blue-400 ${focusRing}`}
                        >
                          {authorName}
                        </Link>
                        {username && (
                          <p className="text-sm text-gray-500 dark:text-gray-400">@{username}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs px-2 py-1 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 rounded">
                          {tierName}
                        </span>
                        <span className={`text-xs px-2 py-1 rounded ${statusClass}`}>
                          {statusLabel}
                        </span>
                        {renewText && (
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            {row.subscription.cancelAtPeriodEnd ? `Ends ${renewText}` : `Renews ${renewText}`}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}

                <div className="pt-4 border-t border-gray-200 dark:border-gray-800 mt-4">
                  <button type="button" onClick={openBillingPortal} className={buttonSecondary}>
                    Manage billing
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Reader Bobbins */}
        {activeTab === 'bobbins' && !tabFailed && (
          <div>
            {bobbinError && (
              <div role="alert" className={`${errorBox} mb-3 flex items-center justify-between gap-3`}>
                <span>{bobbinError}</span>
                <DismissButton onClick={() => setBobbinError(null)} />
              </div>
            )}
            {readerBobbins.length === 0 ? (
              <EmptyState
                title="No reader bobbins installed"
                description="Reader bobbins can enhance your reading experience with features like Kindle delivery, translation, custom themes, and more."
              />
            ) : (
              <div className="space-y-3">
                {readerBobbins.map(bobbin => (
                  <div
                    key={bobbin.id}
                    className={`flex flex-wrap items-center justify-between gap-3 p-4 ${card}`}
                  >
                    <div className="min-w-0">
                      <p id={`bobbin-${bobbin.id}`} className="font-medium text-gray-900 dark:text-gray-100">
                        {bobbin.bobbinId}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {bobbin.bobbinType === 'delivery_channel' ? 'Delivery channel' : 'Reader enhancement'}
                        {', installed '}
                        {new Date(bobbin.installedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Switch
                        checked={bobbin.isEnabled}
                        onChange={() => toggleBobbin(bobbin)}
                        labelledBy={`bobbin-${bobbin.id}`}
                      />
                      <button
                        type="button"
                        onClick={() => removeBobbin(bobbin)}
                        aria-label={`Remove ${bobbin.bobbinId}`}
                        className={`${buttonQuiet} text-red-700 dark:text-red-400`}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function DismissButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Dismiss"
      className={`inline-flex h-10 w-10 sm:h-8 sm:w-8 shrink-0 cursor-pointer items-center justify-center rounded-md ${focusRing}`}
    >
      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  )
}
