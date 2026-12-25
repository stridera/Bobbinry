import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { BobbinrySDK, PanelActions, PanelIconButton, fuzzyMatch, registerShortcuts } from '@bobbinry/sdk'
import {
  Toast,
  ToastContainer,
  Dialog,
  PALETTE_TOKENS,
  paletteClasses,
  isPaletteToken,
  Menu,
  MenuItem,
  MenuSeparator,
  FolderIcon,
  DocumentIcon,
  HomeIcon,
  PlusIcon,
  RefreshIcon,
  ChevronRightIcon,
  ChevronLeftIcon,
  MoreIcon,
  CloseIcon,
  CheckIcon,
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
import {
  computeChapterNumbers,
  resolveDisplaySettings,
  stripManualChapterNumber,
  sanitizeDisplaySettings,
  type ChapterNumbering,
  type NumberableChapter,
} from '@bobbinry/types'
import { rangeBetween, reconcileExpanded, reorderWithBlock, topLevelSelection, visibleIds } from '../lib/tree-selection'

interface NavigationPanelProps {
  context?: {
    projectId?: string
    currentProject?: string
    currentView?: string
    apiToken?: string
  }
}

interface TreeNode {
  id: string
  title: string
  nodeType: 'container' | 'content'
  type: string
  icon?: string
  order: number
  children?: TreeNode[]
  parentId?: string | null
  /** Chapter-specific color fields. Only populated for content nodes. */
  pov_character_id?: string | null
  featured_character_ids?: string[]
  manual_color?: string | null
  /** Optimistic-locking version for chapter PUTs. */
  version?: number
}

interface DropTarget {
  nodeId: string
  position: 'before' | 'after' | 'inside'
}

interface DraggedItem {
  id: string
  nodeType: 'container' | 'content'
}

/**
 * Every content node in tree order (depth-first, the order the rows render in),
 * tagged with its top-level folder. Same counting rule as the API: all content
 * counts, so editor numbers match what exports print.
 */
function flattenContent(nodes: TreeNode[]): NumberableChapter[] {
  const out: NumberableChapter[] = []
  const walk = (list: TreeNode[], bookId: string | null) => {
    for (const node of list) {
      if (node.nodeType === 'content') out.push({ id: node.id, bookId })
      else if (node.children) walk(node.children, bookId ?? node.id)
    }
  }
  walk(nodes, null)
  return out
}

function findNodeInTree(nodes: TreeNode[], nodeId: string): TreeNode | null {
  for (const node of nodes) {
    if (node.id === nodeId) return node
    if (node.children) {
      const found = findNodeInTree(node.children, nodeId)
      if (found) return found
    }
  }
  return null
}

/**
 * Broadcast an entity's bumped version after a server update so the editor's
 * optimistic-locking state stays in sync. Every update here (rename, reorder,
 * move, color change) bumps the entity version server-side; if the chapter is
 * open in the editor and this event isn't dispatched, the editor's cached
 * version goes stale and its next save or visibility check surfaces a phantom
 * "Editing conflict" dialog.
 */
function broadcastVersionChange(entityId: string, result: any) {
  const version = result?._meta?.version
  if (version == null || typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent('bobbinry:entity-version-changed', {
      // PUT /entities/:id bumps by exactly one.
      detail: { entityId, version, previousVersion: version - 1 },
    })
  )
}

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500'

/** The app's own default icons are drawn; an icon someone chose stays as it is. */
function NodeIcon({ icon, isContainer }: { icon: string | undefined; isContainer: boolean }) {
  if (icon && icon !== '📁' && icon !== '📝') return <>{icon}</>
  return isContainer ? <FolderIcon /> : <DocumentIcon />
}

/**
 * Replace the drag ghost with an "N items" badge; the browser's default shows
 * only the grabbed row, which hides that the rest of the selection is coming.
 */
function setDragBadge(e: React.DragEvent, count: number) {
  const badge = document.createElement('div')
  badge.textContent = `${count} items`
  Object.assign(badge.style, {
    position: 'fixed',
    top: '-1000px',
    left: '-1000px',
    padding: '4px 10px',
    borderRadius: '9999px',
    background: '#2563eb',
    color: '#fff',
    font: '600 12px system-ui, sans-serif',
  })
  document.body.appendChild(badge)
  e.dataTransfer.setDragImage(badge, 12, 12)
  // The browser snapshots the element synchronously, so it can go right away.
  setTimeout(() => badge.remove(), 0)
}

/**
 * Navigation Panel for Manuscript bobbin
 * Displays hierarchical tree of containers and content with drag/drop reorder
 */
export default function NavigationPanel({ context }: NavigationPanelProps) {
  const [tree, setTree] = useState<TreeNode[]>([])
  const [loading, setLoading] = useState(true)
  const [charactersById, setCharactersById] = useState<CharactersById>(() => new Map())
  // Automatic chapter numbering (user default → project override). Display
  // only: numbers are derived from tree order below and never stored.
  const [chapterNumbering, setChapterNumbering] = useState<ChapterNumbering>('off')
  const numberingFetchedAt = useRef(0)
  const chapterNumbers = useMemo(
    () => computeChapterNumbers(flattenContent(tree), chapterNumbering),
    [tree, chapterNumbering],
  )
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set())
  // Node ids present at the last tree load, so a reload only expands nodes
  // that are new and leaves the author's collapsed folders alone.
  const knownNodeIdsRef = useRef<Set<string>>(new Set())
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  // Rows picked with Ctrl/Cmd+click or Shift+click, for moving several at
  // once. Empty means only the open item is selected.
  const [multiSelectedIds, setMultiSelectedIds] = useState<Set<string>>(() => new Set())
  const [createMenu, setCreateMenu] = useState<{ x: number; y: number } | null>(null)
  const [filterQuery, setFilterQuery] = useState('')

  // Flattened match list for the type-ahead filter; tree expansion state is
  // left untouched so clearing the filter restores the previous view.
  const filterMatches = useMemo(() => {
    const query = filterQuery.trim()
    if (!query) return []
    const matches: { node: TreeNode; path: string }[] = []
    const walk = (nodes: TreeNode[], ancestors: string[]) => {
      for (const node of nodes) {
        if (fuzzyMatch(query, node.title)) {
          matches.push({ node, path: ancestors.join(' › ') })
        }
        if (node.children && node.children.length > 0) {
          walk(node.children, [...ancestors, node.title])
        }
      }
    }
    walk(tree, [])
    return matches.slice(0, 100)
  }, [filterQuery, tree])
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; nodeId: string; nodeType: 'container' | 'content' } | null>(null)
  const [contextMenuView, setContextMenuView] = useState<'main' | 'pov' | 'featured' | 'color' | 'move'>('main')
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [draggedNodes, setDraggedNodes] = useState<DraggedItem[] | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  // Read out after a move made from a row menu, where nothing else says it happened.
  const [announcement, setAnnouncement] = useState('')
  const movingRef = useRef(false)
  // Set once a rename is saved or cancelled, so the input's blur can't save again.
  const renameDoneRef = useRef(false)
  const [toast, setToast] = useState<{ message: string; variant: 'danger' } | null>(null)
  const dismissToast = useCallback(() => setToast(null), [])
  const [pendingDelete, setPendingDelete] = useState<{ nodeId: string; nodeType: 'container' | 'content' } | null>(null)

  // Track auto-selection: only auto-navigate to first item once per mount
  const hasAutoSelectedRef = useRef(false)
  const selectedNodeIdRef = useRef<string | null>(null)
  // Where a Shift+click range starts: the open item, or the last Ctrl+clicked row.
  const selectionAnchorRef = useRef<string | null>(null)

  // Map nodeId → parentId for quick lookup during drag operations
  const nodeParentMap = useRef(new Map<string, string | null>())

  const treeContainerRef = useRef<HTMLDivElement>(null)

  const [sdk] = useState(() => new BobbinrySDK('manuscript'))
  const projectId = useMemo(() => context?.projectId || context?.currentProject, [context?.projectId, context?.currentProject])

  const [isLoadingRef] = useState({ current: false })

  // Set auth token on SDK when available from context
  useEffect(() => {
    if (context?.apiToken) {
      sdk.api.setAuthToken(context.apiToken)
    }
  }, [context?.apiToken, sdk])

  useEffect(() => {
    if (projectId && context?.apiToken) {
      sdk.setProject(projectId)

      if (!isLoadingRef.current) {
        isLoadingRef.current = true
        loadTree().finally(() => {
          isLoadingRef.current = false
        })
      }
    } else if (!projectId) {
      setLoading(false)
      setTree([])
    }
  }, [projectId, context?.apiToken])

  // Reload navigation tree when tab becomes visible again (handles
  // chapters created/reordered on another device while this tab was
  // in the background).
  useEffect(() => {
    let lastCheck = Date.now()

    function handleVisibilityChange() {
      if (document.visibilityState !== 'visible') return
      if (!projectId || !context?.apiToken) return
      // Throttle: skip if checked less than 10 seconds ago
      const now = Date.now()
      if (now - lastCheck < 10_000) return
      lastCheck = now

      if (!isLoadingRef.current) {
        isLoadingRef.current = true
        const scrollTop = treeContainerRef.current?.scrollTop ?? 0
        loadTree().finally(() => {
          isLoadingRef.current = false
          requestAnimationFrame(() => {
            if (treeContainerRef.current) {
              treeContainerRef.current.scrollTop = scrollTop
            }
          })
        })
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [projectId, context?.apiToken])

  // Listen for chapter color/POV/featured changes coming from the editor's
  // inline pill. Mirrors the local patch we do inside `patchChapter` so the
  // nav stripe and chips stay in sync without a reload.
  useEffect(() => {
    function handleChapterColorChanged(e: Event) {
      const detail = (e as CustomEvent).detail
      if (!detail?.entityId || !detail?.patch) return
      const patch = detail.patch as {
        pov_character_id?: string | null
        featured_character_ids?: string[]
        manual_color?: string | null
      }
      setTree(prev => {
        const apply = (nodes: TreeNode[]): TreeNode[] =>
          nodes.map(n => {
            if (n.id === detail.entityId) {
              const next: TreeNode = { ...n }
              if (patch.pov_character_id !== undefined) next.pov_character_id = patch.pov_character_id
              if (patch.featured_character_ids !== undefined) next.featured_character_ids = patch.featured_character_ids
              if (patch.manual_color !== undefined) next.manual_color = patch.manual_color
              return next
            }
            if (n.children) return { ...n, children: apply(n.children) }
            return n
          })
        return apply(prev)
      })
    }
    window.addEventListener('bobbinry:chapter-color-changed', handleChapterColorChanged)
    return () => window.removeEventListener('bobbinry:chapter-color-changed', handleChapterColorChanged)
  }, [])

  // Listen for entity updates (e.g. title changes from the editor)
  useEffect(() => {
    function handleEntityUpdated(e: Event) {
      const detail = (e as CustomEvent).detail
      if (!detail?.entityId || !detail?.changes?.title) return

      setTree(prev => {
        const updateNode = (nodes: TreeNode[]): TreeNode[] =>
          nodes.map(node => {
            if (node.id === detail.entityId) {
              return { ...node, title: detail.changes.title }
            }
            if (node.children) {
              return { ...node, children: updateNode(node.children) }
            }
            return node
          })
        return updateNode(prev)
      })
    }

    window.addEventListener('bobbinry:entity-updated', handleEntityUpdated)
    return () => window.removeEventListener('bobbinry:entity-updated', handleEntityUpdated)
  }, [])

  // Keep selectedNodeId ref in sync for auto-selection logic,
  // and scroll the selected node into view.
  useEffect(() => {
    selectedNodeIdRef.current = selectedNodeId
    selectionAnchorRef.current = selectedNodeId
    if (selectedNodeId && treeContainerRef.current) {
      requestAnimationFrame(() => {
        const el = treeContainerRef.current?.querySelector(
          `[data-node-id="${CSS.escape(selectedNodeId)}"]`
        )
        if (el) {
          el.scrollIntoView({ block: 'nearest' })
        }
      })
    }
  }, [selectedNodeId])

  // Reload the tree when the editor creates a chapter (Ctrl+Enter finish-
  // chapter gesture) so the new node appears in place and gets highlighted.
  useEffect(() => {
    function handleContentCreated(e: Event) {
      const detail = (e as CustomEvent).detail
      if (detail?.entityId) {
        selectedNodeIdRef.current = detail.entityId
        setSelectedNodeId(detail.entityId)
      }
      if (detail?.containerId) {
        setExpandedNodes(prev => new Set(prev).add(detail.containerId))
      }
      void loadTree()
    }

    window.addEventListener('bobbinry:content-created', handleContentCreated)
    return () => window.removeEventListener('bobbinry:content-created', handleContentCreated)
  }, [projectId, context?.apiToken])

  // Sync sidebar highlight with the actual view the router navigated to.
  useEffect(() => {
    function handleViewContextChange(e: Event) {
      const detail = (e as CustomEvent).detail
      if (detail?.entityId) {
        selectedNodeIdRef.current = detail.entityId
        setSelectedNodeId(detail.entityId)
      }
    }

    window.addEventListener('bobbinry:view-context-change', handleViewContextChange)
    return () => window.removeEventListener('bobbinry:view-context-change', handleViewContextChange)
  }, [])

  // Announce this panel's shortcuts to the shell's help overlay (?).
  useEffect(() => registerShortcuts('manuscript.navigation', [
    { keys: 'Alt+N', description: 'New chapter below the selected one', group: 'Manuscript' },
    { keys: 'Ctrl+Alt+N', description: 'New chapter at the bottom of the container', group: 'Manuscript' },
    { keys: 'Mod+Click', description: 'Add or remove an item from the selection', group: 'Manuscript' },
    { keys: 'Shift+Click', description: 'Select a range of items to drag together', group: 'Manuscript' },
  ]), [])

  // Global shortcuts: Alt+N creates content directly below the selection
  // (or inside a selected container); Ctrl+Alt+N appends at the bottom of the
  // selection's container. Checks e.code so the binding survives layouts
  // where Alt+N types a character.
  useEffect(() => {
    function handleGlobalKeyDown(e: KeyboardEvent) {
      // Shift excluded: Alt+Shift+N is Chrome's split-tab shortcut.
      if (!e.altKey || e.metaKey || e.shiftKey || e.code !== 'KeyN') return
      // Fires even while typing in the editor — finish a chapter, Alt+N,
      // keep writing. The exception: layouts where this combo composes a
      // character (macOS Option+N dead tilde, AltGr+N on some layouts)
      // report a key other than plain 'n', and there typing wins.
      if (e.key.toLowerCase() !== 'n') {
        const target = e.target as HTMLElement | null
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      }
      e.preventDefault()

      const selected = selectedNodeIdRef.current
      const node = selected ? findNodeInTree(tree, selected) : null
      if (!node) {
        createContent(null)
      } else if (node.nodeType === 'container') {
        // Selected a container — create content inside it
        createContent(node.id)
      } else if (e.ctrlKey) {
        // Ctrl+Alt+N — sibling at the bottom of the same container
        createContent(nodeParentMap.current.get(node.id) ?? null)
      } else {
        // Alt+N — insert directly below the selected chapter
        createContentBelow(node.id)
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [tree])

  async function loadCharacters() {
    if (!sdk) return
    try {
      const res = await sdk.entities.query({ collection: 'characters', limit: 1000 })
      const charsMap: CharactersById = new Map()
      for (const c of (res.data as any[]) ?? []) {
        if (!c?.id) continue
        charsMap.set(c.id, {
          id: c.id,
          name: typeof c.name === 'string' ? c.name : undefined,
          color: isPaletteToken(c.color) ? c.color : null,
        })
      }
      setCharactersById(charsMap)
    } catch {
      // Characters collection may not exist for this project — leave the map empty.
    }
  }

  // Refresh the characters lookup whenever the entities module reports a change
  // to the characters collection (e.g. the author sets a color in the character
  // editor). This keeps the chapter stripes and chips in sync without a reload.
  useEffect(() => {
    function handleEntitiesChanged(e: Event) {
      const detail = (e as CustomEvent).detail
      if (detail?.collection !== 'characters') return
      void loadCharacters()
    }
    window.addEventListener('bobbinry:entities-changed', handleEntitiesChanged)
    return () => window.removeEventListener('bobbinry:entities-changed', handleEntitiesChanged)
  }, [sdk])

  async function loadChapterNumbering() {
    // loadTree runs after every drag; the setting rarely changes, so don't
    // refetch it on each one.
    if (Date.now() - numberingFetchedAt.current < 30_000) return
    numberingFetchedAt.current = Date.now()
    try {
      const [userRes, projectRes] = await Promise.all([
        sdk.api.fetch('/users/me/manuscript-display-settings').then(r => (r.ok ? r.json() : null)),
        sdk.api.fetch(`/projects/${projectId}/manuscript-display-settings`).then(r => (r.ok ? r.json() : null)),
      ])
      setChapterNumbering(
        resolveDisplaySettings(
          sanitizeDisplaySettings(userRes?.settings),
          sanitizeDisplaySettings(projectRes?.settings),
        ).chapterNumbering,
      )
    } catch {
      // Numbering is cosmetic; keep whatever we last had.
    }
  }

  async function loadTree() {
    if (!sdk) return

    try {
      setLoading(true)

      void loadChapterNumbering()

      const [allContainers, allContent, allCharacters] = await Promise.all([
        sdk.entities.query({ collection: 'containers', limit: 1000 }),
        sdk.entities.query({ collection: 'content', limit: 1000 }),
        // Characters power the POV cascade — silently treat a missing
        // characters collection as "no characters available."
        sdk.entities.query({ collection: 'characters', limit: 1000 }).catch(() => ({ data: [] }))
      ])

      // Build characters lookup. Tolerant of older entities lacking a `color` field.
      const charsMap: CharactersById = new Map()
      for (const c of (allCharacters.data as any[]) ?? []) {
        if (!c?.id) continue
        const color = isPaletteToken(c.color) ? c.color : null
        charsMap.set(c.id, {
          id: c.id,
          name: typeof c.name === 'string' ? c.name : undefined,
          color,
        })
      }
      setCharactersById(charsMap)

      const containerMap = new Map<string, any>()
      const childrenMap = new Map<string, any[]>()
      const contentByContainer = new Map<string, any[]>()

      for (const container of allContainers.data as any[]) {
        containerMap.set(container.id, container)
        childrenMap.set(container.id, [])
      }

      for (const container of allContainers.data as any[]) {
        const parentId = container.parent_id || container.parentId || 'ROOT'
        if (!childrenMap.has(parentId)) {
          childrenMap.set(parentId, [])
        }
        childrenMap.get(parentId)!.push(container)
      }

      for (const content of allContent.data as any[]) {
        const containerId = content.containerId || content.container_id
        if (!contentByContainer.has(containerId)) {
          contentByContainer.set(containerId, [])
        }
        contentByContainer.get(containerId)!.push(content)
      }

      // Build parent map for drag-and-drop
      const parentMap = new Map<string, string | null>()

      function buildNode(container: any): TreeNode {
        const parentId = container.parent_id || container.parentId || null
        parentMap.set(container.id, parentId)

        const node: TreeNode = {
          id: container.id,
          title: container.title || 'Untitled',
          nodeType: 'container',
          type: container.type || 'folder',
          icon: container.icon,
          order: container.order || 0,
          children: [],
          parentId
        }

        const childContainers = (childrenMap.get(container.id) || [])
          .sort((a: any, b: any) => (a.order || 0) - (b.order || 0))
        for (const child of childContainers) {
          node.children!.push(buildNode(child))
        }

        const contentItems = (contentByContainer.get(container.id) || [])
          .sort((a: any, b: any) => (a.order || 0) - (b.order || 0))
        for (const content of contentItems) {
          parentMap.set(content.id, container.id)
          node.children!.push({
            id: content.id,
            title: content.title || 'Untitled',
            nodeType: 'content',
            type: content.type || 'scene',
            order: content.order || 0,
            parentId: container.id,
            pov_character_id: content.pov_character_id ?? null,
            featured_character_ids: Array.isArray(content.featured_character_ids)
              ? content.featured_character_ids
              : [],
            manual_color: content.manual_color ?? null,
            version: typeof content.version === 'number' ? content.version : undefined,
          })
        }

        // Sort all children together by order
        node.children!.sort((a, b) => a.order - b.order)

        return node
      }

      const rootContainers = (childrenMap.get('ROOT') || [])
        .sort((a: any, b: any) => (a.order || 0) - (b.order || 0))
      const treeData: TreeNode[] = rootContainers.map(buildNode)

      // Include root-level content (no container_id)
      const rootContent = (allContent.data as any[])
        .filter((c: any) => !c.containerId && !c.container_id)
        .sort((a: any, b: any) => (a.order || 0) - (b.order || 0))
      for (const content of rootContent) {
        parentMap.set(content.id, null)
        treeData.push({
          id: content.id,
          title: content.title || 'Untitled',
          nodeType: 'content',
          type: content.type || 'scene',
          order: content.order || 0,
          parentId: null,
          pov_character_id: content.pov_character_id ?? null,
          featured_character_ids: Array.isArray(content.featured_character_ids)
            ? content.featured_character_ids
            : [],
          manual_color: content.manual_color ?? null,
          version: typeof content.version === 'number' ? content.version : undefined,
        })
      }

      // Sort root level by order
      treeData.sort((a, b) => a.order - b.order)

      nodeParentMap.current = parentMap
      setTree(treeData)

      // Auto-select on initial load: prefer last-visited chapter from
      // localStorage, fall back to first content item in the tree.
      if (!hasAutoSelectedRef.current && treeData.length > 0) {
        hasAutoSelectedRef.current = true

        // Check if ViewRouter already restored a selection (e.g. from history state).
        // Also check window.history.state — on deep-link pages, ViewRouter writes
        // nav state to history synchronously before view-context-change fires, so
        // selectedNodeIdRef may still be null even though a chapter is targeted.
        const historyHasNav = typeof window !== 'undefined' && window.history.state?.entityId
        if (!selectedNodeIdRef.current && !historyHasNav) {
          // Try to restore the last-visited chapter from localStorage
          let targetNode: TreeNode | null = null
          try {
            const saved = localStorage.getItem(`bobbinry:lastNav:${projectId}`)
            if (saved) {
              const state = JSON.parse(saved)
              if (state?.entityId) {
                const findNode = (nodes: TreeNode[]): TreeNode | null => {
                  for (const node of nodes) {
                    if (node.id === state.entityId) return node
                    if (node.children) {
                      const found = findNode(node.children)
                      if (found) return found
                    }
                  }
                  return null
                }
                targetNode = findNode(treeData)
              }
            }
          } catch {}

          // Fall back to most recently updated content item
          if (!targetNode) {
            const contentIds = new Set<string>()
            const collectContentIds = (nodes: TreeNode[]) => {
              for (const node of nodes) {
                if (node.nodeType === 'content') contentIds.add(node.id)
                if (node.children) collectContentIds(node.children)
              }
            }
            collectContentIds(treeData)

            if (contentIds.size > 0) {
              let latestId: string | null = null
              let latestTime = ''
              for (const item of allContent.data as any[]) {
                if (!contentIds.has(item.id)) continue
                const updatedAt = item._meta?.updatedAt || item.updated_at || ''
                if (updatedAt > latestTime) {
                  latestTime = updatedAt
                  latestId = item.id
                }
              }
              if (latestId) {
                const findNode = (nodes: TreeNode[]): TreeNode | null => {
                  for (const node of nodes) {
                    if (node.id === latestId) return node
                    if (node.children) {
                      const found = findNode(node.children)
                      if (found) return found
                    }
                  }
                  return null
                }
                targetNode = findNode(treeData)
              }
            }
          }

          if (targetNode) {
            openNode(targetNode, { automatic: true })
          }
        }
      }

      const allNodeIds = new Set<string>()
      const collectIds = (nodes: TreeNode[]) => {
        nodes.forEach(node => {
          allNodeIds.add(node.id)
          if (node.children) collectIds(node.children)
        })
      }
      collectIds(treeData)
      const previouslyKnown = knownNodeIdsRef.current
      knownNodeIdsRef.current = allNodeIds
      setExpandedNodes(prev => reconcileExpanded(allNodeIds, previouslyKnown, prev))
      // Forget selected rows that no longer exist (deleted here or elsewhere).
      setMultiSelectedIds(prev => {
        const kept = new Set([...prev].filter(id => allNodeIds.has(id)))
        return kept.size === prev.size ? prev : kept
      })
    } catch (error) {
      console.error('[NavigationPanel] Failed to load tree:', error)
    } finally {
      setLoading(false)
    }
  }

  function toggleNode(nodeId: string) {
    setExpandedNodes(prev => {
      const next = new Set(prev)
      if (next.has(nodeId)) {
        next.delete(nodeId)
      } else {
        next.add(nodeId)
      }
      return next
    })
  }

  function handleNodeClick(node: TreeNode) {
    openNode(node)
  }

  /** `automatic`: opened on load, not chosen by the person, so an open panel stays put. */
  function openNode(node: TreeNode, { automatic = false } = {}) {
    setSelectedNodeId(node.id)

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('bobbinry:navigate', {
          detail: {
            entityType: node.nodeType === 'container' ? 'container' : 'content',
            entityId: node.id,
            bobbinId: 'manuscript',
            metadata: {
              type: node.type,
              parentId: node.parentId
            },
            ...(automatic ? { automatic: true } : {})
          }
        })
      )
    }
  }

  /**
   * Plain click opens the item. Ctrl/Cmd+click toggles a row in the selection
   * and Shift+click selects the visible range from the anchor, file-manager
   * style; neither navigates, so the open chapter stays put while picking.
   */
  function handleRowClick(e: React.MouseEvent, node: TreeNode) {
    if (e.shiftKey) {
      const range = rangeBetween(visibleIds(tree, expandedNodes), selectionAnchorRef.current, node.id)
      setMultiSelectedIds(new Set(range ?? [node.id]))
      if (!range) selectionAnchorRef.current = node.id
      return
    }

    if (e.metaKey || e.ctrlKey) {
      const open = selectedNodeIdRef.current
      setMultiSelectedIds(prev => {
        // Seed with the open item so Ctrl+click adds to it rather than starting over.
        const next = new Set(prev.size > 0 ? prev : open ? [open] : [])
        if (next.has(node.id)) next.delete(node.id)
        else next.add(node.id)
        return next
      })
      selectionAnchorRef.current = node.id
      return
    }

    clearMultiSelection()
    selectionAnchorRef.current = node.id
    handleNodeClick(node)
  }

  function clearMultiSelection() {
    setMultiSelectedIds(prev => (prev.size === 0 ? prev : new Set()))
  }

  async function createContainer(parentId: string | null = null) {
    try {
      const newContainer = await sdk.entities.create('containers', {
        title: 'New Container',
        type: 'folder',
        parent_id: parentId,
        order: Date.now(),
        icon: '📁',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }) as any

      await loadTree()

      if (parentId) {
        setExpandedNodes(prev => new Set(prev).add(parentId))
      }

      setSelectedNodeId(newContainer.id)
      setEditingNodeId(newContainer.id)
      setEditingValue('New Container')
    } catch (error) {
      console.error('Failed to create container:', error)
      setToast({ message: 'Failed to create container: ' + (error instanceof Error ? error.message : 'Unknown error'), variant: 'danger' })
    }
  }

  async function createContent(containerId: string | null = null, insertAfterId?: string) {
    try {
      const newContent = await sdk.entities.create('content', {
        title: 'New Content',
        type: 'scene',
        content_type: 'chapter',
        ...(containerId ? { container_id: containerId } : {}),
        // The server assigns the real order: append-at-end by default, or
        // directly after `insert_after` when provided.
        ...(insertAfterId ? { insert_after: insertAfterId } : {}),
        order: Date.now(),
        word_count: 0,
        status: 'draft',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }) as any

      await loadTree()
      if (containerId) {
        setExpandedNodes(prev => new Set(prev).add(containerId))
      }

      setSelectedNodeId(newContent.id)

      // Auto-navigate to the new content so the editor loads it
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('bobbinry:navigate', {
            detail: {
              entityType: 'content',
              entityId: newContent.id,
              bobbinId: 'manuscript',
              metadata: {
                type: 'scene',
                parentId: containerId,
                focusTitle: true
              }
            }
          })
        )
      }
    } catch (error) {
      console.error('Failed to create content:', error)
      setToast({ message: 'Failed to create content: ' + (error instanceof Error ? error.message : 'Unknown error'), variant: 'danger' })
    }
  }

  /**
   * Create a new chapter directly below an existing one, in the same
   * container, instead of at the bottom of the tree.
   */
  async function createContentBelow(targetId: string) {
    const containerId = nodeParentMap.current.get(targetId) ?? null
    await createContent(containerId, targetId)
  }

  useEffect(() => {
    if (editingNodeId) renameDoneRef.current = false
  }, [editingNodeId])

  /** Put keyboard focus back on a row after the tree around it was rebuilt. */
  function focusRow(nodeId: string) {
    requestAnimationFrame(() => {
      treeContainerRef.current
        ?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(nodeId)}"] [data-row-open]`)
        ?.focus()
    })
  }

  async function handleRename(nodeId: string, nodeType: 'container' | 'content', newTitle: string) {
    if (renameDoneRef.current) return
    renameDoneRef.current = true
    if (!newTitle.trim()) {
      setEditingNodeId(null)
      return
    }

    try {
      const collection = nodeType === 'container' ? 'containers' : 'content'

      const result = await sdk.entities.update(collection, nodeId, {
        title: newTitle.trim(),
        updated_at: new Date().toISOString()
      }) as any

      // Dispatch version + title events before loadTree so the editor
      // picks up the new version before any visibility-change poll fires.
      const newVersion = result?._meta?.version
      if (newVersion != null) {
        window.dispatchEvent(
          new CustomEvent('bobbinry:entity-version-changed', {
            detail: { entityId: nodeId, version: newVersion, previousVersion: newVersion - 1 }
          })
        )
      }
      window.dispatchEvent(
        new CustomEvent('bobbinry:entity-updated', {
          detail: {
            collection,
            entityId: nodeId,
            changes: { title: newTitle.trim() }
          }
        })
      )

      await loadTree()
      setEditingNodeId(null)
    } catch (error) {
      renameDoneRef.current = false
      console.error('Failed to rename:', error)
      setToast({ message: 'Failed to rename: ' + (error instanceof Error ? error.message : 'Unknown error'), variant: 'danger' })
    }
  }

  function handleDelete(nodeId: string, nodeType: 'container' | 'content') {
    setPendingDelete({ nodeId, nodeType })
  }

  async function confirmDelete() {
    const target = pendingDelete
    if (!target) return
    setPendingDelete(null)
    const collection = target.nodeType === 'container' ? 'containers' : 'content'

    try {
      // Server now handles cascade delete for containers
      await sdk.entities.delete(collection, target.nodeId)

      await loadTree()
      setContextMenu(null)

      if (selectedNodeId === target.nodeId) {
        setSelectedNodeId(null)
      }
      // The row that had focus is gone.
      requestAnimationFrame(() => treeContainerRef.current?.focus())
    } catch (error) {
      console.error('Failed to delete:', error)
      setToast({ message: 'Failed to delete: ' + (error instanceof Error ? error.message : 'Unknown error'), variant: 'danger' })
    }
  }

  // ============================================
  // DRAG AND DROP — supports both reorder & move
  // ============================================

  function handleDragStart(e: React.DragEvent, node: TreeNode) {
    e.stopPropagation()
    // Grabbing a row inside a multi-selection carries the whole selection;
    // grabbing any other row carries just that row.
    const items: DraggedItem[] = multiSelectedIds.size > 1 && multiSelectedIds.has(node.id)
      ? topLevelSelection(tree, multiSelectedIds).map(n => ({ id: n.id, nodeType: n.nodeType }))
      : [{ id: node.id, nodeType: node.nodeType }]
    setDraggedNodes(items)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', node.id)
    if (items.length > 1) setDragBadge(e, items.length)
  }

  function isDescendantOf(nodeId: string, ancestorId: string): boolean {
    let current = nodeParentMap.current.get(nodeId) ?? null
    while (current) {
      if (current === ancestorId) return true
      current = nodeParentMap.current.get(current) ?? null
    }
    return false
  }

  /** A row can't take a drop from itself, or from a container it sits inside. */
  function canDropOn(nodeId: string): boolean {
    if (!draggedNodes) return false
    return !draggedNodes.some(item =>
      item.id === nodeId || (item.nodeType === 'container' && isDescendantOf(nodeId, item.id))
    )
  }

  /** Re-parent items, appending them to the end of `parentId` in their given order. */
  function moveItemsTo(items: DraggedItem[], parentId: string | null) {
    const base = Date.now()
    return Promise.all(items.map((item, i) => {
      const collection = item.nodeType === 'container' ? 'containers' : 'content'
      const field = item.nodeType === 'container' ? 'parent_id' : 'container_id'
      return sdk.entities.update(collection, item.id, {
        [field]: parentId,
        order: base + i, // place at end
        updated_at: new Date().toISOString()
      }).then(result => broadcastVersionChange(item.id, result))
    }))
  }

  function handleDragOverNode(e: React.DragEvent, nodeId: string, isContainer: boolean) {
    e.preventDefault()
    e.stopPropagation()

    if (!canDropOn(nodeId)) {
      setDropTarget(null)
      return
    }

    e.dataTransfer.dropEffect = 'move'

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const y = e.clientY - rect.top
    const height = rect.height

    if (isContainer) {
      // For containers: top 25% = before, bottom 25% = after, middle = inside
      if (y < height * 0.25) {
        setDropTarget({ nodeId, position: 'before' })
      } else if (y > height * 0.75) {
        setDropTarget({ nodeId, position: 'after' })
      } else {
        setDropTarget({ nodeId, position: 'inside' })
      }
    } else {
      // For content: top half = before, bottom half = after
      if (y < height * 0.5) {
        setDropTarget({ nodeId, position: 'before' })
      } else {
        setDropTarget({ nodeId, position: 'after' })
      }
    }
  }

  function handleDragLeaveNode(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    // Only clear if leaving the actual element (not entering a child)
    const related = e.relatedTarget as HTMLElement | null
    if (!related || !e.currentTarget.contains(related)) {
      setDropTarget(null)
    }
  }

  /** Find siblings of a node by looking up its parent in the tree */
  function findSiblings(parentId: string | null): TreeNode[] {
    if (!parentId) {
      return tree // root containers
    }
    const findInTree = (nodes: TreeNode[]): TreeNode[] | null => {
      for (const node of nodes) {
        if (node.id === parentId && node.children) {
          return node.children
        }
        if (node.children) {
          const found = findInTree(node.children)
          if (found) return found
        }
      }
      return null
    }
    return findInTree(tree) || []
  }

  async function handleDropOnNode(e: React.DragEvent, targetId: string, targetIsContainer: boolean) {
    e.preventDefault()
    e.stopPropagation()

    const items = draggedNodes
    if (!items || !dropTarget || !canDropOn(targetId)) {
      setDraggedNodes(null)
      setDropTarget(null)
      return
    }

    const { position } = dropTarget

    try {
      if (position === 'inside' && targetIsContainer) {
        await moveItemsTo(items, targetId)
        await loadTree()
        setExpandedNodes(prev => new Set(prev).add(targetId))
      } else {
        // Reorder: insert before/after the target
        await performReorder(items, targetId, position as 'before' | 'after')
      }
    } catch (error) {
      console.error('Failed to drop:', error)
      setToast({ message: 'Failed to move item: ' + (error instanceof Error ? error.message : 'Unknown error'), variant: 'danger' })
      // Part of a multi-item move may have landed; show what actually happened.
      void loadTree()
    } finally {
      setDraggedNodes(null)
      setDropTarget(null)
    }
  }

  async function performReorder(
    items: DraggedItem[],
    targetId: string,
    position: 'before' | 'after'
  ) {
    const targetParentId = nodeParentMap.current.get(targetId) ?? null
    const siblingIds = findSiblings(targetParentId).map(s => s.id)
    const movedIds = items.map(item => item.id)
    const moved = new Set(movedIds)
    const ordered = reorderWithBlock(siblingIds, movedIds, targetId, position)

    // Persist: update parent and order for all items at the target level.
    // An item arriving from another container gets its parent change and order
    // in one update, to avoid two concurrent updates hitting the server's
    // version check.
    const updates: Promise<any>[] = []

    for (let i = 0; i < ordered.length; i++) {
      const nodeId = ordered[i]!
      const node = findNodeById(nodeId)
      if (!node) continue
      const collection = node.nodeType === 'container' ? 'containers' : 'content'
      const changesParent = moved.has(nodeId) && (nodeParentMap.current.get(nodeId) ?? null) !== targetParentId

      if (changesParent) {
        const field = node.nodeType === 'container' ? 'parent_id' : 'container_id'
        updates.push(
          sdk.entities.update(collection, nodeId, {
            [field]: targetParentId,
            order: (i + 1) * 100,
            updated_at: new Date().toISOString()
          }).then(result => broadcastVersionChange(nodeId, result))
        )
      } else {
        updates.push(
          sdk.entities.update(collection, nodeId, {
            order: (i + 1) * 100,
            updated_at: new Date().toISOString()
          }).then(result => broadcastVersionChange(nodeId, result))
        )
      }
    }

    await Promise.all(updates)
    await loadTree()

    if (targetParentId) {
      setExpandedNodes(prev => new Set(prev).add(targetParentId))
    }
  }

  /** Move up / Move down: the keyboard and touch form of a drag, saved the same way. */
  async function moveByStep(nodeId: string, step: -1 | 1) {
    const siblings = findSiblings(nodeParentMap.current.get(nodeId) ?? null)
    const index = siblings.findIndex(s => s.id === nodeId)
    const node = siblings[index]
    const target = siblings[index + step]
    if (!node || !target) return
    await runMove(node, `Moved ${node.title} ${step < 0 ? 'up' : 'down'}`, () =>
      performReorder([{ id: node.id, nodeType: node.nodeType }], target.id, step < 0 ? 'before' : 'after'))
  }

  /** The keyboard and touch form of dropping a row on a folder (or on the root). */
  async function moveIntoContainer(nodeId: string, parentId: string | null) {
    const node = findNodeById(nodeId)
    if (!node) return
    const parentTitle = parentId ? findNodeById(parentId)?.title : 'the top level'
    await runMove(node, `Moved ${node.title} to ${parentTitle}`, async () => {
      await moveItemsTo([{ id: node.id, nodeType: node.nodeType }], parentId)
      await loadTree()
      if (parentId) setExpandedNodes(prev => new Set(prev).add(parentId))
    })
  }

  async function runMove(node: TreeNode, done: string, move: () => Promise<void>) {
    if (movingRef.current) return
    movingRef.current = true
    try {
      await move()
      setAnnouncement(done)
    } catch (error) {
      console.error('Failed to move:', error)
      setToast({ message: 'Failed to move item: ' + (error instanceof Error ? error.message : 'Unknown error'), variant: 'danger' })
      await loadTree()
    } finally {
      movingRef.current = false
      focusRow(node.id)
    }
  }

  function findNodeById(nodeId: string): TreeNode | null {
    const search = (nodes: TreeNode[]): TreeNode | null => {
      for (const node of nodes) {
        if (node.id === nodeId) return node
        if (node.children) {
          const found = search(node.children)
          if (found) return found
        }
      }
      return null
    }
    return search(tree)
  }

  function handleDropOnRoot(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()

    if (!draggedNodes) return

    // Move the dragged items to root level
    moveItemsTo(draggedNodes, null)
      .then(() => loadTree())
      .catch(error => {
        console.error('Failed to move to root:', error)
        void loadTree()
      })

    setDraggedNodes(null)
    setDropTarget(null)
  }

  function handleDragEnd() {
    setDraggedNodes(null)
    setDropTarget(null)
  }

  function openRowMenu(x: number, y: number, nodeId: string, nodeType: 'container' | 'content') {
    setContextMenu({ x, y, nodeId, nodeType })
    setContextMenuView('main')
  }

  function handleContextMenu(e: React.MouseEvent, nodeId: string, nodeType: 'container' | 'content') {
    e.preventDefault()
    e.stopPropagation()
    openRowMenu(e.clientX, e.clientY, nodeId, nodeType)
  }

  function closeContextMenu() {
    setContextMenu(null)
    setContextMenuView('main')
  }

  /**
   * Patch a chapter's color/POV/featured fields on the server, then mirror the
   * change into local tree state so the UI updates without a full reload.
   * Tolerates a missing version (server applies the update without optimistic locking).
   */
  async function patchChapter(
    nodeId: string,
    patch: { pov_character_id?: string | null; featured_character_ids?: string[]; manual_color?: string | null }
  ) {
    const node = findNodeInTree(tree, nodeId)
    if (!node) return
    try {
      const updated = await sdk.entities.update('content', nodeId, patch, node.version)
      const nextVersion =
        typeof (updated as any)?._meta?.version === 'number' ? (updated as any)._meta.version : (node.version ?? 0) + 1
      setTree(prev => {
        const apply = (nodes: TreeNode[]): TreeNode[] =>
          nodes.map(n => {
            if (n.id === nodeId) {
              const next: TreeNode = { ...n, version: nextVersion }
              if (patch.pov_character_id !== undefined) next.pov_character_id = patch.pov_character_id
              if (patch.featured_character_ids !== undefined) next.featured_character_ids = patch.featured_character_ids
              if (patch.manual_color !== undefined) next.manual_color = patch.manual_color
              return next
            }
            if (n.children) return { ...n, children: apply(n.children) }
            return n
          })
        return apply(prev)
      })
      // Notify the editor view (and any other listeners) so its stripe updates
      // without requiring a chapter reload.
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('bobbinry:chapter-color-changed', {
            detail: { entityId: nodeId, patch },
          }),
        )
        window.dispatchEvent(
          new CustomEvent('bobbinry:entity-version-changed', {
            detail: { entityId: nodeId, version: nextVersion, previousVersion: nextVersion - 1 },
          }),
        )
      }
    } catch (err) {
      console.error('[NavigationPanel] Failed to update chapter color fields:', err)
      setToast({ message: 'Could not save chapter color', variant: 'danger' })
    }
  }

  function renderNode(node: TreeNode, depth: number = 0): React.JSX.Element {
    const isExpanded = expandedNodes.has(node.id)
    const hasChildren = node.children && node.children.length > 0
    const isSelected = selectedNodeId === node.id
    const isMultiSelected = multiSelectedIds.has(node.id)
    const isContainer = node.nodeType === 'container'
    const isEditing = editingNodeId === node.id
    const isDragging = draggedNodes?.some(item => item.id === node.id) ?? false

    const isDropBefore = dropTarget?.nodeId === node.id && dropTarget.position === 'before'
    const isDropAfter = dropTarget?.nodeId === node.id && dropTarget.position === 'after'
    const isDropInside = dropTarget?.nodeId === node.id && dropTarget.position === 'inside'

    const rowBackground = isDropInside
      ? 'bg-blue-100 ring-1 ring-inset ring-blue-500 dark:bg-blue-900/60'
      : isMultiSelected
        ? 'bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/50'
        : `hover:bg-gray-100 dark:hover:bg-gray-700 ${isSelected ? 'bg-gray-100 dark:bg-gray-700' : ''}`

    // Chapter color cascade: manual_color → POV character color → none.
    const colorToken = isContainer ? null : resolveChapterColor(node, charactersById)
    const colorClasses = paletteClasses(colorToken)
    const featuredCharacters = isContainer ? [] : resolveFeaturedCharacters(node, charactersById)
    // What the icon colour and the chips show, in words.
    const povName = node.pov_character_id ? charactersById.get(node.pov_character_id)?.name : undefined
    const manualColor = isPaletteToken(node.manual_color) ? paletteClasses(node.manual_color)?.label : undefined
    const status = [
      manualColor && `Color: ${manualColor}`,
      povName && `Point of view: ${povName}`,
      featuredCharacters.length > 0 && `Featured: ${featuredCharacters.map(c => c.name ?? 'Unnamed').join(', ')}`,
      isMultiSelected && 'Selected',
    ].filter(Boolean).join('. ')
    const menuOpen = contextMenu?.nodeId === node.id

    return (
      <div key={node.id}>
        {/* Drop indicator line — before */}
        {isDropBefore && (
          <div
            className="h-0.5 bg-blue-400 mx-2 rounded-full"
            style={{ marginLeft: `${depth * 16 + 8}px` }}
          />
        )}

        {/* The buttons inside are the controls; the row takes their clicks and the drag. */}
        <div
          data-node-id={node.id}
          draggable={!isEditing}
          onDragStart={(e) => handleDragStart(e, node)}
          onDragOver={(e) => handleDragOverNode(e, node.id, isContainer)}
          onDragLeave={handleDragLeaveNode}
          onDrop={(e) => handleDropOnNode(e, node.id, isContainer)}
          onDragEnd={handleDragEnd}
          onClick={(e) => {
            if (!isEditing) handleRowClick(e, node)
          }}
          className={`group relative pr-1 cursor-pointer text-sm flex items-center gap-1.5 max-lg:min-h-10 ${isEditing ? 'py-1' : 'select-none'} ${rowBackground} ${isDragging ? 'opacity-40' : ''}`}
          style={{ paddingLeft: `${depth * 16 + 8}px` }}
          onContextMenu={(e) => handleContextMenu(e, node.id, node.nodeType)}
        >
          {colorClasses && (
            <span
              aria-hidden
              className={`absolute top-1 bottom-1 w-[3px] rounded-r-sm pointer-events-none ${colorClasses.stripe}`}
              style={{ left: `${depth * 16}px` }}
            />
          )}

          {hasChildren ? (
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-label={`Contents of ${node.title}`}
              className={`flex w-3 flex-shrink-0 items-center justify-center self-stretch rounded text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 max-lg:w-7 ${focusRing}`}
              onClick={(e) => {
                e.stopPropagation()
                toggleNode(node.id)
              }}
            >
              <ChevronRightIcon className={`h-3 w-3 ${isExpanded ? 'rotate-90' : ''}`} />
            </button>
          ) : (
            <span className="w-3 flex-shrink-0 max-lg:w-7" />
          )}

          {isEditing ? (
            <input
              type="text"
              aria-label="Title"
              value={editingValue}
              onChange={(e) => setEditingValue(e.target.value)}
              onBlur={() => handleRename(node.id, node.nodeType, editingValue)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  handleRename(node.id, node.nodeType, editingValue).then(() => focusRow(node.id))
                } else if (e.key === 'Escape') {
                  e.stopPropagation()
                  renameDoneRef.current = true
                  setEditingNodeId(null)
                  focusRow(node.id)
                }
              }}
              autoFocus
              onFocus={(e) => e.target.select()}
              className="min-w-0 flex-1 px-1 py-0.5 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded text-gray-900 dark:text-gray-100"
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <button
              type="button"
              data-row-open
              aria-current={isSelected ? 'page' : undefined}
              className={`flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded py-1 text-left cursor-pointer ${focusRing}`}
            >
              <span className={`flex-shrink-0 ${colorClasses?.iconText ?? 'text-gray-500 dark:text-gray-400'}`}>
                <NodeIcon icon={node.icon} isContainer={isContainer} />
              </span>
              <span className="min-w-0 flex-1 text-gray-800 dark:text-gray-200 truncate">
                {chapterNumbers.has(node.id) && (
                  <span
                    className="mr-1 tabular-nums text-gray-500 dark:text-gray-400"
                    title="Automatic chapter number (Project settings → Manuscript Display)"
                  >
                    {chapterNumbers.get(node.id)}.
                  </span>
                )}
                <span className="font-story">
                  {chapterNumbers.has(node.id) ? stripManualChapterNumber(node.title) : node.title}
                </span>
              </span>
              {featuredCharacters.length > 0 && (
                <FeaturedChips characters={featuredCharacters} />
              )}
              {status && <span className="sr-only">. {status}</span>}
            </button>
          )}

          {!isEditing && (
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Actions for ${node.title}`}
              title="Actions"
              onClick={(e) => {
                e.stopPropagation()
                if (menuOpen) return closeContextMenu()
                const box = e.currentTarget.getBoundingClientRect()
                openRowMenu(box.left, box.bottom + 2, node.id, node.nodeType)
              }}
              className={`flex flex-shrink-0 items-center justify-center self-stretch overflow-hidden rounded text-gray-500 hover:bg-gray-200 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-600 dark:hover:text-gray-100 max-lg:w-9 pointer-coarse:w-9 ${focusRing} ${
                menuOpen ? 'w-6' : 'w-0 group-hover:w-6 group-has-[:focus-visible]:w-6'
              }`}
            >
              <MoreIcon />
            </button>
          )}
        </div>

        {/* Drop indicator line — after (only when no expanded children) */}
        {isDropAfter && (!hasChildren || !isExpanded) && (
          <div
            className="h-0.5 bg-blue-400 mx-2 rounded-full"
            style={{ marginLeft: `${depth * 16 + 8}px` }}
          />
        )}

        {hasChildren && isExpanded && (
          <>
            {node.children!.map(child => renderNode(child, depth + 1))}
            {/* Drop indicator after last child */}
            {isDropAfter && (
              <div
                className="h-0.5 bg-blue-400 mx-2 rounded-full"
                style={{ marginLeft: `${(depth + 1) * 16 + 8}px` }}
              />
            )}
          </>
        )}
      </div>
    )
  }

  // Only the first load replaces the tree: a reload keeps the rows (and focus) in place.
  if (loading && tree.length === 0) {
    return (
      <div className="p-4 text-center text-sm text-gray-500 dark:text-gray-400">
        <div className="animate-pulse">Loading...</div>
      </div>
    )
  }

  if (!projectId) {
    return (
      <div className="p-4 text-center text-sm text-gray-500 dark:text-gray-400">
        No project selected
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-white dark:bg-gray-800">
      <PanelActions>
        <PanelIconButton
          onClick={() => {
            setSelectedNodeId(null)
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('bobbinry:navigate', {
                  detail: {
                    entityType: 'container',
                    entityId: 'ROOT',
                    bobbinId: 'manuscript',
                    metadata: { type: 'root' }
                  }
                })
              )
            }
          }}
          title="View entire manuscript"
          aria-label="View entire manuscript"
        >
          <HomeIcon />
        </PanelIconButton>
        <PanelIconButton
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            setCreateMenu(open => (open ? null : { x: box.left, y: box.bottom + 4 }))
          }}
          title="Create new item (Alt+N)"
          aria-label="Create new item"
          aria-haspopup="menu"
          aria-expanded={createMenu !== null}
        >
          <PlusIcon />
        </PanelIconButton>
        <PanelIconButton onClick={loadTree} title="Refresh" aria-label="Refresh">
          <RefreshIcon />
        </PanelIconButton>
      </PanelActions>
      {createMenu && (
        <Menu at={createMenu} label="Create" onClose={() => setCreateMenu(null)}>
          <MenuItem onSelect={() => createContainer(null)}>
            <FolderIcon /> New container
          </MenuItem>
          <MenuItem onSelect={() => createContent(null)}>
            <DocumentIcon /> New content
          </MenuItem>
        </Menu>
      )}
      <div role="status" className="sr-only">{announcement}</div>

      <div className="px-2 pt-2 pb-1">
        <div className="relative">
          <svg className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500 dark:text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.4-4.4" />
          </svg>
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter manuscript…"
            aria-label="Filter manuscript items"
            className="w-full rounded-md border border-gray-200 bg-white py-1 pl-7 pr-7 text-xs max-lg:min-h-10 max-lg:text-base text-gray-700 placeholder-gray-500 outline-none focus:border-blue-400 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 dark:placeholder-gray-400 dark:focus:border-blue-500"
          />
          {filterQuery && (
            <button
              onClick={() => setFilterQuery('')}
              title="Clear filter"
              aria-label="Clear filter"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 max-lg:right-0 max-lg:p-3.5 text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
            >
              <CloseIcon className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {filterQuery.trim() ? (
        <div className="flex-1 overflow-y-auto">
          {filterMatches.length === 0 ? (
            <div className="p-4 text-center text-sm text-gray-500 dark:text-gray-400">
              No matches for &ldquo;{filterQuery.trim()}&rdquo;
            </div>
          ) : (
            filterMatches.map(({ node, path }) => (
              <button
                key={node.id}
                onClick={() => handleNodeClick(node)}
                aria-current={selectedNodeId === node.id ? 'page' : undefined}
                className={`flex w-full items-center gap-2 px-3 py-1.5 max-lg:min-h-10 text-left ${focusRing} transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/50 ${
                  selectedNodeId === node.id ? 'bg-gray-100 dark:bg-gray-700' : ''
                }`}
              >
                <span className="shrink-0 text-gray-500 dark:text-gray-400">
                  <NodeIcon icon={node.icon} isContainer={node.nodeType === 'container'} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-gray-800 dark:text-gray-100">
                    {chapterNumbers.has(node.id) && (
                      <span className="mr-1 tabular-nums text-gray-500 dark:text-gray-400">{chapterNumbers.get(node.id)}.</span>
                    )}
                    <span className="font-story">{chapterNumbers.has(node.id) ? stripManualChapterNumber(node.title) : node.title}</span>
                  </span>
                  {path && (
                    <span className="block truncate text-[11px] text-gray-500 dark:text-gray-400">{path}</span>
                  )}
                </span>
              </button>
            ))
          )}
        </div>
      ) : (
      <div
        ref={treeContainerRef}
        tabIndex={-1}
        className="flex-1 overflow-y-auto outline-none"
        onKeyDown={(e) => {
          if (e.key === 'Escape') clearMultiSelection()
        }}
        onDragOver={(e) => {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }}
        onDrop={handleDropOnRoot}
      >
        {tree.length === 0 ? (
          <div className="p-4 text-center text-sm text-gray-500 dark:text-gray-400">
            <div className="mb-3">No content yet</div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={() => createContainer(null)}
                className={`inline-flex min-h-10 items-center gap-1.5 px-3 py-1.5 text-xs bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded lg:min-h-0 ${focusRing}`}
              >
                <FolderIcon /> New container
              </button>
              <button
                onClick={() => createContent(null)}
                className={`inline-flex min-h-10 items-center gap-1.5 px-3 py-1.5 text-xs bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded lg:min-h-0 ${focusRing}`}
              >
                <DocumentIcon /> New content
              </button>
            </div>
          </div>
        ) : (
          tree.map(node => renderNode(node))
        )}
      </div>
      )}

      {multiSelectedIds.size > 1 && !filterQuery.trim() && (
        <div className="flex items-center justify-between gap-2 border-t border-gray-200 dark:border-gray-700 px-3 py-1.5 text-xs text-gray-600 dark:text-gray-300">
          <span>{multiSelectedIds.size} selected · drag to move</span>
          <button
            onClick={clearMultiSelection}
            className="text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200"
          >
            Clear
          </button>
        </div>
      )}

      {contextMenu && (() => {
        const menuNodeId = contextMenu.nodeId
        const menuNodeType = contextMenu.nodeType
        const isContainer = menuNodeType === 'container'
        const node = findNodeInTree(tree, menuNodeId)
        if (!node) return null
        const characterList: CharacterColorRef[] = Array.from(charactersById.values()).sort((a, b) =>
          (a.name ?? '').localeCompare(b.name ?? ''),
        )
        const parentId = nodeParentMap.current.get(menuNodeId) ?? null
        const siblings = findSiblings(parentId)
        const index = siblings.findIndex(s => s.id === menuNodeId)
        const at = { x: contextMenu.x, y: contextMenu.y }
        const menu = (label: string, children: React.ReactNode) => (
          <Menu at={at} label={label} page={contextMenuView} onClose={closeContextMenu}>
            {children}
          </Menu>
        )
        const back = (label: string) => (
          <>
            <MenuItem keepOpen onSelect={() => setContextMenuView('main')} aria-label={`Back from ${label}`}>
              <ChevronLeftIcon /> {label}
            </MenuItem>
            <MenuSeparator />
          </>
        )
        const submenu = (view: typeof contextMenuView, label: string) => (
          <MenuItem keepOpen onSelect={() => setContextMenuView(view)} aria-haspopup="menu">
            <span className="flex-1">{label}</span>
            <ChevronRightIcon />
          </MenuItem>
        )
        const hint = 'px-3 py-2 text-xs text-gray-500 dark:text-gray-400'
        const swatch = (color: CharacterColorRef['color']) =>
          <span aria-hidden className={`h-3 w-3 flex-shrink-0 rounded-full ${paletteClasses(color)?.swatchBg ?? 'bg-gray-300 dark:bg-gray-600'}`} />

        // ------------------------------- POV submenu -------------------------------
        if (!isContainer && contextMenuView === 'pov') {
          const currentPov = node.pov_character_id ?? null
          return menu('Set POV character', (
            <>
              {back('Set POV character')}
              <MenuItem role="menuitemradio" aria-checked={currentPov === null} onSelect={() => void patchChapter(menuNodeId, { pov_character_id: null })}>
                <span aria-hidden className="h-3 w-3 rounded-full border border-gray-300 dark:border-gray-600" />
                <span className="flex-1 italic">None</span>
                {currentPov === null && <CheckIcon />}
              </MenuItem>
              {characterList.length === 0 && <div className={hint}>No characters yet</div>}
              {characterList.map(char => (
                <MenuItem
                  key={char.id}
                  role="menuitemradio"
                  aria-checked={char.id === currentPov}
                  onSelect={() => void patchChapter(menuNodeId, { pov_character_id: char.id, manual_color: null })}
                >
                  {swatch(char.color)}
                  <span className="flex-1 truncate">{char.name ?? 'Unnamed'}</span>
                  {char.id === currentPov && <CheckIcon />}
                </MenuItem>
              ))}
            </>
          ))
        }

        // ---------------------------- Featured submenu ----------------------------
        if (!isContainer && contextMenuView === 'featured') {
          const featured = new Set(node.featured_character_ids ?? [])
          return menu('Featured characters', (
            <>
              {back('Featured characters')}
              {characterList.length === 0 && <div className={hint}>No characters yet</div>}
              {characterList.map(char => {
                const isOn = featured.has(char.id)
                return (
                  <MenuItem
                    key={char.id}
                    keepOpen
                    role="menuitemcheckbox"
                    aria-checked={isOn}
                    onSelect={() => {
                      const next = new Set(featured)
                      if (isOn) next.delete(char.id)
                      else next.add(char.id)
                      void patchChapter(menuNodeId, { featured_character_ids: Array.from(next) })
                    }}
                  >
                    <span aria-hidden className={`inline-flex items-center justify-center h-3.5 w-3.5 rounded border ${isOn ? 'bg-gray-900 dark:bg-gray-100 border-gray-900 dark:border-gray-100 text-white dark:text-gray-900' : 'border-gray-400 dark:border-gray-500'}`}>
                      {isOn && <CheckIcon className="h-3 w-3" />}
                    </span>
                    {swatch(char.color)}
                    <span className="truncate flex-1">{char.name ?? 'Unnamed'}</span>
                  </MenuItem>
                )
              })}
              <MenuSeparator />
              <MenuItem onSelect={() => {}}>Done</MenuItem>
            </>
          ))
        }

        // ----------------------------- Color submenu -----------------------------
        if (!isContainer && contextMenuView === 'color') {
          const current = isPaletteToken(node.manual_color) ? node.manual_color : null
          return menu('Custom color', (
            <>
              {back('Custom color')}
              <div className={hint}>Overrides POV character color.</div>
              <div className="px-2 pb-2 grid grid-cols-6 gap-1 max-lg:grid-cols-5">
                {PALETTE_TOKENS.map(token => {
                  const cls = paletteClasses(token)
                  if (!cls) return null
                  const isCurrent = token === current
                  return (
                    <button
                      key={token}
                      type="button"
                      role="menuitemradio"
                      tabIndex={-1}
                      aria-checked={isCurrent}
                      aria-label={cls.label}
                      title={cls.label}
                      onClick={() => {
                        void patchChapter(menuNodeId, { manual_color: token })
                        closeContextMenu()
                      }}
                      className={`h-6 w-6 max-lg:h-9 max-lg:w-9 cursor-pointer rounded-full ${cls.swatchBg} ring-offset-2 ring-offset-white dark:ring-offset-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isCurrent ? 'ring-2 ring-gray-900 dark:ring-gray-100' : 'hover:ring-2 hover:ring-gray-300 dark:hover:ring-gray-500'}`}
                    />
                  )
                })}
              </div>
              <MenuSeparator />
              <MenuItem onSelect={() => void patchChapter(menuNodeId, { manual_color: null })}>Clear custom color</MenuItem>
            </>
          ))
        }

        // ------------------------------- Move submenu ------------------------------
        const folders: { id: string | null; title: string; depth: number }[] = [{ id: null, title: 'Top level', depth: 0 }]
        const collect = (nodes: TreeNode[], depth: number) => {
          for (const n of nodes) {
            // A folder can't move into itself or anything inside it.
            if (n.nodeType !== 'container' || n.id === menuNodeId) continue
            folders.push({ id: n.id, title: n.title, depth })
            collect(n.children ?? [], depth + 1)
          }
        }
        collect(tree, 0)
        const destinations = folders.filter(f => f.id !== parentId)

        if (contextMenuView === 'move') {
          return menu('Move to', (
            <>
              {back('Move to')}
              {destinations.map(folder => (
                <MenuItem key={folder.id ?? 'root'} onSelect={() => void moveIntoContainer(menuNodeId, folder.id)}>
                  <span className="flex min-w-0 items-center gap-2" style={{ paddingLeft: `${folder.depth * 12}px` }}>
                    <FolderIcon className="h-4 w-4 flex-shrink-0" />
                    <span className="truncate">{folder.title}</span>
                  </span>
                </MenuItem>
              ))}
            </>
          ))
        }

        // ------------------------------- Main menu -------------------------------
        return menu(`Actions for ${node.title}`, (
          <>
            {isContainer && (
              <>
                <MenuItem onSelect={() => createContainer(menuNodeId)}>
                  <FolderIcon /> Add container
                </MenuItem>
                <MenuItem onSelect={() => createContent(menuNodeId)}>
                  <DocumentIcon /> Add content
                </MenuItem>
                <MenuSeparator />
              </>
            )}
            {!isContainer && (
              <>
                <MenuItem onSelect={() => void createContentBelow(menuNodeId)}>
                  <span className="flex-1">Add content below</span>
                  <span className="text-xs text-gray-500 dark:text-gray-400">Alt+N</span>
                </MenuItem>
                <MenuSeparator />
                {submenu('pov', 'Set POV character')}
                {submenu('featured', 'Featured characters')}
                {submenu('color', 'Custom color')}
                <MenuSeparator />
              </>
            )}
            <MenuItem disabled={index <= 0} onSelect={() => void moveByStep(menuNodeId, -1)}>
              <ArrowUpIcon /> Move up
            </MenuItem>
            <MenuItem disabled={index < 0 || index >= siblings.length - 1} onSelect={() => void moveByStep(menuNodeId, 1)}>
              <ArrowDownIcon /> Move down
            </MenuItem>
            {destinations.length > 0 && submenu('move', 'Move to')}
            <MenuSeparator />
            <MenuItem
              onSelect={() => {
                setEditingNodeId(menuNodeId)
                setEditingValue(node.title)
              }}
            >
              Rename
            </MenuItem>
            <MenuItem tone="danger" onSelect={() => handleDelete(menuNodeId, menuNodeType)}>
              Delete
            </MenuItem>
          </>
        ))
      })()}
      {toast && (
        <ToastContainer position="bottom-center">
          <Toast message={toast.message} variant={toast.variant} duration={4000} onDismiss={dismissToast} />
        </ToastContainer>
      )}
      <Dialog
        open={pendingDelete !== null}
        title={pendingDelete?.nodeType === 'container' ? 'Delete this container?' : 'Delete this item?'}
        message={
          pendingDelete?.nodeType === 'container'
            ? 'Everything inside this container will also be deleted. This cannot be undone.'
            : 'This cannot be undone.'
        }
        variant="danger"
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  )
}

const MAX_VISIBLE_CHIPS = 4

function FeaturedChips({ characters }: { characters: CharacterColorRef[] }) {
  const visible = characters.slice(0, MAX_VISIBLE_CHIPS)
  const overflow = characters.length - visible.length

  return (
    <span className="flex-shrink-0 flex items-center gap-0.5" aria-hidden>
      {visible.map(char => {
        const classes = paletteClasses(char.color)
        const bg = classes?.chipBg ?? 'bg-gray-300 dark:bg-gray-600'
        return (
          <span
            key={char.id}
            title={char.name ?? 'Unnamed character'}
            className={`inline-flex items-center justify-center h-3.5 w-3.5 rounded-full text-[8px] font-semibold text-white ring-1 ring-white dark:ring-gray-800 ${bg}`}
          >
            {characterInitial(char.name)}
          </span>
        )
      })}
      {overflow > 0 && (
        <span
          title={`${overflow} more`}
          className="inline-flex items-center justify-center h-3.5 px-1 rounded-full text-[8px] font-semibold text-gray-600 dark:text-gray-300 bg-gray-200 dark:bg-gray-700 ring-1 ring-white dark:ring-gray-800"
        >
          +{overflow}
        </span>
      )}
    </span>
  )
}
