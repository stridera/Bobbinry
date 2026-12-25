import Link from 'next/link'
import { formatDistanceToNow } from 'date-fns'
import { OptimizedImage } from '@/components/OptimizedImage'
import { ThreadCover } from '@/components/ThreadCover'
import { buttonPrimary } from '@/lib/ui'
import { activityHref, activityTitle, type Activity } from './activity'

/** The chapter the author edited last, one click from the editor. */
export function ContinueWriting({ chapter, coverImage }: { chapter: Activity; coverImage: string | null }) {
  const data = chapter.entity.entityData
  const words = Number(data?.word_count ?? data?.wordCount)
  const edited = formatDistanceToNow(new Date(chapter.entity.lastEditedAt), { addSuffix: true })

  return (
    <section
      aria-labelledby="continue-writing"
      data-testid="continue-writing"
      className="grid grid-cols-[4rem_minmax(0,1fr)] sm:grid-cols-[5rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 sm:p-5"
    >
      <div className="aspect-[2/3] overflow-hidden rounded-md">
        {coverImage ? (
          <OptimizedImage src={coverImage} variant="thumb" alt="" className="h-full w-full object-cover" />
        ) : (
          <ThreadCover title={chapter.projectName} decorative />
        )}
      </div>
      <div className="min-w-0">
        <h2 id="continue-writing" className="text-sm text-gray-500 dark:text-gray-400">Pick up where you left off</h2>
        <p className="font-story text-xl sm:text-2xl font-semibold leading-snug text-gray-900 dark:text-gray-100 line-clamp-2">
          {activityTitle(chapter)}
        </p>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          {chapter.projectName}
          {Number.isFinite(words) && `, ${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`}
          , edited {edited}
        </p>
      </div>
      <Link href={activityHref(chapter)} className={`${buttonPrimary} col-span-2 sm:col-span-1`}>
        Keep writing
      </Link>
    </section>
  )
}
