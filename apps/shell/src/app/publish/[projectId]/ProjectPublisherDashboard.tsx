'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { SiteNav } from '@/components/SiteNav'
import { UsernameNudge } from '@/components/UsernameNudge'
import { SkeletonList } from '@/components/LoadingState'
import { apiFetch } from '@/lib/api'
import { BobbinrySDK } from '@bobbinry/sdk'
import PublishManagerPanel from '@bobbinry/web-publisher/panels/publish-manager'
import ReleaseConfig from '@bobbinry/web-publisher/views/release-config'
import { ChapterReleaseTable } from './components/ChapterReleaseTable'
import { DisplaySettingsSummary } from './components/DisplaySettingsSummary'
import { publishProject } from '../publishing'
import { buttonPrimary, buttonQuiet, field, focusRing, textLink } from '@/lib/ui'

interface User {
  id: string
  email: string
  name?: string | null
}

interface ProjectInfo {
  id: string
  name: string
  description: string | null
  shortUrl: string | null
  isArchived: boolean
}

type AccessChoice = 'public' | 'subscribers' | 'beta'

interface PublishConfig {
  publishingMode?: string
  autoReleaseEnabled: boolean
  releaseFrequency: string
  defaultVisibility: string
  projectVisibility?: string
  enableComments: boolean
  enableReactions: boolean
  enableAnnotations: boolean
  annotationAccess: string
}

export function ProjectPublisherDashboard({
  user,
  apiToken,
  projectId,
}: {
  user: User
  apiToken: string
  projectId: string
}) {
  const [project, setProject] = useState<ProjectInfo | null>(null)
  const [username, setUsername] = useState('')
  const [profileLoaded, setProfileLoaded] = useState(false)
  const [publishConfig, setPublishConfig] = useState<PublishConfig | null>(null)
  const [hasBetaAudience, setHasBetaAudience] = useState(false)
  const [acceptsSubscriptions, setAcceptsSubscriptions] = useState(false)
  // Active beta readers this project would admit: its own plus author-wide ones.
  const [betaReaderCount, setBetaReaderCount] = useState(0)
  // We moved this project to beta-only because subscriptions stopped being possible.
  const [autoDowngraded, setAutoDowngraded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const [sdk] = useState(() => {
    const instance = new BobbinrySDK('web-publisher')
    instance.setProject(projectId)
    instance.api.setAuthToken(apiToken)
    return instance
  })

  const authorId = username || user.id
  const readerBaseUrl = project?.shortUrl ? `/read/${authorId}/${project.shortUrl}` : null
  const isLive = !!project?.shortUrl

  const loadData = useCallback(async () => {
    try {
      setError(null)
      const [projectRes, profileRes, configRes] = await Promise.all([
        apiFetch(`/api/projects/${projectId}`, apiToken),
        apiFetch(`/api/users/${user.id}/profile`, apiToken),
        apiFetch(`/api/projects/${projectId}/publish-config`, apiToken),
      ])

      if (!projectRes.ok) {
        setError('Project not found or you do not have access.')
        setLoading(false)
        return
      }

      const projectData = await projectRes.json()
      setProject(projectData.project)

      if (profileRes.ok) {
        const profileData = await profileRes.json()
        setUsername(profileData.profile?.username || '')
        setProfileLoaded(true)
      }

      // Without the saved settings the switches below would show defaults.
      if (!configRes.ok) throw new Error(`Publish settings failed (${configRes.status})`)
      {
        const configData = await configRes.json()
        setPublishConfig(configData.config || null)
        setHasBetaAudience(!!configData.hasBetaAudience)
        setAcceptsSubscriptions(!!configData.acceptsSubscriptions)
        setBetaReaderCount(Number(configData.betaReaderCount) || 0)
        setAutoDowngraded(!!configData.autoDowngraded)
      }
    } catch (err) {
      console.error('Failed to load publisher data:', err)
      setError('The publisher didn’t load. Check your connection and reload the page.')
    } finally {
      setLoading(false)
    }
  }, [projectId, apiToken, user.id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void loadData()
  }, [loadData])

  const triggerRefresh = () => {
    setRefreshKey((k) => k + 1)
    void loadData()
  }

  // One "Access" choice maps onto the two stored columns:
  //   public      -> defaultVisibility public,           projectVisibility public|unlisted
  //   subscribers -> defaultVisibility subscribers_only, projectVisibility public|unlisted
  //   beta        -> defaultVisibility public,           projectVisibility private
  const currentAccess: AccessChoice =
    publishConfig?.projectVisibility === 'private'
      ? 'beta'
      : publishConfig?.defaultVisibility === 'subscribers_only'
        ? 'subscribers'
        : 'public'

  const saveAccess = async (access: AccessChoice, listing: 'public' | 'unlisted') => {
    const body = access === 'beta'
      ? { projectVisibility: 'private', defaultVisibility: 'public' }
      : { projectVisibility: listing, defaultVisibility: access === 'subscribers' ? 'subscribers_only' : 'public' }
    try {
      const res = await apiFetch(`/api/projects/${projectId}/publish-config`, apiToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setMessage({ type: 'error', text: data.error || 'Access was not changed. Try again.' })
        return
      }
      setMessage(null)
      setPublishConfig((c) => c ? { ...c, ...body } : c)
    } catch {
      setMessage({ type: 'error', text: 'Access was not changed. Try again.' })
    }
  }

  const listing: 'public' | 'unlisted' = publishConfig?.projectVisibility === 'unlisted' ? 'unlisted' : 'public'
  const betaReaderLabel = `${betaReaderCount} beta reader${betaReaderCount === 1 ? '' : 's'}`

  const updateReaderExperience = async (key: string, value: boolean | string) => {
    try {
      const res = await apiFetch(`/api/projects/${projectId}/publish-config`, apiToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      })
      if (!res.ok) throw new Error(`Save failed (${res.status})`)
      setMessage(null)
      setPublishConfig((c) => c ? { ...c, [key]: value } as PublishConfig : c)
    } catch {
      setMessage({ type: 'error', text: 'That setting was not saved. Try again.' })
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <SiteNav />
        <header className="border-b border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
          <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 animate-pulse">
            <div className="mb-2 h-4 w-32 rounded bg-gray-100 dark:bg-gray-700" />
            <div className="h-7 w-48 rounded bg-gray-100 dark:bg-gray-700" />
          </div>
        </header>
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <SkeletonList count={3} />
        </div>
      </div>
    )
  }

  if (error || !project) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <SiteNav />
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 text-center">
          <p className="text-gray-600 dark:text-gray-400 mb-4">{error || 'Project not found.'}</p>
          <Link href="/publish" className={textLink}>
            Back to Publisher
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <SiteNav />

      {/* Header */}
      <header className="border-b border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm text-gray-500 dark:text-gray-400 sm:mb-2">
            <Link href="/publish" className={`inline-flex min-h-10 sm:min-h-0 items-center rounded-sm hover:text-gray-900 dark:hover:text-gray-100 ${focusRing}`}>
              Publisher
            </Link>
            <span aria-hidden="true">/</span>
            <span className="truncate font-story text-gray-900 dark:text-gray-100">{project.name}</span>
          </nav>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="font-story text-2xl font-semibold leading-tight text-gray-900 dark:text-gray-100 break-words">
                {project.name}
              </h1>
              {isLive ? (
                <span className="inline-flex items-center rounded-full bg-green-100 px-2.5 py-1 text-xs font-medium text-green-700 dark:bg-green-900/30 dark:text-green-400">
                  Live
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                  Not live
                </span>
              )}
            </div>
            <div className="-ml-2.5 flex flex-wrap items-center sm:ml-0">
              {readerBaseUrl && (
                <Link href={readerBaseUrl} target="_blank" className={buttonQuiet}>
                  View reader
                </Link>
              )}
              <Link href={`/projects/${projectId}`} className={buttonQuiet}>
                Project dashboard
              </Link>
              <Link href="/settings/monetization" className={buttonQuiet}>
                Monetization
              </Link>
            </div>
          </div>
          {readerBaseUrl && (
            <p className="mt-1 break-all font-mono text-xs text-gray-500 dark:text-gray-400">
              {readerBaseUrl}
            </p>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {profileLoaded && !username && <UsernameNudge className="mb-6" />}
        {message && (
          <div role={message.type === 'error' ? 'alert' : 'status'} className={`mb-6 rounded-lg border p-3 text-sm ${
            message.type === 'success'
              ? 'border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300'
          }`}>
            {message.text}
          </div>
        )}

        {!isLive ? (
          <SetupPublishing
            projectId={projectId}
            projectName={project.name}
            apiToken={apiToken}
            authorId={authorId}
            onEnabled={() => {
              void loadData()
            }}
          />
        ) : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.4fr)_360px]">
            {/* Left column: stats + chapters */}
            <div className="min-w-0 space-y-6">
              {/* The panel has its own heading and stat cards, so no card around it. */}
              <section aria-label="Publishing overview" className="[&>div]:!px-0 [&>div]:!py-0">
                <PublishManagerPanel
                  projectId={projectId}
                  apiToken={apiToken}
                  refreshKey={refreshKey}
                  mode="overview"
                />
              </section>

              <section className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                <ChapterReleaseTable
                  projectId={projectId}
                  apiToken={apiToken}
                  readerBaseUrl={readerBaseUrl}
                  autoReleaseEnabled={publishConfig?.autoReleaseEnabled ?? false}
                  hasBetaAudience={hasBetaAudience}
                  refreshKey={refreshKey}
                  onRefresh={triggerRefresh}
                />
              </section>
            </div>

            {/* Right column: settings */}
            <div className="min-w-0 space-y-6">
              <section className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                <ReleaseConfig sdk={sdk} projectId={projectId} />
              </section>

              <section className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800 p-5">
                <h3 className="font-display text-sm font-semibold text-gray-900 dark:text-gray-100 mb-4">
                  Reader experience
                </h3>
                <div className="space-y-3">
                  <fieldset>
                    <legend className="text-sm text-gray-700 dark:text-gray-300 mb-2">Access</legend>
                    {currentAccess === 'beta' && !acceptsSubscriptions && autoDowngraded && (
                      <div role="status" className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
                        This project was moved to Beta readers only because you no longer have Stripe connected with an active subscription tier. Existing beta readers kept their access.{' '}
                        <Link href="/settings/monetization" className="font-medium underline">Fix monetization</Link>
                        {' '}to switch it back to Subscribers.
                      </div>
                    )}
                    {publishConfig?.publishingMode === 'draft' && (
                      <p className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
                        This project is still a draft, so only you can see it, whatever the access setting below.
                      </p>
                    )}
                    <div className="space-y-2.5">
                      <label className="flex min-h-10 items-start gap-2.5 cursor-pointer">
                        <input
                          type="radio"
                          name="project-access"
                          checked={currentAccess === 'public'}
                          onChange={() => void saveAccess('public', listing)}
                          className={`mt-0.5 h-4 w-4 shrink-0 accent-blue-600 ${focusRing}`}
                        />
                        <span>
                          <span className="block text-sm text-gray-900 dark:text-gray-100">Public</span>
                          <span className="block text-xs text-gray-500 dark:text-gray-400">Anyone can read.</span>
                        </span>
                      </label>

                      <label className={`flex items-start gap-2.5 ${acceptsSubscriptions || currentAccess === 'subscribers' ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'}`}>
                        <input
                          type="radio"
                          name="project-access"
                          checked={currentAccess === 'subscribers'}
                          disabled={!acceptsSubscriptions && currentAccess !== 'subscribers'}
                          onChange={() => void saveAccess('subscribers', listing)}
                          className={`mt-0.5 h-4 w-4 shrink-0 accent-blue-600 ${focusRing}`}
                        />
                        <span>
                          <span className="block text-sm text-gray-900 dark:text-gray-100">Subscribers</span>
                          <span className="block text-xs text-gray-500 dark:text-gray-400">
                            Chapters need an active subscription; non-subscribers see a locked teaser.
                          </span>
                        </span>
                      </label>
                      {!acceptsSubscriptions && (
                        <p className="pl-6 text-xs text-gray-500 dark:text-gray-400">
                          Subscribers needs Stripe connected and at least one active tier.{' '}
                          <Link href="/settings/monetization" className={textLink}>
                            Set up monetization
                          </Link>
                        </p>
                      )}

                      <label className="flex min-h-10 items-start gap-2.5 cursor-pointer">
                        <input
                          type="radio"
                          name="project-access"
                          checked={currentAccess === 'beta'}
                          onChange={() => void saveAccess('beta', listing)}
                          className={`mt-0.5 h-4 w-4 shrink-0 accent-blue-600 ${focusRing}`}
                        />
                        <span>
                          <span className="block text-sm text-gray-900 dark:text-gray-100">Beta readers only</span>
                          <span className="block text-xs text-gray-500 dark:text-gray-400">
                            Only you, your beta readers, and people you grant access can open it. Never listed on Explore.
                          </span>
                        </span>
                      </label>
                      <p className="pl-6 text-xs text-gray-600 dark:text-gray-400" data-testid="beta-access-note">
                        {betaReaderCount > 0 ? (
                          <>
                            {currentAccess === 'beta'
                              ? `${betaReaderLabel} can access this project`
                              : `Making this beta readers only will grant access to ${betaReaderLabel}`}
                            {' '}(including your author-wide beta readers).{' '}
                          </>
                        ) : (
                          <>Only you will have access (no beta readers yet). Author-wide beta readers are included once you add them.{' '}</>
                        )}
                        <Link href="/settings/beta-readers" className={textLink}>
                          Manage beta readers
                        </Link>
                      </p>
                    </div>

                    {currentAccess !== 'beta' && (
                      <div className="mt-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm text-gray-700 dark:text-gray-300">Discovery</span>
                          <select
                            aria-label="Discovery"
                            value={listing}
                            onChange={(e) => void saveAccess(currentAccess, e.target.value as 'public' | 'unlisted')}
                            className={`${field} cursor-pointer`}
                          >
                            <option value="public">Listed</option>
                            <option value="unlisted">Unlisted</option>
                          </select>
                        </div>
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          {listing === 'unlisted'
                            ? 'Anyone with the link can open it, but it is never listed on Explore.'
                            : 'Listed on Explore and your author page once the first chapter is published.'}
                        </p>
                      </div>
                    )}
                  </fieldset>
                  <label className="flex min-h-10 sm:min-h-8 items-center justify-between cursor-pointer">
                    <span className="text-sm text-gray-700 dark:text-gray-300">Comments</span>
                    <input
                      type="checkbox"
                      checked={publishConfig?.enableComments ?? true}
                      onChange={(e) => void updateReaderExperience('enableComments', e.target.checked)}
                      className={`h-4 w-4 rounded accent-blue-600 ${focusRing}`}
                    />
                  </label>
                  <label className="flex min-h-10 sm:min-h-8 items-center justify-between cursor-pointer">
                    <span className="text-sm text-gray-700 dark:text-gray-300">Reactions</span>
                    <input
                      type="checkbox"
                      checked={publishConfig?.enableReactions ?? true}
                      onChange={(e) => void updateReaderExperience('enableReactions', e.target.checked)}
                      className={`h-4 w-4 rounded accent-blue-600 ${focusRing}`}
                    />
                  </label>
                  <label className="flex min-h-10 sm:min-h-8 items-center justify-between cursor-pointer">
                    <span className="text-sm text-gray-700 dark:text-gray-300">Feedback</span>
                    <input
                      type="checkbox"
                      checked={publishConfig?.enableAnnotations ?? false}
                      onChange={(e) => void updateReaderExperience('enableAnnotations', e.target.checked)}
                      className={`h-4 w-4 rounded accent-blue-600 ${focusRing}`}
                    />
                  </label>
                  {publishConfig?.enableAnnotations && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pl-4">
                      <span className="text-xs text-gray-500 dark:text-gray-400">Who can give feedback</span>
                      <select
                        aria-label="Who can give feedback"
                        value={publishConfig?.annotationAccess || 'beta_only'}
                        onChange={(e) => void updateReaderExperience('annotationAccess', e.target.value)}
                        className={`${field} cursor-pointer`}
                      >
                        <option value="beta_only">Beta readers only</option>
                        <option value="subscribers">Subscribers</option>
                        <option value="all_authenticated">All signed-in readers</option>
                      </select>
                    </div>
                  )}
                </div>
              </section>

              <DisplaySettingsSummary projectId={projectId} apiToken={apiToken} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ── Setup Publishing (for projects not yet live) ── */

function SetupPublishing({
  projectId,
  projectName,
  apiToken,
  authorId,
  onEnabled,
}: {
  projectId: string
  projectName: string
  apiToken: string
  authorId: string
  onEnabled: () => void
}) {
  const [slug, setSlug] = useState(() =>
    projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  )
  const [availability, setAvailability] = useState<boolean | null>(null)
  const [checking, setChecking] = useState(false)
  const [enabling, setEnabling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Default private so authors can set up and verify before anyone else sees it
  const [visibility, setVisibility] = useState('private')

  const slugify = (text: string) =>
    text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

  const checkAvailability = async (s: string) => {
    if (!s || s.length < 2) {
      setAvailability(null)
      return
    }
    setChecking(true)
    try {
      const res = await apiFetch('/api/short-urls/check', '', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shortUrl: s, type: 'project' }),
      })
      if (res.ok) {
        const data = await res.json()
        setAvailability(data.available)
      }
    } catch {
      // ignore
    } finally {
      setChecking(false)
    }
  }

  const enable = async () => {
    setEnabling(true)
    setError(null)
    try {
      await publishProject(projectId, apiToken, slug, visibility)
      onEnabled()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The project was not published. Try again.')
    } finally {
      setEnabling(false)
    }
  }

  return (
    <div className="mx-auto max-w-lg">
      <div className="rounded-lg border border-gray-200 bg-white p-4 sm:p-8 dark:border-gray-700 dark:bg-gray-800">
        <h2 className="font-display text-xl font-semibold text-gray-900 dark:text-gray-100 mb-2">
          Set up publishing
        </h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
          Claim a reader address to start publishing chapters from this project.
        </p>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="mb-6">
          <label htmlFor="reader-slug" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Reader address
          </label>
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="break-all font-mono text-xs text-gray-500 dark:text-gray-400">
              /read/{authorId}/
            </span>
            <input
              id="reader-slug"
              type="text"
              value={slug}
              onChange={(e) => {
                const next = slugify(e.target.value)
                setSlug(next)
              }}
              onBlur={() => void checkAvailability(slug)}
              className={`${field} min-w-[12rem] flex-1 font-mono`}
            />
          </div>
          <p role="status" className={`text-xs ${availability === false ? 'text-red-700 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
            {checking ? 'Checking…' : availability === true ? 'Available' : availability === false ? 'Taken. Choose another address.' : ''}
          </p>
        </div>

        <fieldset className="mb-6">
          <legend className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Visibility
          </legend>
          <div className="space-y-2">
            {[
              { value: 'private', label: 'Beta readers only', hint: 'Only you, beta readers, and people you grant access can open the reader page.' },
              { value: 'unlisted', label: 'Unlisted', hint: 'Anyone with the link can read; never listed on Explore.' },
              { value: 'public', label: 'Public', hint: 'Listed on Explore once the first chapter is published.' },
            ].map((option) => (
              <label key={option.value} className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="radio"
                  name="project-visibility"
                  value={option.value}
                  checked={visibility === option.value}
                  onChange={() => setVisibility(option.value)}
                  className={`mt-0.5 h-4 w-4 shrink-0 accent-blue-600 ${focusRing}`}
                />
                <span>
                  <span className="block text-sm text-gray-900 dark:text-gray-100">{option.label}</span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400">{option.hint}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
            You can change this any time from the publisher dashboard.
          </p>
        </fieldset>

        <button
          type="button"
          onClick={() => void enable()}
          disabled={enabling || availability === false}
          className={buttonPrimary}
        >
          {enabling ? 'Publishing…' : 'Publish project'}
        </button>
      </div>
    </div>
  )
}
