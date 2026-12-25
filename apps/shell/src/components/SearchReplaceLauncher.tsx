'use client'

import { useCallback, useEffect, useState } from 'react'
import { SearchReplaceModal } from './SearchReplaceModal'
import { focusRing } from '@/lib/ui'

interface ActiveChapter {
  id: string
  title: string
}

interface SearchReplaceLauncherProps {
  projectId: string
  apiToken: string | undefined
  /** Default scope when the modal is opened by shortcut. */
  defaultScope?: 'project' | 'chapter'
  /** Render a compact icon-only trigger (label moves to the tooltip). */
  iconOnly?: boolean
}

/**
 * Inline entry-point button for the project-scoped Search & Replace modal,
 * with a Ctrl/Cmd+Shift+H shortcut. Used on the project dashboard; inside the
 * workspace the top-bar UnifiedSearch handles search & replace instead.
 *
 * Listens for `bobbinry:active-chapter` custom events from the manuscript
 * editor so the modal can offer a "This chapter" scope when one is open.
 */
export function SearchReplaceLauncher({
  projectId,
  apiToken,
  defaultScope = 'project',
  iconOnly = false,
}: SearchReplaceLauncherProps) {
  const [open, setOpen] = useState(false)
  const [activeChapter, setActiveChapter] = useState<ActiveChapter | null>(null)

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isShortcut =
        (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'h' || e.key === 'H')
      if (!isShortcut) return
      e.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<ActiveChapter | null>).detail
      setActiveChapter(detail ?? null)
    }
    window.addEventListener('bobbinry:active-chapter', handler)
    return () => window.removeEventListener('bobbinry:active-chapter', handler)
  }, [])

  const openModal = useCallback(() => setOpen(true), [])
  const close = useCallback(() => setOpen(false), [])

  if (!apiToken) return null

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className={`inline-flex items-center justify-center gap-2 min-h-10 sm:min-h-9 text-sm font-medium text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors cursor-pointer ${focusRing} ${iconOnly ? 'w-10 sm:w-9' : 'px-3'}`}
        title="Search & Replace (Ctrl+Shift+H)"
        aria-label={iconOnly ? 'Search & Replace' : undefined}
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
        {!iconOnly && <>Search &amp; Replace</>}
      </button>
      {open && (
        <SearchReplaceModal
          projectId={projectId}
          apiToken={apiToken}
          activeChapter={activeChapter}
          initialScope={defaultScope}
          onClose={close}
        />
      )}
    </>
  )
}
