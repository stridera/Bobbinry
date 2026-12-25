import { useState, useEffect, useMemo } from 'react'
import {
  BobbinrySDK,
  ConfirmModal,
  PanelActions,
  PanelActionButton,
  PanelBody,
  PanelCard,
  PanelEmptyState,
  PanelFrame,
  PanelIconButton,
  PanelLoadingState,
  PanelPill,
  PanelSectionTitle,
} from '@bobbinry/sdk'
import {
  FolderIcon,
  PlusIcon,
  RefreshIcon,
  PinIcon,
  ChevronRightIcon,
  CloseIcon,
  Menu,
  MenuItem,
  DocumentIcon,
} from '@bobbinry/ui-components'

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500'

interface NavigationPanelProps {
  context?: {
    projectId?: string
    currentProject?: string
    currentView?: string
    apiToken?: string
  }
}

interface FolderNode {
  id: string
  name: string
  color: string | null
  icon: string | null
  order: number
  parentFolder: string | null
  children: FolderNode[]
}

export default function NavigationPanel({ context }: NavigationPanelProps) {
  const [folders, setFolders] = useState<FolderNode[]>([])
  const [notes, setNotes] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null)
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null)
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [createMenu, setCreateMenu] = useState<{ x: number; y: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deleteFolderId, setDeleteFolderId] = useState<string | null>(null)
  const [deleteLoading, setDeleteLoading] = useState(false)

  const [sdk] = useState(() => new BobbinrySDK('notes'))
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
      setFolders([])
      setNotes([])
    }
  }, [projectId, context?.apiToken])

  useEffect(() => {
    function handleViewContextChange(e: Event) {
      const detail = (e as CustomEvent).detail
      if (detail?.entityId) {
        setSelectedNoteId(detail.entityId)
      }
    }
    window.addEventListener('bobbinry:view-context-change', handleViewContextChange)
    return () => window.removeEventListener('bobbinry:view-context-change', handleViewContextChange)
  }, [])

  async function loadData() {
    try {
      setLoading(true)
      setError(null)
      const [foldersRes, notesRes] = await Promise.all([
        sdk.entities.query({ collection: 'folders', limit: 1000 }),
        sdk.entities.query({ collection: 'notes', limit: 1000 })
      ])

      const folderData = (foldersRes.data as any[]) || []
      const noteData = (notesRes.data as any[]) || []

      // Build folder tree
      const folderMap = new Map<string, FolderNode>()
      for (const f of folderData) {
        folderMap.set(f.id, {
          id: f.id,
          name: f.name || 'Untitled Folder',
          color: f.color,
          icon: f.icon,
          order: f.order || 0,
          parentFolder: f.parent_folder || null,
          children: []
        })
      }

      const rootFolders: FolderNode[] = []
      for (const folder of folderMap.values()) {
        if (folder.parentFolder && folderMap.has(folder.parentFolder)) {
          folderMap.get(folder.parentFolder)!.children.push(folder)
        } else {
          rootFolders.push(folder)
        }
      }

      const sortFolders = (arr: FolderNode[]) => {
        arr.sort((a, b) => a.order - b.order)
        arr.forEach(f => sortFolders(f.children))
      }
      sortFolders(rootFolders)

      setFolders(rootFolders)
      setNotes(noteData)

      // Expand all folders by default
      const allIds = new Set<string>()
      folderMap.forEach((_, id) => allIds.add(id))
      setExpandedFolders(allIds)
    } catch (error) {
      console.error('[Notes Navigation] Failed to load:', error)
      setError('Failed to load notes')
    } finally {
      setLoading(false)
    }
  }

  const filteredNotes = useMemo(() => {
    if (!selectedFolderId) return notes.sort((a: any, b: any) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))
    return notes
      .filter((n: any) => n.folder_id === selectedFolderId)
      .sort((a: any, b: any) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))
  }, [notes, selectedFolderId])

  function handleNoteClick(note: any) {
    setSelectedNoteId(note.id)
    window.dispatchEvent(new CustomEvent('bobbinry:navigate', {
      detail: {
        entityType: 'notes',
        entityId: note.id,
        bobbinId: 'notes',
        metadata: { view: 'note-editor' }
      }
    }))
  }

  useEffect(() => {
    function handleEntityUpdated(e: Event) {
      const detail = (e as CustomEvent).detail
      if (detail?.deleted) {
        // Advance to the next note in the list
        if (selectedNoteId === detail.entityId) {
          const idx = filteredNotes.findIndex((n: any) => n.id === detail.entityId)
          const next = filteredNotes[idx + 1] || filteredNotes[idx - 1]
          if (next) {
            handleNoteClick(next)
          } else {
            setSelectedNoteId(null)
          }
        }
        loadData()
      }
    }
    window.addEventListener('bobbinry:entity-updated', handleEntityUpdated)
    return () => window.removeEventListener('bobbinry:entity-updated', handleEntityUpdated)
  }, [selectedNoteId, filteredNotes])

  function handleFolderClick(folderId: string) {
    setSelectedFolderId(folderId === selectedFolderId ? null : folderId)
  }

  function toggleFolder(folderId: string) {
    setExpandedFolders(prev => {
      const next = new Set(prev)
      if (next.has(folderId)) next.delete(folderId)
      else next.add(folderId)
      return next
    })
  }

  async function createFolder(parentId: string | null = null) {
    try {
      const newFolder = await sdk.entities.create('folders', {
        name: 'New Folder',
        parent_folder: parentId,
        order: Date.now(),
        icon: null,
        color: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }) as any

      await loadData()
      if (parentId) setExpandedFolders(prev => new Set(prev).add(parentId))
      setEditingId(newFolder.id)
      setEditingValue('New Folder')
    } catch (error) {
      console.error('Failed to create folder:', error)
    }
  }

  async function createNote(folderId: string | null = null) {
    try {
      const newNote = await sdk.entities.create('notes', {
        title: 'New Note',
        content: '',
        folder_id: folderId,
        tags: [],
        linked_entities: [],
        pinned: false,
        color: null,
        icon: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }) as any

      await loadData()
      if (folderId) setExpandedFolders(prev => new Set(prev).add(folderId))
      setSelectedNoteId(newNote.id)
      handleNoteClick(newNote)
    } catch (error) {
      console.error('Failed to create note:', error)
    }
  }

  async function handleRename(id: string, collection: 'folders' | 'notes', newName: string) {
    if (!newName.trim()) {
      setEditingId(null)
      return
    }
    try {
      const field = collection === 'folders' ? 'name' : 'title'
      await sdk.entities.update(collection, id, {
        [field]: newName.trim(),
        updated_at: new Date().toISOString()
      })
      await loadData()
      setEditingId(null)
    } catch (error) {
      console.error('Failed to rename:', error)
    }
  }

  function handleDeleteFolder(id: string) {
    setDeleteFolderId(id)
  }

  async function confirmDeleteFolder() {
    if (!deleteFolderId) return
    setDeleteLoading(true)
    try {
      await sdk.entities.delete('folders', deleteFolderId)
      await loadData()
    } catch (error) {
      console.error('Failed to delete folder:', error)
    } finally {
      setDeleteLoading(false)
      setDeleteFolderId(null)
    }
  }

  function openPinboard() {
    window.dispatchEvent(new CustomEvent('bobbinry:navigate', {
      detail: {
        entityType: 'notes',
        entityId: 'pinboard',
        bobbinId: 'notes',
        metadata: { view: 'pinboard' }
      }
    }))
  }

  function renderFolder(folder: FolderNode, depth: number = 0): React.JSX.Element {
    const isExpanded = expandedFolders.has(folder.id)
    const isSelected = selectedFolderId === folder.id
    const hasChildren = folder.children.length > 0
    const isEditing = editingId === folder.id

    return (
      <div key={folder.id}>
        {/* The buttons inside are the controls; the row takes their clicks. */}
        <div
          className={`group flex items-center gap-1.5 pr-1 cursor-pointer text-sm max-lg:min-h-10 hover:bg-gray-100 dark:hover:bg-gray-700 ${isSelected ? 'bg-gray-100 dark:bg-gray-700' : ''}`}
          style={{ paddingLeft: `${depth * 16 + 8}px` }}
          onClick={() => handleFolderClick(folder.id)}
          onContextMenu={(e) => {
            e.preventDefault()
            handleDeleteFolder(folder.id)
          }}
        >
          {hasChildren ? (
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-label={`Contents of ${folder.name}`}
              className={`flex w-3 flex-shrink-0 items-center justify-center self-stretch rounded text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 max-lg:w-7 ${focusRing}`}
              onClick={(e) => { e.stopPropagation(); toggleFolder(folder.id) }}
            >
              <ChevronRightIcon className={`h-3 w-3 ${isExpanded ? 'rotate-90' : ''}`} />
            </button>
          ) : (
            <span className="w-3 flex-shrink-0 max-lg:w-7" />
          )}
          {isEditing ? (
            <input
              type="text"
              aria-label="Folder name"
              value={editingValue}
              onChange={(e) => setEditingValue(e.target.value)}
              onBlur={() => handleRename(folder.id, 'folders', editingValue)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRename(folder.id, 'folders', editingValue)
                else if (e.key === 'Escape') setEditingId(null)
              }}
              autoFocus
              onFocus={(e) => e.target.select()}
              className="min-w-0 flex-1 my-1 px-1 py-0.5 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded text-gray-900 dark:text-gray-100"
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <button
              type="button"
              aria-pressed={isSelected}
              className={`flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded py-1.5 text-left cursor-pointer ${focusRing}`}
            >
              <span className="flex-shrink-0 text-gray-500 dark:text-gray-400">
                {folder.icon ? folder.icon : <FolderIcon />}
              </span>
              <span className="min-w-0 flex-1 text-gray-800 dark:text-gray-200 truncate">{folder.name}</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); handleDeleteFolder(folder.id) }}
            className={`flex w-0 flex-shrink-0 items-center justify-center self-stretch overflow-hidden rounded text-gray-500 hover:text-red-600 dark:text-gray-400 dark:hover:text-red-400 group-hover:w-6 group-has-[:focus-visible]:w-6 max-lg:w-9 pointer-coarse:w-9 ${focusRing}`}
            title="Delete folder"
            aria-label={`Delete folder ${folder.name}`}
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>
        {hasChildren && isExpanded && folder.children.map(child => renderFolder(child, depth + 1))}
      </div>
    )
  }

  if (loading) {
    return <PanelLoadingState label="Loading notes…" />
  }

  if (!projectId) {
    return <PanelEmptyState title="No project selected" description="Open a project to browse notes and folders." />
  }

  return (
    <PanelFrame>
      <PanelActions>
        <PanelIconButton
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            setCreateMenu(open => (open ? null : { x: box.left, y: box.bottom + 4 }))
          }}
          title="Create new item"
          aria-label="Create new item"
          aria-haspopup="menu"
          aria-expanded={createMenu !== null}
        >
          <PlusIcon />
        </PanelIconButton>
        <PanelIconButton
          onClick={openPinboard}
          title="Pinboard"
          aria-label="Pinboard"
        >
          <PinIcon />
        </PanelIconButton>
        <PanelIconButton
          onClick={loadData}
          title="Refresh"
          aria-label="Refresh"
        >
          <RefreshIcon />
        </PanelIconButton>
      </PanelActions>
      {createMenu && (
        <Menu at={createMenu} label="Create" onClose={() => setCreateMenu(null)}>
          <MenuItem onSelect={() => createFolder(selectedFolderId)}>
            <FolderIcon /> New folder
          </MenuItem>
          <MenuItem onSelect={() => createNote(selectedFolderId)}>
            <DocumentIcon /> New note
          </MenuItem>
        </Menu>
      )}

      <PanelBody className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <PanelSectionTitle>{selectedFolderId ? 'Focused folder' : 'Project notes'}</PanelSectionTitle>
          <PanelPill>{notes.length} {notes.length === 1 ? 'note' : 'notes'}</PanelPill>
        </div>

        {error ? <PanelCard className="text-xs text-red-700 dark:text-red-300">{error}</PanelCard> : null}

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <PanelSectionTitle>Folders</PanelSectionTitle>
            {selectedFolderId ? (
              <button
                className="min-h-10 rounded text-xs text-blue-700 hover:underline lg:min-h-0 dark:text-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                onClick={() => setSelectedFolderId(null)}
              >
                All notes
              </button>
            ) : null}
          </div>
          <div className="-mx-1">
            {folders.length === 0 ? (
              <div className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">No folders yet.</div>
            ) : (
              folders.map(folder => renderFolder(folder))
            )}
          </div>
        </div>

        <div className="space-y-2">
          <PanelSectionTitle>{selectedFolderId ? 'Folder notes' : 'Recent notes'}</PanelSectionTitle>
          {filteredNotes.length === 0 ? (
            <PanelEmptyState
              title="No notes yet"
              description="Create a note to build out your research and working references."
              action={<PanelActionButton onClick={() => createNote(selectedFolderId)}>Create note</PanelActionButton>}
            />
          ) : (
            <ul className="-mx-1">
              {filteredNotes.map((note: any) => (
                <li key={note.id} className="border-b border-gray-200 last:border-b-0 dark:border-gray-700/60">
                  <button
                    type="button"
                    aria-current={selectedNoteId === note.id ? 'page' : undefined}
                    className={`block w-full min-h-10 cursor-pointer rounded px-2 py-2 text-left hover:bg-gray-100 dark:hover:bg-gray-700/60 ${focusRing} ${selectedNoteId === note.id ? 'bg-gray-100 dark:bg-gray-700/60' : ''}`}
                    onClick={() => handleNoteClick(note)}
                  >
                    <span className="flex items-center gap-2">
                      {note.pinned ? <PanelPill>Pinned</PanelPill> : null}
                      <span className="min-w-0 flex-1 truncate font-story text-sm text-gray-800 dark:text-gray-200">{note.title || 'Untitled'}</span>
                    </span>
                    {note.tags && note.tags.length > 0 ? (
                      <span className="mt-1 flex gap-1">
                        {note.tags.slice(0, 3).map((tag: string, i: number) => (
                          <span key={i} className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-600 dark:bg-gray-700 dark:text-gray-300">{tag}</span>
                        ))}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PanelBody>

      <ConfirmModal
        open={!!deleteFolderId}
        title="Delete folder"
        description="This folder will be permanently deleted. This cannot be undone."
        confirmLabel="Delete"
        variant="danger"
        loading={deleteLoading}
        onConfirm={confirmDeleteFolder}
        onCancel={() => setDeleteFolderId(null)}
      />
    </PanelFrame>
  )
}
