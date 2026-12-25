'use client'

/**
 * The editor's bottom bar on phones and narrow windows. The page keeps the
 * screen; each button opens one of the desktop's side panels over it.
 */

import type { PanelBadge } from '@bobbinry/sdk'
import { resolveBobbinHome, type RegisteredExtension } from '@/lib/extensions'
import { getShellPref } from '@/lib/shell-prefs'
import { useSlotExtensions } from '@/hooks/useSlotExtensions'
import { PanelIcon } from './icons/PanelIcon'

export type CompactSheet =
  | { slot: 'left' | 'right'; panelId: string }
  | { slot: 'more' }

/** What the shell tells a rail when it shows one panel over the page. */
export interface CompactRail {
  panelId: string | null
  onClose: () => void
}

const titleOf = (ext: RegisteredExtension) => ext.contribution.title || ext.id

/** Five labels share 390px, so "Reader Feedback" becomes "Feedback". */
const shortTitle = (ext: RegisteredExtension) => {
  const title = titleOf(ext)
  return title.length > 11 ? title.split(' ').pop()! : title
}

const iconOf = (ext: RegisteredExtension) => (
  <PanelIcon name={(ext.contribution as { icon?: string }).icon} fallbackLabel={titleOf(ext)} />
)

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500'

function badgeText(badge: PanelBadge | undefined) {
  if (badge?.count) return `, ${badge.count} pending`
  return badge?.dot ? ', updated' : ''
}

interface CompactPanelBarProps {
  context: any
  sheet: CompactSheet | null
  onSheetChange: (sheet: CompactSheet | null) => void
  badges: Map<string, PanelBadge>
  onOpenMarketplace?: (() => void) | undefined
}

export function CompactPanelBar({ context, sheet, onSheetChange, badges, onOpenMarketplace }: CompactPanelBarProps) {
  const left = useSlotExtensions('shell.leftPanel', context)
  const right = useSlotExtensions('shell.rightPanel', context)

  // Panels that surface by themselves (tap a name to preview it) don't need a
  // place in the bar; More still lists them.
  const navigation = left.find(ext => ext.contribution.entry)
  const beside = right.filter(ext => !ext.contribution.revealOn?.length).slice(0, 2)
  const inBar = new Set([navigation?.id, ...beside.map(ext => ext.id)])
  const moreLeft = left.filter(ext => !inBar.has(ext.id))
  const moreRight = right.filter(ext => !inBar.has(ext.id))
  const moreHasBadge = moreRight.some(ext => badges.has(ext.id))

  const openId = sheet && sheet.slot !== 'more' ? sheet.panelId : null
  const moreIsOpen = sheet?.slot === 'more' || (openId !== null && !inBar.has(openId))

  const open = (slot: 'left' | 'right', ext: RegisteredExtension) => {
    if (ext.contribution.entry || slot === 'right') {
      onSheetChange({ slot, panelId: ext.id })
      return
    }
    // A launcher has no panel, only a main view.
    const saved = context?.projectId
      ? getShellPref<Record<string, any> | null>('lastNav', `${context.projectId}:${ext.bobbinId}`, null)
      : null
    const detail = saved ?? resolveBobbinHome(ext.bobbinId)
    if (detail) window.dispatchEvent(new CustomEvent('bobbinry:navigate', { detail }))
    onSheetChange(null)
  }

  const tab = (key: string, label: string, name: string, icon: React.ReactNode, current: boolean, onClick: () => void, badge = false) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      aria-label={name}
      aria-pressed={current}
      className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[0.6875rem] font-medium ${focusRing} ${
        current ? 'text-blue-700 dark:text-blue-300' : 'text-gray-600 dark:text-gray-300'
      }`}
    >
      <span className={`relative flex h-7 w-12 items-center justify-center rounded-full ${current ? 'bg-blue-100 dark:bg-blue-900/50' : ''}`}>
        {icon}
        {badge && <span aria-hidden className="absolute right-2 top-0 h-2 w-2 rounded-full bg-orange-500 dark:bg-orange-400" />}
      </span>
      <span className="max-w-full truncate">{label}</span>
    </button>
  )

  const row = (slot: 'left' | 'right', ext: RegisteredExtension) => (
    <li key={ext.id}>
      <button
        type="button"
        onClick={() => open(slot, ext)}
        className={`flex min-h-12 w-full items-center gap-3 px-4 text-left text-base text-gray-800 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700 ${focusRing}`}
      >
        <span className="text-gray-500 dark:text-gray-400">{iconOf(ext)}</span>
        {titleOf(ext)}
        {badges.has(ext.id) && (
          <span className="ml-auto text-sm text-orange-700 dark:text-orange-300">
            {badges.get(ext.id)?.count ? `${badges.get(ext.id)!.count} new` : 'Updated'}
          </span>
        )}
      </button>
    </li>
  )

  const groupTitle = 'px-4 pt-5 pb-1 text-sm font-medium text-gray-500 dark:text-gray-400'

  return (
    <>
      {sheet?.slot === 'more' && (
        <div role="region" aria-label="More panels" className="absolute inset-x-0 top-12 bottom-14 z-30 overflow-y-auto bg-white pb-6 dark:bg-gray-800">
          {moreLeft.length > 0 && (
            <>
              <h2 className={groupTitle}>In this project</h2>
              <ul>{moreLeft.map(ext => row('left', ext))}</ul>
            </>
          )}
          {moreRight.length > 0 && (
            <>
              <h2 className={groupTitle}>For this page</h2>
              <ul>{moreRight.map(ext => row('right', ext))}</ul>
            </>
          )}
          {onOpenMarketplace && (
            <button type="button" onClick={onOpenMarketplace} className={`mt-4 flex min-h-12 w-full items-center gap-3 border-t border-gray-200 px-4 text-left text-base text-blue-700 dark:border-gray-700 dark:text-blue-300 ${focusRing}`}>
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
              Add a bobbin
            </button>
          )}
        </div>
      )}
      <nav aria-label="Editor" className="flex h-14 shrink-0 border-t border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        {navigation && tab(navigation.id, shortTitle(navigation), titleOf(navigation), iconOf(navigation), openId === navigation.id, () => open('left', navigation))}
        {tab('page', 'Page', 'Page', (
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h3" />
          </svg>
        ), sheet === null, () => onSheetChange(null))}
        {beside.map(ext => tab(ext.id, shortTitle(ext), `${titleOf(ext)}${badgeText(badges.get(ext.id))}`, iconOf(ext), openId === ext.id, () => open('right', ext), badges.has(ext.id)))}
        {tab('more', 'More', moreHasBadge ? 'More, updated' : 'More', (
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <circle cx="5" cy="12" r="1.75" /><circle cx="12" cy="12" r="1.75" /><circle cx="19" cy="12" r="1.75" />
          </svg>
        ), moreIsOpen, () => onSheetChange({ slot: 'more' }), moreHasBadge)}
      </nav>
    </>
  )
}
