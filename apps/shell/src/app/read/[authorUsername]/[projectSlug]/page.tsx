'use client'

import { useState, useEffect, useRef, useCallback, Suspense } from 'react'
import { useParams, useSearchParams, useRouter, usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { trackEvent } from '@bobbinry/sdk'
import { config } from '@/lib/config'
import { loginHref } from '@/lib/auth-redirect'
import { apiFetch } from '@/lib/api'
import { ReaderNav } from '@/components/ReaderNav'
import { OptimizedImage } from '@/components/OptimizedImage'
import { ThreadCover } from '@/components/ThreadCover'
import { LoadError } from '@/components/LoadError'
import { sendFollow } from '@/lib/follow'
import { buttonPrimary, buttonSecondary, errorBox, field, focusRing, textLink } from '@/lib/ui'
import EntitiesTab from './EntitiesTab'
import ViewAsBar from './ViewAsBar'
import { withViewAs } from './view-as'
import type { EntitiesPayload } from './entities-data'

interface ProjectInfo {
  id: string
  name: string
  description: string | null
  coverImage: string | null
  shortUrl: string | null
  ownerId?: string
  defaultVisibility?: string
}

interface AuthorInfo {
  userId: string
  username: string | null
  displayName: string | null
  avatarUrl: string | null
  userName: string | null
}

interface TocChapter {
  id: string
  slug: string | null
  title: string
  publishedAt?: string
  viewCount?: number
  order: number
  // Unpublished, shared by the author with beta readers; only they receive these rows
  betaOnly?: boolean
  locked?: boolean
  embargoUntil?: string
  lockReason?: string
}

interface SubscriptionTier {
  id: string
  name: string
  description: string | null
  priceMonthly: string | null
  priceYearly: string | null
  benefits: string[] | null
  earlyAccessDays: number
  tierLevel: number
}

interface CollectionInfo {
  id: string
  name: string
  description: string | null
  coverImage: string | null
  colorTheme: string | null
  shortUrl: string | null
  publishedProjectCount: number
}

export default function ProjectReadingPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <div className="max-w-3xl mx-auto px-4 py-8">
          <div className="animate-pulse space-y-6">
            <div className="h-8 bg-gray-200 dark:bg-gray-800 rounded w-64" />
            <div className="h-44 bg-gray-200 dark:bg-gray-800 rounded-lg w-32" />
            <div className="h-64 bg-gray-200 dark:bg-gray-800 rounded-xl" />
          </div>
        </div>
      </div>
    }>
      <ProjectReadingContent />
    </Suspense>
  )
}

function ProjectReadingContent() {
  const params = useParams()
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const authorUsername = params.authorUsername as string
  const projectSlug = params.projectSlug as string
  const { data: session, status: sessionStatus, update: updateSession } = useSession()
  // Owner-only "view as" preview; the API ignores it for non-owners.
  const viewAs = searchParams.get('viewAs') || ''
  const viewAsQuery = viewAs ? `viewAs=${encodeURIComponent(viewAs)}` : ''

  const [project, setProject] = useState<ProjectInfo | null>(null)
  const [author, setAuthor] = useState<AuthorInfo | null>(null)
  const [toc, setToc] = useState<TocChapter[]>([])
  const [totalWords, setTotalWords] = useState(0)
  const [tiers, setTiers] = useState<SubscriptionTier[]>([])
  const [acceptsPayments, setAcceptsPayments] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [subscribing, setSubscribing] = useState<string | null>(null)
  const [subscribeError, setSubscribeError] = useState<string | null>(null)
  const [subscribedTierId, setSubscribedTierId] = useState<string | null>(null)
  const [isFollowingProject, setIsFollowingProject] = useState(false)
  const [followLoading, setFollowLoading] = useState(false)
  const [followerCount, setFollowerCount] = useState(0)
  const [isMuted, setIsMuted] = useState(false)
  const [muteLoading, setMuteLoading] = useState(false)
  const [followError, setFollowError] = useState<string | null>(null)
  const [followStatusFailed, setFollowStatusFailed] = useState(false)
  const [tocFailed, setTocFailed] = useState(false)
  const [entitiesFailed, setEntitiesFailed] = useState(false)
  const [entitiesAttempt, setEntitiesAttempt] = useState(0)
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'yearly'>('monthly')
  const [justSubscribed, setJustSubscribed] = useState(false)
  const [discountCode, setDiscountCode] = useState('')
  const [discountValidation, setDiscountValidation] = useState<{ valid: boolean; discountType?: string; discountValue?: string } | null>(null)
  const [validatingCode, setValidatingCode] = useState(false)
  const [collection, setCollection] = useState<CollectionInfo | null>(null)
  const [entitiesPayload, setEntitiesPayload] = useState<EntitiesPayload | null>(null)
  const supportRef = useRef<HTMLDivElement>(null)

  type TabId = 'chapters' | 'entities' | 'support'
  // Derive from the URL so browser back/forward stays in sync. router.push
  // below creates history entries; hitting back returns to the previous tab.
  const tabParam = searchParams.get('tab')
  const activeTab: TabId =
    tabParam === 'entities' || tabParam === 'support' ? tabParam : 'chapters'

  const goToTab = useCallback((tab: TabId) => {
    const params = new URLSearchParams(searchParams.toString())
    if (tab === 'chapters') params.delete('tab')
    else params.set('tab', tab)
    // Leaving the entities tab also drops the focused-section param.
    if (tab !== 'entities') params.delete('section')
    const qs = params.toString()
    router.push(`/read/${authorUsername}/${projectSlug}${qs ? `?${qs}` : ''}`, { scroll: false })
  }, [authorUsername, projectSlug, router, searchParams])

  /** Navigate to or out of a focused codex section under ?tab=entities. */
  const goToSection = useCallback((typeId: string | null) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', 'entities')
    if (typeId === null) params.delete('section')
    else params.set('section', typeId)
    router.push(`/read/${authorUsername}/${projectSlug}?${params.toString()}`, { scroll: false })
  }, [authorUsername, projectSlug, router, searchParams])

  const focusedSection = activeTab === 'entities' ? searchParams.get('section') : null

  // When we switch from Entities → Support via a tap on a locked card or the
  // nudge banner, the Support tab hasn't mounted yet — so the supportRef is
  // null and the tier-card animation can't run synchronously. We stash the
  // pending tier in state and let a useEffect pick it up on the next render.
  const [pendingHighlight, setPendingHighlight] = useState<
    { kind: 'all' } | { kind: 'tier'; tierLevel: number } | null
  >(null)

  const runSupportHighlight = useCallback(
    (target: { kind: 'all' } | { kind: 'tier'; tierLevel: number }) => {
      const el = supportRef.current
      if (!el) return false

      requestAnimationFrame(() => {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })

      const grid = el.querySelector('.grid')
      if (!grid) return true // scrolled but nothing to animate
      const allCards = Array.from(grid.children) as HTMLElement[]
      if (allCards.length === 0) return true

      const cards =
        target.kind === 'tier'
          ? allCards.filter(c => c.dataset.tierLevel === String(target.tierLevel))
          : allCards
      if (cards.length === 0) return true

      cards.forEach(card => {
        card.classList.remove('tier-glow', 'tier-sparkle')
        card.style.removeProperty('--glow-delay')
      })
      void el.offsetWidth

      const stagger = 180
      const settle = 300

      cards.forEach((card, i) => {
        const isLast = i === cards.length - 1
        card.style.setProperty('--glow-delay', `${settle + i * stagger}ms`)
        card.classList.add(isLast ? 'tier-sparkle' : 'tier-glow')
      })

      setTimeout(() => {
        cards.forEach(card => {
          card.classList.remove('tier-glow', 'tier-sparkle')
          card.style.removeProperty('--glow-delay')
        })
      }, settle + cards.length * stagger + 1800)
      return true
    },
    []
  )

  const scrollToSupport = useCallback(
    (targetTierLevel?: number) => {
      const target =
        targetTierLevel !== undefined
          ? ({ kind: 'tier', tierLevel: targetTierLevel } as const)
          : ({ kind: 'all' } as const)
      if (activeTab !== 'support') {
        // Support tab not mounted yet — defer the animation to the next render.
        setPendingHighlight(target)
        goToTab('support')
      } else {
        runSupportHighlight(target)
      }
    },
    [activeTab, goToTab, runSupportHighlight]
  )

  // Drain a pending tier highlight once the Support tab has actually mounted.
  useEffect(() => {
    if (activeTab !== 'support' || !pendingHighlight) return
    // supportRef is populated during commit; schedule after layout to be safe.
    const id = requestAnimationFrame(() => {
      runSupportHighlight(pendingHighlight)
      setPendingHighlight(null)
    })
    return () => cancelAnimationFrame(id)
  }, [activeTab, pendingHighlight, runSupportHighlight])

  const apiToken = session?.apiToken as string | undefined
  const userId = session?.user?.id
  const authorUserId = author?.userId
  const isOwnProject = !!(userId && authorUserId === userId)

  // Handle ?subscribed=true return from Stripe
  useEffect(() => {
    if (searchParams.get('subscribed') === 'true') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- derived from URL
      setJustSubscribed(true)
      // Clear the query param to prevent re-triggering on re-renders
      router.replace(`/read/${authorUsername}/${projectSlug}`, { scroll: false })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  // Retry loading subscription state after Stripe redirect (webhook may be delayed)
  useEffect(() => {
    if (!justSubscribed || subscribedTierId || !author?.userId || !userId || !apiToken) return
    let attempts = 0
    const maxAttempts = 5
    const interval = setInterval(async () => {
      attempts++
      try {
        const res = await apiFetch(`/api/users/${userId}/subscriptions?status=active`, apiToken)
        if (res.ok) {
          const data = await res.json()
          const match = data.subscriptions?.find(
            (s: any) => s.subscription?.authorId === author.userId
          )
          if (match) {
            setSubscribedTierId(match.subscription.tierId)
            clearInterval(interval)
          }
        }
      } catch {}
      if (attempts >= maxAttempts) clearInterval(interval)
    }, 2000)
    return () => clearInterval(interval)
  }, [justSubscribed, subscribedTierId, author?.userId, userId, apiToken])

  const loadSubscriptionState = useCallback(async () => {
    if (!userId || !apiToken || !authorUserId) return
    try {
      const res = await apiFetch(`/api/users/${userId}/subscriptions?status=active`, apiToken)
      if (res.ok) {
        const data = await res.json()
        const match = data.subscriptions?.find(
          (s: any) => s.subscription?.authorId === authorUserId
        )
        if (match) {
          setSubscribedTierId(match.subscription.tierId)
        }
      }
    } catch {}
  }, [userId, apiToken, authorUserId])

  const loadFollowStatus = useCallback(async (projectId: string) => {
    setFollowStatusFailed(false)
    try {
      const headers: Record<string, string> = {}
      if (apiToken) headers['Authorization'] = `Bearer ${apiToken}`
      const res = await fetch(
        `${config.apiUrl}/api/projects/${projectId}/follow-status`,
        { headers }
      )
      if (res.ok) {
        const data = await res.json()
        setIsFollowingProject(data.isFollowing)
        setFollowerCount(data.followerCount)
        setIsMuted(data.muted ?? false)
      } else {
        setFollowStatusFailed(true)
      }
    } catch {
      setFollowStatusFailed(true)
    }
  }, [apiToken])

  const loadProject = useCallback(async () => {
    // Wait for the session to settle: private projects and beta/subscriber
    // perks need the bearer token on the very first fetch, or an authorized
    // reader would briefly (or permanently) see a 404/locked view.
    if (sessionStatus === 'loading') return
    setLoading(true)
    setError(null)
    try {
      const authHeaders: Record<string, string> = {}
      if (apiToken) authHeaders['Authorization'] = `Bearer ${apiToken}`

      // Resolve by author + slug
      const res = await fetch(
        `${config.apiUrl}/api/public/projects/by-author-and-slug/${encodeURIComponent(authorUsername)}/${encodeURIComponent(projectSlug)}${viewAsQuery ? `?${viewAsQuery}` : ''}`,
        { headers: authHeaders }
      )
      if (!res.ok) {
        setError(res.status === 404 ? 'Project not found' : 'Failed to load project')
        return
      }
      const data = await res.json()
      setProject(data.project)
      setAuthor(data.author)
      setCollection(data.collection || null)

      // Load TOC and tiers in parallel
      const tocUrl = `${config.apiUrl}/api/public/projects/${data.project.id}/toc${viewAsQuery ? `?${viewAsQuery}` : ''}`
      const ownerId = data.project.ownerId || data.author?.userId
      const [tocRes, tiersRes] = await Promise.all([
        fetch(tocUrl, { headers: authHeaders }),
        ownerId
          ? fetch(`${config.apiUrl}/api/users/${ownerId}/subscription-tiers`)
          : Promise.resolve(null)
      ])

      setTocFailed(!tocRes.ok)
      if (tocRes.ok) {
        const tocData = await tocRes.json()
        setToc(tocData.toc || [])
        setTotalWords(typeof tocData.totalWords === 'number' ? tocData.totalWords : 0)
      }

      if (tiersRes?.ok) {
        const tiersData = await tiersRes.json()
        setTiers((tiersData.tiers || []).filter((t: SubscriptionTier) => t.tierLevel > 0))
        setAcceptsPayments(tiersData.acceptsPayments ?? false)
      }
    } catch {
      setError('Failed to load project')
    } finally {
      setLoading(false)
    }
  }, [authorUsername, projectSlug, apiToken, sessionStatus, viewAsQuery])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    loadProject()
  }, [loadProject])

  // Load follow status when project and session are ready
  useEffect(() => {
    if (!project?.id) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    loadFollowStatus(project.id)
  }, [project?.id, loadFollowStatus])

  // Probe whether the entities bobbin is installed + published so we know to
  // render the Entities tab. Done in parallel with the other loaders so the
  // tab strip can render without flicker. Public endpoint; pass bearer only
  // if signed in so the caller's tier gets reflected in the payload.
  useEffect(() => {
    if (!project?.id) return
    let cancelled = false
    const headers: Record<string, string> = {}
    if (apiToken) headers['Authorization'] = `Bearer ${apiToken}`
    fetch(withViewAs(`${config.apiUrl}/api/public/projects/${project.id}/entities`, viewAs), { headers })
      .then(async r => {
        // 404 is "nothing to show", not a failure worth reporting.
        if (!r.ok && r.status !== 404) throw new Error(`Failed to load entities (${r.status})`)
        return r.ok ? (r.json() as Promise<EntitiesPayload>) : null
      })
      .then(data => {
        if (cancelled) return
        setEntitiesPayload(data)
        setEntitiesFailed(false)
      })
      .catch(() => {
        if (cancelled) return
        setEntitiesPayload(null)
        setEntitiesFailed(true)
      })
    return () => { cancelled = true }
  }, [project?.id, apiToken, viewAs, entitiesAttempt])

  // Load subscription state when author and session are ready
  useEffect(() => {
    if (!authorUserId || !userId || !apiToken) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    loadSubscriptionState()
  }, [authorUserId, userId, apiToken, loadSubscriptionState])

  const currentLoginHref = () =>
    loginHref(typeof window !== 'undefined' ? window.location.pathname + window.location.search : null)

  // `tokenOverride` lets the signed-out click path follow with a token it just
  // fetched, before React has re-rendered with the refreshed session.
  const handleFollowProject = async (tokenOverride?: string) => {
    const token = tokenOverride || apiToken
    if (!project?.id || !token) return
    const wasFollowing = isFollowingProject
    const apply = (following: boolean) => {
      setIsFollowingProject(following)
      setFollowerCount(c => Math.max(0, c + (following ? 1 : -1)))
    }
    setFollowLoading(true)
    setFollowError(null)
    apply(!wasFollowing)
    const failure = await sendFollow(
      `/api/projects/${project.id}/follow`,
      token,
      { method: wasFollowing ? 'DELETE' : 'POST' },
      !wasFollowing
    )
    if (failure) {
      apply(wasFollowing)
      setFollowError(failure)
    } else if (!wasFollowing) {
      trackEvent('project_followed', { projectId: project.id })
    }
    setFollowLoading(false)
  }

  // The client session can lag the server cookie (a failed /api/auth/session
  // refetch flips useSession to unauthenticated), so re-check before sending a
  // signed-in user to /login, where middleware would bounce them away.
  const handleSignedOutFollowClick = async () => {
    if (sessionStatus === 'loading') return
    setFollowLoading(true)
    let fresh: Awaited<ReturnType<typeof updateSession>> = null
    try {
      fresh = await updateSession()
    } catch {}
    const freshToken = (fresh as { apiToken?: string } | null | undefined)?.apiToken
    const freshUserId = fresh?.user?.id
    if (freshToken && freshUserId) {
      setFollowLoading(false)
      await handleFollowProject(freshToken)
      return
    }
    setFollowLoading(false)
    router.push(currentLoginHref())
  }

  const handleToggleMute = async () => {
    if (!project?.id || !apiToken || !isFollowingProject) return
    const muted = !isMuted
    setMuteLoading(true)
    setFollowError(null)
    setIsMuted(muted)
    try {
      const res = await apiFetch(`/api/projects/${project.id}/follow`, apiToken, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ muted }),
      })
      if (!res.ok) throw new Error()
    } catch {
      setIsMuted(!muted)
      setFollowError(`Couldn't ${muted ? 'mute' : 'unmute'} notifications. Check your connection and try again.`)
    }
    setMuteLoading(false)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <ReaderNav crumbs={[{ label: authorUsername, href: `/read/${authorUsername}` }]} />
        <div className="flex items-center justify-center py-32">
          <div className="text-gray-500 dark:text-gray-400">Loading...</div>
        </div>
      </div>
    )
  }

  if (error || !project) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <ReaderNav crumbs={[{ label: authorUsername, href: `/read/${authorUsername}` }]} />
        <div className="max-w-md mx-auto px-4 py-24 text-center">
          {error && error !== 'Project not found' ? (
            <LoadError message="Couldn't load this story. Check your connection and try again." onRetry={() => void loadProject()} />
          ) : (
            <>
              <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">
                Project not found
              </h1>
              {viewAs ? (
                <div className="space-y-3">
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    This is what this audience sees. The project isn&rsquo;t visible to them.
                  </p>
                  <Link href={`/read/${authorUsername}/${projectSlug}`} className={buttonSecondary}>
                    Exit preview
                  </Link>
                </div>
              ) : (
                <Link href="/explore" className={buttonSecondary}>
                  Browse stories
                </Link>
              )}
            </>
          )}
        </div>
      </div>
    )
  }

  const validateDiscountCode = async () => {
    if (!discountCode.trim() || !author?.userId || !apiToken) return
    setValidatingCode(true)
    setDiscountValidation(null)
    try {
      const res = await apiFetch('/api/discount-codes/validate', apiToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: discountCode.trim(),
          authorId: author.userId,
          projectId: project?.id
        })
      })
      const data = await res.json()
      if (res.ok && data.valid) {
        setDiscountValidation({
          valid: true,
          discountType: data.discountCode.discountType,
          discountValue: data.discountCode.discountValue
        })
      } else {
        setDiscountValidation({ valid: false })
        setSubscribeError(data.error || 'Invalid discount code')
        setTimeout(() => setSubscribeError(null), 3000)
      }
    } catch {
      setDiscountValidation({ valid: false })
      setSubscribeError("Couldn't check that code. Check your connection and try again.")
    } finally {
      setValidatingCode(false)
    }
  }

  const handleSubscribe = async (tierId: string) => {
    if (!userId || !author?.userId || !apiToken) return
    setSubscribing(tierId)
    setSubscribeError(null)
    try {
      // Use Stripe Checkout for paid tiers
      const tier = tiers.find(t => t.id === tierId)
      const price = parseFloat(tier?.priceMonthly || '0')
      const codeToApply = discountValidation?.valid ? discountCode.trim() : undefined

      if (price > 0) {
        const returnUrl = `${window.location.origin}/read/${authorUsername}/${projectSlug}`
        const res = await apiFetch('/api/subscribe/checkout', apiToken, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subscriberId: userId,
            authorId: author.userId,
            tierId,
            billingPeriod,
            returnUrl,
            ...(codeToApply ? { discountCode: codeToApply, projectId: project?.id } : {})
          })
        })
        if (res.ok) {
          const data = await res.json()
          // 100% discount: subscription created directly (no Stripe checkout)
          if (data.subscribed) {
            setSubscribedTierId(tierId)
            if (!isFollowingProject && project?.id) {
              try {
                const followed = await apiFetch(`/api/projects/${project.id}/follow`, apiToken, { method: 'POST' })
                if (followed.ok) {
                  setIsFollowingProject(true)
                  setFollowerCount(c => c + 1)
                }
              } catch {}
            }
            return
          }
          if (data.checkoutUrl) {
            trackEvent('checkout_started', { kind: 'author_subscription', tierId, billingPeriod })
            // eslint-disable-next-line react-hooks/immutability -- external redirect, not React state
            window.location.href = data.checkoutUrl
            return
          }
        } else {
          const data = await res.json()
          setSubscribeError(data.error || 'Failed to start checkout')
        }
      } else {
        // Free tier - use placeholder endpoint
        const res = await apiFetch(
          `/api/users/${userId}/subscribe`,
          apiToken,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              authorId: author.userId,
              tierId,
              ...(codeToApply ? { discountCode: codeToApply } : {})
            })
          }
        )
        if (res.ok) {
          setSubscribedTierId(tierId)
          // Auto-follow the project on subscribe
          if (!isFollowingProject && project?.id) {
            try {
              const followed = await apiFetch(`/api/projects/${project.id}/follow`, apiToken, { method: 'POST' })
              if (followed.ok) {
                setIsFollowingProject(true)
                setFollowerCount(c => c + 1)
              }
            } catch {}
          }
        } else {
          const data = await res.json()
          setSubscribeError(data.error || 'Failed to subscribe')
        }
      }
    } catch {
      setSubscribeError('Failed to subscribe. Please try again.')
    } finally {
      setSubscribing(null)
    }
  }

  const authorName = author?.displayName || author?.userName || 'Unknown Author'

  const getDisplayPrice = (tier: SubscriptionTier) => {
    if (billingPeriod === 'yearly' && tier.priceYearly) {
      return { price: tier.priceYearly, label: '/yr' }
    }
    return { price: tier.priceMonthly || '0', label: '/mo' }
  }

  // The first chapter this reader can open.
  const firstChapter = toc.find(c => !c.locked)
  const startHref = firstChapter
    ? `/read/${authorUsername}/${projectSlug}/${firstChapter.slug ?? firstChapter.id}${viewAsQuery ? `?${viewAsQuery}` : ''}`
    : null
  const collectionHref = collection
    ? `/read/${authorUsername}/collection/${collection.shortUrl ?? collection.id}`
    : null
  const followClass = startHref ? buttonSecondary : buttonPrimary
  const showEntitiesTab = entitiesPayload?.installed || entitiesFailed

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <ReaderNav crumbs={[
        { label: authorName, href: `/read/${authorUsername}` },
        ...(collection ? [{ label: collection.name, href: `/read/${authorUsername}/collection/${collection.shortUrl ?? collection.id}` }] : []),
        { label: project.name }
      ]} />

      <div className={`mx-auto px-4 sm:px-6 lg:px-8 py-8 transition-[max-width] ${
        activeTab === 'entities' ? 'max-w-7xl' : 'max-w-3xl'
      }`}>

      {/* Owner-only audience preview bar */}
      <ViewAsBar
        projectId={project.id}
        ownerId={project.ownerId}
        userId={userId}
        viewAs={viewAs}
        basePath={`/read/${authorUsername}/${projectSlug}`}
      />

      {/* Success banner */}
      {(justSubscribed || searchParams.get('subscribed') === 'true') && (
        <div role="status" className="mb-6 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4">
          <p className="text-sm text-green-800 dark:text-green-300 font-medium">
            Subscription activated. You now have access to subscriber content.
          </p>
        </div>
      )}

      {/* Project header: cover, title, author, description, then the actions */}
      <div className="grid grid-cols-[6rem_minmax(0,1fr)] sm:grid-cols-[10rem_minmax(0,1fr)] sm:grid-rows-[auto_1fr] content-start gap-x-4 sm:gap-x-6 gap-y-4 mb-8">
        <div className="sm:row-span-2">
          {project.coverImage ? (
            <OptimizedImage
              src={project.coverImage}
              variant="thumb"
              alt={project.name}
              className="w-24 h-33 sm:w-40 sm:h-55 rounded-lg object-cover shadow-md"
            />
          ) : (
            <div className="aspect-[2/3] overflow-hidden rounded-lg shadow-md">
              <ThreadCover title={project.name} decorative />
            </div>
          )}
        </div>
        <div className="min-w-0">
          <h1 className="font-story text-2xl sm:text-4xl font-bold leading-tight text-gray-900 dark:text-gray-100 break-words">
            {project.name}
          </h1>
          {author && (
            author.username ? (
              <Link href={`/read/${author.username}`} className={`${textLink} inline-flex min-h-10 sm:min-h-8 items-center`}>
                by {authorName}
              </Link>
            ) : (
              <p className="text-gray-600 dark:text-gray-300">by {authorName}</p>
            )
          )}
          {collection && collectionHref && (
            <Link
              href={collectionHref}
              className={`flex min-h-10 sm:min-h-6 items-center rounded-sm text-sm text-gray-500 dark:text-gray-400 hover:underline ${focusRing}`}
            >
              Part of {collection.name} ({collection.publishedProjectCount} books)
            </Link>
          )}
          {project.defaultVisibility === 'subscribers_only' && (
            <span className="mt-1 inline-flex items-center rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-medium text-purple-800 dark:bg-purple-900/30 dark:text-purple-300">
              Subscribers only
            </span>
          )}
        </div>

        <div className="col-span-2 sm:col-span-1 sm:col-start-2 min-w-0">
          {project.description && (
            <p className="font-story max-w-prose text-gray-700 dark:text-gray-300 whitespace-pre-line mb-4">
              {project.description}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {startHref && (
              <Link href={startHref} className={`${buttonPrimary} w-full sm:w-auto sm:px-6`}>
                Start reading
              </Link>
            )}
            {subscribedTierId ? (
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300">
                Subscribed
              </span>
            ) : !isOwnProject && (
              <>
                <button
                  type="button"
                  onClick={() => (userId ? handleFollowProject() : handleSignedOutFollowClick())}
                  disabled={followLoading || (!userId && sessionStatus === 'loading')}
                  aria-pressed={isFollowingProject}
                  className={isFollowingProject ? buttonSecondary : followClass}
                >
                  {isFollowingProject ? 'Following' : 'Follow'}
                </button>
                {tiers.length > 0 && (
                  <button type="button" onClick={() => scrollToSupport()} className={buttonSecondary}>
                    Subscribe
                  </button>
                )}
              </>
            )}
            {isFollowingProject && userId && (
              <button
                type="button"
                onClick={handleToggleMute}
                disabled={muteLoading}
                aria-pressed={isMuted}
                aria-label="Mute notifications"
                title={isMuted ? 'Unmute notifications' : 'Mute notifications'}
                className={`inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-md cursor-pointer transition-colors disabled:opacity-50 ${focusRing} ${
                  isMuted
                    ? 'text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-900/30'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
                }`}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  {isMuted ? (
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15zM17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
                  ) : (
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                  )}
                </svg>
              </button>
            )}
          </div>

          {followError && (
            <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{followError}</p>
          )}
          {followStatusFailed && userId && !isOwnProject && (
            <LoadError
              message="Couldn't check whether you follow this story."
              onRetry={() => void loadFollowStatus(project.id)}
              className="mt-3"
            />
          )}

          {(followerCount > 0 || toc.length > 0) && (
            <p
              className="mt-3 text-sm text-gray-500 dark:text-gray-400 tabular-nums"
              title={totalWords > 0 ? `${totalWords.toLocaleString()} words across ${toc.length} published chapter${toc.length === 1 ? '' : 's'}` : undefined}
            >
              {[
                toc.length > 0 && `${toc.length} chapter${toc.length !== 1 ? 's' : ''}`,
                totalWords > 0 && `${totalWords.toLocaleString()} words`,
                followerCount > 0 && `${followerCount} follower${followerCount !== 1 ? 's' : ''}`,
              ].filter(Boolean).join(', ')}
            </p>
          )}
        </div>
      </div>

      {/* Subscriber-only CTA */}
      {project.defaultVisibility === 'subscribers_only' && !subscribedTierId && !isOwnProject && (
        <div className="mb-6 rounded-lg border border-purple-200 bg-purple-50 p-4 dark:border-purple-800 dark:bg-purple-900/20">
          <p className="text-sm text-purple-800 dark:text-purple-300">
            This is a subscriber-only project. Subscribe to access all chapters.
          </p>
          {tiers.length > 0 && (
            <button type="button" onClick={() => scrollToSupport()} className={`${buttonSecondary} mt-2`}>
              View subscription tiers
            </button>
          )}
        </div>
      )}

      {/* Tab strip — Entities tab shows only when the author has the entities
          bobbin installed (payload.installed === true). Support tab shows only
          when tiers exist, mirroring the legacy flat-page behavior. */}
      <div className="mb-4 flex items-center gap-1 overflow-x-auto border-b border-gray-200 dark:border-gray-800">
        <TabButton active={activeTab === 'chapters'} onClick={() => goToTab('chapters')}>
          Chapters
        </TabButton>
        {showEntitiesTab && (
          <TabButton active={activeTab === 'entities'} onClick={() => goToTab('entities')}>
            Entities
            {entitiesPayload && entitiesPayload.types.length > 0 && (
              <span className="ml-1.5 text-xs tabular-nums text-gray-500 dark:text-gray-400">
                {entitiesPayload.types.reduce((n, t) => n + t.entities.length, 0)}
              </span>
            )}
          </TabButton>
        )}
        {tiers.length > 0 && (
          <TabButton active={activeTab === 'support'} onClick={() => goToTab('support')}>
            Support
          </TabButton>
        )}
      </div>

      {activeTab === 'entities' && entitiesFailed && (
        <LoadError message="Couldn't load this story's entities." onRetry={() => setEntitiesAttempt(n => n + 1)} />
      )}

      {/* Entities tab */}
      {activeTab === 'entities' && entitiesPayload?.installed && (
        <EntitiesTab
          projectId={project.id}
          authorUsername={authorUsername}
          projectSlug={projectSlug}
          apiToken={apiToken}
          viewAs={viewAs}
          initialPayload={entitiesPayload}
          focusedSection={focusedSection}
          onGoToSection={goToSection}
          onSubscribeNudge={tierLevel => scrollToSupport(tierLevel)}
        />
      )}

      {/* Table of Contents */}
      {activeTab === 'chapters' && (
      <div className="mb-8">
        <h2 className="sr-only">Chapters</h2>
        {tocFailed ? (
          <LoadError message="Couldn't load the chapter list." onRetry={() => void loadProject()} />
        ) : toc.length === 0 ? (
          <p className="py-3 text-gray-500 dark:text-gray-400">No published chapters yet.</p>
        ) : (
          <ol className="divide-y divide-gray-200 dark:divide-gray-800">
            {toc.map((chapter, index) => {
              const number = (
                <span className="w-8 shrink-0 text-right text-sm tabular-nums text-gray-500 dark:text-gray-400">{index + 1}</span>
              )
              if (chapter.locked) {
                // Find the cheapest tier that could grant access
                const cheapestTier = tiers.length > 0
                  ? tiers.reduce((cheapest, t) => {
                      const price = parseFloat(t.priceMonthly || '0')
                      const cheapestPrice = parseFloat(cheapest.priceMonthly || '0')
                      return price < cheapestPrice ? t : cheapest
                    })
                  : null

                // A chapter outside the reader's grant is not something a tier opens.
                const showSubscribeCta = !subscribedTierId && !isOwnProject && cheapestTier
                  && chapter.lockReason !== 'not_shared'

                return (
                  <li key={chapter.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-3">
                    {number}
                    <svg className="w-3.5 h-3.5 shrink-0 text-gray-500 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-label="Locked" role="img">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                    </svg>
                    <span className="font-story min-w-0 flex-1 text-gray-500 dark:text-gray-400 break-words">{chapter.title || 'Untitled'}</span>
                    {chapter.embargoUntil && (
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {chapter.lockReason === 'subscription_required'
                          ? 'Subscribers only'
                          : new Date(chapter.embargoUntil).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      </span>
                    )}
                    {showSubscribeCta && (
                      <button type="button" onClick={() => scrollToSupport()} className={`${buttonSecondary} ml-11 sm:ml-0`}>
                        {chapter.lockReason === 'subscription_required'
                          ? `Subscribe for $${cheapestTier.priceMonthly}/mo`
                          : `Read now with ${cheapestTier.name}`}
                      </button>
                    )}
                  </li>
                )
              }

              return (
                <li key={chapter.id}>
                  <Link
                    href={`/read/${authorUsername}/${projectSlug}/${chapter.slug ?? chapter.id}${viewAsQuery ? `?${viewAsQuery}` : ''}`}
                    className={`group flex min-h-12 items-center gap-3 px-1 py-3 transition-colors hover:bg-gray-100 dark:hover:bg-gray-900 focus-visible:ring-inset ${focusRing}`}
                  >
                    {number}
                    <span className="font-story min-w-0 flex-1 break-words text-gray-900 dark:text-gray-100 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                      {chapter.title || 'Untitled'}
                    </span>
                    {chapter.betaOnly ? (
                      <span
                        className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-plum-100 text-plum-700 dark:bg-plum-900/30 dark:text-plum-300"
                        title="Not published yet, shared with beta readers"
                      >
                        Beta
                      </span>
                    ) : chapter.publishedAt && (
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {new Date(chapter.publishedAt).toLocaleDateString()}
                      </span>
                    )}
                  </Link>
                </li>
              )
            })}
          </ol>
        )}
      </div>
      )}

      {/* Subscribe / Follow section */}
      {activeTab === 'support' && tiers.length > 0 && (
        <div ref={supportRef} id="support">
          <h2 className="font-display text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">
            Support this author
          </h2>

          {/* Billing period toggle */}
          {tiers.some(t => t.priceYearly) && (
            <div className="flex items-center gap-2 mb-4">
              {(['monthly', 'yearly'] as const).map(period => (
                <button
                  key={period}
                  type="button"
                  onClick={() => setBillingPeriod(period)}
                  aria-pressed={billingPeriod === period}
                  className={billingPeriod === period ? buttonPrimary : buttonSecondary}
                >
                  {period === 'monthly' ? 'Monthly' : 'Yearly'}
                </button>
              ))}
            </div>
          )}

          {/* Discount code input */}
          {!subscribedTierId && userId && (
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <input
                type="text"
                aria-label="Discount code"
                value={discountCode}
                onChange={e => {
                  setDiscountCode(e.target.value.toUpperCase())
                  setDiscountValidation(null)
                }}
                placeholder="Discount code"
                className={`${field} w-44 font-mono`}
              />
              <button
                type="button"
                onClick={validateDiscountCode}
                disabled={validatingCode || !discountCode.trim()}
                className={buttonSecondary}
              >
                {validatingCode ? 'Checking...' : 'Apply'}
              </button>
              {discountValidation?.valid && (
                <span role="status" className="text-sm text-green-700 dark:text-green-400">
                  {discountValidation.discountType === 'percent' ? `${discountValidation.discountValue}% off` :
                   discountValidation.discountType === 'fixed_amount' ? `$${discountValidation.discountValue} off` :
                   `${discountValidation.discountValue} day free trial`}
                </span>
              )}
            </div>
          )}

          {subscribeError && (
            <p role="alert" className={`${errorBox} mb-3`}>{subscribeError}</p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tiers.map(tier => {
              const { price, label } = getDisplayPrice(tier)
              const isPaid = parseFloat(tier.priceMonthly || '0') > 0
              const canSubscribe = !isPaid || acceptsPayments

              return (
                <div
                  key={tier.id}
                  data-tier-level={tier.tierLevel}
                  className={`flex flex-col p-4 rounded-lg border bg-white dark:bg-gray-900 ${
                    subscribedTierId === tier.id
                      ? 'border-green-500 dark:border-green-400'
                      : 'border-gray-200 dark:border-gray-700'
                  }`}
                >
                  <h3 className="font-medium text-gray-900 dark:text-gray-100">{tier.name}</h3>
                  <p className="text-lg font-bold text-gray-900 dark:text-gray-100 mt-1">
                    ${price}<span className="text-sm font-normal text-gray-500 dark:text-gray-400">{label}</span>
                  </p>
                  {tier.description && (
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{tier.description}</p>
                  )}
                  {tier.benefits && (tier.benefits as string[]).length > 0 && (
                    <ul className="space-y-1 mt-2 mb-2">
                      {(tier.benefits as string[]).map((benefit, i) => (
                        <li key={i} className="flex items-start gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                          <svg className="w-3.5 h-3.5 text-green-600 mt-0.5 flex-shrink-0" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                          {benefit}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {tier.earlyAccessDays >= 99999 ? 'Instant access' : tier.earlyAccessDays === 0 ? 'Access on release day' : `${tier.earlyAccessDays}d early access`}
                  </p>
                  <div className="mt-auto pt-3">
                  {subscribedTierId === tier.id ? (
                    <>
                      <p className="mb-2 text-sm font-medium text-green-700 dark:text-green-400">Your tier</p>
                      <Link href="/settings/subscriptions" className={`${buttonSecondary} w-full`}>
                        Manage subscription
                      </Link>
                    </>
                  ) : subscribedTierId ? (
                    <Link href="/settings/subscriptions" className={`${buttonSecondary} w-full`}>
                      Manage subscription
                    </Link>
                  ) : !canSubscribe ? (
                    <p className="text-sm text-center text-gray-600 dark:text-gray-400">
                      Author hasn&apos;t enabled payments yet
                    </p>
                  ) : session?.user ? (
                    <button
                      type="button"
                      onClick={() => handleSubscribe(tier.id)}
                      disabled={subscribing !== null}
                      className={`${buttonPrimary} w-full`}
                    >
                      {subscribing === tier.id ? 'Subscribing...' : 'Subscribe'}
                    </button>
                  ) : (
                    <Link href={loginHref(pathname)} className={`${buttonPrimary} w-full`}>
                      Sign in to subscribe
                    </Link>
                  )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
      </div>
    </div>
  )
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`relative -mb-px min-h-11 shrink-0 cursor-pointer px-4 py-2.5 text-sm font-medium transition-colors focus-visible:ring-inset ${focusRing} ${
        active
          ? 'border-b-2 border-blue-600 text-gray-900 dark:border-blue-400 dark:text-gray-100'
          : 'border-b-2 border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'
      }`}
    >
      {children}
    </button>
  )
}
