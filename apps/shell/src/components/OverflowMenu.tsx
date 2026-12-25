'use client'

/**
 * A button that opens a short list of actions. The list is portalled to the
 * body so cards, tables and scroll containers can't clip it.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { focusRing } from '@/lib/ui'

export const menuItemClass =
  `flex w-full min-h-10 items-center gap-2 px-3 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer disabled:cursor-default disabled:opacity-50 focus-visible:ring-inset ${focusRing}`

export const menuDangerClass =
  `flex w-full min-h-10 items-center gap-2 px-3 text-left text-sm text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 cursor-pointer disabled:cursor-default disabled:opacity-50 focus-visible:ring-inset ${focusRing}`

interface OverflowMenuProps {
  /** Accessible name of the trigger. */
  label: string
  children: (close: () => void) => ReactNode
  triggerClassName?: string
  /** Trigger contents; three dots when omitted. */
  trigger?: ReactNode
}

export function OverflowMenu({ label, children, triggerClassName, trigger }: OverflowMenuProps) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const id = useId()

  const close = useCallback(() => {
    // Hand focus back only if the menu had it, so an outside click keeps its target.
    // Found by id, not ref: the children get this function during render.
    if (document.getElementById(`${id}-menu`)?.contains(document.activeElement)) {
      document.getElementById(`${id}-trigger`)?.focus()
    }
    setOpen(false)
  }, [id])

  // Below the trigger and right-aligned to it, flipped above when there's no room.
  const place = useCallback(() => {
    const menu = menuRef.current
    if (!buttonRef.current || !menu) return
    const trigger = buttonRef.current.getBoundingClientRect()
    const { offsetWidth: width, offsetHeight: height } = menu
    const below = trigger.bottom + 4
    const top = below + height > window.innerHeight - 8 ? Math.max(8, trigger.top - height - 4) : below
    const left = Math.max(8, Math.min(trigger.right - width, window.innerWidth - width - 8))
    menu.style.top = `${top}px`
    menu.style.left = `${left}px`
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    place()
    menuRef.current?.querySelector<HTMLElement>('a[href], button:not([disabled])')?.focus({ preventScroll: true })
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const handlePointer = (e: MouseEvent) => {
      const target = e.target as Node
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false)
    }
    // Follow the trigger rather than close: phones scroll when their toolbar collapses.
    document.addEventListener('mousedown', handlePointer)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open, place])

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      // Tab would otherwise continue from the end of the body.
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }

  return (
    <>
      <button
        ref={buttonRef}
        id={`${id}-trigger`}
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-label={label}
        aria-expanded={open}
        className={triggerClassName ?? `inline-flex h-10 w-10 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-md text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 hover:text-gray-900 dark:hover:text-gray-100 cursor-pointer ${focusRing}`}
      >
        {trigger ?? (
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="5" r="1.75" />
            <circle cx="12" cy="12" r="1.75" />
            <circle cx="12" cy="19" r="1.75" />
          </svg>
        )}
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          id={`${id}-menu`}
          onKeyDown={handleKeyDown}
          className="fixed top-0 left-0 z-50 w-56 max-h-[70vh] overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 py-1 shadow-lg"
        >
          {children(close)}
        </div>,
        document.body,
      )}
    </>
  )
}
