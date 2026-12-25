'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { OptimizedImage } from '@/components/OptimizedImage'
import { ProjectTabs } from './ProjectTabs'
import { StatusBadge } from './StatusBadge'
import { ProjectActions } from './ProjectActions'
import { ThreadCover } from '@/components/ThreadCover'
import { focusRing } from '@/lib/ui'
import type { ProjectSummary } from './useProjectSummary'

interface ProjectPageHeaderProps {
  projectId: string
  /** Null while loading: the band renders with placeholders so the page doesn't jump. */
  summary: ProjectSummary | null
  /** Trailing breadcrumb segment for this page, e.g. "Settings". */
  pageTitle: string
  /** Optional right-aligned content, e.g. a page-specific action. */
  actions?: ReactNode
}

/**
 * The compact project band for pages other than the dashboard: breadcrumb,
 * cover thumb, name and status, actions, and the same tab row the dashboard
 * shows. Keeps every project page one click from every other.
 */
export function ProjectPageHeader({ projectId, summary, pageTitle, actions }: ProjectPageHeaderProps) {
  const isLive = summary?.publishConfig.publishingMode === 'live'
  const openFeedback = summary && summary.publishConfig.enableAnnotations
    ? summary.annotationStats.open + summary.annotationStats.acknowledged
    : 0

  return (
    <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
          <Link href="/dashboard" className={crumb}>Projects</Link>
          <Chevron />
          {summary ? (
            <Link href={`/projects/${projectId}`} className={`${crumb} min-w-0 font-story`}>
              <span className="truncate">{summary.project.name}</span>
            </Link>
          ) : (
            <span className="inline-block h-4 w-32 rounded bg-gray-100 dark:bg-gray-700 animate-pulse" />
          )}
          <Chevron />
          <span className="shrink-0 text-gray-700 dark:text-gray-200">{pageTitle}</span>
        </nav>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
          <Link
            href={`/projects/${projectId}`}
            aria-label="Project overview"
            className={`shrink-0 w-9 h-[52px] rounded overflow-hidden shadow-sm bg-gray-100 dark:bg-gray-700 ${focusRing}`}
          >
            {summary && (summary.project.coverImage ? (
              <OptimizedImage src={summary.project.coverImage} variant="thumb" alt="" className="w-full h-full object-cover" />
            ) : (
              <ThreadCover title={summary.project.name} shape="swatch" decorative />
            ))}
          </Link>

          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {summary ? (
              <>
                <Link
                  href={`/projects/${projectId}`}
                  className={`max-sm:py-2 min-w-0 font-story text-xl font-semibold text-gray-900 dark:text-gray-100 leading-tight break-words rounded-sm hover:underline decoration-gray-300 dark:decoration-gray-600 underline-offset-4 ${focusRing}`}
                >
                  {summary.project.name}
                </Link>
                <StatusBadge isLive={isLive} visibility={summary.publishConfig.projectVisibility} />
              </>
            ) : (
              <span className="inline-block h-6 w-56 rounded bg-gray-200 dark:bg-gray-700 animate-pulse" />
            )}
          </div>

          <div className="flex w-full sm:w-auto items-center gap-2">
            {actions}
            <div className="flex-1">
              <ProjectActions projectId={projectId} />
            </div>
          </div>
        </div>

        {summary ? (
          <ProjectTabs
            projectId={projectId}
            bobbins={summary.bobbins}
            bobbinStats={summary.bobbinStats}
            openFeedback={openFeedback}
          />
        ) : (
          <div className="mt-4 h-[42px]" aria-hidden="true" />
        )}
      </div>
    </header>
  )
}

const crumb =
  `inline-flex min-h-10 sm:min-h-0 items-center rounded-sm transition-colors hover:text-gray-900 dark:hover:text-gray-100 ${focusRing}`

function Chevron() {
  return (
    <svg className="w-3.5 h-3.5 shrink-0 text-gray-500 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  )
}
