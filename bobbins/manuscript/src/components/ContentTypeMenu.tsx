import { useRef } from 'react'
import { Menu, MenuItem, CheckIcon, ChevronRightIcon } from '@bobbinry/ui-components'
import { CONTENT_TYPES, CONTENT_TYPE_LABELS, countsTowardWordCount, type ContentType } from '@bobbinry/types'

interface ContentTypeMenuProps {
  contentType: ContentType
  open: boolean
  saving: boolean
  onToggle: () => void
  onClose: () => void
  onChange: (next: ContentType) => void
}

/**
 * Content type — author intent for this piece. Switching to a non-narrative
 * type (outline / supporting doc) excludes the piece from project word totals.
 */
export function ContentTypeMenu({ contentType, open, saving, onToggle, onClose, onChange }: ContentTypeMenuProps) {
  const countsForWords = countsTowardWordCount(contentType)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const box = open ? triggerRef.current?.getBoundingClientRect() : undefined
  return (
    <div className="inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={onToggle}
        disabled={saving}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`inline-flex min-h-10 items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ring-1 ring-inset transition-colors disabled:opacity-50 cursor-pointer lg:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
          countsForWords
            ? 'bg-blue-50 text-blue-700 ring-blue-200 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-300 dark:ring-blue-800 dark:hover:bg-blue-900/50'
            : 'bg-purple-50 text-purple-700 ring-purple-200 hover:bg-purple-100 dark:bg-purple-900/30 dark:text-purple-300 dark:ring-purple-800 dark:hover:bg-purple-900/50'
        }`}
        title="Change content type"
      >
        <span>{CONTENT_TYPE_LABELS[contentType]}</span>
        {!countsForWords && <span>· not counted</span>}
        <ChevronRightIcon className="h-3 w-3 rotate-90" />
      </button>
      {open && box && (
        <Menu at={{ x: box.left, y: box.bottom + 4 }} label="Content type" onClose={onClose}>
          {CONTENT_TYPES.map(t => (
            <MenuItem
              key={t}
              role="menuitemradio"
              aria-checked={t === contentType}
              keepOpen
              onSelect={() => onChange(t)}
              disabled={saving}
            >
              <span className={`flex-1 ${t === contentType ? 'font-semibold' : ''}`}>{CONTENT_TYPE_LABELS[t]}</span>
              {t === contentType && <CheckIcon />}
              {!countsTowardWordCount(t) && t !== contentType && (
                <span className="text-xs text-gray-500 dark:text-gray-400">not counted</span>
              )}
            </MenuItem>
          ))}
        </Menu>
      )}
    </div>
  )
}
