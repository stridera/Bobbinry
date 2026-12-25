'use client'

/**
 * A collection on the dashboard: its projects as a shelf that can be reordered
 * by dragging. The order lives in the parent, which saves and rolls it back.
 */

import { useState } from 'react'
import Link from 'next/link'
import { ConfirmModal } from '@bobbinry/sdk'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
} from '@dnd-kit/sortable'
import { OverflowMenu, menuItemClass, menuDangerClass } from '@/components/OverflowMenu'
import { SortableProjectCard } from './SortableProjectCard'
import { shelfGrid } from './shelf'
import type { Collection } from './types'

interface SortableCollectionProps {
  collection: Collection
  searchQuery?: string | undefined
  onReorder: (collectionId: string, projectIds: string[]) => void
  onDeleteCollection?: (collectionId: string) => void
  onRemoveFromCollection?: (collectionId: string, projectId: string) => void
}

export function SortableCollection({ collection, searchQuery, onReorder, onDeleteCollection, onRemoveFromCollection }: SortableCollectionProps) {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const { projects } = collection
  const headingId = `collection-${collection.id}`

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8, // 8px movement required before drag starts
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const oldIndex = projects.findIndex((p) => p.id === active.id)
    const newIndex = projects.findIndex((p) => p.id === over.id)
    onReorder(collection.id, arrayMove(projects, oldIndex, newIndex).map((p) => p.id))
  }

  return (
    <section aria-labelledby={headingId}>
      <div className="mb-4 flex items-start justify-between gap-3 border-b border-gray-200 dark:border-gray-700 pb-2">
        <div className="min-w-0">
          <h3 id={headingId} className="font-story text-lg font-semibold text-gray-900 dark:text-gray-100 break-words">{collection.name}</h3>
          {collection.description && (
            <p className="text-sm text-gray-600 dark:text-gray-400">{collection.description}</p>
          )}
          <p className="text-xs leading-5 text-gray-500 dark:text-gray-400">
            {projects.length} project{projects.length !== 1 ? 's' : ''}
          </p>
        </div>
        {onDeleteCollection && (
          <OverflowMenu label={`Actions for ${collection.name}`}>
            {close => (
              <>
                <Link href={`/projects/new?collectionId=${collection.id}`} className={menuItemClass}>
                  New project
                </Link>
                <button
                  type="button"
                  onClick={() => { close(); setShowDeleteConfirm(true) }}
                  className={menuDangerClass}
                >
                  Move to trash
                </button>
              </>
            )}
          </OverflowMenu>
        )}
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={projects.map((p) => p.id)} strategy={rectSortingStrategy}>
          <div className={shelfGrid}>
            {projects.map((project) => (
              <SortableProjectCard
                key={project.id}
                project={project}
                searchQuery={searchQuery}
                {...(onRemoveFromCollection && {
                  onRemoveFromCollection: (projectId: string) => onRemoveFromCollection(collection.id, projectId)
                })}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {onDeleteCollection && (
        <ConfirmModal
          open={showDeleteConfirm}
          title="Move to trash"
          description={`"${collection.name}" will be moved to the trash. The projects inside are not deleted. It is removed for good after 30 days.`}
          confirmLabel="Move to trash"
          variant="danger"
          onConfirm={() => {
            setShowDeleteConfirm(false)
            onDeleteCollection(collection.id)
          }}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
    </section>
  )
}
