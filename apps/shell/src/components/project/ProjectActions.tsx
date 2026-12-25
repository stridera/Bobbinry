import type { ReactNode } from 'react'
import Link from 'next/link'
import { OverflowMenu, menuItemClass } from '@/components/OverflowMenu'
import { buttonPrimary, buttonSecondary } from '@/lib/ui'
import { ProjectSettingsLink } from './ProjectSettingsLink'

interface ProjectActionsProps {
  projectId: string
  /** Public reader URL, when the project is live. */
  readerHref?: string | null
  /** Shown before the links at every width, e.g. search. */
  children?: ReactNode
}

/**
 * The action row of a project band. Write is always visible; on phones the
 * other destinations move into a menu.
 */
export function ProjectActions({ projectId, readerHref, children }: ProjectActionsProps) {
  return (
    <div className="flex items-center gap-2">
      {children}
      <div className="hidden sm:flex items-center gap-2">
        <ProjectSettingsLink projectId={projectId} />
        {readerHref && (
          <Link href={readerHref} className={buttonSecondary}>
            Reader page
          </Link>
        )}
        <Link href={`/publish/${projectId}`} className={buttonSecondary}>
          Publisher
        </Link>
      </div>
      <Link href={`/projects/${projectId}/write`} className={`${buttonPrimary} order-first flex-1 sm:order-none sm:flex-none`}>
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
        </svg>
        Write
      </Link>
      <div className="sm:hidden">
        <OverflowMenu label="More project actions">
          {() => (
            <>
              <Link href={`/projects/${projectId}/settings`} className={menuItemClass}>Project settings</Link>
              {readerHref && <Link href={readerHref} className={menuItemClass}>Reader page</Link>}
              <Link href={`/publish/${projectId}`} className={menuItemClass}>Publisher</Link>
            </>
          )}
        </OverflowMenu>
      </div>
    </div>
  )
}
