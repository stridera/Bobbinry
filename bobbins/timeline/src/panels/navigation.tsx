import { useState, useEffect, useMemo } from 'react'
import {
  BobbinrySDK,
  PanelActions,
  PanelActionButton,
  PanelBody,
  PanelEmptyState,
  PanelFrame,
  PanelIconButton,
  PanelLoadingState,
  PanelMessage,
  PanelPill,
  PanelSectionTitle,
} from '@bobbinry/sdk'
import { Dialog, CloseIcon, PlusIcon, RefreshIcon } from '@bobbinry/ui-components'

interface NavigationPanelProps {
  context?: {
    projectId?: string
    currentProject?: string
    currentView?: string
    apiToken?: string
  }
}

export default function NavigationPanel({ context }: NavigationPanelProps) {
  const [timelines, setTimelines] = useState<any[]>([])
  const [eventCounts, setEventCounts] = useState<Map<string, number>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedTimelineId, setSelectedTimelineId] = useState<string | null>(null)
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')

  const [sdk] = useState(() => new BobbinrySDK('timeline'))
  const projectId = useMemo(() => context?.projectId || context?.currentProject, [context?.projectId, context?.currentProject])

  useEffect(() => {
    if (context?.apiToken) {
      sdk.api.setAuthToken(context.apiToken)
    }
  }, [context?.apiToken, sdk])

  useEffect(() => {
    if (projectId && context?.apiToken) {
      sdk.setProject(projectId)
      loadData()
    } else if (!projectId) {
      setLoading(false)
      setTimelines([])
    }
  }, [projectId, context?.apiToken])

  useEffect(() => {
    function handleViewContextChange(e: Event) {
      const detail = (e as CustomEvent).detail
      if (detail?.metadata?.timelineId) {
        setSelectedTimelineId(detail.metadata.timelineId)
      }
    }
    window.addEventListener('bobbinry:view-context-change', handleViewContextChange)
    return () => window.removeEventListener('bobbinry:view-context-change', handleViewContextChange)
  }, [])

  async function loadData() {
    try {
      setLoading(true)
      setError(null)
      const [timelinesRes, eventsRes] = await Promise.all([
        sdk.entities.query({ collection: 'timelines', limit: 1000 }),
        sdk.entities.query({ collection: 'timeline_events', limit: 1000 })
      ])

      const timelineData = (timelinesRes.data as any[]) || []
      const eventData = (eventsRes.data as any[]) || []

      // Count events per timeline
      const counts = new Map<string, number>()
      for (const event of eventData) {
        const tid = event.timeline_id
        counts.set(tid, (counts.get(tid) || 0) + 1)
      }

      setTimelines(timelineData)
      setEventCounts(counts)
    } catch (error) {
      console.error('[Timeline Navigation] Failed to load:', error)
      setError('Failed to load timelines.')
    } finally {
      setLoading(false)
    }
  }

  function handleTimelineClick(timeline: any) {
    setSelectedTimelineId(timeline.id)
    window.dispatchEvent(new CustomEvent('bobbinry:navigate', {
      detail: {
        entityType: 'timelines',
        entityId: timeline.id,
        bobbinId: 'timeline',
        metadata: { view: 'timeline', timelineId: timeline.id }
      }
    }))
  }

  async function createTimeline() {
    try {
      const newTimeline = await sdk.entities.create('timelines', {
        name: 'New timeline',
        description: '',
        scale: 'years',
        color: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }) as any

      await loadData()
      setEditingId(newTimeline.id)
      setEditingValue('New timeline')
    } catch (error) {
      console.error('Failed to create timeline:', error)
    }
  }

  async function handleRename(id: string, newName: string) {
    if (!newName.trim()) {
      setEditingId(null)
      return
    }
    try {
      await sdk.entities.update('timelines', id, {
        name: newName.trim(),
        updated_at: new Date().toISOString()
      })
      await loadData()
      setEditingId(null)
    } catch (error) {
      console.error('Failed to rename:', error)
    }
  }

  async function confirmDelete() {
    const id = pendingDeleteId
    if (!id) return
    setPendingDeleteId(null)
    try {
      await sdk.entities.delete('timelines', id)
      await loadData()
      if (selectedTimelineId === id) setSelectedTimelineId(null)
    } catch (error) {
      console.error('Failed to delete:', error)
    }
  }

  if (loading && timelines.length === 0) {
    return <PanelLoadingState label="Loading timelines…" />
  }

  if (!projectId) {
    return <PanelEmptyState title="No project selected" description="Open a project to browse timeline collections." />
  }

  return (
    <PanelFrame>
      <PanelActions>
        <PanelIconButton onClick={createTimeline} title="New timeline" aria-label="New timeline">
          <PlusIcon />
        </PanelIconButton>
        <PanelIconButton onClick={loadData} title="Refresh" aria-label="Refresh timelines">
          <RefreshIcon />
        </PanelIconButton>
      </PanelActions>

      <PanelBody className="space-y-3" padded={false}>
        <div className="flex items-center justify-between gap-3 px-3 pt-3">
          <PanelSectionTitle>Timeline collections</PanelSectionTitle>
          <PanelPill>{timelines.length} total</PanelPill>
        </div>

        {error ? <PanelMessage tone="error">{error}</PanelMessage> : null}

        {timelines.length === 0 ? (
          <PanelEmptyState
            title="No timelines yet"
            description="Create a timeline to organize events and chronology."
            action={
              <PanelActionButton
                onClick={createTimeline}
                tone="primary"
              >
                Create timeline
              </PanelActionButton>
            }
          />
        ) : (
          timelines.map(timeline => {
            const isSelected = selectedTimelineId === timeline.id
            const isEditing = editingId === timeline.id
            const count = eventCounts.get(timeline.id) || 0

            return (
              <div
                key={timeline.id}
                className={`group cursor-pointer border-b border-gray-200 px-3 py-2 dark:border-gray-700/50 ${
                  isSelected ? 'bg-gray-100 dark:bg-gray-700' : 'hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
                onClick={() => handleTimelineClick(timeline)}
                onContextMenu={(e) => { e.preventDefault(); setPendingDeleteId(timeline.id) }}
              >
                <div className="flex items-center gap-2 max-lg:min-h-10">
                  {timeline.color && (
                    <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: timeline.color }} />
                  )}
                  {isEditing ? (
                    <input
                      type="text"
                      value={editingValue}
                      onChange={(e) => setEditingValue(e.target.value)}
                      onBlur={() => handleRename(timeline.id, editingValue)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleRename(timeline.id, editingValue)
                        else if (e.key === 'Escape') setEditingId(null)
                      }}
                      autoFocus
                      onFocus={(e) => e.target.select()}
                      className="flex-1 rounded border border-gray-300 bg-white px-1 py-0.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                      onClick={(e) => e.stopPropagation()}
                    />
                  ) : (
                    // Its click bubbles to the row, which opens the timeline.
                    <button
                      type="button"
                      aria-current={isSelected ? 'page' : undefined}
                      className="min-w-0 flex-1 self-stretch cursor-pointer truncate rounded text-left font-story text-sm text-gray-800 dark:text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      {timeline.name}
                    </button>
                  )}
                  <PanelPill>{count}<span className="sr-only"> events</span></PanelPill>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setPendingDeleteId(timeline.id) }}
                    aria-label={`Delete ${timeline.name}`}
                    title="Delete timeline"
                    className="flex h-10 w-10 lg:h-6 lg:w-6 shrink-0 items-center justify-center rounded text-gray-500 lg:opacity-0 hover:text-red-700 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100 dark:text-gray-400 dark:hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    <CloseIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
                {timeline.scale && (
                  <div className="mt-1 pl-4 text-[11px] capitalize text-gray-500 dark:text-gray-400">
                    {timeline.scale}
                  </div>
                )}
              </div>
            )
          })
        )}
      </PanelBody>
      <Dialog
        open={pendingDeleteId !== null}
        title="Delete this timeline?"
        message="This will also delete all of its events. This cannot be undone."
        variant="danger"
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDeleteId(null)}
      />
    </PanelFrame>
  )
}
