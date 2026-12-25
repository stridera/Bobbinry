/**
 * Shared class strings for the author-side controls, so buttons, fields and
 * focus rings look the same on every page. Controls are 40px tall on phones.
 */

export const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:focus-visible:ring-blue-400'

const button =
  `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors min-h-10 sm:min-h-9 cursor-pointer disabled:cursor-default disabled:opacity-50 ${focusRing}`

export const buttonPrimary =
  `${button} px-3.5 bg-blue-600 hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600 text-white`

export const buttonSecondary =
  `${button} px-3.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700`

/** A button that reads as text until hovered. */
export const buttonQuiet =
  `${button} px-2.5 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 hover:text-gray-900 dark:hover:text-gray-100`

export const buttonDanger =
  `${button} px-3.5 bg-red-600 hover:bg-red-700 text-white`

export const textLink =
  `text-blue-700 dark:text-blue-400 underline-offset-2 hover:underline rounded-sm ${focusRing}`

export const field =
  `min-h-10 sm:min-h-9 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 text-sm text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400 ${focusRing}`

export const errorBox =
  'rounded-lg border border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300 p-3 text-sm'
