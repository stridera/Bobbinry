import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface MenuProps {
  /** Where to open, in viewport coordinates. Kept on screen. */
  at: { x: number; y: number }
  /** Accessible name of the menu. */
  label: string
  onClose: () => void
  /** Change it when the items are swapped (a submenu), to focus the first one again. */
  page?: string
  className?: string
  children: React.ReactNode
}

const ITEMS = '[role^="menuitem"]:not([disabled])'

const CloseContext = createContext<() => void>(() => {})

/**
 * A popup menu that works from the keyboard: focus moves in on open, the arrow
 * keys, Home and End move between items, Escape and Tab close it and focus
 * returns to whatever opened it.
 */
export function Menu({ at, label, onClose, page = '', className = '', children }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null))
  const [position, setPosition] = useState(at)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const restoreFocus = () => {
    if (opener?.isConnected) opener.focus({ preventScroll: true })
  }
  const dismiss = () => {
    restoreFocus()
    onClose()
  }

  useLayoutEffect(() => {
    const menu = ref.current
    if (!menu) return
    const { width, height } = menu.getBoundingClientRect()
    setPosition({
      x: Math.max(8, Math.min(at.x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(at.y, window.innerHeight - height - 8)),
    })
  }, [at.x, at.y, page])

  useEffect(() => {
    // With every item disabled the menu itself takes focus, so Escape still works.
    const target = ref.current?.querySelector<HTMLElement>(ITEMS) ?? ref.current
    target?.focus({ preventScroll: true })
  }, [page])

  useEffect(() => {
    const menu = ref.current
    const outside = (e: MouseEvent) => {
      const target = e.target as Element
      // An open trigger toggles the menu itself.
      if (menu?.contains(target) || target.closest?.('[aria-haspopup][aria-expanded="true"]')) return
      onCloseRef.current()
    }
    document.addEventListener('mousedown', outside)
    return () => {
      document.removeEventListener('mousedown', outside)
      // Only when the menu held focus: clicking elsewhere must keep it there.
      const active = document.activeElement
      if (opener?.isConnected && (active === document.body || menu?.contains(active))) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [opener])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      dismiss()
      return
    }
    if (e.key === 'Tab') {
      dismiss()
      return
    }
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])
    if (items.length === 0) return
    const current = items.indexOf(document.activeElement as HTMLElement)
    const next =
      e.key === 'ArrowDown' || e.key === 'ArrowRight' ? (current + 1) % items.length
      : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? (current <= 0 ? items.length - 1 : current - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? items.length - 1
      : null
    if (next === null) return
    e.preventDefault()
    e.stopPropagation()
    items[next]!.focus()
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <CloseContext.Provider value={dismiss}>
      <div
        ref={ref}
        role="menu"
        tabIndex={-1}
        aria-label={label}
        onKeyDown={onKeyDown}
        onClick={e => e.stopPropagation()}
        onContextMenu={e => e.preventDefault()}
        className={`fixed z-50 max-h-[calc(100dvh-16px)] min-w-[190px] max-w-[min(320px,calc(100vw-16px))] overflow-y-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg focus:outline-none dark:border-gray-700 dark:bg-gray-800 ${className}`}
        style={{ left: position.x, top: position.y }}
      >
        {children}
      </div>
    </CloseContext.Provider>,
    document.body,
  )
}

export interface MenuItemProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onSelect'> {
  onSelect: () => void
  /** Leave the menu open, e.g. to show a submenu or toggle a checkbox. */
  keepOpen?: boolean
  tone?: 'default' | 'danger'
}

export function MenuItem({ onSelect, keepOpen, tone = 'default', className = '', children, ...props }: MenuItemProps) {
  const close = useContext(CloseContext)
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      {...props}
      onClick={() => {
        // Close first, so a dialog opened by the action returns focus to the trigger.
        if (!keepOpen) close()
        onSelect()
      }}
      className={`flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-gray-100 focus:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 disabled:cursor-default disabled:opacity-50 dark:hover:bg-gray-700 dark:focus:bg-gray-700 lg:min-h-0 ${
        tone === 'danger' ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-gray-100'
      } ${className}`}
    >
      {children}
    </button>
  )
}

export function MenuSeparator() {
  return <div role="separator" className="my-1 border-t border-gray-200 dark:border-gray-700" />
}
