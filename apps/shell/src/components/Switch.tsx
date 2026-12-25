'use client'

import { focusRing } from '@/lib/ui'

/** An on/off control. The button is 40px tall; the track inside it is the visible part. */
export function Switch({
  checked,
  onChange,
  labelledBy,
  describedBy,
  disabled,
}: {
  checked: boolean
  onChange: () => void
  labelledBy: string
  describedBy?: string | undefined
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={onChange}
      className={`inline-flex h-10 w-11 shrink-0 cursor-pointer items-center rounded-md disabled:opacity-50 ${focusRing}`}
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-6 w-11 rounded-full border-2 border-transparent transition-colors ${
          checked ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'
        }`}
      >
        <span
          className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`}
        />
      </span>
    </button>
  )
}
