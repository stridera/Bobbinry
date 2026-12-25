'use client'

/**
 * A shelf tile inside a collection: draggable by its handle and removable.
 */

import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { menuDangerClass } from '@/components/OverflowMenu'
import { focusRing } from '@/lib/ui'
import { ProjectTile } from './ProjectTile'
import type { Project } from './types'

interface SortableProjectCardProps {
  project: Project
  searchQuery?: string | undefined
  onRemoveFromCollection?: (projectId: string) => void
}

export function SortableProjectCard({ project, searchQuery, onRemoveFromCollection }: SortableProjectCardProps) {
  // A search shows only part of the collection, and reordering that would scramble the rest.
  const canReorder = !searchQuery
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: project.id, disabled: !canReorder })

  return (
    <div
      ref={setNodeRef}
      // Translate only: a grid move must not stretch the covers.
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`group relative ${isDragging ? 'z-10 opacity-60' : ''}`}
    >
      <ProjectTile
        project={project}
        searchQuery={searchQuery}
        menuItems={close => onRemoveFromCollection && (
          <button
            type="button"
            onClick={() => { onRemoveFromCollection(project.id); close() }}
            className={menuDangerClass}
          >
            Remove from collection
          </button>
        )}
      />
      {canReorder && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${project.name}`}
          title="Drag to reorder"
          className={`absolute right-1 top-1 flex h-10 w-10 sm:h-8 sm:w-8 touch-none items-center justify-center rounded-md bg-gray-900/70 text-white opacity-0 cursor-grab active:cursor-grabbing group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 ${focusRing}`}
        >
          <svg className="h-4 w-4" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="3" r="1.3" />
            <circle cx="5" cy="8" r="1.3" />
            <circle cx="5" cy="13" r="1.3" />
            <circle cx="11" cy="3" r="1.3" />
            <circle cx="11" cy="8" r="1.3" />
            <circle cx="11" cy="13" r="1.3" />
          </svg>
        </button>
      )}
    </div>
  )
}
