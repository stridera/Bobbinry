import { useState, useEffect, useCallback, useRef } from 'react'
import type { BobbinrySDK } from '@bobbinry/sdk'
import {
  paletteClasses,
  isPaletteToken,
  Menu,
  MenuItem,
  FolderIcon,
  DocumentIcon,
  MoreIcon,
  ArrowUpIcon,
  ArrowDownIcon,
} from '@bobbinry/ui-components'
import {
  resolveChapterColor,
  resolveFeaturedCharacters,
  characterInitial,
  type CharactersById,
  type CharacterColorRef,
} from '../lib/chapterColors'

interface OutlineViewProps {
  projectId: string
  bobbinId: string
  viewId: string
  sdk: BobbinrySDK
  entityId?: string
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500'

/**
 * Outline View for Manuscript bobbin
 * Displays container hierarchy with drag-to-reorder and inline synopsis editing
 */
export default function OutlineView({ projectId, sdk, entityId }: OutlineViewProps) {
  const [container, setContainer] = useState<any>(null)
  const [children, setChildren] = useState<any[]>([])
  const [charactersById, setCharactersById] = useState<CharactersById>(() => new Map())
  const [loading, setLoading] = useState(true)

  // Drag state
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const dragCounter = useRef(0)

  // The row menu (Move up / Move down), and what it last did for screen readers.
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  // Synopsis editing state
  // editingId can be a child item id OR 'header' for the container synopsis
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [saving, setSaving] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Treat a missing or invalid entityId as ROOT so the user lands on the
  // full manuscript when they switch into this view without a real container
  // selected (e.g., returning from Goals or another bobbin).
  const effectiveEntityId = (entityId === 'ROOT' || (entityId && UUID_RE.test(entityId))) ? entityId : 'ROOT'
  const isRoot = effectiveEntityId === 'ROOT'

  useEffect(() => {
    if (isRoot) {
      loadRootData()
    } else {
      loadContainerData()
    }
  }, [effectiveEntityId, projectId])

  // Auto-focus textarea when editing starts
  useEffect(() => {
    if (editingId && textareaRef.current) {
      textareaRef.current.focus()
      const len = textareaRef.current.value.length
      textareaRef.current.setSelectionRange(len, len)
    }
  }, [editingId])

  async function loadCharacters() {
    try {
      const res = await sdk.entities.query({ collection: 'characters', limit: 1000 })
      const map: CharactersById = new Map()
      for (const c of (res.data as any[]) ?? []) {
        if (!c?.id) continue
        map.set(c.id, {
          id: c.id,
          name: typeof c.name === 'string' ? c.name : undefined,
          color: isPaletteToken(c.color) ? c.color : null,
        })
      }
      setCharactersById(map)
    } catch {
      // Characters collection may not exist in older projects — silently treat as none.
      setCharactersById(new Map())
    }
  }

  // Re-fetch characters when their collection changes (e.g. color edit) so the
  // outline cards refresh without a reload.
  useEffect(() => {
    function handleEntitiesChanged(e: Event) {
      const detail = (e as CustomEvent).detail
      if (detail?.collection !== 'characters') return
      void loadCharacters()
    }
    window.addEventListener('bobbinry:entities-changed', handleEntitiesChanged)
    return () => window.removeEventListener('bobbinry:entities-changed', handleEntitiesChanged)
  }, [sdk])

  async function loadContainerData() {
    if (!sdk) return

    try {
      setLoading(true)
      void loadCharacters()

      // Load the container details
      const containerData = await sdk.entities.get('containers', effectiveEntityId)
      setContainer(containerData)

      // Load all child containers (try both naming conventions)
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

      // Load all content items in this container (try both naming conventions)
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

      // Deduplicate by id (in case both conventions match the same rows)
      const dedup = (a: any[], b: any[]) => {
        const seen = new Set(a.map((x: any) => x.id))
        return [...a, ...b.filter((x: any) => !seen.has(x.id))]
      }
      const childContainers = { data: dedup(childBySnake.data || [], childByCamel.data || []) }
      const contentItems = { data: dedup(contentBySnake.data || [], contentByCamel.data || []) }

      // Combine and sort by order
      const allChildren = [
        ...(childContainers.data || []).map((c: any) => ({ ...c, _type: 'container' })),
        ...(contentItems.data || []).map((c: any) => ({ ...c, _type: 'content' }))
      ].sort((a, b) => (a.order || 0) - (b.order || 0))

      setChildren(allChildren)
    } catch (error) {
      console.error('[OutlineView] Failed to load container:', error)
    } finally {
      setLoading(false)
    }
  }

  async function loadRootData() {
    if (!sdk) return

    try {
      setLoading(true)
      void loadCharacters()
      setContainer({ title: 'Manuscript', icon: '📝', synopsis: null, _isRoot: true })

      // Load ALL containers and content, then filter to root level
      const [allContainers, allContent] = await Promise.all([
        sdk.entities.query({ collection: 'containers', limit: 1000 }),
        sdk.entities.query({ collection: 'content', limit: 1000 })
      ])

      // Root containers: parent_id is null, undefined, or 'ROOT'
      const rootContainers = ((allContainers.data || []) as any[])
        .filter((c: any) => {
          const pid = c.parent_id || c.parentId
          return !pid || pid === 'ROOT'
        })
        .map((c: any) => ({ ...c, _type: 'container' as const }))

      // Root content: container_id is null or undefined
      const rootContent = ((allContent.data || []) as any[])
        .filter((c: any) => !c.container_id && !c.containerId)
        .map((c: any) => ({ ...c, _type: 'content' as const }))

      const allChildren = [...rootContainers, ...rootContent]
        .sort((a, b) => (a.order || 0) - (b.order || 0))

      setChildren(allChildren)
    } catch (error) {
      console.error('[OutlineView] Failed to load root:', error)
    } finally {
      setLoading(false)
    }
  }

  function handleItemClick(item: any) {
    // Don't navigate if editing synopsis on this item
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

  function startEditingSynopsis(id: string, currentSynopsis: string, e: React.MouseEvent) {
    e.stopPropagation()
    setEditingId(id)
    setEditText(currentSynopsis || '')
  }

  async function saveSynopsis(targetId: string) {
    const trimmed = editText.trim()

    if (targetId === 'header') {
      // Editing the container's own synopsis
      if (trimmed === (container?.synopsis || '')) {
        setEditingId(null)
        return
      }
      setSaving(targetId)
      try {
        await sdk.entities.update('containers', effectiveEntityId, {
          synopsis: trimmed,
          updated_at: new Date().toISOString()
        })
        setContainer((prev: any) => ({ ...prev, synopsis: trimmed }))
      } catch (error) {
        console.error('[OutlineView] Failed to save container synopsis:', error)
      } finally {
        setSaving(null)
        setEditingId(null)
      }
    } else {
      // Editing a child item's synopsis
      const item = children.find(c => c.id === targetId)
      if (!item) return
      if (trimmed === (item.synopsis || '')) {
        setEditingId(null)
        return
      }
      setSaving(targetId)
      try {
        const collection = item._type === 'container' ? 'containers' : 'content'
        await sdk.entities.update(collection, targetId, {
          synopsis: trimmed,
          updated_at: new Date().toISOString()
        })
        setChildren(prev => prev.map(c =>
          c.id === targetId ? { ...c, synopsis: trimmed } : c
        ))
      } catch (error) {
        console.error('[OutlineView] Failed to save synopsis:', error)
      } finally {
        setSaving(null)
        setEditingId(null)
      }
    }
  }

  function handleSynopsisKeyDown(e: React.KeyboardEvent, targetId: string) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      saveSynopsis(targetId)
    } else if (e.key === 'Escape') {
      setEditingId(null)
    }
  }

  // --- Drag-to-reorder handlers ---

  const handleDragStart = useCallback((e: React.DragEvent, index: number) => {
    if (editingId) { e.preventDefault(); return }
    e.stopPropagation()
    setDraggedIndex(index)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(index))
  }, [editingId])

  const handleDragEnter = useCallback((e: React.DragEvent, index: number) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounter.current++
    if (draggedIndex !== null && draggedIndex !== index) {
      setDragOverIndex(index)
    }
  }, [draggedIndex])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounter.current--
    if (dragCounter.current === 0) {
      setDragOverIndex(null)
    }
  }, [])

  // One save path for a drag and for Move up / Move down.
  const reorder = useCallback(async (fromIndex: number, dropIndex: number) => {
    // Reorder locally first (optimistic)
    const updated = [...children]
    const [moved] = updated.splice(fromIndex, 1)
    updated.splice(dropIndex, 0, moved)
    setChildren(updated)

    // Persist new order values to the backend
    try {
      const updates = updated.map((item, i) => {
        const collection = item._type === 'container' ? 'containers' : 'content'
        const newOrder = (i + 1) * 100
        return sdk.entities.update(collection, item.id, {
          order: newOrder,
          updated_at: new Date().toISOString()
        })
      })
      await Promise.all(updates)
    } catch (error) {
      console.error('[OutlineView] Failed to persist reorder:', error)
      // Reload to get server state on error
      isRoot ? loadRootData() : loadContainerData()
    }
  }, [children, sdk])

  function moveByStep(id: string, step: -1 | 1) {
    const index = children.findIndex(c => c.id === id)
    if (index < 0 || !children[index + step]) return
    void reorder(index, index + step)
    setAnnouncement(`Moved ${children[index].title} ${step < 0 ? 'up' : 'down'}`)
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(`[data-open="${id}"]`)?.focus()
    })
  }

  const handleDrop = useCallback(async (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounter.current = 0

    if (draggedIndex === null || draggedIndex === dropIndex) {
      setDraggedIndex(null)
      setDragOverIndex(null)
      return
    }

    setDraggedIndex(null)
    setDragOverIndex(null)
    await reorder(draggedIndex, dropIndex)
  }, [draggedIndex, reorder])

  const handleDragEnd = useCallback(() => {
    dragCounter.current = 0
    setDraggedIndex(null)
    setDragOverIndex(null)
  }, [])

  // --- Helpers ---

  function getWordCount(item: any): number {
    const wc = item.word_count ?? item.wordCount ?? 0
    return typeof wc === 'string' ? parseInt(wc, 10) || 0 : Number(wc) || 0
  }

  // --- Render ---

  if (loading) {
    return (
      <div className="p-8 text-center">
        <div className="text-gray-500 dark:text-gray-400">Loading...</div>
      </div>
    )
  }

  if (!container) {
    return (
      <div className="p-8 text-center">
        <div className="text-gray-500 dark:text-gray-400">
          <p className="mb-4">Loading manuscript...</p>
        </div>
      </div>
    )
  }

  const isEditingHeader = editingId === 'header'

  return (
    <div className="h-full flex flex-col bg-white dark:bg-gray-900">
      {/* Header */}
      <div className="px-4 sm:px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-start gap-3">
          <span className="text-2xl mt-0.5 text-gray-500 dark:text-gray-400">
            {isRoot ? <DocumentIcon className="h-6 w-6" /> : container.icon && container.icon !== '📁' ? container.icon : <FolderIcon className="h-6 w-6" />}
          </span>
          <div className="flex-1 min-w-0">
            <h1 className="font-story text-2xl font-semibold break-words text-gray-900 dark:text-gray-100">
              {container.title}
            </h1>

            {/* Container synopsis - editable (not for root) */}
            {!isRoot && <div className="mt-1">
              {isEditingHeader ? (
                <div onClick={(e) => e.stopPropagation()}>
                  <textarea
                    ref={textareaRef}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    onBlur={() => saveSynopsis('header')}
                    onKeyDown={(e) => handleSynopsisKeyDown(e, 'header')}
                    placeholder="Write a synopsis for this section..."
                    maxLength={300}
                    rows={2}
                    className="w-full text-sm text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded px-2 py-1.5 resize-none focus:outline-none focus:ring-1 focus:ring-blue-400 placeholder:text-gray-500 dark:placeholder:text-gray-400"
                  />
                  <div className="flex items-center justify-between mt-0.5">
                    <span className="text-[10px] text-gray-500 dark:text-gray-400">
                      {editText.length}/300 · Enter to save · Esc to cancel
                    </span>
                    {saving === 'header' && (
                      <span className="text-[10px] text-blue-600">Saving...</span>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={(e) => startEditingSynopsis('header', container.synopsis || '', e)}
                  className={`min-h-10 lg:min-h-0 rounded text-left text-sm cursor-text text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 ${focusRing}`}
                >
                  {container.synopsis ? (
                    <>
                      <span className="font-story">{container.synopsis}</span>
                      <span className="sr-only">. Edit synopsis</span>
                    </>
                  ) : (
                    <span className="italic">Add synopsis</span>
                  )}
                </button>
              )}
            </div>}

            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              {children.length} {children.length === 1 ? 'item' : 'items'}
              {children.length > 1 && <span className="max-lg:hidden"> · drag to reorder</span>}
            </p>
          </div>
        </div>
      </div>

      {/* Content List */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-6">
        <div role="status" className="sr-only">{announcement}</div>
        {children.length === 0 ? (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400">
            <p>{isRoot ? 'No items in the manuscript yet.' : 'This folder is empty.'}</p>
            <p className="text-sm mt-2">Use the navigation panel to add items.</p>
          </div>
        ) : (
          <div ref={listRef} className="space-y-1">
            {children.map((item, index) => {
              const wordCount = getWordCount(item)
              const isDragged = draggedIndex === index
              const isOver = dragOverIndex === index
              const isEditingThis = editingId === item.id
              const colorToken = item._type === 'content' ? resolveChapterColor(item, charactersById) : null
              const colorClasses = paletteClasses(colorToken)
              const featured = item._type === 'content'
                ? resolveFeaturedCharacters(item, charactersById)
                : []

              return (
                <div
                  key={item.id}
                  draggable={!isEditingThis}
                  onDragStart={(e) => handleDragStart(e, index)}
                  onDragEnter={(e) => handleDragEnter(e, index)}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={(e) => handleDrop(e, index)}
                  onDragEnd={handleDragEnd}
                  onClick={() => handleItemClick(item)}
                  className={`
                    group p-3 sm:p-4 border border-t-2 rounded-lg transition-all select-none
                    ${isEditingThis
                      ? 'border-blue-300 dark:border-blue-600 bg-blue-50/30 dark:bg-blue-900/10 cursor-default'
                      : isDragged
                        ? 'opacity-40 border-dashed border-gray-300 dark:border-gray-600 cursor-grabbing'
                        : isOver
                          ? 'border-blue-400 dark:border-blue-500 bg-blue-50 dark:bg-blue-900/20 shadow-sm cursor-pointer'
                          : `${colorClasses?.cardBorder ?? 'border-t-gray-200 dark:border-t-gray-700'} border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer`
                    }
                  `}
                >
                  <div className="flex items-start gap-2 sm:gap-3">
                    {/* Drag handle */}
                    <span
                      aria-hidden
                      className="text-gray-400 dark:text-gray-500 cursor-grab active:cursor-grabbing shrink-0 mt-1 max-lg:hidden"
                      title="Drag to reorder"
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                        <circle cx="5" cy="3" r="1.5" />
                        <circle cx="11" cy="3" r="1.5" />
                        <circle cx="5" cy="8" r="1.5" />
                        <circle cx="11" cy="8" r="1.5" />
                        <circle cx="5" cy="13" r="1.5" />
                        <circle cx="11" cy="13" r="1.5" />
                      </svg>
                    </span>
                    <span className={`text-xl shrink-0 mt-0.5 ${colorClasses?.iconText ?? 'text-gray-500 dark:text-gray-400'}`}>
                      {item._type === 'content'
                        ? <DocumentIcon className="h-5 w-5" />
                        : item.icon && item.icon !== '📁' ? item.icon : <FolderIcon className="h-5 w-5" />}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="min-w-0 flex-1">
                          {/* Clicks bubble to the card, which opens the item. */}
                          <button
                            type="button"
                            data-open={item.id}
                            className={`block min-h-10 w-full truncate rounded text-left font-story font-medium text-gray-900 dark:text-gray-100 cursor-pointer lg:min-h-0 ${focusRing}`}
                          >
                            {item.title}
                            {colorClasses && <span className="sr-only">. {[
                              isPaletteToken(item.manual_color) && `Color: ${paletteClasses(item.manual_color)?.label}`,
                              charactersById.get(item.pov_character_id)?.name && `Point of view: ${charactersById.get(item.pov_character_id)?.name}`,
                            ].filter(Boolean).join('. ')}</span>}
                          </button>
                        </h3>
                        {featured.length > 0 && <OutlineFeaturedChips characters={featured} />}
                      </div>

                      {/* Synopsis - inline editable */}
                      {isEditingThis ? (
                        <div className="mt-1" onClick={(e) => e.stopPropagation()}>
                          <textarea
                            ref={textareaRef}
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            onBlur={() => saveSynopsis(item.id)}
                            onKeyDown={(e) => handleSynopsisKeyDown(e, item.id)}
                            placeholder="Write a short synopsis..."
                            maxLength={300}
                            rows={2}
                            className="w-full text-xs text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded px-2 py-1.5 resize-none focus:outline-none focus:ring-1 focus:ring-blue-400 placeholder:text-gray-500 dark:placeholder:text-gray-400"
                          />
                          <div className="flex items-center justify-between mt-0.5">
                            <span className="text-[10px] text-gray-500 dark:text-gray-400">
                              {editText.length}/300 · Enter to save
                            </span>
                            {saving === item.id && (
                              <span className="text-[10px] text-blue-600">Saving...</span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => startEditingSynopsis(item.id, item.synopsis || '', e)}
                          className={`mt-0.5 block max-w-full min-h-10 lg:min-h-0 rounded text-left text-xs cursor-text text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 ${focusRing} ${
                            item.synopsis ? '' : 'italic lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100 pointer-coarse:opacity-100'
                          }`}
                        >
                          {item.synopsis ? (
                            <>
                              <span className="block truncate font-story">{item.synopsis}</span>
                              <span className="sr-only">Edit synopsis</span>
                            </>
                          ) : (
                            'Add synopsis'
                          )}
                        </button>
                      )}

                      <div className="flex gap-3 mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                        {item._type === 'container' && (
                          <span className="capitalize">{item.type}</span>
                        )}
                        {item._type === 'content' && wordCount > 0 && (
                          <span>{wordCount.toLocaleString()} words</span>
                        )}
                        {item._type === 'content' && item.status && item.status !== 'draft' && (
                          <span className="capitalize">{item.status}</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={menu?.id === item.id}
                      aria-label={`Actions for ${item.title}`}
                      title="Actions"
                      onClick={(e) => {
                        e.stopPropagation()
                        const box = e.currentTarget.getBoundingClientRect()
                        setMenu(open => open?.id === item.id ? null : { x: box.left, y: box.bottom + 2, id: item.id })
                      }}
                      className={`flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded text-gray-500 hover:bg-gray-200 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100 lg:h-7 lg:w-7 ${focusRing}`}
                    >
                      <MoreIcon />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
      {menu && (() => {
        const index = children.findIndex(c => c.id === menu.id)
        return (
          <Menu at={menu} label={`Actions for ${children[index]?.title ?? 'item'}`} onClose={() => setMenu(null)}>
            <MenuItem disabled={index <= 0} onSelect={() => moveByStep(menu.id, -1)}>
              <ArrowUpIcon /> Move up
            </MenuItem>
            <MenuItem disabled={index >= children.length - 1} onSelect={() => moveByStep(menu.id, 1)}>
              <ArrowDownIcon /> Move down
            </MenuItem>
          </Menu>
        )
      })()}
    </div>
  )
}

function OutlineFeaturedChips({ characters }: { characters: CharacterColorRef[] }) {
  const MAX = 4
  const visible = characters.slice(0, MAX)
  const overflow = characters.length - visible.length
  return (
    <span role="img" className="shrink-0 flex items-center gap-0.5" aria-label={`Featured: ${characters.map(c => c.name ?? 'Unnamed').join(', ')}`}>
      {visible.map(char => {
        const cls = paletteClasses(char.color)
        const bg = cls?.chipBg ?? 'bg-gray-300 dark:bg-gray-600'
        return (
          <span
            key={char.id}
            title={char.name ?? 'Unnamed character'}
            className={`inline-flex items-center justify-center h-4 w-4 rounded-full text-[9px] font-semibold text-white ring-1 ring-white dark:ring-gray-900 ${bg}`}
          >
            {characterInitial(char.name)}
          </span>
        )
      })}
      {overflow > 0 && (
        <span
          title={`${overflow} more`}
          className="inline-flex items-center justify-center h-4 px-1 rounded-full text-[9px] font-semibold text-gray-600 dark:text-gray-300 bg-gray-200 dark:bg-gray-700 ring-1 ring-white dark:ring-gray-900"
        >
          +{overflow}
        </span>
      )}
    </span>
  )
}
