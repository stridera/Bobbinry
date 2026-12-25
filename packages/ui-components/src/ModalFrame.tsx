import React, { useEffect, useRef, useState } from 'react'

export interface ModalFrameProps {
  /** Called when the user dismisses the modal (ESC key or backdrop click). */
  onClose: () => void
  /** Accessible label for the dialog. */
  ariaLabel?: string
  children: React.ReactNode
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])'

const focusableIn = (el: HTMLElement) =>
  Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(node =>
    !node.closest('[hidden], [inert]')
    // Controls hidden by CSS can't take focus. Older browsers and jsdom lack this check.
    && (node.checkVisibility?.({ visibilityProperty: true }) ?? true))

/**
 * Low-level overlay primitive for full-screen modals. Handles backdrop click,
 * ESC-to-close, ARIA attributes and keyboard focus: focus moves in on open,
 * Tab stays inside, and closing returns it to where it was. Content styling is
 * the caller's job.
 *
 * This component assumes it is only mounted when visible — there is no `open`
 * prop. The parent controls mounting (e.g. `{showModal && <ModalFrame …>}`),
 * or a higher-level wrapper like `<Dialog>` gates on its own `open` prop.
 */
export function ModalFrame({ onClose, ariaLabel, children }: ModalFrameProps) {
  const frameRef = useRef<HTMLDivElement>(null)

  // Read while rendering: an autoFocus field takes focus before effects run.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null))

  useEffect(() => {
    // The frame is the neutral place to start; the first control in a
    // confirmation is often the destructive one.
    const frame = frameRef.current
    if (frame && !frame.contains(document.activeElement)) frame.focus({ preventScroll: true })
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [opener])

  const keepFocusInside = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !frameRef.current) return
    const items = focusableIn(frameRef.current)
    const first = items[0]
    const last = items[items.length - 1]
    if (!first || !last) {
      e.preventDefault()
      return
    }
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === frameRef.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  return (
    <div
      ref={frameRef}
      tabIndex={-1}
      onKeyDown={keepFocusInside}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 focus:outline-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
    >
      {children}
    </div>
  )
}
