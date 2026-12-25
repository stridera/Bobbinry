'use client'

import { ReactNode } from 'react'
import { buttonSecondary } from '@/lib/ui'
import { BobbinMetadata } from './types'

interface BobbinCardProps {
  bobbin: BobbinMetadata
  onViewDetails: () => void
  /** Install, uninstall and similar; omit when there is nothing to do here. */
  actionSlot?: ReactNode
}

/** What a writer should know before installing. */
function notesFor({ capabilities, externalAccess }: BobbinMetadata): string[] {
  const notes: string[] = []
  if (capabilities?.ai) notes.push('Uses AI')
  if (capabilities?.external) {
    const services = externalAccess ? externalAccess.hosts.length || externalAccess.permissions.length : 0
    notes.push(services ? `Connects to ${services} outside service${services === 1 ? '' : 's'}` : 'Connects to outside services')
  }
  return notes
}

export function BobbinCard({ bobbin, onViewDetails, actionSlot }: BobbinCardProps) {
  const notes = notesFor(bobbin)
  return (
    <article className="flex flex-col rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100">{bobbin.name}</h3>
        {bobbin.isInstalled && (
          <span className="shrink-0 rounded-full bg-green-100 px-2 py-1 text-xs font-medium text-green-800 dark:bg-green-900/30 dark:text-green-300">
            Installed
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-300 line-clamp-3">{bobbin.description}</p>
      {notes.length > 0 && (
        <p className="mt-2 text-sm text-purple-700 dark:text-purple-300">{notes.join('. ')}.</p>
      )}
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        {bobbin.author}, version {bobbin.version}
      </p>

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
        {actionSlot}
        <button type="button" onClick={onViewDetails} aria-label={`Details of ${bobbin.name}`} className={buttonSecondary}>
          Details
        </button>
      </div>
    </article>
  )
}
