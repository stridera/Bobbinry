import Link from 'next/link'
import { OptimizedImage } from './OptimizedImage'
import { ThreadCover } from './ThreadCover'
import { focusRing } from '@/lib/ui'

interface ReaderProjectCardProps {
  href: string
  name: string
  coverImage: string | null
  description: string | null
  badge?: string | undefined
  children?: React.ReactNode
}

export function ReaderProjectCard({ href, name, coverImage, description, badge, children }: ReaderProjectCardProps) {
  return (
    <div className="flex flex-col bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">
      {/* The title below is the link's name; this one is only a larger target. */}
      <Link href={href} tabIndex={-1} aria-hidden="true">
        <div className="aspect-[16/9] bg-gray-100 dark:bg-gray-800 relative overflow-hidden">
          {coverImage ? (
            <OptimizedImage
              src={coverImage}
              variant="thumb"
              alt={name}
              className="w-full h-full object-cover"
            />
          ) : (
            <ThreadCover title={name} shape="wide" decorative />
          )}
          {badge && (
            <span className="absolute top-2 left-2 bg-black/70 text-white text-xs font-medium px-2 py-0.5 rounded">
              {badge}
            </span>
          )}
        </div>
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="font-story font-semibold leading-snug text-gray-900 dark:text-gray-100">
          <Link href={href} className={`block rounded-sm py-1 line-clamp-2 hover:text-blue-700 dark:hover:text-blue-400 ${focusRing}`}>
            {name}
          </Link>
        </h3>
        {description && (
          <p className="font-story text-sm text-gray-600 dark:text-gray-400 mt-1 line-clamp-2">
            {description}
          </p>
        )}
        {children}
      </div>
    </div>
  )
}
