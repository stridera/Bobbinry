import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import {
  BobbinrySDK,
  PanelActions,
  PanelBody,
  PanelEmptyState,
  PanelFrame,
  PanelPill,
} from '@bobbinry/sdk'
import { NoteContentEditor } from '../components/NoteContentEditor'
import { normalizeNoteContent } from '../components/content-utils'

interface ChapterNotesPanelProps {
  context?: {
    projectId?: string
    currentProject?: string
    currentView?: string
    apiToken?: string
    entityId?: string
    entityType?: string
    bobbinId?: string
    metadata?: { title?: string; name?: string }
  }
}

interface ChapterContext {
  entityId: string
  entityType: string
  bobbinId: string
  label: string
}

type SaveStatus = 'clean' | 'dirty' | 'saving' | 'saved' | 'error'

export default function ChapterNotesPanel({ context }: ChapterNotesPanelProps) {
  const [noteText, setNoteText] = useState('')
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('clean')
  const [activeChapter, setActiveChapter] = useState<ChapterContext | null>(null)

  const [sdk] = useState(() => new BobbinrySDK('notes'))
  const projectId = useMemo(() => context?.projectId || context?.currentProject, [context?.projectId, context?.currentProject])

  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingTextRef = useRef<string | null>(null)
  const activeEntityRef = useRef<string | null>(null)

  useEffect(() => {
    if (context?.apiToken) {
      sdk.api.setAuthToken(context.apiToken)
    }
  }, [context?.apiToken, sdk])

  useEffect(() => {
    if (projectId) {
      sdk.setProject(projectId)
    }
  }, [projectId, sdk])

  // Flush pending save for a given entity
  const flushSave = useCallback(async (entityId: string, text: string) => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    pendingTextRef.current = null

    try {
      setSaveStatus('saving')
      const result = await sdk.entities.update('content', entityId, { notes: text }) as any

      // Notify the manuscript editor about the version change
      const newVersion = result?._meta?.version ?? null
      if (newVersion != null) {
        window.dispatchEvent(new CustomEvent('bobbinry:entity-version-changed', {
          detail: { entityId, version: newVersion, previousVersion: newVersion - 1 }
        }))
      }

      setSaveStatus('saved')
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
      savedTimerRef.current = setTimeout(() => {
        setSaveStatus(prev => prev === 'saved' ? 'clean' : prev)
      }, 2000)
    } catch (err) {
      console.error('[Chapter Notes] Save failed:', err)
      setSaveStatus('error')
    }
  }, [sdk])

  // Initialize activeChapter from context on mount (handles page refresh)
  useEffect(() => {
    if (
      !activeChapter &&
      context?.bobbinId === 'manuscript' &&
      context?.entityType === 'content' &&
      context?.entityId
    ) {
      setActiveChapter({
        entityId: context.entityId,
        entityType: context.entityType,
        bobbinId: 'manuscript',
        label: context.metadata?.title || context.metadata?.name || 'Chapter',
      })
    }
  }, [context?.entityId, context?.entityType, context?.bobbinId, context?.metadata?.title, context?.metadata?.name])

  // Listen for navigation events to detect active manuscript chapter
  useEffect(() => {
    function handleNavigate(e: Event) {
      const detail = (e as CustomEvent).detail
      if (!detail) return

      if (detail.bobbinId === 'manuscript' && detail.entityType === 'content' && detail.entityId) {
        setActiveChapter({
          entityId: detail.entityId,
          entityType: detail.entityType,
          bobbinId: 'manuscript',
          label: detail.metadata?.title || detail.metadata?.name || 'Chapter'
        })
      }
    }

    function handleContextChange(e: Event) {
      const detail = (e as CustomEvent).detail
      if (!detail) return

      if (detail.bobbinId === 'manuscript' && detail.entityType === 'content' && detail.entityId) {
        setActiveChapter(prev => {
          const label = detail.metadata?.title || detail.metadata?.name || prev?.label || 'Chapter'
          return {
            entityId: detail.entityId,
            entityType: detail.entityType,
            bobbinId: 'manuscript',
            label
          }
        })
      }
    }

    window.addEventListener('bobbinry:navigate', handleNavigate)
    window.addEventListener('bobbinry:view-context-change', handleContextChange)
    return () => {
      window.removeEventListener('bobbinry:navigate', handleNavigate)
      window.removeEventListener('bobbinry:view-context-change', handleContextChange)
    }
  }, [])

  // Flush pending save on chapter change
  useEffect(() => {
    const prevEntityId = activeEntityRef.current
    const newEntityId = activeChapter?.entityId ?? null

    if (prevEntityId && prevEntityId !== newEntityId && pendingTextRef.current !== null) {
      flushSave(prevEntityId, pendingTextRef.current)
    }

    activeEntityRef.current = newEntityId
  }, [activeChapter?.entityId, flushSave])

  // Load notes when active chapter changes
  useEffect(() => {
    if (!activeChapter || !projectId || !context?.apiToken) {
      setNoteText('')
      setSaveStatus('clean')
      return
    }

    let cancelled = false

    async function load() {
      try {
        const entity = await sdk.entities.get('content', activeChapter!.entityId) as any
        if (!cancelled) {
          // Older chapter notes were plain text; the editor works in HTML.
          setNoteText(normalizeNoteContent(entity?.notes))
          setSaveStatus('clean')
        }
      } catch (err) {
        console.error('[Chapter Notes] Failed to load:', err)
        if (!cancelled) {
          setNoteText('')
          setSaveStatus('error')
        }
      }
    }

    load()
    return () => { cancelled = true }
  }, [activeChapter?.entityId, projectId, context?.apiToken, sdk])

  // Flush pending save on unmount
  useEffect(() => {
    return () => {
      const eid = activeEntityRef.current
      if (eid && pendingTextRef.current !== null) {
        // Fire-and-forget flush on unmount. Still dispatch the version-changed
        // event so the manuscript editor's versionRef stays in sync — otherwise
        // its next save 409s with a stale expectedVersion.
        sdk.entities.update('content', eid, { notes: pendingTextRef.current })
          .then((result: any) => {
            const newVersion = result?._meta?.version ?? null
            if (newVersion != null && typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('bobbinry:entity-version-changed', {
                detail: { entityId: eid, version: newVersion, previousVersion: newVersion - 1 },
              }))
            }
          })
          .catch(() => {})
      }
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    }
  }, [sdk])

  function handleChange(html: string) {
    const value = html === '<p></p>' ? '' : html
    setNoteText(value)
    setSaveStatus('dirty')
    pendingTextRef.current = value

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)

    const entityId = activeChapter?.entityId
    if (!entityId) return

    saveTimeoutRef.current = setTimeout(() => {
      flushSave(entityId, value)
    }, 2000)
  }

  if (!projectId) {
    return <PanelEmptyState title="No project selected" description="Open a project to see chapter notes." />
  }

  if (!activeChapter) {
    return (
      <PanelFrame>
        <PanelActions>
          <PanelPill>Waiting</PanelPill>
        </PanelActions>
        <PanelBody>
          <PanelEmptyState
            title="No chapter selected"
            description="Open a manuscript chapter to jot notes here."
          />
        </PanelBody>
      </PanelFrame>
    )
  }

  const statusLabel = saveStatus === 'dirty' ? 'Unsaved' : saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? 'Saved' : saveStatus === 'error' ? 'Error' : null

  return (
    <PanelFrame>
      <PanelActions>
        <PanelPill className="max-w-40 truncate !block font-story">{activeChapter.label}</PanelPill>
        {statusLabel ? (
          <span className={`text-[11px] ${saveStatus === 'error' ? 'text-red-700 dark:text-red-300' : 'text-gray-500 dark:text-gray-400'}`}>
            {statusLabel}
          </span>
        ) : null}
      </PanelActions>
      <PanelBody className="flex flex-1 flex-col">
        <NoteContentEditor
          key={activeChapter.entityId}
          content={noteText}
          onChange={handleChange}
          placeholder="Jot notes for this chapter..."
          compact
        />
      </PanelBody>
    </PanelFrame>
  )
}
