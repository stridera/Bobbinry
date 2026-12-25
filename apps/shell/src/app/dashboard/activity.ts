import { CONTENT_TYPE_LABELS, type ContentType } from '@bobbinry/types'

export interface Activity {
  entity: {
    id: string
    projectId: string
    bobbinId: string
    collectionName: string
    contentType?: ContentType | null
    entityData: any
    lastEditedAt: string
  }
  projectName: string
  projectId: string
}

export function activityTitle({ entity }: Activity): string {
  return entity.entityData?.title || entity.entityData?.name || `Untitled ${activityType(entity).toLowerCase()}`
}

const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()

/** What a row is, in the words the author uses for it. */
export function activityType({ collectionName, contentType }: Activity['entity']): string {
  if (collectionName === 'content') return sentenceCase(CONTENT_TYPE_LABELS[contentType ?? 'chapter'] ?? 'Chapter')
  if (collectionName === 'containers') return 'Folder'
  const words = collectionName.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')
  return sentenceCase(words.replace(/ies$/, 'y').replace(/(ss|ch|sh|x)es$/, '$1').replace(/([^s])s$/, '$1'))
}

/** Deep link to the thing itself, or to its bobbin when it has no page of its own. */
export function activityHref({ projectId, entity }: Activity): string {
  const project = `/projects/${projectId}`
  const { bobbinId, collectionName, id } = entity
  if (bobbinId === 'manuscript') {
    if (collectionName === 'content') return `${project}/manuscript/content/${id}`
    if (collectionName === 'containers') return `${project}/manuscript/container/${id}`
  }
  if (bobbinId === 'entities') return `${project}/entities/${collectionName}/${id}?view=entity-editor`
  if (bobbinId === 'notes' && collectionName === 'notes') return `${project}/notes/notes/${id}?view=note-editor`
  if (['relationships', 'timeline', 'goals'].includes(bobbinId)) return `${project}/${bobbinId}`
  return project
}
