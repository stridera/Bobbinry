'use client'

import { ReactNode, useState, useMemo, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import { ExtensionSlot } from './ExtensionSlot'
import { LeftPanelRail, RAIL_WIDTH } from './LeftPanelRail'
import { RightPanelRail } from './RightPanelRail'
import { CompactPanelBar, type CompactSheet } from './CompactPanelBar'
import { useCompactLayout } from '@/hooks/useCompactLayout'
import { QuickOpenPalette } from './QuickOpenPalette'
import { KeyboardShortcutsHelp } from './KeyboardShortcutsHelp'
import { Breadcrumbs } from './Breadcrumbs'
import type { Crumb } from '@/hooks/useBreadcrumb'
import { UserMenu } from './UserMenu'
import { BobbinManagerPopover } from './bobbins'
import { UnifiedSearch } from './search/UnifiedSearch'
import { extensionRegistry, panelsRevealedBy, revealEventNames } from '@/lib/extensions'
import { startShellPrefsSync, useShellPref } from '@/lib/shell-prefs'
import type { PanelBadge } from '@bobbinry/sdk'

const DEFAULT_LEFT_WIDTH = 256   // current w-64
const DEFAULT_RIGHT_WIDTH = 320  // current w-80
const MIN_PANEL_WIDTH = 200
const MAX_PANEL_WIDTH = 600
const RESIZE_HANDLE_WIDTH = 4

interface InstalledBobbin {
  id: string
  version: string
  manifest: {
    name: string
    description?: string
  }
  installedAt: string
}

interface ShellLayoutProps {
  children: ReactNode
  currentView?: string
  context?: any
  onOpenMarketplace?: (slot?: string) => void
  projectId?: string | undefined
  projectName?: string | undefined
  user?: { id: string; email: string; name?: string | null } | undefined
  installedBobbins?: InstalledBobbin[]
}

function EmptySlotFallback({
  icon,
  title,
  description,
  onAction
}: {
  icon: ReactNode
  title: string
  description: string
  onAction?: (() => void) | undefined
}) {
  return (
    <div className="h-full flex flex-col items-center justify-center p-6 text-center">
      <div className="w-10 h-10 rounded-lg bg-gray-100 dark:bg-gray-700/50 flex items-center justify-center mb-3 text-gray-500 dark:text-gray-400">
        {icon}
      </div>
      <p className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">{title}</p>
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 max-w-[180px] leading-relaxed">{description}</p>
      {onAction && (
        <button
          onClick={onAction}
          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
        >
          Browse bobbins
        </button>
      )}
    </div>
  )
}

export function ShellLayout({ children, currentView = 'default', context = {}, onOpenMarketplace, projectId, projectName, user, installedBobbins = [] }: ShellLayoutProps) {
  // Layout preferences follow the user (lib/shell-prefs): mirrored locally
  // for the first paint, synced to the account once the token is known.
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useShellPref('panelCollapsed', 'left', false)
  const [rightPanelCollapsed, setRightPanelCollapsed] = useShellPref('panelCollapsed', 'right', false)
  const [breadcrumb, setBreadcrumb] = useState<Crumb[]>([])
  const [isHydrated, setIsHydrated] = useState(false)
  // Narrow windows give the page the whole width and open one panel at a time
  // over it. That state is per visit: the saved desktop layout is untouched.
  const compact = useCompactLayout()
  const compactRef = useRef(compact)
  const [sheet, setSheet] = useState<CompactSheet | null>(null)
  const closeSheet = useCallback(() => setSheet(null), [])
  const [badges, setBadges] = useState<Map<string, PanelBadge>>(() => new Map())
  const [dynamicContext, setDynamicContext] = useState<Record<string, any>>({})
  const [focusMode, setFocusMode] = useState(false)
  const [showFocusHint, setShowFocusHint] = useState(false)
  // Right panel floated over the manuscript while in focus mode (entity preview)
  const [focusPanelOpen, setFocusPanelOpen] = useState(false)
  const focusModeRef = useRef(false)
  const focusPanelOpenRef = useRef(false)

  const [leftPanelWidth, setLeftPanelWidth] = useShellPref('panelWidth', 'left', DEFAULT_LEFT_WIDTH)
  const [rightPanelWidth, setRightPanelWidth] = useShellPref('panelWidth', 'right', DEFAULT_RIGHT_WIDTH)
  const [resizingPanel, setResizingPanel] = useState<'left' | 'right' | null>(null)
  const resizeDragRef = useRef<{ side: 'left' | 'right'; startX: number; startWidth: number } | null>(null)

  useEffect(() => {
    // Collapsed state comes from the preference store; only flip isHydrated
    // here so the panels render in their saved positions on the first paint.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydration bridge
    setIsHydrated(true)
  }, [])

  // Pull the account's layout once the API token is known; local-only keys
  // are uploaded, later changes are PATCHed in the background.
  useEffect(() => {
    if (context?.apiToken) startShellPrefsSync(context.apiToken)
  }, [context?.apiToken])

  // Drag handler
  useEffect(() => {
    if (!resizingPanel) return

    const handleMouseMove = (e: MouseEvent) => {
      const drag = resizeDragRef.current
      if (!drag) return
      const maxWidth = Math.min(MAX_PANEL_WIDTH, window.innerWidth * 0.5)
      if (drag.side === 'left') {
        const delta = e.clientX - drag.startX
        setLeftPanelWidth(Math.max(MIN_PANEL_WIDTH, Math.min(maxWidth, drag.startWidth + delta)))
      } else {
        const delta = drag.startX - e.clientX // inverted for right panel
        setRightPanelWidth(Math.max(MIN_PANEL_WIDTH, Math.min(maxWidth, drag.startWidth + delta)))
      }
    }

    const handleMouseUp = () => {
      setResizingPanel(null)
      resizeDragRef.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [resizingPanel, setLeftPanelWidth, setRightPanelWidth])

  const handleResizeMouseDown = useCallback((side: 'left' | 'right', e: React.MouseEvent) => {
    e.preventDefault()
    resizeDragRef.current = {
      side,
      startX: e.clientX,
      startWidth: side === 'left' ? leftPanelWidth : rightPanelWidth
    }
    setResizingPanel(side)
  }, [leftPanelWidth, rightPanelWidth])

  const handleResizeDoubleClick = useCallback((side: 'left' | 'right') => {
    if (side === 'left') setLeftPanelWidth(DEFAULT_LEFT_WIDTH)
    else setRightPanelWidth(DEFAULT_RIGHT_WIDTH)
  }, [setLeftPanelWidth, setRightPanelWidth])

  // Breadcrumb trail published by ViewRouter (computed or view-registered)
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail
      setBreadcrumb(Array.isArray(detail?.crumbs) ? detail.crumbs : [])
    }
    window.addEventListener('bobbinry:breadcrumb-change', handler)
    return () => window.removeEventListener('bobbinry:breadcrumb-change', handler)
  }, [])

  useEffect(() => {
    const handleViewContextChange = (event: Event) => {
      const customEvent = event as CustomEvent<Record<string, any>>
      setDynamicContext(prev => ({ ...prev, ...customEvent.detail }))
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('bobbinry:view-context-change', handleViewContextChange)
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('bobbinry:view-context-change', handleViewContextChange)
      }
    }
  }, [])

  useEffect(() => {
    compactRef.current = compact
  }, [compact])

  // Choosing something in a panel brings the page back. The app also navigates
  // by itself on load; that must not close a panel the person just opened.
  useEffect(() => {
    const handler = (event: Event) => {
      if (!(event as CustomEvent).detail?.automatic) closeSheet()
    }
    window.addEventListener('bobbinry:navigate', handler)
    return () => window.removeEventListener('bobbinry:navigate', handler)
  }, [closeSheet])

  // Keep focus mode refs in sync
  useEffect(() => {
    focusModeRef.current = focusMode
  }, [focusMode])
  useEffect(() => {
    focusPanelOpenRef.current = focusPanelOpen
  }, [focusPanelOpen])

  // Panels can ask to be surfaced when an event fires (manifest `revealOn`,
  // e.g. the entity preview on bobbinry:entity-preview). Reveal the right
  // panel and re-dispatch the event to the target panel. Focus mode admits
  // user-initiated surfaces only: an event carrying source:'editor' may float
  // the panel over the manuscript; other dispatchers may reveal the panel but
  // not break the writer's focus.
  const [focusPanelId, setFocusPanelId] = useState<string | null>(null)
  const [revealVersion, setRevealVersion] = useState(0)
  useEffect(() => extensionRegistry.onSlotChange('shell.rightPanel', () => setRevealVersion(v => v + 1)), [])
  useEffect(() => {
    const listeners = revealEventNames().map(eventName => {
      const handler = (event: Event) => {
        const detail = (event as CustomEvent).detail
        const targets = panelsRevealedBy(eventName).filter(e => e.contribution.slot === 'shell.rightPanel')
        if (targets.length === 0) return
        const panelId = targets[0]!.id
        if (compactRef.current) setSheet({ slot: 'right', panelId })
        else setRightPanelCollapsed(false)
        if (!compactRef.current && focusModeRef.current && detail?.source === 'editor') {
          setFocusPanelId(panelId)
          setFocusPanelOpen(true)
        }
        window.dispatchEvent(
          new CustomEvent('bobbinry:reveal-panel', {
            detail: { slotId: 'shell.rightPanel', panelId, replay: { type: eventName, detail } },
          })
        )
      }
      window.addEventListener(eventName, handler)
      return () => window.removeEventListener(eventName, handler)
    })
    return () => listeners.forEach(off => off())
  }, [revealVersion, setRightPanelCollapsed])

  // Focus mode keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key === 'F') {
        e.preventDefault()
        setFocusMode(prev => !prev)
      }
      if (e.key === 'Escape' && focusModeRef.current) {
        // A floated preview swallows the first Escape; the second exits focus mode.
        if (focusPanelOpenRef.current) setFocusPanelOpen(false)
        else setFocusMode(false)
      }
    }

    const handleRequestFocusMode = (event: Event) => {
      const detail = (event as CustomEvent).detail
      setFocusMode(detail?.active ?? true)
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('bobbinry:request-focus-mode', handleRequestFocusMode)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('bobbinry:request-focus-mode', handleRequestFocusMode)
    }
  }, [])

  // Broadcast focus mode changes
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('bobbinry:focus-mode-change', { detail: { active: focusMode } }))
    if (focusMode) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- broadcast side-effect
      setShowFocusHint(true)
      const timeout = setTimeout(() => setShowFocusHint(false), 4000)
      return () => clearTimeout(timeout)
    }
    setShowFocusHint(false)
    setFocusPanelOpen(false)
    return undefined
  }, [focusMode])

  const shellContext = useMemo(() => ({
    currentView: dynamicContext.currentView || currentView,
    ...context,
    ...dynamicContext
  }), [currentView, context, dynamicContext])

  const leftPanelId = sheet?.slot === 'left' ? sheet.panelId : null
  const rightPanelId = sheet?.slot === 'right' ? sheet.panelId : null
  const leftCompact = useMemo(() => (compact ? { panelId: leftPanelId, onClose: closeSheet } : undefined), [compact, leftPanelId, closeSheet])
  const rightCompact = useMemo(() => (compact ? { panelId: rightPanelId, onClose: closeSheet } : undefined), [compact, rightPanelId, closeSheet])
  const compactAside = (slot: 'left' | 'right') =>
    sheet?.slot === slot ? 'absolute inset-0 z-30 flex flex-col' : 'hidden'

  return (
    <div className="relative h-screen supports-[height:100dvh]:h-dvh flex flex-col bg-gray-50 dark:bg-gray-950">
      {/* Top Bar */}
      <header className={`bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 flex items-center px-3 gap-1 transition-all duration-300 ${focusMode ? 'h-0 border-b-0 opacity-0 overflow-hidden' : 'h-12'}`}>
        {/* Left: navigation + breadcrumb */}
        <div className={`flex items-center gap-1 min-w-0 ${compact ? 'flex-1' : ''}`}>
          {!compact && (
            <button
              onClick={() => setLeftPanelCollapsed(!leftPanelCollapsed)}
              className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 transition-colors shrink-0"
              title="Toggle left panel"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
          )}
          {projectId && (
            <>
              <Link
                href={compact ? `/projects/${projectId}` : '/dashboard'}
                className={`${compact ? 'p-3 -ml-2' : 'p-1.5'} hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 transition-colors shrink-0`}
                title={compact ? 'Back to the project' : 'Back to dashboard'}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
              </Link>
              {breadcrumb.length > 0 ? (
                <Breadcrumbs crumbs={compact ? breadcrumb.slice(-1) : breadcrumb} />
              ) : (
                <span className="text-sm font-medium text-gray-700 dark:text-gray-200 truncate">
                  {projectName || 'Project'}
                </span>
              )}
              {!compact && (
                <Link
                  href={`/projects/${projectId}`}
                  className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 transition-colors shrink-0"
                  title="Project dashboard"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 5a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM14 5a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zM4 15a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1v-4zM14 15a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z" />
                  </svg>
                </Link>
              )}
            </>
          )}
        </div>

        {/* Center: unified search + topBar extensions */}
        <div className={`${compact ? 'hidden sm:flex' : 'flex'} flex-1 items-center justify-center gap-2 min-w-0`}>
          {projectId && shellContext.apiToken && (
            <UnifiedSearch projectId={projectId} shellContext={shellContext} />
          )}
          <ExtensionSlot
            slotId="shell.topBar"
            context={shellContext}
            className="flex items-center space-x-2"
            fallback={<span />}
          />
        </div>

        {/* Right: user, panel toggle */}
        <div className="flex items-center gap-0.5 shrink-0">
          {compact ? projectId && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('bobbinry:quick-open'))}
              className="p-3 rounded text-gray-500 dark:text-gray-400"
              aria-label="Go to a chapter or entry"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeWidth={2} d="M21 21l-5-5m1-6a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </button>
          ) : (
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('bobbinry:open-shortcuts-help'))}
              className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 transition-colors"
              title="Keyboard shortcuts (?)"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <rect x="3" y="6" width="18" height="12" rx="2" strokeWidth={2} />
                <path strokeLinecap="round" strokeWidth={2} d="M7 10h.01M11 10h.01M15 10h.01M17 14H7" />
              </svg>
            </button>
          )}
          {projectId && !compact && (
            <BobbinManagerPopover
              projectId={projectId}
              installedBobbins={installedBobbins}
              onOpenFullMarketplace={onOpenMarketplace ? () => onOpenMarketplace() : undefined}
            />
          )}
          {user && <UserMenu user={user} />}
          {!compact && (
            <button
              onClick={() => setRightPanelCollapsed(!rightPanelCollapsed)}
              className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 transition-colors"
              title="Toggle right panel"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zM12 13a1 1 0 110-2 1 1 0 010 2zM12 20a1 1 0 110-2 1 1 0 010 2z" />
              </svg>
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Panel — icon rail + single active panel column */}
        <aside
          className={`bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 ${
            resizingPanel === 'left' ? '' : 'transition-all duration-300'
          } overflow-hidden ${compact ? compactAside('left') : ''}`}
          style={compact ? undefined : {
            width: focusMode
              ? 0
              : isHydrated && leftPanelCollapsed
                ? RAIL_WIDTH
                : RAIL_WIDTH + leftPanelWidth
          }}
        >
          <LeftPanelRail
            context={shellContext}
            collapsed={!compact && isHydrated && leftPanelCollapsed}
            compact={leftCompact}
            columnWidth={leftPanelWidth}
            animate={resizingPanel !== 'left'}
            onToggleCollapse={() => setLeftPanelCollapsed(prev => !prev)}
            onOpenMarketplace={onOpenMarketplace ? () => onOpenMarketplace('shell.leftPanel') : undefined}
            emptyFallback={
              <EmptySlotFallback
                icon={
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25H12" />
                  </svg>
                }
                title="No navigation yet"
                description="Install a bobbin to add project navigation here."
                onAction={onOpenMarketplace ? () => onOpenMarketplace('shell.leftPanel') : undefined}
              />
            }
          />
        </aside>

        {/* Left resize handle */}
        {!compact && !focusMode && !(isHydrated && leftPanelCollapsed) && (
          <div
            className="shrink-0 cursor-col-resize bg-transparent hover:bg-blue-400 active:bg-blue-500 transition-colors"
            style={{ width: RESIZE_HANDLE_WIDTH }}
            onMouseDown={(e) => handleResizeMouseDown('left', e)}
            onDoubleClick={() => handleResizeDoubleClick('left')}
          />
        )}

        {/* Main Content */}
        <main inert={compact && sheet !== null} className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-auto relative">
            {children}
            {/* Editor overlay slot (focus tools, ambient sound) */}
            <ExtensionSlot
              slotId="shell.editorOverlay"
              context={shellContext}
              className="absolute inset-0 pointer-events-none [&>*]:pointer-events-auto"
              fallback={null}
            />
          </div>
          {/* Editor footer slot (session stats, progress bars) */}
          {!compact && (
            <ExtensionSlot
              slotId="shell.editorFooter"
              context={shellContext}
              className="flex items-center justify-end border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 h-7 text-xs text-gray-500 dark:text-gray-400 gap-4"
              fallback={null}
              layout="inline"
            />
          )}
        </main>

        {/* Right resize handle */}
        {!compact && !focusMode && !(isHydrated && rightPanelCollapsed) && (
          <div
            className="shrink-0 cursor-col-resize bg-transparent hover:bg-blue-400 active:bg-blue-500 transition-colors"
            style={{ width: RESIZE_HANDLE_WIDTH }}
            onMouseDown={(e) => handleResizeMouseDown('right', e)}
            onDoubleClick={() => handleResizeDoubleClick('right')}
          />
        )}

        {/* Right Panel — icon rail + active panel (+ optional pinned pane);
            floats over the manuscript while in focus mode */}
        <aside
          className={`bg-white dark:bg-gray-800 border-l border-gray-200 dark:border-gray-700 ${
            resizingPanel === 'right' ? '' : 'transition-all duration-300'
          } overflow-hidden ${
            compact ? compactAside('right') : 'flex flex-col'
          } ${
            !compact && focusMode && focusPanelOpen ? 'absolute right-0 top-0 bottom-0 z-30 shadow-2xl' : ''
          }`}
          style={compact ? undefined : {
            width: focusMode
              ? (focusPanelOpen ? rightPanelWidth : 0)
              : isHydrated && rightPanelCollapsed
                ? RAIL_WIDTH
                : RAIL_WIDTH + rightPanelWidth
          }}
        >
          {!compact && focusMode && focusPanelOpen && (
            <div className="shrink-0 flex items-center justify-between h-8 px-3 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80">
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">Reference</span>
              <button
                onClick={() => setFocusPanelOpen(false)}
                className="p-1 -mr-1 rounded text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                title="Close (Esc)"
                aria-label="Close preview"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          )}
          <div className="flex-1 min-h-0">
            <RightPanelRail
              context={shellContext}
              collapsed={!compact && isHydrated && rightPanelCollapsed}
              compact={rightCompact}
              onBadgesChange={setBadges}
              columnWidth={rightPanelWidth}
              animate={resizingPanel !== 'right'}
              onToggleCollapse={() => setRightPanelCollapsed(prev => !prev)}
              onOpenMarketplace={onOpenMarketplace ? () => onOpenMarketplace('shell.rightPanel') : undefined}
              soloPanelId={!compact && focusMode && focusPanelOpen && focusPanelId ? focusPanelId : undefined}
              emptyFallback={
                <EmptySlotFallback
                  icon={
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125z" />
                    </svg>
                  }
                  title="No panels yet"
                  description="Install a bobbin that provides contextual panels for this view."
                  onAction={onOpenMarketplace ? () => onOpenMarketplace('shell.rightPanel') : undefined}
                />
              }
            />
          </div>
        </aside>
      </div>

      {/* Status Bar — hidden when no extensions and in focus mode */}
      <ExtensionSlot
        slotId="shell.statusBar"
        context={shellContext}
        className={`bg-gray-100 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 flex items-center px-4 space-x-4 transition-all duration-300 overflow-hidden ${focusMode ? 'h-0 border-t-0 opacity-0' : 'h-6'}`}
        fallback={null}
        layout="inline"
      />
      {/* Dialogs live outside the header, which narrow windows and focus mode hide */}
      {projectId && shellContext.apiToken && (
        <QuickOpenPalette projectId={projectId} apiToken={shellContext.apiToken} />
      )}
      <KeyboardShortcutsHelp />
      {compact && !focusMode && (
        <CompactPanelBar
          context={shellContext}
          sheet={sheet}
          onSheetChange={setSheet}
          badges={badges}
          onOpenMarketplace={onOpenMarketplace ? () => onOpenMarketplace() : undefined}
        />
      )}
      {/* Phones have no Esc key */}
      {compact && focusMode && sheet === null && (
        <button
          type="button"
          onClick={() => setFocusMode(false)}
          className="absolute bottom-4 right-4 z-30 min-h-10 rounded-full border border-gray-200 bg-white px-4 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
        >
          Exit focus mode
        </button>
      )}
      {/* Focus mode exit hint */}
      {!compact && showFocusHint && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-gray-800/80 dark:bg-gray-200/80 text-xs text-gray-200 dark:text-gray-800 pointer-events-none z-50 animate-fade-in select-none">
          Press <kbd className="px-1.5 py-0.5 rounded bg-gray-700 dark:bg-gray-300 text-gray-300 dark:text-gray-700 font-mono text-[10px] mx-0.5">Esc</kbd> to exit focus mode
        </div>
      )}
    </div>
  )
}

export default ShellLayout
