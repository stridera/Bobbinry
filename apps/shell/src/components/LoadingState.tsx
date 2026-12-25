/**
 * Loading State Components
 *
 * Reusable loading indicators and skeleton screens
 */

export function Spinner({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const sizeClasses = {
    sm: 'h-4 w-4',
    md: 'h-8 w-8',
    lg: 'h-12 w-12'
  }

  return (
    <div className={`animate-spin rounded-full border-b-2 border-blue-600 dark:border-blue-400 ${sizeClasses[size]}`} />
  )
}

export function SkeletonCard() {
  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 animate-pulse">
      <div className="flex items-start gap-3">
        <div className="w-1 h-12 bg-gray-100 dark:bg-gray-700 rounded" />
        <div className="flex-1">
          <div className="h-5 bg-gray-100 dark:bg-gray-700 rounded w-3/4 mb-2" />
          <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-1/2 mb-3" />
          <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded w-1/4" />
        </div>
      </div>
    </div>
  )
}

export function SkeletonPanel() {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6 animate-pulse">
      <div className="h-6 bg-gray-100 dark:bg-gray-700 rounded w-1/3 mb-6" />
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i}>
            <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-3/4 mb-2" />
            <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded w-1/2" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function SkeletonGridCard() {
  return (
    <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden animate-pulse">
      <div className="aspect-[16/9] bg-gray-100 dark:bg-gray-800" />
      <div className="p-4">
        <div className="h-5 bg-gray-100 dark:bg-gray-700 rounded w-3/4 mb-2" />
        <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-1/2 mb-3" />
        <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded w-full mb-2" />
        <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded w-2/3" />
      </div>
    </div>
  )
}

export function SkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonGridCard key={i} />
      ))}
    </div>
  )
}

export function SkeletonListRow() {
  return (
    <div className="flex items-center gap-4 p-4 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 animate-pulse">
      <div className="flex-1">
        <div className="h-5 bg-gray-100 dark:bg-gray-700 rounded w-1/2 mb-2" />
        <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-1/3" />
      </div>
      <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-20" />
    </div>
  )
}

export function SkeletonList({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonListRow key={i} />
      ))}
    </div>
  )
}

export function PageLoadingState({ layout = 'list' }: { layout?: 'grid' | 'list' }) {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      {/* Header skeleton */}
      <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 animate-pulse">
          <div className="h-7 bg-gray-100 dark:bg-gray-700 rounded w-48 mb-2" />
          <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-72" />
        </div>
      </header>

      {/* Content skeleton */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {layout === 'grid' ? <SkeletonGrid /> : <SkeletonList />}
      </div>
    </div>
  )
}

export function DashboardLoadingState() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 sm:space-y-8 animate-pulse">
        <div className="h-8 w-64 max-w-full rounded bg-gray-200 dark:bg-gray-800" />
        <div className="h-40 rounded-lg bg-gray-200 dark:bg-gray-800" />
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="aspect-[2/3] rounded-md bg-gray-200 dark:bg-gray-800" />
          ))}
        </div>
      </div>
    </div>
  )
}
