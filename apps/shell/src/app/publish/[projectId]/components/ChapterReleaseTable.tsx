'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { NARRATIVE_TYPES, type ContentType } from '@bobbinry/types'
import { apiFetch } from '@/lib/api'
import { buttonPrimary, buttonQuiet, buttonSecondary, field, focusRing, textLink } from '@/lib/ui'

interface ChapterReleaseTableProps {
  projectId: string
  apiToken: string
  readerBaseUrl: string | null
  autoReleaseEnabled: boolean
  // Whether any beta reader or usable invite exists; gates the share action
  hasBetaAudience: boolean
  refreshKey: number
  onRefresh: () => void
}

interface ChapterEntity {
  id: string
  title?: string
  order?: number
  contentType?: ContentType | null
  archivedAt?: string | null
}

interface ChapterPublication {
  chapterId: string
  publishStatus: string
  isPublished?: boolean
  betaShared?: boolean
  publishedAt?: string
  viewCount?: number
  uniqueViewCount?: number
  completionCount?: number
  slug?: string | null
}

interface ChapterRow {
  id: string
  slug: string | null
  title: string
  order: number
  status: string
  // Shared with beta readers while still unpublished
  betaOnly: boolean
  // Covered by "share all": live manuscript content, not an outline/doc or archived
  shareable: boolean
  publishedAt?: string | undefined
  viewCount: number
}

type StatusFilter = 'all' | 'draft' | 'complete' | 'scheduled' | 'published'

const STATUS_COLORS: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
  complete: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  scheduled: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  published: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  archived: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  complete: 'Ready',
  scheduled: 'Scheduled',
  published: 'Published',
  archived: 'Archived',
}

// A table where there's room for one, a stacked list where there isn't.
const CELL = 'block @min-[40rem]:table-cell @min-[40rem]:py-2.5 @min-[40rem]:border-b @min-[40rem]:border-gray-100 dark:@min-[40rem]:border-gray-700/50'
const HEAD = 'py-2 pr-3 font-medium text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700'

const ROW_TINTS: Record<string, string> = {
  complete: 'bg-blue-50/30 dark:bg-blue-950/10',
  scheduled: 'bg-amber-50/30 dark:bg-amber-950/10',
  published: 'bg-green-50/20 dark:bg-green-950/10',
}

const FILTER_TABS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'complete', label: 'Ready' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'published', label: 'Published' },
]

/** Date on one line, time beneath it — keeps the column narrow without wrapping mid-date. */
function formatDate(dateStr: string): React.ReactNode {
  const d = new Date(dateStr)
  return (
    <>
      {d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
      <br />
      <span className="text-gray-500 dark:text-gray-400">
        {d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
      </span>
    </>
  )
}

/* ── Main component ── */
export function ChapterReleaseTable({
  projectId,
  apiToken,
  readerBaseUrl,
  autoReleaseEnabled,
  hasBetaAudience,
  refreshKey,
  onRefresh,
}: ChapterReleaseTableProps) {
  const [chapters, setChapters] = useState<ChapterRow[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [actionInProgress, setActionInProgress] = useState<string | null>(null)
  const [schedulingChapterId, setSchedulingChapterId] = useState<string | null>(null)
  const [scheduledDate, setScheduledDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [betaResult, setBetaResult] = useState<string | null>(null)
  const [betaBulkBusy, setBetaBulkBusy] = useState(false)

  const loadData = useCallback(async () => {
    try {
      setError(null)
      const [chapRes, pubRes] = await Promise.all([
        apiFetch(`/api/collections/content/entities?projectId=${projectId}&limit=500`, apiToken),
        apiFetch(`/api/projects/${projectId}/publications?status=all`, apiToken),
      ])

      let entities: ChapterEntity[] = []
      let publications: ChapterPublication[] = []
      let readerOrder: string[] = []

      // A failed request must not read as "no chapters" or "all drafts".
      if (!chapRes.ok || !pubRes.ok) {
        throw new Error(`Chapters failed (${chapRes.status}, ${pubRes.status})`)
      }
      {
        const data = await chapRes.json()
        entities = data.entities || []
      }
      {
        const data = await pubRes.json()
        publications = data.publications || []
        readerOrder = data.readerOrder || []
      }

      // The order readers see: the manuscript tree, resolved by the server.
      // An entity's raw `order` only ranks it within its folder, so sorting
      // by it here interleaves folders.
      const readerIndex = new Map(readerOrder.map((id, i) => [id, i]))
      const position = (e: ChapterEntity) => readerIndex.get(e.id) ?? Number.MAX_SAFE_INTEGER
      entities.sort((a, b) => position(a) - position(b))

      const pubMap = new Map(publications.map((p) => [p.chapterId, p]))
      const merged: ChapterRow[] = entities.map((e, idx) => {
        const pub = pubMap.get(e.id)
        return {
          id: e.id,
          slug: pub?.slug ?? null,
          title: e.title || `Chapter ${idx + 1}`,
          order: e.order ?? idx,
          status: pub?.publishStatus || 'draft',
          betaOnly: !!pub?.betaShared && !pub.isPublished,
          shareable: !e.archivedAt && NARRATIVE_TYPES.has(e.contentType ?? 'chapter'),
          publishedAt: pub?.publishedAt,
          viewCount: Number(pub?.viewCount || 0),
        }
      })

      setChapters(merged)
    } catch (err) {
      console.error('ChapterReleaseTable: Failed to load data', err)
      setError('Chapters didn’t load. Check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }, [projectId, apiToken])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void loadData()
  }, [loadData, refreshKey])

  /* ── Actions ── */

  const doAction = async (chapterId: string, endpoint: string, body?: object, method: 'POST' | 'PUT' = 'POST') => {
    setActionInProgress(chapterId)
    setError(null)
    try {
      const res = await apiFetch(endpoint, apiToken, {
        method,
        ...(body
          ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
          : {}),
      })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.error || 'That didn’t work. Try again.')
      }
      await loadData()
      onRefresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t work. Try again.')
    } finally {
      setActionInProgress(null)
    }
  }

  // Bulk beta sharing covers every unreleased manuscript chapter; released ones are skipped server-side.
  const shareableUnreleased = chapters.filter(
    (c) => c.shareable && (c.status === 'draft' || c.status === 'complete'),
  )
  const allShared = shareableUnreleased.length > 0 && shareableUnreleased.every((c) => c.betaOnly)

  const shareAllWithBeta = async (shared: boolean) => {
    setBetaBulkBusy(true)
    setError(null)
    setBetaResult(null)
    try {
      const res = await apiFetch(`/api/projects/${projectId}/chapters/beta-share`, apiToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shared }),
      })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.error || 'Beta sharing was not changed. Try again.')
      }
      const { updated, skipped } = (await res.json()) as { updated: number; skipped: number }
      const noun = `${updated} ${updated === 1 ? 'chapter' : 'chapters'}`
      setBetaResult(
        (shared ? `Shared ${noun} with beta readers` : `Stopped sharing ${noun} with beta readers`) +
          (skipped > 0 ? ` (${skipped} already published)` : ''),
      )
      await loadData()
      onRefresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Beta sharing was not changed. Try again.')
    } finally {
      setBetaBulkBusy(false)
    }
  }

  const markReady = (id: string) =>
    doAction(id, `/api/projects/${projectId}/chapters/${id}/complete`)

  const revertToDraft = (id: string) =>
    doAction(id, `/api/projects/${projectId}/chapters/${id}/revert-to-draft`)

  const publishNow = (id: string) =>
    doAction(id, `/api/projects/${projectId}/chapters/${id}/publish`, { publishStatus: 'published' })

  const releaseNow = (id: string) =>
    doAction(id, `/api/projects/${projectId}/chapters/${id}/publish`, {
      publishStatus: 'published',
      publishEarly: true,
    })

  const setBetaShared = (id: string, shared: boolean) =>
    doAction(id, `/api/projects/${projectId}/chapters/${id}/beta-share`, { shared }, 'PUT')

  const unpublish = (id: string) =>
    doAction(id, `/api/projects/${projectId}/chapters/${id}/unpublish`)

  const scheduleChapter = async (id: string) => {
    if (!scheduledDate) return
    setSchedulingChapterId(null)
    setScheduledDate('')
    await doAction(id, `/api/projects/${projectId}/chapters/${id}/publish`, {
      publishStatus: 'scheduled',
      scheduledFor: new Date(scheduledDate).toISOString(),
    })
  }

  const startScheduling = (id: string, existingDate?: string) => {
    setSchedulingChapterId(id)
    if (existingDate) {
      const local = new Date(existingDate)
      const pad = (n: number) => String(n).padStart(2, '0')
      setScheduledDate(
        `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}T${pad(local.getHours())}:${pad(local.getMinutes())}`
      )
    } else {
      setScheduledDate('')
    }
  }

  const cancelScheduling = () => {
    setSchedulingChapterId(null)
    setScheduledDate('')
  }

  /* ── Filtering ── */

  const filteredChapters =
    filter === 'all'
      ? chapters
      : chapters.filter((c) => c.status === filter)

  const statusCounts = chapters.reduce(
    (acc, c) => {
      acc[c.status] = (acc[c.status] || 0) + 1
      return acc
    },
    {} as Record<string, number>
  )

  /* ── Render ── */

  if (loading) {
    return (
      <div className="px-5 py-8">
        <div className="animate-pulse space-y-3">
          <div className="h-4 w-32 rounded bg-gray-100 dark:bg-gray-700" />
          <div className="h-8 w-full rounded bg-gray-100 dark:bg-gray-700" />
          <div className="h-8 w-full rounded bg-gray-100 dark:bg-gray-700" />
          <div className="h-8 w-full rounded bg-gray-100 dark:bg-gray-700" />
        </div>
      </div>
    )
  }

  if (chapters.length === 0 && error) {
    return (
      <div role="alert" className="px-5 py-8 text-center">
        <p className="mb-3 text-sm text-red-700 dark:text-red-400">{error}</p>
        <button type="button" onClick={() => { setLoading(true); void loadData() }} className={buttonSecondary}>
          Try again
        </button>
      </div>
    )
  }

  if (chapters.length === 0) {
    return (
      <div className="px-5 py-8 text-center">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          No chapters yet. Start writing to see them here.
        </p>
      </div>
    )
  }

  return (
    <div className="@container">
      {/* Header with filter tabs */}
      <div className="border-b border-gray-200 px-4 sm:px-5 py-4 dark:border-gray-700">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h3 className="font-display text-base font-semibold text-gray-900 dark:text-gray-100">
            Chapters
          </h3>
          <div className="flex flex-wrap items-center gap-3">
          {hasBetaAudience && shareableUnreleased.length > 0 && (
            <button
              type="button"
              onClick={() => shareAllWithBeta(!allShared)}
              disabled={betaBulkBusy}
              title="Beta readers can read these chapters before they're published. Everyone else can't see them."
              className={`${buttonQuiet} -ml-2.5 !text-plum-600 dark:!text-plum-400`}
            >
              {betaBulkBusy ? 'Updating…' : allShared ? 'Stop sharing all' : 'Share all with beta'}
            </button>
          )}
          <div role="group" aria-label="Filter by status" className="flex flex-wrap items-center gap-1">
            {FILTER_TABS.map((tab) => {
              const count = tab.value === 'all' ? chapters.length : (statusCounts[tab.value] || 0)
              if (tab.value !== 'all' && count === 0) return null
              return (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={filter === tab.value}
                  onClick={() => setFilter(tab.value)}
                  className={`inline-flex min-h-10 sm:min-h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${focusRing} ${
                    filter === tab.value
                      ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900'
                      : 'text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700'
                  }`}
                >
                  {tab.label}
                  <span className="tabular-nums">{count}</span>
                </button>
              )
            })}
          </div>
          </div>
        </div>
        {betaResult && (
          <p role="status" className="mt-2 text-xs text-plum-700 dark:text-plum-300">{betaResult}</p>
        )}
      </div>

      {error && (
        <div role="alert" className="mx-4 sm:mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
          {error}
        </div>
      )}

      {autoReleaseEnabled && (filter === 'all' || filter === 'draft' || filter === 'complete') && (
        <p className="mx-4 sm:mx-5 mt-3 text-xs text-blue-700 dark:text-blue-300">
          Auto-scheduling is active. Chapters are scheduled in manuscript order when marked ready.
        </p>
      )}

      {/* Title is the column that gives way: it truncates, and the actions wrap. */}
      <table className="block w-full text-sm border-separate border-spacing-0 @min-[40rem]:table">
        <thead className="hidden @min-[40rem]:table-header-group">
          <tr>
            <th className={`${HEAD} pl-5 text-left`}>#</th>
            <th className={`${HEAD} w-full text-left`}>Title</th>
            <th className={`${HEAD} text-left`}>Status</th>
            <th className={`${HEAD} text-left`}>Date</th>
            <th className={`${HEAD} text-right`}>Views</th>
            <th className={`${HEAD} !pr-5 text-right`}>Actions</th>
          </tr>
        </thead>
        <tbody className="block @min-[40rem]:table-row-group">
          {filteredChapters.map((chapter, idx) => {
            const isLoading = actionInProgress === chapter.id
            return (
              <React.Fragment key={chapter.id}>
                <tr className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-gray-100 px-4 py-3 last:border-0 dark:border-gray-700/50 @min-[40rem]:table-row @min-[40rem]:p-0 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors ${ROW_TINTS[chapter.status] || ''}`}>
                  <td className={`${CELL} !hidden @min-[40rem]:!table-cell pl-5 pr-3 text-gray-500 dark:text-gray-400 tabular-nums whitespace-nowrap`}>
                    {idx + 1}
                  </td>
                  <td className={`${CELL} basis-full min-w-0 @min-[40rem]:w-full @min-[40rem]:min-w-[140px] @min-[40rem]:max-w-0 @min-[40rem]:pr-3 font-story font-medium`}>
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 break-words @min-[40rem]:truncate text-gray-900 dark:text-gray-100" title={chapter.title}>
                        {chapter.title}
                      </span>
                    </div>
                    {chapter.status === 'published' && readerBaseUrl && (
                      <a
                        href={`${readerBaseUrl}/${chapter.slug ?? chapter.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`View ${chapter.title} in the reader`}
                        className={`inline-flex min-h-10 @min-[40rem]:min-h-0 items-center font-sans text-xs font-normal ${textLink}`}
                      >
                        View in reader
                      </a>
                    )}
                  </td>
                  <td className={`${CELL} @min-[40rem]:pr-3 whitespace-nowrap`}>
                    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[chapter.status] || STATUS_COLORS.draft}`}>
                      {STATUS_LABELS[chapter.status] || chapter.status}
                    </span>
                    {chapter.betaOnly && (
                      <span
                        className="ml-1.5 inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-plum-100 text-plum-700 dark:bg-plum-900/40 dark:text-plum-300"
                        title="Shared with beta readers"
                      >
                        Beta
                      </span>
                    )}
                  </td>
                  <td className={`${CELL} @min-[40rem]:pr-3 text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap leading-snug ${chapter.publishedAt ? '' : '!hidden @min-[40rem]:!table-cell'}`}>
                    {chapter.publishedAt ? formatDate(chapter.publishedAt) : ''}
                  </td>
                  <td className={`${CELL} @min-[40rem]:pr-3 text-right text-gray-600 dark:text-gray-400 tabular-nums text-xs whitespace-nowrap ${chapter.status === 'published' && chapter.viewCount > 0 ? '' : '!hidden @min-[40rem]:!table-cell'}`}>
                    {chapter.status === 'published' && chapter.viewCount > 0 ? (
                      <>
                        {chapter.viewCount.toLocaleString()}
                        <span className="@min-[40rem]:sr-only"> views</span>
                      </>
                    ) : ''}
                  </td>
                  <td className={`${CELL} basis-full @min-[40rem]:min-w-[13rem] @min-[40rem]:pr-3`}>
                    <div className="-ml-2 flex flex-wrap items-center gap-1 @min-[40rem]:ml-0 @min-[40rem]:justify-end">
                      {isLoading ? (
                        <span role="status" className="px-2 text-xs text-gray-500 dark:text-gray-400">Saving…</span>
                      ) : (
                        <ChapterActions
                          chapter={chapter}
                          canShareBeta={hasBetaAudience}
                          onToggleBeta={() => setBetaShared(chapter.id, !chapter.betaOnly)}
                          onMarkReady={() => markReady(chapter.id)}
                          onRevertToDraft={() => revertToDraft(chapter.id)}
                          onPublishNow={() => publishNow(chapter.id)}
                          onReleaseNow={() => releaseNow(chapter.id)}
                          onSchedule={() => startScheduling(chapter.id)}
                          onReschedule={() => startScheduling(chapter.id, chapter.publishedAt)}
                          onUnschedule={() => unpublish(chapter.id)}
                          onUnpublish={() => unpublish(chapter.id)}
                        />
                      )}
                    </div>
                  </td>
                </tr>
                {schedulingChapterId === chapter.id && (
                  <tr className="block bg-gray-50/80 @min-[40rem]:table-row dark:bg-gray-700/30">
                    <td colSpan={6} className="block px-4 py-3 @min-[40rem]:table-cell">
                      <div className="flex flex-wrap items-center gap-2 @min-[40rem]:ml-8">
                        <input
                          type="datetime-local"
                          aria-label={`Publish date and time for ${chapter.title}`}
                          value={scheduledDate}
                          onChange={(e) => setScheduledDate(e.target.value)}
                          className={field}
                        />
                        <button
                          type="button"
                          onClick={() => void scheduleChapter(chapter.id)}
                          disabled={!scheduledDate || actionInProgress === chapter.id}
                          className={buttonPrimary}
                        >
                          Schedule
                        </button>
                        <button type="button" onClick={cancelScheduling} className={buttonQuiet}>
                          Cancel
                        </button>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            )
          })}
        </tbody>
      </table>

      {filteredChapters.length === 0 && (
        <div className="px-5 py-8 text-center">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            No {filter === 'complete' ? 'ready' : filter} chapters.
          </p>
        </div>
      )}
    </div>
  )
}

/* ── Chapter action buttons ── */

function ChapterActions({
  chapter,
  canShareBeta,
  onToggleBeta,
  onMarkReady,
  onRevertToDraft,
  onPublishNow,
  onReleaseNow,
  onSchedule,
  onReschedule,
  onUnschedule,
  onUnpublish,
}: {
  chapter: ChapterRow
  canShareBeta: boolean
  onToggleBeta: () => void
  onMarkReady: () => void
  onRevertToDraft: () => void
  onPublishNow: () => void
  onReleaseNow: () => void
  onSchedule: () => void
  onReschedule: () => void
  onUnschedule: () => void
  onUnpublish: () => void
}) {
  const btnClass = (color: string) =>
    `inline-flex min-h-10 @min-[40rem]:min-h-7 items-center whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors cursor-pointer disabled:cursor-default ${focusRing} ${color}`

  // Draft and Ready chapters can be shared with beta readers ahead of release
  const betaButton = canShareBeta ? (
    <button
      onClick={onToggleBeta}
      title="Beta readers can read this chapter before it's published. Everyone else can't see it."
      className={btnClass('text-plum-600 hover:bg-plum-50 dark:text-plum-400 dark:hover:bg-plum-900/20')}
    >
      {chapter.betaOnly ? 'Stop sharing' : 'Share with beta'}
    </button>
  ) : null

  switch (chapter.status) {
    case 'draft':
      return (
        <>
          {betaButton}
          <button onClick={onMarkReady} className={btnClass('text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-900/20')}>
            Mark ready
          </button>
        </>
      )
    case 'complete':
      return (
        <>
          {betaButton}
          <button onClick={onSchedule} className={btnClass('text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-900/20')}>
            Schedule
          </button>
          <button onClick={onPublishNow} className={btnClass('text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-900/20')}>
            Publish now
          </button>
          <button onClick={onRevertToDraft} className={btnClass('text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800')}>
            Revert to draft
          </button>
        </>
      )
    case 'scheduled':
      return (
        <>
          <button onClick={onReleaseNow} className={btnClass('text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-900/20')}>
            Publish now
          </button>
          <button onClick={onReschedule} className={btnClass('text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-900/20')}>
            Reschedule
          </button>
          <button onClick={onUnschedule} className={btnClass('text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800')}>
            Unschedule
          </button>
        </>
      )
    case 'published':
      return (
        <button onClick={onUnpublish} className={btnClass('text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20')}>
          Unpublish
        </button>
      )
    default:
      return null
  }
}
