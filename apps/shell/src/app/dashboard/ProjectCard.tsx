'use client'

/**
 * A project that isn't in a collection: a shelf tile that can be added to one.
 */

import { menuItemClass, menuDangerClass } from '@/components/OverflowMenu'
import { ProjectTile } from './ProjectTile'
import type { CollectionInfo, Project } from './types'

interface ProjectCardProps {
  project: Project
  collections?: CollectionInfo[]
  currentCollectionId?: string
  searchQuery?: string
  onAddToCollection?: (collectionId: string, projectId: string) => void
  onRemoveFromCollection?: (collectionId: string, projectId: string) => void
}

export function ProjectCard({ project, collections, currentCollectionId, searchQuery, onAddToCollection, onRemoveFromCollection }: ProjectCardProps) {
  return (
    <ProjectTile
      project={project}
      searchQuery={searchQuery}
      menuItems={close => (
        <>
          {collections && collections.length > 0 && (
            <div role="group" aria-label="Add to collection" className="mt-1 border-t border-gray-100 dark:border-gray-700 pt-1">
              <p className="px-3 py-1 text-xs font-medium text-gray-500 dark:text-gray-400">Add to collection</p>
              {collections.map(collection => (
                <button
                  key={collection.id}
                  type="button"
                  onClick={() => { onAddToCollection?.(collection.id, project.id); close() }}
                  className={menuItemClass}
                >
                  <span className="truncate font-story">{collection.name}</span>
                </button>
              ))}
            </div>
          )}
          {currentCollectionId && onRemoveFromCollection && (
            <button
              type="button"
              onClick={() => { onRemoveFromCollection(currentCollectionId, project.id); close() }}
              className={menuDangerClass}
            >
              Remove from collection
            </button>
          )}
        </>
      )}
    />
  )
}
