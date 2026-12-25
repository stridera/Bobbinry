import React from 'react'

/** Line icons shared by the bobbins, drawn like the shell's panel icons. */
export interface IconProps {
  className?: string
}

const icon = (paths: React.ReactNode) =>
  function Icon({ className = 'h-4 w-4' }: IconProps) {
    return (
      <svg
        className={className}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        {paths}
      </svg>
    )
  }

export const FolderIcon = icon(<path d="M3 6a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />)
export const DocumentIcon = icon(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>)
export const HomeIcon = icon(<><path d="M4 11l8-7 8 7" /><path d="M6 10v10h12V10" /></>)
export const PlusIcon = icon(<path d="M12 5v14M5 12h14" />)
export const RefreshIcon = icon(<><path d="M20 11a8 8 0 0 0-14-4.9L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14 4.9l2-1.9" /><path d="M20 20v-4h-4" /></>)
export const ChevronRightIcon = icon(<path d="M9 5l7 7-7 7" />)
export const ChevronLeftIcon = icon(<path d="M15 5l-7 7 7 7" />)
export const MoreIcon = icon(<><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>)
export const CloseIcon = icon(<path d="M6 6l12 12M18 6L6 18" />)
export const CheckIcon = icon(<path d="M5 12.5l4.5 4.5L19 7.5" />)
export const ArrowUpIcon = icon(<path d="M12 19V5M6 11l6-6 6 6" />)
export const ArrowDownIcon = icon(<path d="M12 5v14M6 13l6 6 6-6" />)
export const UndoIcon = icon(<><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></>)
export const RedoIcon = icon(<><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h3" /></>)
export const PinIcon = icon(<><path d="M9 4h6l-1 6 3 4H7l3-4z" /><path d="M12 14v6" /></>)
