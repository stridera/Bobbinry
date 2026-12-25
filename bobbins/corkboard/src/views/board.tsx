import { useState, useEffect, useCallback, useRef } from 'react'
import type { BobbinrySDK } from '@bobbinry/sdk'
import {
  Menu,
  MenuItem,
  FolderIcon,
  DocumentIcon,
  MoreIcon,
  ArrowUpIcon,
  ArrowDownIcon,
} from '@bobbinry/ui-components'

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500'

interface BoardViewProps {
  projectId: string
  bobbinId: string
  viewId: string
  sdk: BobbinrySDK
  entityType?: string
  entityId?: string
  metadata?: Record<string, any>
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface CardItem {
  id: string
  title: string
  type: string
  order: number
  status?: string
  synopsis?: string
  word_count?: number
  wordCount?: number
  notes?: string
  icon?: string
  _type: 'container' | 'content'
  [key: string]: any
}

const STATUS_COLORS: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  'in-progress': 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  review: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  done: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
}

export default function BoardView({ projectId, sdk, entityId }: BoardViewProps) {
  // Treat a missing or invalid entityId as ROOT so the user lands on the
  // full manuscript when they switch into this view without a real container
  // selected (e.g., returning from Goals or another bobbin).
  const effectiveEntityId = (entityId === 'ROOT' || (entityId && UUID_RE.test(entityId))) ? entityId : 'ROOT'
  const isRoot = effectiveEntityId === 'ROOT'
  const [container, setContainer] = useState<any>(null)
  const [cards, setCards] = useState<CardItem[]>([])
  const [loading, setLoading] = useState(true)

  // Drag state
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)
  const dragCounter = useRef(0)

  // The card menu (Move up / Move down), and what it last did for screen readers.
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const gridRef = useRef<HTMLDivElement>(null)

  // Inline synopsis editing
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [saving, setSaving] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (isRoot) {
      loadRootData()
    } else {
      loadData()
    }
  }, [effectiveEntityId, projectId])

  // Auto-focus textarea when editing starts
  useEffect(() => {
    if (editingId && textareaRef.current) {
      textareaRef.current.focus()
      // Place cursor at end
      const len = textareaRef.current.value.length
      textareaRef.current.setSelectionRange(len, len)
    }
  }, [editingId])

  async function loadData() {
    if (!sdk) return

    try {
      setLoading(true)

      const containerData = await sdk.entities.get('containers', effectiveEntityId)
      setContainer(containerData)

      const [childBySnake, childByCamel] = await Promise.all([
        sdk.entities.query({
          collection: 'containers',
          filters: { parent_id: effectiveEntityId },
          sort: [{ field: 'order', direction: 'asc' }],
          limit: 1000
        }),
        sdk.entities.query({
          collection: 'containers',
          filters: { parentId: effectiveEntityId },
          sort: [{ field: 'order', direction: 'asc' }],
          limit: 1000
        })
      ])

      const [contentBySnake, contentByCamel] = await Promise.all([
        sdk.entities.query({
          collection: 'content',
          filters: { container_id: effectiveEntityId },
          sort: [{ field: 'order', direction: 'asc' }],
          limit: 1000
        }),
        sdk.entities.query({
          collection: 'content',
          filters: { containerId: effectiveEntityId },
          sort: [{ field: 'order', direction: 'asc' }],
          limit: 1000
        })
      ])

      const dedup = (a: any[], b: any[]) => {
        const seen = new Set(a.map((x: any) => x.id))
        return [...a, ...b.filter((x: any) => !seen.has(x.id))]
      }

      const allChildren: CardItem[] = [
        ...dedup(childBySnake.data || [], childByCamel.data || []).map((c: any) => ({ ...c, _type: 'container' as const })),
        ...dedup(contentBySnake.data || [], contentByCamel.data || []).map((c: any) => ({ ...c, _type: 'content' as const }))
      ].sort((a, b) => (a.order || 0) - (b.order || 0))

      setCards(allChildren)
    } catch (error) {
      console.error('[BoardView] Failed to load:', error)
    } finally {
      setLoading(false)
    }
  }

  async function loadRootData() {
    if (!sdk) return

    try {
      setLoading(true)
      setContainer({ title: 'Manuscript', icon: '📝', _isRoot: true })

      const [allContainers, allContent] = await Promise.all([
        sdk.entities.query({ collection: 'containers', limit: 1000 }),
        sdk.entities.query({ collection: 'content', limit: 1000 })
      ])

      const rootContainers = ((allContainers.data || []) as any[])
        .filter((c: any) => {
          const pid = c.parent_id || c.parentId
          return !pid || pid === 'ROOT'
        })
        .map((c: any) => ({ ...c, _type: 'container' as const }))

      const rootContent = ((allContent.data || []) as any[])
        .filter((c: any) => !c.container_id && !c.containerId)
        .map((c: any) => ({ ...c, _type: 'content' as const }))

      const allChildren: CardItem[] = [...rootContainers, ...rootContent]
        .sort((a, b) => (a.order || 0) - (b.order || 0))

      setCards(allChildren)
    } catch (error) {
      console.error('[BoardView] Failed to load root:', error)
    } finally {
      setLoading(false)
    }
  }

  function getWordCount(item: CardItem): number {
    const wc = item.word_count ?? item.wordCount ?? 0
    return typeof wc === 'string' ? parseInt(wc, 10) || 0 : Number(wc) || 0
  }

  function handleCardClick(item: CardItem) {
    // Don't navigate if we're editing synopsis
    if (editingId === item.id) return

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('bobbinry:navigate', {
          detail: {
            entityType: item._type,
            entityId: item.id,
            bobbinId: 'manuscript',
            metadata: {
              type: item.type,
              parentId: item._type === 'container' ? item.parent_id : item.container_id
            }
          }
        })
      )
    }
  }

  // --- Synopsis editing ---

  function startEditing(card: CardItem, e: React.MouseEvent) {
    e.stopPropagation()
    setEditingId(card.id)
    setEditText(card.synopsis || '')
  }

  async function saveSynopsis(cardId: string) {
    const card = cards.find(c => c.id === cardId)
    if (!card) return

    const trimmed = editText.trim()
    // Skip save if unchanged
    if (trimmed === (card.synopsis || '')) {
      setEditingId(null)
      return
    }

    setSaving(cardId)
    try {
      const collection = card._type === 'container' ? 'containers' : 'content'
      await sdk.entities.update(collection, cardId, {
        synopsis: trimmed,
        updated_at: new Date().toISOString()
      })
      // Update local state
      setCards(prev => prev.map(c =>
        c.id === cardId ? { ...c, synopsis: trimmed } : c
      ))
    } catch (error) {
      console.error('[BoardView] Failed to save synopsis:', error)
    } finally {
      setSaving(null)
      setEditingId(null)
    }
  }

  function handleSynopsisKeyDown(e: React.KeyboardEvent, cardId: string) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      saveSynopsis(cardId)
    } else if (e.key === 'Escape') {
      setEditingId(null)
    }
  }

  // --- Drag-to-reorder ---

  const handleDragStart = useCallback((e: React.DragEvent, id: string) => {
    // Don't drag if editing
    if (editingId) {
      e.preventDefault()
      return
    }
    setDraggedId(id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
    // Make the dragged card slightly transparent via the element
    const el = e.currentTarget as HTMLElement
    requestAnimationFrame(() => { el.style.opacity = '0.4' })
  }, [editingId])

  const handleDragEnter = useCallback((e: React.DragEvent, id: string) => {
    e.preventDefault()
    dragCounter.current++
    if (draggedId && draggedId !== id) {
      setDropTargetId(id)
    }
  }, [draggedId])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    dragCounter.current--
    if (dragCounter.current === 0) {
      setDropTargetId(null)
    }
  }, [])

  // One save path for a drag and for Move up / Move down.
  const reorder = useCallback(async (srcIdx: number, tgtIdx: number) => {
    // Optimistic reorder
    const updated = [...cards]
    const moved = updated.splice(srcIdx, 1)[0]!
    updated.splice(tgtIdx, 0, moved)
    setCards(updated)

    // Persist new order
    try {
      await Promise.all(
        updated.map((item, i) => {
          const collection = item._type === 'container' ? 'containers' : 'content'
          return sdk.entities.update(collection, item.id, {
            order: (i + 1) * 100,
            updated_at: new Date().toISOString()
          })
        })
      )
    } catch (error) {
      console.error('[BoardView] Failed to persist reorder:', error)
      isRoot ? loadRootData() : loadData()
    }
  }, [cards, sdk])

  function moveByStep(id: string, step: -1 | 1) {
    const index = cards.findIndex(c => c.id === id)
    if (index < 0 || !cards[index + step]) return
    void reorder(index, index + step)
    setAnnouncement(`Moved ${cards[index]!.title} ${step < 0 ? 'up' : 'down'}`)
    requestAnimationFrame(() => {
      gridRef.current?.querySelector<HTMLElement>(`[data-open="${id}"]`)?.focus()
    })
  }

  const handleDrop = useCallback(async (e: React.DragEvent, targetId: string) => {
    e.preventDefault()
    dragCounter.current = 0

    if (!draggedId || draggedId === targetId) {
      setDraggedId(null)
      setDropTargetId(null)
      return
    }

    const srcIdx = cards.findIndex(c => c.id === draggedId)
    const tgtIdx = cards.findIndex(c => c.id === targetId)
    if (srcIdx === -1 || tgtIdx === -1) return

    setDraggedId(null)
    setDropTargetId(null)
    await reorder(srcIdx, tgtIdx)
  }, [draggedId, cards, reorder])

  const handleDragEnd = useCallback((e: React.DragEvent) => {
    dragCounter.current = 0
    setDraggedId(null)
    setDropTargetId(null)
    // Reset opacity
    const el = e.currentTarget as HTMLElement
    el.style.opacity = ''
  }, [])

  // --- Render ---

  if (loading) {
    return (
      <div className="p-8 text-center">
        <div className="text-gray-500 dark:text-gray-400">Loading board...</div>
      </div>
    )
  }

  if (!container) {
    return (
      <div className="p-8 text-center">
        <div className="text-gray-500 dark:text-gray-400">
          <p>Loading board...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-white dark:bg-gray-900">
      {/* Header */}
      <div className="px-4 sm:px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-3">
          <span className="text-2xl text-gray-500 dark:text-gray-400">
            {isRoot ? <DocumentIcon className="h-6 w-6" /> : container.icon && container.icon !== '📁' ? container.icon : <FolderIcon className="h-6 w-6" />}
          </span>
          <div className="min-w-0">
            <h1 className="font-story text-2xl font-semibold break-words text-gray-900 dark:text-gray-100">
              {container.title}
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {cards.length} {cards.length === 1 ? 'card' : 'cards'}
              {cards.length > 1 && <span className="max-lg:hidden"> · drag cards to reorder</span>}
            </p>
          </div>
        </div>
      </div>

      {/* Card Grid */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-6">
        <div role="status" className="sr-only">{announcement}</div>
        {cards.length === 0 ? (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400">
            <p>No items to display.</p>
            <p className="text-sm mt-2">Use the navigation panel to add items.</p>
          </div>
        ) : (
          <div ref={gridRef} className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4">
            {cards.map((card) => {
              const wordCount = getWordCount(card)
              const isDragged = draggedId === card.id
              const isDropTarget = dropTargetId === card.id
              const isEditing = editingId === card.id
              const isSaving = saving === card.id
              const status = card.status || 'draft'
              const statusClass = STATUS_COLORS[status] || STATUS_COLORS.draft

              return (
                <div
                  key={card.id}
                  draggable={!isEditing}
                  onDragStart={(e) => handleDragStart(e, card.id)}
                  onDragEnter={(e) => handleDragEnter(e, card.id)}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={(e) => handleDrop(e, card.id)}
                  onDragEnd={handleDragEnd}
                  onClick={() => handleCardClick(card)}
                  className={`
                    group rounded-lg border transition-all select-none
                    flex flex-col overflow-hidden
                    ${isEditing
                      ? 'border-blue-400 dark:border-blue-500 ring-1 ring-blue-200 dark:ring-blue-800 shadow-md cursor-default'
                      : isDragged
                        ? 'opacity-40 border-dashed border-gray-300 dark:border-gray-600 cursor-grabbing'
                        : isDropTarget
                          ? 'border-blue-400 dark:border-blue-500 ring-2 ring-blue-200 dark:ring-blue-800 shadow-md cursor-grab'
                          : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 hover:shadow-sm cursor-grab'
                    }
                    bg-white dark:bg-gray-800
                  `}
                >
                  {/* Card header - the "label" portion */}
                  <div className="flex items-start gap-2 px-3 pt-3 pb-2">
                    <span className="shrink-0 mt-0.5 text-gray-500 dark:text-gray-400">
                      {card._type === 'content'
                        ? <DocumentIcon />
                        : card.icon && card.icon !== '📁' ? card.icon : <FolderIcon />}
                    </span>
                    <h3 className="min-w-0 flex-1">
                      {/* Clicks bubble to the card, which opens the item. */}
                      <button
                        type="button"
                        data-open={card.id}
                        className={`min-h-10 w-full rounded text-left cursor-pointer lg:min-h-0 ${focusRing}`}
                      >
                        <span className="font-story font-medium text-gray-900 dark:text-gray-100 text-sm leading-snug line-clamp-2">{card.title}</span>
                      </button>
                    </h3>
                    <span aria-hidden className="text-xs text-gray-500 dark:text-gray-400 tabular-nums shrink-0 mt-0.5">
                      {cards.indexOf(card) + 1}
                    </span>
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={menu?.id === card.id}
                      aria-label={`Actions for ${card.title}`}
                      title="Actions"
                      onClick={(e) => {
                        e.stopPropagation()
                        const box = e.currentTarget.getBoundingClientRect()
                        setMenu(open => open?.id === card.id ? null : { x: box.left, y: box.bottom + 2, id: card.id })
                      }}
                      className={`-mr-1 -mt-1 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100 lg:h-7 lg:w-7 ${focusRing}`}
                    >
                      <MoreIcon />
                    </button>
                  </div>

                  {/* Synopsis area */}
                  <div
                    onClick={(e) => { if (!isEditing) startEditing(card, e) }}
                    className={`
                      flex-1 min-h-20 mx-2 mb-2 rounded cursor-text relative transition-colors
                      ${isEditing
                        ? 'bg-white dark:bg-gray-900'
                        : 'bg-gray-50 dark:bg-gray-700/40 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                      }
                    `}
                  >
                    {isEditing ? (
                      <div onClick={(e) => e.stopPropagation()} className="h-full flex flex-col">
                        <textarea
                          ref={textareaRef}
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          onBlur={() => saveSynopsis(card.id)}
                          onKeyDown={(e) => handleSynopsisKeyDown(e, card.id)}
                          aria-label={`Synopsis of ${card.title}`}
                          placeholder="Write a short synopsis..."
                          maxLength={300}
                          className="w-full flex-1 font-story text-xs max-lg:text-base leading-[20px] text-gray-700 dark:text-gray-200 bg-transparent p-2 resize-none rounded focus:outline-none focus:ring-2 focus:ring-blue-500 placeholder:text-gray-500 dark:placeholder:text-gray-400"
                          style={{ minHeight: '60px' }}
                        />
                        <div className="flex items-center justify-between px-2 pb-1.5">
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            {editText.length}/300
                          </span>
                          {isSaving ? (
                            <span className="text-xs text-blue-700 dark:text-blue-300">Saving...</span>
                          ) : (
                            <span className="text-xs text-gray-500 dark:text-gray-400">
                              Enter to save
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      // Its click bubbles to the area, which starts editing.
                      <button
                        type="button"
                        className={`block h-full min-h-20 w-full rounded p-2 text-left cursor-text ${focusRing}`}
                      >
                        {card.synopsis ? (
                          <>
                            <span className="font-story text-xs leading-[20px] text-gray-600 dark:text-gray-300 line-clamp-4">
                              {card.synopsis}
                            </span>
                            <span className="sr-only">Edit synopsis</span>
                          </>
                        ) : (
                          <span className="text-xs text-gray-600 dark:text-gray-300 italic">
                            Add synopsis
                          </span>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Card footer */}
                  <div className="flex items-center gap-2 px-3 pb-2.5">
                    {card._type === 'content' && (
                      <span className={`text-xs px-1.5 py-0.5 rounded font-medium capitalize ${statusClass}`}>
                        {status.replace('-', ' ')}
                      </span>
                    )}
                    {card._type === 'container' && (
                      <span className="text-xs text-gray-500 dark:text-gray-400 capitalize">
                        {card.type}
                      </span>
                    )}
                    {wordCount > 0 && (
                      <span className="text-xs text-gray-500 dark:text-gray-400 ml-auto tabular-nums">
                        {wordCount.toLocaleString()}w
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
      {menu && (() => {
        const index = cards.findIndex(c => c.id === menu.id)
        return (
          <Menu at={menu} label={`Actions for ${cards[index]?.title ?? 'card'}`} onClose={() => setMenu(null)}>
            <MenuItem disabled={index <= 0} onSelect={() => moveByStep(menu.id, -1)}>
              <ArrowUpIcon /> Move up
            </MenuItem>
            <MenuItem disabled={index >= cards.length - 1} onSelect={() => moveByStep(menu.id, 1)}>
              <ArrowDownIcon /> Move down
            </MenuItem>
          </Menu>
        )
      })()}
    </div>
  )
}
