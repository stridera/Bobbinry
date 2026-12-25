'use client'

/**
 * Beta reader invite landing page.
 *
 * Authors share /beta-invite/<token> links (created on /settings/beta-readers).
 * Anyone opening the link sees who invited them and to what; signed-out
 * visitors are routed through login/signup with a callbackUrl pointing back
 * here, then accept to enroll as a beta reader.
 */

import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { config } from '@/lib/config'
import { apiFetch } from '@/lib/api'
import { SiteNav } from '@/components/SiteNav'
import { ThreadCover } from '@/components/ThreadCover'
import { LoadError } from '@/components/LoadError'
import { buttonPrimary, buttonSecondary, errorBox } from '@/lib/ui'

interface InvitePreview {
  status: 'valid' | 'revoked' | 'full'
  accessLevel: string
  author: {
    username: string | null
    displayName: string | null
  }
  project: {
    name: string | null
    coverImage: string | null
    shortUrl: string | null
  } | null
}

const ACCESS_LABELS: Record<string, string> = {
  beta: 'Beta reader',
  arc: 'ARC reader',
  early_access: 'Early access'
}

export default function BetaInvitePage() {
  const params = useParams<{ token: string }>()
  const token = params.token
  const { data: session, status: sessionStatus } = useSession()

  const [preview, setPreview] = useState<InvitePreview | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [loading, setLoading] = useState(true)
  const [redeeming, setRedeeming] = useState(false)
  const [redeemed, setRedeemed] = useState(false)
  const [alreadyMember, setAlreadyMember] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Bumped by "Try again".
  const [attempt, setAttempt] = useState(0)

  const apiToken = session?.apiToken as string | undefined

  useEffect(() => {
    if (!token) return
    ;(async () => {
      try {
        const res = await fetch(`${config.apiUrl}/api/public/beta-invites/${encodeURIComponent(token)}`)
        if (res.status === 404) {
          setNotFound(true)
        } else if (res.ok) {
          const data = await res.json()
          setPreview(data)
        } else {
          setError("Couldn't load this invite. Check your connection and try again.")
        }
      } catch {
        setError("Couldn't load this invite. Check your connection and try again.")
      } finally {
        setLoading(false)
      }
    })()
  }, [token, attempt])

  const acceptInvite = useCallback(async () => {
    if (!apiToken) return
    setRedeeming(true)
    setError(null)
    try {
      const res = await apiFetch(`/api/beta-invites/${encodeURIComponent(token)}/redeem`, apiToken, {
        method: 'POST'
      })
      if (res.ok) {
        const data = await res.json()
        setRedeemed(true)
        setAlreadyMember(!!data.alreadyMember)
      } else {
        const data = await res.json().catch(() => ({}))
        setError(data.error || "Couldn't accept the invitation. Try again.")
      }
    } catch {
      setError("Couldn't accept the invitation. Check your connection and try again.")
    } finally {
      setRedeeming(false)
    }
  }, [apiToken, token])

  const invitePath = `/beta-invite/${token}`
  const authorName = preview?.author.displayName
    || (preview?.author.username ? `@${preview.author.username}` : 'An author')
  const scopeText = preview?.project ? preview.project.name : 'all of their projects'
  const readerHref = preview?.project?.shortUrl && preview.author.username
    ? `/read/${preview.author.username}/${preview.project.shortUrl}`
    : null

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <SiteNav />

      <div className="max-w-lg mx-auto px-4 py-10 sm:py-16">
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 sm:p-8 text-center">
          {(loading || sessionStatus === 'loading') && (
            <p className="text-gray-500 dark:text-gray-400">Loading invitation...</p>
          )}

          {!loading && sessionStatus !== 'loading' && notFound && (
            <>
              <h1 className="font-display text-xl font-bold text-gray-900 dark:text-gray-100 mb-2">
                Invite not found
              </h1>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                This invite link doesn&rsquo;t exist. Double-check the URL or ask the author for a new link.
              </p>
            </>
          )}

          {!loading && sessionStatus !== 'loading' && preview && !redeemed && (
            <>
              {preview.project?.coverImage && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={preview.project.coverImage}
                  alt=""
                  className="w-20 h-28 object-cover rounded-lg mx-auto mb-4 shadow"
                />
              )}
              {preview.project && !preview.project.coverImage && (
                <div className="w-20 h-28 mx-auto mb-4 overflow-hidden rounded-lg shadow">
                  <ThreadCover title={preview.project.name ?? 'Untitled'} decorative />
                </div>
              )}
              <h1 className="font-display text-xl font-bold text-gray-900 dark:text-gray-100 mb-2">
                {authorName} invited you to beta read
              </h1>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">
                {preview.project
                  ? <>You&rsquo;re invited to read <strong className="font-story text-gray-700 dark:text-gray-200">{preview.project.name}</strong></>
                  : <>You&rsquo;re invited to read <strong className="text-gray-700 dark:text-gray-200">all of {authorName}&rsquo;s projects</strong></>}
              </p>
              <p className="mb-6">
                <span className="inline-block px-2 py-0.5 bg-plum-100 dark:bg-plum-900/30 text-plum-700 dark:text-plum-300 text-xs rounded">
                  {ACCESS_LABELS[preview.accessLevel] || preview.accessLevel}
                </span>
              </p>

              {preview.status === 'revoked' && (
                <p className="text-sm text-purple-700 dark:text-purple-300">
                  This invite link has been revoked by the author. Ask them for a new one.
                </p>
              )}

              {preview.status === 'full' && (
                <p className="text-sm text-purple-700 dark:text-purple-300">
                  This invite link has reached its maximum number of uses. Ask the author for a new one.
                </p>
              )}

              {preview.status === 'valid' && (
                <>
                  {error && (
                    <p role="alert" className={`${errorBox} mb-4`}>{error}</p>
                  )}

                  {session?.user ? (
                    <button type="button" onClick={acceptInvite} disabled={redeeming} className={buttonPrimary}>
                      {redeeming ? 'Accepting...' : 'Accept invitation'}
                    </button>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        Sign in or create a free account to accept.
                      </p>
                      <div className="flex flex-wrap justify-center gap-3">
                        <Link href={`/login?callbackUrl=${encodeURIComponent(invitePath)}`} className={buttonPrimary}>
                          Sign in
                        </Link>
                        <Link href={`/signup?callbackUrl=${encodeURIComponent(invitePath)}`} className={buttonSecondary}>
                          Create account
                        </Link>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {redeemed && (
            <>
              <h1 className="font-display text-xl font-bold text-gray-900 dark:text-gray-100 mb-2">
                {alreadyMember ? 'You already have access' : 'Welcome aboard'}
              </h1>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                {preview?.project
                  ? <>You&rsquo;re a beta reader for <strong className="font-story text-gray-700 dark:text-gray-200">{scopeText}</strong>.</>
                  : <>You&rsquo;re a beta reader for all of {authorName}&rsquo;s projects.</>}
                {' '}You&rsquo;ll find it under Beta reading in your library.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {readerHref && (
                  <Link href={readerHref} className={buttonPrimary}>
                    Start reading
                  </Link>
                )}
                <Link href="/library" className={readerHref ? buttonSecondary : buttonPrimary}>
                  Go to your library
                </Link>
              </div>
            </>
          )}

          {!loading && sessionStatus !== 'loading' && !preview && !notFound && error && (
            <LoadError message={error} onRetry={() => { setError(null); setLoading(true); setAttempt(n => n + 1) }} />
          )}
        </div>
      </div>
    </div>
  )
}
