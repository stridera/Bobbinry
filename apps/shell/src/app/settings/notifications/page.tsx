'use client'

import { useState, useEffect, useCallback, useId } from 'react'
import { useSession } from 'next-auth/react'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { apiFetch } from '@/lib/api'
import { SiteNav } from '@/components/SiteNav'
import { SkeletonPanel } from '@/components/LoadingState'
import { Switch } from '@/components/Switch'
import { BackToSettings } from '@/components/BackToSettings'
import { buttonSecondary, errorBox, field, focusRing, textLink } from '@/lib/ui'

interface NotificationPrefs {
  emailNewChapter: boolean
  emailNewFollower: boolean
  emailNewSubscriber: boolean
  emailNewComment: boolean
  emailBetaReaderJoined: boolean
  emailDigestFrequency: 'instant' | 'daily' | 'weekly' | 'never'
  pushNewChapter: boolean
  pushNewComment: boolean
}

interface FollowedProject {
  projectId: string
  muted: boolean
  createdAt: string
  projectName: string
  projectShortUrl: string | null
  authorUsername: string | null
}

const defaultPrefs: NotificationPrefs = {
  emailNewChapter: true,
  emailNewFollower: true,
  emailNewSubscriber: true,
  emailNewComment: true,
  emailBetaReaderJoined: true,
  emailDigestFrequency: 'daily',
  pushNewChapter: false,
  pushNewComment: false,
}

function Toggle({
  enabled,
  onToggle,
  label,
  description,
}: {
  enabled: boolean
  onToggle: () => void
  label: string
  description: string
}) {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0 flex-1">
        <p id={`${id}-label`} className="text-sm font-medium text-gray-900 dark:text-gray-100">{label}</p>
        <p id={`${id}-description`} className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{description}</p>
      </div>
      <Switch checked={enabled} onChange={onToggle} labelledBy={`${id}-label`} describedBy={`${id}-description`} />
    </div>
  )
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className={`${errorBox} flex flex-wrap items-center justify-between gap-3`}>
      <p>{message}</p>
      <button type="button" onClick={onRetry} className={buttonSecondary}>
        Try again
      </button>
    </div>
  )
}

export default function NotificationsSettingsPage() {
  const { data: session, status } = useSession()
  const apiToken = session?.apiToken
  const sessionUserId = session?.user?.id
  const [prefs, setPrefs] = useState<NotificationPrefs>(defaultPrefs)
  const [follows, setFollows] = useState<FollowedProject[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Until each list has loaded there is nothing true to show: saving defaults
  // would overwrite the real preferences.
  const [prefsFailed, setPrefsFailed] = useState(false)
  const [followsFailed, setFollowsFailed] = useState(false)
  const [togglingMute, setTogglingMute] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    if (!apiToken || !sessionUserId) return
    setLoading(true)
    const get = async (path: string) => {
      const res = await apiFetch(path, apiToken)
      if (!res.ok) throw new Error(`${path} failed (${res.status})`)
      return res.json()
    }
    const [prefsResult, followsResult] = await Promise.allSettled([
      get(`/api/users/${sessionUserId}/notification-preferences`),
      get(`/api/users/${sessionUserId}/follows`),
    ])
    if (prefsResult.status === 'fulfilled') {
      setPrefs({ ...defaultPrefs, ...prefsResult.value.preferences })
    }
    if (followsResult.status === 'fulfilled') {
      setFollows(followsResult.value.follows || [])
    }
    setPrefsFailed(prefsResult.status === 'rejected')
    setFollowsFailed(followsResult.status === 'rejected')
    setLoading(false)
  }, [apiToken, sessionUserId])

  useEffect(() => {
    if (sessionUserId && apiToken) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
      loadData()
    }
  }, [sessionUserId, apiToken, loadData])

  const savePrefs = async (updated: NotificationPrefs) => {
    const previous = prefs
    if (!session?.apiToken || !session?.user?.id) return
    setSaving(true)
    setError(null)
    setSuccess(null)
    try {
      const res = await apiFetch(`/api/users/${session.user.id}/notification-preferences`, session.apiToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      })
      if (res.ok) {
        const data = await res.json()
        setPrefs({ ...defaultPrefs, ...data.preferences })
        setSuccess('Preferences saved')
        setTimeout(() => setSuccess(null), 3000)
      } else {
        const data = await res.json().catch(() => ({}))
        setPrefs(previous)
        setError(data.error || 'Your change was not saved. Try again.')
      }
    } catch {
      setPrefs(previous)
      setError('Your change was not saved. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  const togglePref = (key: keyof NotificationPrefs) => {
    const updated = { ...prefs, [key]: !prefs[key] }
    setPrefs(updated)
    savePrefs(updated)
  }

  const setDigestFrequency = (freq: NotificationPrefs['emailDigestFrequency']) => {
    const updated = { ...prefs, emailDigestFrequency: freq }
    setPrefs(updated)
    savePrefs(updated)
  }

  const toggleMute = async (projectId: string, currentMuted: boolean) => {
    if (!session?.apiToken) return
    setTogglingMute(projectId)
    setError(null)
    const failed = `The project was not ${currentMuted ? 'unmuted' : 'muted'}. Try again.`
    try {
      const res = await apiFetch(`/api/projects/${projectId}/follow`, session.apiToken, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ muted: !currentMuted }),
      })
      if (res.ok) {
        setFollows(prev =>
          prev.map(f => f.projectId === projectId ? { ...f, muted: !currentMuted } : f)
        )
      } else {
        setError(failed)
      }
    } catch (err) {
      console.error('Failed to toggle mute:', err)
      setError(failed)
    } finally {
      setTogglingMute(null)
    }
  }

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <SiteNav />
        <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
            <div className="h-7 bg-gray-100 dark:bg-gray-700 rounded w-48 animate-pulse" />
          </div>
        </header>
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <SkeletonPanel />
          <SkeletonPanel />
        </div>
      </div>
    )
  }

  if (!session?.user) {
    redirect('/login')
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <SiteNav />

      <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <BackToSettings />
          <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-gray-100">Notification settings</h1>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {success && (
          <div role="status" className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4">
            <p className="text-sm text-green-700 dark:text-green-300">{success}</p>
          </div>
        )}
        {error && (
          <div role="alert" className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
            <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
          </div>
        )}

        {/* Global Email Preferences */}
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 sm:p-6">
          <h2 className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100 mb-1">Email notifications</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">Choose which emails you receive from Bobbinry.</p>

          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="h-10 bg-gray-100 dark:bg-gray-700 rounded animate-pulse" />
              ))}
            </div>
          ) : prefsFailed ? (
            <LoadError
              message="Your email preferences didn't load. Nothing was changed."
              onRetry={() => void loadData()}
            />
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-gray-700">
              <Toggle
                enabled={prefs.emailNewChapter}
                onToggle={() => togglePref('emailNewChapter')}
                label="New chapters"
                description="When authors you follow publish new chapters"
              />
              <Toggle
                enabled={prefs.emailNewFollower}
                onToggle={() => togglePref('emailNewFollower')}
                label="New followers"
                description="When someone follows your projects"
              />
              <Toggle
                enabled={prefs.emailNewSubscriber}
                onToggle={() => togglePref('emailNewSubscriber')}
                label="New subscribers"
                description="When someone subscribes to your tiers"
              />
              <Toggle
                enabled={prefs.emailNewComment}
                onToggle={() => togglePref('emailNewComment')}
                label="New comments"
                description="When someone comments on your chapters"
              />
              <Toggle
                enabled={prefs.emailBetaReaderJoined}
                onToggle={() => togglePref('emailBetaReaderJoined')}
                label="New beta readers"
                description="When someone joins through one of your invite links"
              />

              {/* Digest frequency */}
              <div className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Email digest</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">How often to batch notification emails</p>
                  </div>
                  <select
                    aria-label="Email digest"
                    value={prefs.emailDigestFrequency}
                    onChange={e => setDigestFrequency(e.target.value as NotificationPrefs['emailDigestFrequency'])}
                    className={`${field} w-32 cursor-pointer`}
                  >
                    <option value="instant">Instant</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="never">Never</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {saving && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">Saving…</p>
          )}
        </div>

        {/* Followed Projects */}
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 sm:p-6">
          <h2 className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100 mb-1">Followed projects</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">Mute individual projects to stop email notifications without unfollowing.</p>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-12 bg-gray-100 dark:bg-gray-700 rounded animate-pulse" />
              ))}
            </div>
          ) : followsFailed ? (
            <LoadError message="The projects you follow didn't load." onRetry={() => void loadData()} />
          ) : follows.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              You aren&apos;t following any projects yet. Browse the <Link href="/explore" className={textLink}>explore page</Link> to find stories.
            </p>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-gray-700">
              {follows.map(follow => (
                <div key={follow.projectId} className="flex items-center justify-between py-3">
                  <div className="flex-1 min-w-0 pr-4">
                    <Link
                      href={follow.authorUsername && follow.projectShortUrl
                        ? `/read/${follow.authorUsername}/${follow.projectShortUrl}`
                        : `/library`}
                      className={`inline-flex min-h-10 items-center rounded-sm font-story text-base text-gray-900 hover:text-blue-700 dark:text-gray-100 dark:hover:text-blue-300 break-words ${focusRing}`}
                    >
                      {follow.projectName || 'Untitled project'}
                    </Link>
                    {follow.muted && <p className="text-xs text-amber-700 dark:text-amber-400">Muted</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleMute(follow.projectId, follow.muted)}
                    disabled={togglingMute === follow.projectId}
                    aria-label={`${follow.muted ? 'Unmute' : 'Mute'} ${follow.projectName || 'Untitled project'}`}
                    className={buttonSecondary}
                  >
                    {follow.muted ? 'Unmute' : 'Mute'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
