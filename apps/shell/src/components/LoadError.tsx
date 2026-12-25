import { errorBox, focusRing } from '@/lib/ui'

/**
 * A request that failed, said where its result would have been, with a way to
 * ask again. Used instead of an empty state, which would claim there's nothing.
 */
export function LoadError({
  message,
  onRetry,
  tone = errorBox,
  className = '',
}: {
  message: string
  onRetry: () => void
  /** Box classes, for surfaces that don't follow the page's dark mode. */
  tone?: string
  className?: string
}) {
  return (
    <div role="alert" className={`flex flex-wrap items-center justify-between gap-3 ${tone} ${className}`}>
      <p>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className={`inline-flex min-h-10 sm:min-h-9 shrink-0 cursor-pointer items-center rounded-md border border-current px-3.5 text-sm font-medium ${focusRing}`}
      >
        Try again
      </button>
    </div>
  )
}
