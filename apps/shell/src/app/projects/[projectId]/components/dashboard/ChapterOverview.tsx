'use client'

import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { useSession } from 'next-auth/react'
import { apiFetch } from '@/lib/api'
import {
  CONTENT_TYPES,
  CONTENT_TYPE_GROUPS,
  CONTENT_TYPE_LABELS,
  NARRATIVE_TYPES,
  countsTowardWordCount,
  type ContentType,
} from '@bobbinry/types'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { OverflowMenu, menuItemClass } from '@/components/OverflowMenu'
import { field, focusRing, textLink } from '@/lib/ui'

interface Chapter {
  id: string
  slug?: string | null
  title: string
  /** Place in the writing tab's tree across the whole project. */
  manuscriptPosition: number
  /** Enclosing folder titles, e.g. "Part 2"; null at the manuscript root. */
  folderPath: string | null
  collectionName: string
  contentType: ContentType
  archivedAt: string | null
  wordCount: number
  commentCount: number
  reactionCount: number
  annotationCount: number
  publication: {
    publishStatus: string
    publishedAt: string | null
    /** Unpublished chapter shared with beta readers. */
    betaShared?: boolean
    viewCount: number
    uniqueViewCount: number
    completionCount: number
    avgReadTimeSeconds: number | null
  } | null
}

interface ChapterOverviewProps {
  chapters: Chapter[]
  /** From the dashboard analytics — trashed rows are not in `chapters`. */
  trashedCount: number
  projectId: string
  readerBaseUrl: string | null
  /**
   * Show the Published / Reactions / Comments / Feedback columns. Off for
   * projects that aren't live, where every cell would be a placeholder dot.
   */
  showEngagement: boolean
  /** The project has a beta reader or usable invite, so sharing a chapter reaches someone. */
  hasBetaAudience: boolean
  onStatusChange?: () => void
}

/**
 * A row in the trash. Deliberately not a `Chapter`: the trash endpoint returns
 * metadata only, because trashed rows carry full chapter bodies and there is no
 * reason to ship those to the browser just to list them.
 */
interface TrashedItem {
  id: string
  collection: string
  contentType: string | null
  title: string
  wordCount: number
  deletedAt: string | null
  batchId: string | null
  autoDeleteAt: string | null
}

type FilterKey = 'all' | 'manuscript' | 'outlines' | 'reference' | 'archived' | 'trash'

type SortKey = 'position' | 'title' | 'type' | 'words' | 'status' | 'published' | 'reactions' | 'comments' | 'feedback'
type SortDir = 'asc' | 'desc'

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

const ROW_TINTS: Record<string, string> = {
  complete: 'bg-blue-50/40 dark:bg-blue-950/10',
  published: 'bg-green-50/30 dark:bg-green-950/10',
}

// Author-facing copy for header hints. Centralised so the inline legend and
// per-column tooltips stay in sync.
const TYPE_HINT =
  'Manuscript is chapters, scenes, prologues, epilogues and interludes. ' +
  'Outline collects planning notes; Supporting Doc holds reference material. ' +
  'Choose a row’s type to change it.'

const WORDS_HINT =
  'Project word total counts narrative types only — Chapter, Scene, Prologue, ' +
  'Epilogue, Interlude. Outline and Supporting Doc are tracked but excluded.'

// The table turns into a stacked list when its card is narrower than its
// columns (phones, and narrow desktops beside the rail). Same rows either way,
// so selection and drag-reorder work in both.
const WIDE = {
  table: 'block @min-[46rem]:table',
  body: 'block @min-[46rem]:table-row-group',
  row: 'relative flex flex-wrap items-center gap-x-3 py-2 px-10 @min-[46rem]:table-row @min-[46rem]:p-0',
  check: 'absolute left-0 top-2 w-10 @min-[46rem]:static @min-[46rem]:w-px',
  cell: 'block @min-[46rem]:table-cell @min-[46rem]:py-2.5 @min-[46rem]:border-b @min-[46rem]:border-gray-100 dark:@min-[46rem]:border-gray-700/50',
}

// Header cell: vertical rhythm and the rule under the head. Horizontal padding
// is set per column.
const TH = 'py-2.5 align-middle border-b border-gray-200 dark:border-gray-700 font-medium'

// Row actions read as text until hovered, so a long list stays calm.
const ROW_BUTTON_BASE =
  `inline-flex min-h-10 @min-[46rem]:min-h-6 items-center whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors cursor-pointer disabled:cursor-default disabled:opacity-50 ${focusRing}`

const ROW_BUTTON_VIOLET = 'text-plum-600 dark:text-plum-400 hover:bg-plum-100 dark:hover:bg-plum-900/40'
const ROW_BUTTON_BLUE = 'text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40'
const ROW_BUTTON_GRAY = 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'

const BULK_BUTTON =
  `inline-flex min-h-10 sm:min-h-8 items-center rounded-md px-3 text-xs font-medium cursor-pointer disabled:cursor-default disabled:opacity-50 ${focusRing}`

const ICON_PROPS = {
  className: 'w-3.5 h-3.5',
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const

const REACTIONS_ICON = (
  <svg {...ICON_PROPS}>
    <path d="M8 13.5S2 10 2 6a3 3 0 015.2-2 .1.1 0 00.6 0A3 3 0 0114 6c0 4-6 7.5-6 7.5z" />
  </svg>
)

const COMMENTS_ICON = (
  <svg {...ICON_PROPS}>
    <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" />
  </svg>
)

const FEEDBACK_ICON = (
  <svg {...ICON_PROPS}>
    <path d="M3 13l.7-3L11 2.7a1.4 1.4 0 012 2L5.7 12.3z" />
    <path d="M9.8 3.9l2.3 2.3" />
  </svg>
)

/** Direction a column sorts in on first click: text and book order A→Z,
 * counts and dates biggest/newest first. */
const DEFAULT_SORT_DIR: Record<SortKey, SortDir> = {
  position: 'asc',
  title: 'asc',
  type: 'asc',
  status: 'asc',
  words: 'desc',
  published: 'desc',
  reactions: 'desc',
  comments: 'desc',
  feedback: 'desc',
}

/** Columns the Archived view hides; sorting on one falls back to book order there. */
const ENGAGEMENT_SORTS = new Set<SortKey>(['published', 'reactions', 'comments', 'feedback'])

const STATUS_RANK: Record<string, number> = { draft: 0, complete: 1, scheduled: 2, published: 3, archived: 4 }

// Natural order, so "Chapter 2" sorts before "Chapter 10".
const titleCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function statusOf(c: Chapter): string {
  return c.publication?.publishStatus || 'draft'
}

/** Draft and Ready are the only states a row can be toggled or beta-shared from. */
function isToggleable(c: Chapter): boolean {
  const status = statusOf(c)
  return status === 'draft' || status === 'complete'
}

/**
 * Whether a row has anything for the engagement columns to show. Released
 * chapters do; so does an unpublished one that still carries a publish date or
 * counts (a reverted chapter, or a beta-shared one with reader feedback).
 */
function hasEngagement(c: Chapter): boolean {
  const status = statusOf(c)
  return status === 'published' || status === 'scheduled' || !!c.publication?.publishedAt ||
    c.reactionCount > 0 || c.commentCount > 0 || c.annotationCount > 0
}

function publishedTime(c: Chapter): number | null {
  const at = c.publication?.publishedAt
  return at ? Date.parse(at) : null
}

const COMPARATORS: Record<Exclude<SortKey, 'published'>, (a: Chapter, b: Chapter) => number> = {
  position: (a, b) => a.manuscriptPosition - b.manuscriptPosition,
  title: (a, b) => titleCollator.compare(a.title, b.title),
  type: (a, b) => CONTENT_TYPES.indexOf(a.contentType) - CONTENT_TYPES.indexOf(b.contentType),
  words: (a, b) => a.wordCount - b.wordCount,
  status: (a, b) => (STATUS_RANK[statusOf(a)] ?? 0) - (STATUS_RANK[statusOf(b)] ?? 0),
  reactions: (a, b) => a.reactionCount - b.reactionCount,
  comments: (a, b) => a.commentCount - b.commentCount,
  feedback: (a, b) => a.annotationCount - b.annotationCount,
}

/** Display-only sort — the stored order is never touched. Ties keep book order. */
function sortChapters(rows: Chapter[], key: SortKey, dir: SortDir): Chapter[] {
  const sign = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    if (key === 'published') {
      const at = publishedTime(a)
      const bt = publishedTime(b)
      // Never-published rows stay at the bottom whichever way the column sorts.
      if (at === null || bt === null) {
        if (at !== bt) return at === null ? 1 : -1
      } else if (at !== bt) {
        return sign * (at - bt)
      }
    } else {
      const diff = COMPARATORS[key](a, b)
      if (diff !== 0) return sign * diff
    }
    return a.manuscriptPosition - b.manuscriptPosition
  })
}

function matchesFilter(c: Chapter, filter: FilterKey): boolean {
  // Trash is fetched separately and never appears in `chapters`.
  if (filter === 'trash') return false
  if (filter === 'archived') return c.archivedAt !== null
  if (c.archivedAt !== null) return false
  if (filter === 'all') return true
  return CONTENT_TYPE_GROUPS[c.contentType] === filter
}

/** Whole days until `iso`, floored at 0. */
function daysUntil(iso: string | null): number {
  if (!iso) return 0
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000))
}

export function ChapterOverview({ chapters, trashedCount, projectId, readerBaseUrl, showEngagement, hasBetaAudience, onStatusChange }: ChapterOverviewProps) {
  const { data: session } = useSession()
  const token = session?.apiToken

  const [filter, setFilter] = useState<FilterKey>('all')
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'position', dir: 'asc' })
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [actionInProgress, setActionInProgress] = useState<string | null>(null)
  const [bulkAction, setBulkAction] = useState<'archive' | 'restore' | 'delete' | 'untrash' | 'purge' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmPurge, setConfirmPurge] = useState(false)
  const [trashItems, setTrashItems] = useState<TrashedItem[] | null>(null)
  const [trashLoading, setTrashLoading] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [betaResult, setBetaResult] = useState<string | null>(null)
  const [bulkBeta, setBulkBeta] = useState<'share' | 'unshare' | null>(null)

  // Local copy so DnD reorder is optimistic — parent re-fetches asynchronously
  // via onStatusChange after each operation.
  const [localChapters, setLocalChapters] = useState<Chapter[]>(chapters)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync local copy with parent prop
    setLocalChapters(chapters)
    setSelectedIds(new Set())
    setConfirmDelete(false)
    setConfirmPurge(false)
  }, [chapters])

  // Fetched only when the Trash view is opened — the default dashboard load
  // must not pay for rows the author has already thrown away.
  const loadTrash = useCallback(async () => {
    if (!token) return
    setTrashLoading(true)
    try {
      const res = await apiFetch(`/api/projects/${projectId}/trash`, token)
      if (res.ok) setTrashItems((await res.json()).items ?? [])
      else console.error('Failed to load trash', await res.text())
    } catch (err) {
      console.error('Failed to load trash', err)
    } finally {
      setTrashLoading(false)
    }
  }, [token, projectId])

  const counts = useMemo(() => {
    let manuscript = 0, outlines = 0, reference = 0, archived = 0, all = 0
    for (const c of localChapters) {
      if (c.archivedAt) { archived++; continue }
      all++
      const group = CONTENT_TYPE_GROUPS[c.contentType]
      if (group === 'manuscript') manuscript++
      else if (group === 'outlines') outlines++
      else if (group === 'reference') reference++
    }
    return { all, manuscript, outlines, reference, archived }
  }, [localChapters])

  const inBookOrder = useMemo(
    () => localChapters
      .filter(c => matchesFilter(c, filter))
      .sort((a, b) => a.manuscriptPosition - b.manuscriptPosition),
    [localChapters, filter],
  )

  // The Archived view, draft projects and views with nothing released hide the
  // engagement columns, so a sort on one of them falls back to book order there.
  const engagementVisible = showEngagement && filter !== 'archived' && inBookOrder.some(hasEngagement)
  const activeSort: { key: SortKey; dir: SortDir } =
    !engagementVisible && ENGAGEMENT_SORTS.has(sort.key) ? { key: 'position', dir: 'asc' } : sort

  // Row actions only exist for unpublished rows outside the Archived view; with
  // none in view the trailing column would be an empty strip.
  const showActions = filter !== 'archived' && inBookOrder.some(isToggleable)

  // `#` is a row's place in book order within the current filter, whatever the
  // table is sorted by — under Manuscript that is its chapter number.
  const bookNumbers = useMemo(() => new Map(inBookOrder.map((c, i) => [c.id, i + 1])), [inBookOrder])

  const filtered = useMemo(
    () => sortChapters(inBookOrder, activeSort.key, activeSort.dir),
    [inBookOrder, activeSort.key, activeSort.dir],
  )

  // DnD is enabled only in book order — dragging a words-sorted list would
  // silently rewrite the stored order — and when the visible set is
  // type-homogeneous (Outlines and Reference qualify naturally; Manuscript /
  // All / Archived rarely will).
  const inBookSort = activeSort.key === 'position' && activeSort.dir === 'asc'
  const visibleTypes = useMemo(() => new Set(filtered.map(c => c.contentType)), [filtered])
  const dndEnabled = inBookSort && filtered.length > 1 && visibleTypes.size === 1
  const homogeneousType: ContentType | null = dndEnabled ? filtered[0]!.contentType : null

  const toggleSort = (key: SortKey) => setSort(prev =>
    prev.key === key
      ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: DEFAULT_SORT_DIR[key] })

  const sortProps = (key: SortKey) => ({
    active: activeSort.key === key,
    dir: activeSort.dir,
    onSort: () => toggleSort(key),
  })

  const ariaSort = (key: SortKey): 'ascending' | 'descending' | 'none' =>
    activeSort.key !== key ? 'none' : activeSort.dir === 'asc' ? 'ascending' : 'descending'

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const showingArchived = filter === 'archived'
  const showingTrash = filter === 'trash'
  const trashRows = trashItems ?? []
  // The trash view selects over its own rows, which are not in `filtered`.
  const selectable: Array<{ id: string }> = showingTrash ? trashRows : filtered

  const allFilteredSelected = selectable.length > 0 && selectable.every(c => selectedIds.has(c.id))
  const someFilteredSelected = selectable.some(c => selectedIds.has(c.id))

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(prev => {
        const next = new Set(prev)
        for (const c of selectable) next.delete(c.id)
        return next
      })
    } else {
      setSelectedIds(prev => {
        const next = new Set(prev)
        for (const c of selectable) next.add(c.id)
        return next
      })
    }
  }

  const toggleOne = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleStatus = async (chapterId: string, currentStatus: string) => {
    if (!token) return
    const endpoint = currentStatus === 'draft'
      ? `/api/projects/${projectId}/chapters/${chapterId}/complete`
      : `/api/projects/${projectId}/chapters/${chapterId}/revert-to-draft`
    setActionInProgress(chapterId)
    setActionError(null)
    try {
      const res = await apiFetch(endpoint, token, { method: 'POST' })
      if (!res.ok) throw new Error(`Status change failed (${res.status})`)
      onStatusChange?.()
    } catch (err) {
      console.error('Failed to update chapter status:', err)
      setActionError('The status was not changed. Try again.')
    } finally {
      setActionInProgress(null)
    }
  }

  const toggleBetaShare = async (chapterId: string, shared: boolean) => {
    if (!token) return
    setActionInProgress(chapterId)
    setActionError(null)
    setBetaResult(null)
    try {
      const res = await apiFetch(`/api/projects/${projectId}/chapters/${chapterId}/beta-share`, token, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shared }),
      })
      if (!res.ok) throw new Error('Failed to update beta sharing')
      onStatusChange?.()
    } catch (err) {
      console.error('Failed to update beta sharing:', err)
      setActionError('Beta sharing was not changed. Try again.')
    } finally {
      setActionInProgress(null)
    }
  }

  // "Share all" covers every unreleased manuscript chapter, matching what the
  // API sweeps when no ids are sent.
  const shareableUnreleased = localChapters.filter(c => {
    const status = statusOf(c)
    return !c.archivedAt && NARRATIVE_TYPES.has(c.contentType) && (status === 'draft' || status === 'complete')
  })
  const allShared = shareableUnreleased.length > 0 && shareableUnreleased.every(c => c.publication?.betaShared)

  // Published or scheduled chapters are skipped server-side. `all` ignores the
  // selection and lets the API pick every unreleased manuscript chapter.
  const runBulkBeta = async (shared: boolean, all = false) => {
    if (!token || (!all && selectedIds.size === 0)) return
    setBulkBeta(shared ? 'share' : 'unshare')
    setActionError(null)
    setBetaResult(null)
    try {
      const res = await apiFetch(`/api/projects/${projectId}/chapters/beta-share`, token, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(all ? { shared } : { shared, chapterIds: Array.from(selectedIds) }),
      })
      if (!res.ok) throw new Error('Failed to update beta sharing')
      const { updated, skipped } = await res.json() as { updated: number; skipped: number }
      const noun = `${updated} ${updated === 1 ? 'chapter' : 'chapters'}`
      setBetaResult(
        `${shared ? `Shared ${noun} with beta readers` : `Stopped sharing ${noun} with beta readers`}` +
        (skipped > 0 ? ` (${skipped} already published)` : ''),
      )
      onStatusChange?.()
    } catch (err) {
      console.error('Failed to update beta sharing:', err)
      setActionError('Beta sharing was not changed. Try again.')
    } finally {
      setBulkBeta(null)
    }
  }

  const BULK_PATHS: Record<NonNullable<typeof bulkAction>, string> = {
    archive: '/api/entities/bulk-archive',
    restore: '/api/entities/bulk-restore',
    // "Delete" moves to the trash; only `purge` actually destroys anything.
    delete: '/api/entities/bulk-delete',
    untrash: '/api/entities/bulk-untrash',
    purge: '/api/entities/bulk-delete-permanent',
  }

  const runBulk = async (action: NonNullable<typeof bulkAction>) => {
    if (!token || selectedIds.size === 0) return
    setBulkAction(action)
    setActionError(null)
    try {
      const res = await apiFetch(BULK_PATHS[action], token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, ids: Array.from(selectedIds) }),
      })
      if (!res.ok) throw new Error(await res.text())
      {
        setSelectedIds(new Set())
        setConfirmDelete(false)
        setConfirmPurge(false)
        // Restoring a container brings its chapters back too, so the trash
        // list has to be re-read rather than patched locally.
        if (action === 'untrash' || action === 'purge') await loadTrash()
        onStatusChange?.()
      }
    } catch (err) {
      console.error('Bulk action error', action, err)
      setActionError('That didn’t work, and nothing was changed. Try again.')
    } finally {
      setBulkAction(null)
    }
  }

  const changeContentType = async (chapterId: string, contentType: ContentType) => {
    if (!token) return
    setActionInProgress(chapterId)
    try {
      const res = await apiFetch(
        `/api/entities/${chapterId}/content-type?projectId=${projectId}`,
        token,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contentType }),
        },
      )
      if (!res.ok) throw new Error(`Type change failed (${res.status})`)
      setLocalChapters(prev => prev.map(c => c.id === chapterId ? { ...c, contentType } : c))
      onStatusChange?.()
    } catch (err) {
      console.error('Failed to change content type', err)
      setActionError('The type was not changed. Try again.')
    } finally {
      setActionInProgress(null)
    }
  }

  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id || !dndEnabled || !homogeneousType || !token) return

    const oldIndex = filtered.findIndex(c => c.id === active.id)
    const newIndex = filtered.findIndex(c => c.id === over.id)
    if (oldIndex < 0 || newIndex < 0) return

    const newOrder = arrayMove(filtered, oldIndex, newIndex)
    const orderedIds = newOrder.map(c => c.id)

    // Optimistic: hand the visible rows' book positions out in the dropped
    // order so the row stays where it landed while the server call is in
    // flight. `filtered` is in book order here, so its positions ascend.
    const positions = filtered.map(c => c.manuscriptPosition)
    const positionById = new Map(orderedIds.map((id, idx) => [id, positions[idx]!]))
    setLocalChapters(prev => prev.map(c => {
      const position = positionById.get(c.id)
      return position === undefined ? c : { ...c, manuscriptPosition: position }
    }))

    try {
      const res = await apiFetch('/api/entities/reorder', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          collection: 'content',
          contentType: homogeneousType,
          orderedIds,
        }),
      })
      if (!res.ok) throw new Error(await res.text())
      onStatusChange?.()
    } catch (err) {
      console.error('Reorder error', err)
      setLocalChapters(chapters)
      setActionError('The new order was not saved. Try again.')
    }
  }, [filtered, dndEnabled, homogeneousType, token, projectId, chapters, onStatusChange])

  // Only bail out when there is genuinely nothing to show. Deleting your last
  // chapter must not take the Trash view down with it — that is exactly the
  // moment you need it.
  if (chapters.length === 0 && trashedCount === 0) {
    return (
      <div className="@container bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 sm:p-5">
        <h2 className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">Content</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">Nothing here yet. Start writing to see chapters, outlines, and supporting docs.</p>
      </div>
    )
  }

  const chip = (key: FilterKey, label: string, count: number) => (
    <button
      key={key}
      onClick={() => {
      setFilter(key)
      setSelectedIds(new Set())
      setConfirmDelete(false)
      setConfirmPurge(false)
      // Trashed rows aren't in `chapters` — opening the view is what fetches
      // them, so the default dashboard load never pays for them.
      if (key === 'trash') void loadTrash()
    }}
      aria-pressed={filter === key}
      className={`inline-flex min-h-10 sm:min-h-8 items-center gap-1.5 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${focusRing} ${
        filter === key
          ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900'
          : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'
      }`}
    >
      <span>{label}</span>
      <span className="tabular-nums">{count}</span>
    </button>
  )

  return (
    <div className="@container bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 sm:p-5">
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <h2 className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100">Content</h2>
        <div className="flex items-center gap-2 flex-wrap">
          {chip('all', 'All', counts.all)}
          {chip('manuscript', 'Manuscript', counts.manuscript)}
          {chip('outlines', 'Outlines', counts.outlines)}
          {chip('reference', 'Reference', counts.reference)}
          {chip('archived', 'Archived', counts.archived)}
          {trashedCount > 0 && chip('trash', 'Trash', trashedCount)}
        </div>
      </div>

      {/* Always-visible legend, so the column hints aren't the only explanation. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-3">
      <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
        Manuscript counts toward the word total; outlines and reference don’t.
      </p>
      {hasBetaAudience && !showingArchived && shareableUnreleased.length > 0 && (
        <button
          onClick={() => runBulkBeta(!allShared, true)}
          disabled={bulkAction !== null || bulkBeta !== null}
          title={allShared
            ? 'Stop sharing unpublished chapters with beta readers.'
            : "Share every unpublished chapter with your beta readers. Everyone else still can't see them."}
          className={`${ROW_BUTTON_BASE} ${ROW_BUTTON_VIOLET} !min-h-10 sm:!min-h-8 -mr-2`}
        >
          {bulkBeta !== null
            ? (bulkBeta === 'share' ? 'Sharing…' : 'Stopping…')
            : allShared ? 'Stop sharing all' : 'Share all with beta'}
        </button>
      )}
      </div>

      {!dndEnabled && filtered.length > 1 && !showingArchived && !showingTrash && (
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
          {inBookSort
            ? 'Filter to a single content type to drag-reorder.'
            : 'Sorting only changes this view. Sort by # to drag-reorder.'}
        </p>
      )}

      {actionError && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400 mb-2">{actionError}</p>
      )}
      {betaResult && (
        <p className="text-xs text-plum-700 dark:text-plum-300 mb-2">{betaResult}</p>
      )}

      {!showingTrash && filtered.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 py-4">
          {trashedCount > 0
            ? 'Nothing here. Open Trash to restore deleted content.'
            : 'Nothing matches this filter.'}
        </p>
      ) : showingTrash ? (
        <div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
            Deleted content is kept for 30 days, then removed permanently. Restoring
            an act or folder also restores everything that was inside it.
          </p>
          {trashLoading && trashRows.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 py-4">Loading trash…</p>
          ) : trashRows.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 py-4">Trash is empty.</p>
          ) : (
            <table className={`w-full text-sm border-separate border-spacing-0 ${WIDE.table}`}>
              <thead className="block @min-[46rem]:table-header-group">
                <tr className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 @min-[46rem]:table-row">
                  <th className="block @min-[46rem]:table-cell py-2.5 pr-1 w-10 align-middle @min-[46rem]:border-b border-gray-200 dark:border-gray-700">
                    <span className="flex items-center justify-center">
                      <Checkbox
                        checked={allFilteredSelected}
                        indeterminate={!allFilteredSelected && someFilteredSelected}
                        onChange={toggleSelectAll}
                        ariaLabel="Select all trashed"
                      />
                    </span>
                  </th>
                  <th className={`${TH} hidden @min-[46rem]:table-cell pr-4 text-left`}>Title</th>
                  <th className={`${TH} hidden @min-[46rem]:table-cell pr-4 text-left`}>Type</th>
                  <th className={`${TH} hidden @min-[46rem]:table-cell pr-4 text-right`}>Words</th>
                  <th className={`${TH} hidden @min-[46rem]:table-cell pr-4 text-left`}>Deleted</th>
                  <th className={`${TH} hidden @min-[46rem]:table-cell text-right`}>Purges in</th>
                  <th aria-hidden="true" className="block @min-[46rem]:hidden font-medium">Select all</th>
                </tr>
              </thead>
              <tbody className={WIDE.body}>
                {trashRows.map(item => {
                  const days = daysUntil(item.autoDeleteAt)
                  const type = item.collection === 'containers'
                    ? 'Folder'
                    : CONTENT_TYPE_LABELS[item.contentType as ContentType] ?? item.collection
                  return (
                    <tr key={item.id} className={`${WIDE.row} border-b border-gray-100 dark:border-gray-700/50`}>
                      <td className={`${WIDE.cell} ${WIDE.check} @min-[46rem]:pr-1 align-middle`}>
                        <span className="flex items-center justify-center">
                          <Checkbox
                            checked={selectedIds.has(item.id)}
                            onChange={() => toggleOne(item.id)}
                            ariaLabel={`Select ${item.title}`}
                          />
                        </span>
                      </td>
                      <td className={`${WIDE.cell} basis-full @min-[46rem]:pr-4 align-middle font-story text-gray-800 dark:text-gray-200 break-words`}>{item.title}</td>
                      <td className={`${WIDE.cell} @min-[46rem]:pr-4 align-middle text-gray-500 dark:text-gray-400 text-xs`}>{type}</td>
                      <td className={`${WIDE.cell} @min-[46rem]:pr-4 align-middle text-right text-xs @min-[46rem]:text-sm tabular-nums text-gray-500 dark:text-gray-400`}>
                        {item.wordCount.toLocaleString()}
                        <span className="@min-[46rem]:hidden"> words</span>
                      </td>
                      <td className={`${WIDE.cell} @min-[46rem]:pr-4 align-middle text-gray-500 dark:text-gray-400 text-xs`}>
                        <span className="@min-[46rem]:hidden">Deleted </span>
                        {item.deletedAt ? new Date(item.deletedAt).toLocaleDateString() : ''}
                      </td>
                      <td className={`${WIDE.cell} align-middle text-right tabular-nums text-xs ${
                        days <= 3 ? 'text-red-600 dark:text-red-400 font-medium' : 'text-gray-500 dark:text-gray-400'
                      }`}>
                        <span className="@min-[46rem]:hidden">Purges in </span>
                        {days === 0 ? 'today' : `${days}d`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : (
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        {/* The list view has no column heads, so select all and sorting get a row of their own. */}
        <div className="flex items-center justify-between gap-3 border-b border-gray-200 dark:border-gray-700 pb-2 @min-[46rem]:hidden">
          <span className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <span className="flex w-10 justify-center">
              <Checkbox
                checked={allFilteredSelected}
                indeterminate={!allFilteredSelected && someFilteredSelected}
                onChange={toggleSelectAll}
                ariaLabel="Select all visible"
              />
            </span>
            <span aria-hidden="true">Select all</span>
          </span>
          <select
            value={activeSort.key}
            onChange={(e) => {
              const key = e.target.value as SortKey
              setSort({ key, dir: DEFAULT_SORT_DIR[key] })
            }}
            aria-label="Sort content"
            className={`${field} cursor-pointer`}
          >
            <option value="position">Book order</option>
            <option value="title">Title</option>
            <option value="type">Type</option>
            <option value="words">Most words</option>
            <option value="status">Status</option>
            {engagementVisible && <option value="published">Recently published</option>}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className={`w-full text-sm border-separate border-spacing-0 ${WIDE.table}`}>
            <thead className="hidden @min-[46rem]:table-header-group">
              <tr className="text-xs text-gray-500 dark:text-gray-400">
                <th className={`${TH} w-px pr-0.5`}>
                  <span className="flex items-center justify-center">
                    <Checkbox
                      checked={allFilteredSelected}
                      indeterminate={!allFilteredSelected && someFilteredSelected}
                      onChange={toggleSelectAll}
                      ariaLabel="Select all visible"
                    />
                  </span>
                </th>
                <th className={`${TH} w-px px-0.5`}>
                  <span className="sr-only">Reorder</span>
                </th>
                <th className={`${TH} w-px px-1.5 text-right`} aria-sort={ariaSort('position')}>
                  <SortHeader label="#" title="Sort by writing-tab order" alignRight {...sortProps('position')} />
                </th>
                <th className={`${TH} w-full min-w-[150px] max-w-0 px-1.5 text-left`} aria-sort={ariaSort('title')}>
                  <SortHeader label="Title" {...sortProps('title')} />
                </th>
                <th className={`${TH} w-px whitespace-nowrap px-1.5 text-left`} aria-sort={ariaSort('type')}>
                  <SortHeader label="Type" hint={TYPE_HINT} {...sortProps('type')} />
                </th>
                <th className={`${TH} w-px whitespace-nowrap px-1.5 text-right`} aria-sort={ariaSort('words')}>
                  <SortHeader label="Words" hint={WORDS_HINT} alignRight {...sortProps('words')} />
                </th>
                <th className={`${TH} w-px whitespace-nowrap pl-4 pr-1 text-left`} aria-sort={ariaSort('status')}>
                  <SortHeader label="Status" {...sortProps('status')} />
                </th>
                {engagementVisible && (
                  <>
                    <th className={`${TH} w-px whitespace-nowrap px-1.5 text-left`} aria-sort={ariaSort('published')}>
                      <SortHeader label="Published" {...sortProps('published')} />
                    </th>
                    <th className={`${TH} w-px whitespace-nowrap px-1.5 text-right`} aria-sort={ariaSort('reactions')}>
                      <SortHeader label="Reactions" icon={REACTIONS_ICON} alignRight {...sortProps('reactions')} />
                    </th>
                    <th className={`${TH} w-px whitespace-nowrap px-1.5 text-right`} aria-sort={ariaSort('comments')}>
                      <SortHeader label="Comments" icon={COMMENTS_ICON} alignRight {...sortProps('comments')} />
                    </th>
                    <th className={`${TH} w-px whitespace-nowrap px-1.5 text-right`} aria-sort={ariaSort('feedback')}>
                      <SortHeader label="Feedback" icon={FEEDBACK_ICON} alignRight {...sortProps('feedback')} />
                    </th>
                  </>
                )}
                {showActions && (
                  <th className={`${TH} w-px pl-1`}>
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className={WIDE.body}>
              <SortableContext items={filtered.map(c => c.id)} strategy={verticalListSortingStrategy}>
                {filtered.map(chapter => (
                  <ChapterRow
                    key={chapter.id}
                    chapter={chapter}
                    bookNumber={bookNumbers.get(chapter.id) ?? 0}
                    projectId={projectId}
                    readerBaseUrl={readerBaseUrl}
                    selected={selectedIds.has(chapter.id)}
                    onToggleSelect={() => toggleOne(chapter.id)}
                    showingArchived={showingArchived}
                    showEngagement={engagementVisible}
                    showActions={showActions}
                    actionLoading={actionInProgress === chapter.id}
                    onToggleStatus={toggleStatus}
                    canShareBeta={hasBetaAudience}
                    onToggleBeta={toggleBetaShare}
                    dndEnabled={dndEnabled}
                    onChangeContentType={(t) => changeContentType(chapter.id, t)}
                  />
                ))}
              </SortableContext>
            </tbody>
          </table>
        </div>
      </DndContext>
      )}

      {selectedIds.size > 0 && (
        <div className="sticky bottom-4 mt-4 mx-auto max-w-2xl bg-gray-900 dark:bg-gray-700 text-white rounded-lg shadow-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-medium tabular-nums">{selectedIds.size} selected</span>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              onClick={() => { setSelectedIds(new Set()); setConfirmDelete(false); setConfirmPurge(false) }}
              className={`${BULK_BUTTON} text-gray-300 hover:text-white`}
            >
              Clear
            </button>
            {showingTrash ? (
              <>
                <button
                  onClick={() => runBulk('untrash')}
                  disabled={bulkAction !== null}
                  className={`${BULK_BUTTON} bg-blue-600 hover:bg-blue-500`}
                >
                  {bulkAction === 'untrash' ? 'Restoring…' : `Restore (${selectedIds.size})`}
                </button>
                {/* The only button in this component that destroys anything,
                    so it is the only one behind a confirm step here. */}
                {confirmPurge ? (
                  <button
                    onClick={() => runBulk('purge')}
                    disabled={bulkAction !== null}
                    className={`${BULK_BUTTON} bg-red-600 hover:bg-red-500 ring-2 ring-red-300`}
                  >
                    {bulkAction === 'purge' ? 'Deleting…' : `Permanently delete ${selectedIds.size}? This cannot be undone`}
                  </button>
                ) : (
                  <button
                    onClick={() => setConfirmPurge(true)}
                    disabled={bulkAction !== null}
                    className={`${BULK_BUTTON} bg-red-700/80 hover:bg-red-600`}
                  >
                    Delete forever
                  </button>
                )}
              </>
            ) : (
              <>
                {hasBetaAudience && !showingArchived && (
                  <>
                    <button
                      onClick={() => runBulkBeta(true)}
                      disabled={bulkAction !== null || bulkBeta !== null}
                      title="Beta readers can read these chapters before they're published. Everyone else can't see them."
                      className={`${BULK_BUTTON} bg-plum-600 hover:bg-plum-500`}
                    >
                      {bulkBeta === 'share' ? 'Sharing…' : 'Share with beta'}
                    </button>
                    <button
                      onClick={() => runBulkBeta(false)}
                      disabled={bulkAction !== null || bulkBeta !== null}
                      className={`${BULK_BUTTON} bg-plum-700/70 hover:bg-plum-600`}
                    >
                      {bulkBeta === 'unshare' ? 'Stopping…' : 'Stop beta sharing'}
                    </button>
                  </>
                )}
                {showingArchived ? (
                  <button
                    onClick={() => runBulk('restore')}
                    disabled={bulkAction !== null}
                    className={`${BULK_BUTTON} bg-blue-600 hover:bg-blue-500`}
                  >
                    {bulkAction === 'restore' ? 'Restoring…' : `Unarchive (${selectedIds.size})`}
                  </button>
                ) : (
                  <button
                    onClick={() => runBulk('archive')}
                    disabled={bulkAction !== null}
                    className={`${BULK_BUTTON} bg-amber-600 hover:bg-amber-500`}
                  >
                    {bulkAction === 'archive' ? 'Archiving…' : `Archive (${selectedIds.size})`}
                  </button>
                )}
                {confirmDelete ? (
                  <button
                    onClick={() => runBulk('delete')}
                    disabled={bulkAction !== null}
                    className={`${BULK_BUTTON} bg-red-600 hover:bg-red-500 ring-2 ring-red-300`}
                  >
                    {bulkAction === 'delete' ? 'Deleting…' : `Move ${selectedIds.size} to trash?`}
                  </button>
                ) : (
                  <button
                    onClick={() => setConfirmDelete(true)}
                    disabled={bulkAction !== null}
                    className={`${BULK_BUTTON} bg-red-700/80 hover:bg-red-600`}
                  >
                    Delete
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

interface ChapterRowProps {
  chapter: Chapter
  /** Place in book order within the current filter. */
  bookNumber: number
  projectId: string
  readerBaseUrl: string | null
  selected: boolean
  onToggleSelect: () => void
  showingArchived: boolean
  showEngagement: boolean
  /** Render the trailing Actions cell. */
  showActions: boolean
  actionLoading: boolean
  onToggleStatus: (id: string, currentStatus: string) => void
  canShareBeta: boolean
  onToggleBeta: (id: string, shared: boolean) => void
  dndEnabled: boolean
  onChangeContentType: (t: ContentType) => void
}

function ChapterRow({
  chapter, bookNumber, projectId, readerBaseUrl, selected, onToggleSelect,
  showingArchived, showEngagement, showActions, actionLoading, onToggleStatus, canShareBeta, onToggleBeta, dndEnabled,
  onChangeContentType,
}: ChapterRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: chapter.id, disabled: !dndEnabled })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  const status = statusOf(chapter)
  const isPublished = status === 'published'
  const readerUrl = isPublished && readerBaseUrl ? `${readerBaseUrl}/${chapter.slug ?? chapter.id}` : null
  const canToggle = status === 'draft' || status === 'complete'
  // Draft/Ready are the unpublished states; a shared one is readable by beta readers only.
  const betaShared = canToggle && !!chapter.publication?.betaShared
  const rowTint = selected
    ? 'bg-blue-50/60 dark:bg-blue-950/30'
    : ROW_TINTS[status] || ''
  const countsForWords = countsTowardWordCount(chapter.contentType)
  const publishedAt = chapter.publication?.publishedAt

  const statusBadge = `inline-block px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[status] || STATUS_COLORS.draft}`
  const hasBadges = readerUrl || chapter.commentCount > 0 || chapter.annotationCount > 0 || chapter.reactionCount > 0

  return (
    <tr
      ref={setNodeRef}
      style={style}
      className={`${WIDE.row} border-b border-gray-100 dark:border-gray-700/50 last:border-0 hover:bg-gray-50/70 dark:hover:bg-gray-700/30 transition-colors ${rowTint}`}
    >
      <td className={`${WIDE.cell} ${WIDE.check} @min-[46rem]:pr-0.5 align-middle`}>
        <span className="flex items-center justify-center">
          <Checkbox
            checked={selected}
            onChange={onToggleSelect}
            ariaLabel={`Select ${chapter.title}`}
          />
        </span>
      </td>
      <td className={`${WIDE.cell} absolute right-0 top-2 w-10 @min-[46rem]:static @min-[46rem]:w-px @min-[46rem]:px-0.5 align-middle`}>
        <button
          {...attributes}
          {...listeners}
          disabled={!dndEnabled}
          aria-label={`Reorder ${chapter.title}`}
          title={dndEnabled ? 'Drag to reorder' : 'Sort by # and filter to a single content type to enable reordering'}
          className={`flex h-10 w-10 @min-[46rem]:h-6 @min-[46rem]:w-5 items-center justify-center rounded touch-none text-gray-400 ${focusRing} ${dndEnabled ? 'cursor-grab hover:text-gray-800 dark:hover:text-gray-200 active:cursor-grabbing' : 'opacity-30 cursor-not-allowed'}`}
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="3" r="1.3" />
            <circle cx="5" cy="8" r="1.3" />
            <circle cx="5" cy="13" r="1.3" />
            <circle cx="11" cy="3" r="1.3" />
            <circle cx="11" cy="8" r="1.3" />
            <circle cx="11" cy="13" r="1.3" />
          </svg>
        </button>
      </td>
      <td className={`${WIDE.cell} !hidden @min-[46rem]:!table-cell w-px px-1.5 align-middle text-right text-gray-500 dark:text-gray-400 tabular-nums`}>{bookNumber}</td>
      <td className={`${WIDE.cell} order-2 min-w-0 basis-full @min-[46rem]:w-full @min-[46rem]:min-w-[150px] @min-[46rem]:max-w-0 @min-[46rem]:px-1.5 align-middle font-story`}>
        <Link
          href={`/projects/${projectId}/manuscript/content/${chapter.id}`}
          title={chapter.title}
          className={`block pt-2 pb-1 max-sm:pt-3 max-sm:pb-2 @min-[46rem]:py-0 break-words @min-[46rem]:truncate font-medium text-gray-900 dark:text-gray-100 hover:text-blue-700 dark:hover:text-blue-400 hover:underline rounded-sm ${focusRing}`}
        >
          {chapter.title}
        </Link>
        {chapter.folderPath && (
          <div className="truncate text-xs text-gray-500 dark:text-gray-400" title={chapter.folderPath}>{chapter.folderPath}</div>
        )}
      </td>
      <td className={`${WIDE.cell} order-4 @min-[46rem]:w-px @min-[46rem]:px-1.5 align-middle whitespace-nowrap`}>
        <OverflowMenu
          label={`Type: ${CONTENT_TYPE_LABELS[chapter.contentType]}. Change type of ${chapter.title}`}
          triggerClassName={`${ROW_BUTTON_BASE} ${ROW_BUTTON_GRAY} -ml-2 gap-1`}
          trigger={
            <>
              {CONTENT_TYPE_LABELS[chapter.contentType]}
              <svg className="w-3 h-3" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <path d="M2 4l4 4 4-4z" />
              </svg>
            </>
          }
        >
          {close => CONTENT_TYPES.map(t => (
            <button
              key={t}
              type="button"
              onClick={() => { onChangeContentType(t); close() }}
              disabled={t === chapter.contentType || actionLoading}
              aria-current={t === chapter.contentType ? 'true' : undefined}
              className={`${menuItemClass} justify-between`}
            >
              {CONTENT_TYPE_LABELS[t]}
              {t === chapter.contentType && <span className="text-xs">Current</span>}
            </button>
          ))}
        </OverflowMenu>
      </td>
      <td className={`${WIDE.cell} order-5 @min-[46rem]:px-1.5 @min-[46rem]:w-px align-middle whitespace-nowrap text-right text-xs @min-[46rem]:text-sm tabular-nums`}>
        <span
          className={countsForWords ? 'text-gray-600 dark:text-gray-300' : 'text-gray-500 dark:text-gray-400 italic'}
          title={countsForWords ? undefined : 'Not in manuscript total'}
        >
          {chapter.wordCount.toLocaleString()}
        </span>
        <span className="@min-[46rem]:hidden text-gray-500 dark:text-gray-400"> words</span>
      </td>
      <td className={`${WIDE.cell} order-6 @min-[46rem]:w-px @min-[46rem]:pl-4 @min-[46rem]:pr-1 align-middle whitespace-nowrap`}>
        <div className="flex items-center gap-1.5">
          {readerUrl ? (
            <a
              href={readerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`${statusBadge} relative max-sm:after:absolute max-sm:after:-inset-2.5 underline-offset-2 hover:underline ${focusRing}`}
              title="View published chapter"
            >
              {STATUS_LABELS[status] || status}
            </a>
          ) : (
            <span className={statusBadge}>{STATUS_LABELS[status] || status}</span>
          )}
          {betaShared && (
            <span
              className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-plum-100 text-plum-700 dark:bg-plum-900/40 dark:text-plum-300"
              title="Shared with beta readers"
            >
              Beta
            </span>
          )}
        </div>
      </td>
      {showEngagement && (
        <>
          <td className={`${WIDE.cell} order-7 ${hasBadges && publishedAt ? '' : '!hidden @min-[46rem]:!table-cell'} @min-[46rem]:w-px @min-[46rem]:px-1.5 align-middle text-xs text-gray-500 dark:text-gray-400 tabular-nums whitespace-nowrap`}>
            {publishedAt ? new Date(publishedAt).toLocaleDateString() : <span className="sr-only">Not published</span>}
          </td>
          <td className={`${WIDE.cell} order-7 ${chapter.reactionCount > 0 ? '' : '!hidden @min-[46rem]:!table-cell'} @min-[46rem]:w-px @min-[46rem]:px-1.5 align-middle text-right text-xs @min-[46rem]:text-sm text-gray-600 dark:text-gray-400 tabular-nums`}>
            <span className={chapter.reactionCount > 0 ? '' : 'sr-only'}>{chapter.reactionCount.toLocaleString()}</span>
            <span className="@min-[46rem]:sr-only"> {chapter.reactionCount === 1 ? 'reaction' : 'reactions'}</span>
          </td>
          <td className={`${WIDE.cell} order-7 ${chapter.commentCount > 0 ? '' : '!hidden @min-[46rem]:!table-cell'} @min-[46rem]:w-px @min-[46rem]:px-1.5 align-middle text-right text-xs @min-[46rem]:text-sm text-gray-600 dark:text-gray-400 tabular-nums`}>
            {chapter.commentCount > 0 && readerUrl ? (
              <a href={`${readerUrl}#comments`} target="_blank" rel="noopener noreferrer" className={`${textLink} relative max-sm:after:absolute max-sm:after:-inset-3`}>
                {chapter.commentCount.toLocaleString()}
                <span className="@min-[46rem]:sr-only"> {chapter.commentCount === 1 ? 'comment' : 'comments'}</span>
              </a>
            ) : (
              <span className={chapter.commentCount > 0 ? '' : 'sr-only'}>
                {chapter.commentCount.toLocaleString()}
                <span className="@min-[46rem]:sr-only"> {chapter.commentCount === 1 ? 'comment' : 'comments'}</span>
              </span>
            )}
          </td>
          <td className={`${WIDE.cell} order-7 ${chapter.annotationCount > 0 ? '' : '!hidden @min-[46rem]:!table-cell'} @min-[46rem]:w-px @min-[46rem]:px-1.5 align-middle text-right text-xs @min-[46rem]:text-sm text-gray-600 dark:text-gray-400 tabular-nums`}>
            {chapter.annotationCount > 0 ? (
              <Link href={`/projects/${projectId}/feedback?chapterId=${chapter.id}`} className={`${textLink} relative max-sm:after:absolute max-sm:after:-inset-3`}>
                {chapter.annotationCount.toLocaleString()}
                <span className="@min-[46rem]:sr-only"> feedback</span>
              </Link>
            ) : (
              <span className="sr-only">0 feedback</span>
            )}
          </td>
        </>
      )}
      {showActions && (
        <td className={`${WIDE.cell} order-8 basis-full @min-[46rem]:w-px @min-[46rem]:pl-1 align-middle whitespace-nowrap ${!showingArchived && canToggle ? '' : '!hidden @min-[46rem]:!table-cell'}`}>
          {!showingArchived && canToggle && (
            <div className="-ml-2 flex flex-wrap items-center gap-1 @min-[46rem]:ml-0 @min-[46rem]:flex-col @min-[46rem]:items-end @min-[46rem]:gap-0">
              <button
                type="button"
                onClick={() => onToggleStatus(chapter.id, status)}
                disabled={actionLoading}
                className={`${ROW_BUTTON_BASE} ${status === 'draft' ? ROW_BUTTON_BLUE : ROW_BUTTON_GRAY}`}
              >
                {actionLoading ? 'Saving…' : status === 'draft' ? 'Mark ready' : 'Revert to draft'}
              </button>
              {canShareBeta && (
                <button
                  type="button"
                  onClick={() => onToggleBeta(chapter.id, !betaShared)}
                  disabled={actionLoading}
                  title={betaShared
                    ? 'Stop sharing this chapter with beta readers.'
                    : "Beta readers can read this chapter before it's published. Everyone else can't see it."}
                  className={`${ROW_BUTTON_BASE} ${ROW_BUTTON_VIOLET}`}
                >
                  {betaShared ? 'Stop sharing' : 'Share with beta'}
                </button>
              )}
            </div>
          )}
        </td>
      )}
    </tr>
  )
}

// --- Subcomponents ----------------------------------------------------------

/** Themed checkbox. The native input drives state (a11y + keyboard) while a
 * styled span renders the visible square. Supports a tri-state indeterminate
 * appearance for "some-but-not-all selected" rows. */
function Checkbox({
  checked,
  indeterminate,
  onChange,
  ariaLabel,
}: {
  checked: boolean
  indeterminate?: boolean
  onChange: (e: ChangeEvent<HTMLInputElement>) => void
  ariaLabel: string
}) {
  const filled = checked || !!indeterminate
  return (
    <label className="relative inline-flex h-10 w-10 @min-[46rem]:h-5 @min-[46rem]:w-5 items-center justify-center cursor-pointer align-middle leading-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        ref={(el) => { if (el) el.indeterminate = !!indeterminate }}
        aria-label={ariaLabel}
        className="peer sr-only"
      />
      <span
        className={`relative inline-block w-[15px] h-[15px] rounded-[3px] border transition-colors duration-150 ${
          filled
            ? checked
              ? 'bg-blue-600 border-blue-600 dark:bg-blue-500 dark:border-blue-500'
              : 'bg-gray-400 border-gray-400 dark:bg-gray-500 dark:border-gray-500'
            : 'bg-transparent border-gray-300 hover:border-gray-500 dark:border-gray-600 dark:hover:border-gray-400'
        } peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400/40 peer-focus-visible:ring-offset-1 peer-focus-visible:ring-offset-white dark:peer-focus-visible:ring-offset-gray-800`}
      >
        {checked && (
          <svg
            viewBox="0 0 16 16"
            className="absolute inset-0 w-full h-full text-white"
            aria-hidden="true"
          >
            <path
              d="M3.75 8.25l2.75 2.75 5.75-5.75"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
        {indeterminate && !checked && (
          <span
            className="absolute left-[3px] right-[3px] top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-white"
            aria-hidden="true"
          />
        )}
      </span>
    </label>
  )
}

/** Clickable column heading. The active column shows ▲/▼; the others show a
 * faint arrow on hover. An optional hint renders as a small info dot beside
 * the button (outside it, so reading the hint doesn't re-sort), complementing
 * the prose legend above the table. An `icon` stands in for the label, which
 * stays as the tooltip and screen-reader text. `alignRight` hangs the arrow and
 * hint outside the label, in the cell padding, so a right-aligned column is only
 * as wide as its label and the label lines up with the numbers beneath it. */
function SortHeader({
  label,
  title,
  hint,
  icon,
  alignRight,
  active,
  dir,
  onSort,
}: {
  label: string
  title?: string
  hint?: string
  icon?: ReactNode
  alignRight?: boolean
  active: boolean
  dir: SortDir
  onSort: () => void
}) {
  const button = (
    <button
      type="button"
      onClick={onSort}
      title={title ?? `Sort by ${label.toLowerCase()}`}
      className={`group/sort relative inline-flex items-center gap-1 rounded-sm font-medium transition-colors hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer ${focusRing} ${
        active ? 'text-gray-700 dark:text-gray-200' : ''
      }`}
    >
      {icon ?? <span>{label}</span>}
      {icon && <span className="sr-only">{label}</span>}
      <span
        aria-hidden="true"
        className={`text-[8px] ${alignRight ? 'absolute right-full mr-0.5' : ''} ${active ? '' : 'opacity-0 group-hover/sort:opacity-50'}`}
      >
        {active && dir === 'desc' ? '▼' : '▲'}
      </span>
    </button>
  )
  if (!hint) return button
  return (
    <span className="relative inline-flex items-center gap-1">
      {button}
      <span
        aria-label={hint}
        title={hint}
        className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-full border border-gray-300 dark:border-gray-600 text-[9px] font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 hover:border-gray-500 dark:hover:text-gray-200 dark:hover:border-gray-400 cursor-help transition-colors ${alignRight ? 'absolute left-full ml-0.5' : ''}`}
      >
        i
      </span>
    </span>
  )
}
