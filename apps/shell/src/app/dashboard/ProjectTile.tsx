'use client'

/**
 * One project on the dashboard shelf: its cover, where it stands, and the two
 * things you do with it (write, or open the menu).
 */

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { formatDistanceToNow } from 'date-fns'
import { OptimizedImage } from '@/components/OptimizedImage'
import { HighlightText } from '@/components/HighlightText'
import { ThreadCover } from '@/components/ThreadCover'
import { OverflowMenu, menuItemClass } from '@/components/OverflowMenu'
import { buttonSecondary, focusRing } from '@/lib/ui'
import type { Project } from './types'

function statusLine(project: Project): string {
  const { chapterCount, publishedCount } = project
  if (publishedCount === undefined || chapterCount === undefined) {
    return `Updated ${formatDistanceToNow(new Date(project.updatedAt), { addSuffix: true })}`
  }
  if (publishedCount === 0) return 'Draft'
  if (publishedCount >= chapterCount) return `${publishedCount} published`
  return `${publishedCount} of ${chapterCount} published`
}

interface ProjectTileProps {
  project: Project
  searchQuery?: string | undefined
  /** Extra items for the overflow menu. */
  menuItems?: (close: () => void) => ReactNode
}

export function ProjectTile({ project, searchQuery, menuItems }: ProjectTileProps) {
  const [copied, setCopied] = useState(false)

  const copyProjectId = async (close: () => void) => {
    await navigator.clipboard.writeText(project.id)
    setCopied(true)
    setTimeout(() => {
      setCopied(false)
      close()
    }, 1000)
  }

  return (
    <div className="flex h-full flex-col">
      <Link
        href={`/projects/${project.id}`}
        aria-label={project.name}
        title={project.description ? `${project.name}: ${project.description}` : project.name}
        className={`block aspect-[2/3] overflow-hidden rounded-md bg-gray-100 dark:bg-gray-800 shadow-sm ${focusRing} focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-950`}
      >
        {project.coverImage ? (
          <OptimizedImage src={project.coverImage} variant="medium" alt="" className="h-full w-full object-cover" />
        ) : (
          <ThreadCover title={project.name} decorative />
        )}
      </Link>

      <div className="flex flex-1 flex-col pt-2">
        {project.coverImage && (
          <h4 className="font-story text-sm font-semibold leading-snug text-gray-900 dark:text-gray-100 line-clamp-2">
            <HighlightText text={project.name} query={searchQuery} />
          </h4>
        )}
        <p className="text-xs leading-5 text-gray-500 dark:text-gray-400">
          {project.isArchived ? 'Archived' : statusLine(project)}
        </p>

        <div className="mt-auto flex items-center gap-1 pt-1.5">
          <Link
            href={`/projects/${project.id}/write`}
            aria-label={`Write ${project.name}`}
            className={`${buttonSecondary} flex-1`}
          >
            Write
          </Link>
          <OverflowMenu label={`Actions for ${project.name}`}>
            {close => (
              <>
                {project.shortUrl && (
                  <Link href={`/p/${project.shortUrl}`} className={menuItemClass}>
                    View reader page
                  </Link>
                )}
                <button type="button" onClick={() => void copyProjectId(close)} className={menuItemClass} title={project.id}>
                  <span className="flex-1">{copied ? 'Copied' : 'Copy project ID'}</span>
                  <code className="text-xs text-gray-500 dark:text-gray-400">{project.id.slice(0, 8)}…</code>
                </button>
                {menuItems?.(close)}
              </>
            )}
          </OverflowMenu>
        </div>
      </div>
    </div>
  )
}
