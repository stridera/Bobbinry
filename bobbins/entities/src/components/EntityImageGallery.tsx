/**
 * Entity image gallery — the base image area on every entity.
 *
 * Renders the designated thumbnail (with its crop) or hero image plus a
 * strip of the full gallery. In edit mode the strip supports multi-file
 * upload, drag reorder, set-as-thumbnail, crop adjustment, and removal;
 * captions are edited inside the lightbox. Readonly mode (entity editor
 * view mode and the public reader) keeps the strip + lightbox so readers
 * can expand any image.
 *
 * Writes go through the plain `onFieldChange(field, value)` layout contract
 * as three field writes — `images`, `thumbnail`, and the derived legacy
 * `image_url` — so era-scoped override routing in the editor's
 * handleFieldChange applies to the gallery exactly like any other field.
 */

import { CloseIcon, PlusIcon } from '@bobbinry/ui-components'
import { useCallback, useRef, useState } from 'react'
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  useSortable,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  cropToCssStyles,
  getEntityImages,
  getEntityThumbnail,
  imageAltText,
  normalizeGallery,
  type EntityGallery,
  type EntityImage,
  type ThumbnailCrop,
} from '../images'
import { useUpload } from './UploadContext'
import { ImageCredit } from './ImageCredit'
import { ImageLightbox } from './ImageLightbox'
import { ThumbnailCropModal } from './ThumbnailCropModal'

interface EntityImageGalleryProps {
  /** Variant-resolved entity data (what the layout is rendering). */
  entity: Record<string, any>
  readonly?: boolean
  onFieldChange?: ((fieldName: string, value: any) => void) | undefined
  /** Shape of the primary image: portrait card (3:4), square, or full-width hero. */
  variant: 'portrait' | 'square' | 'hero'
  /** Height class for the hero variant, e.g. 'h-64'. */
  heroHeightClass?: string
  /** Rendered inside the primary image container (e.g. hero name overlay). */
  overlay?: React.ReactNode
  /**
   * Label of the earlier era these images are carried forward from, when the
   * selected era has no gallery of its own. Null/undefined when the gallery is
   * the era's own (or the base's).
   */
  inheritedFrom?: string | null
}

export function EntityImageGallery({
  entity,
  readonly = false,
  onFieldChange,
  variant,
  heroHeightClass = 'h-64',
  overlay,
  inheritedFrom = null,
}: EntityImageGalleryProps) {
  const uploadCtx = useUpload()
  const images = getEntityImages(entity)
  const thumbnail = getEntityThumbnail(entity)

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [cropOpen, setCropOpen] = useState(false)
  const [uploadState, setUploadState] = useState<{ done: number; total: number } | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const canEdit = !readonly && !!onFieldChange

  const commit = useCallback((gallery: EntityGallery) => {
    if (!onFieldChange) return
    const { images: nextImages, thumbnail: nextThumbnail } = normalizeGallery(gallery)
    onFieldChange('images', nextImages)
    onFieldChange('thumbnail', nextThumbnail)
    onFieldChange('image_url', nextThumbnail?.url ?? null)
  }, [onFieldChange])

  const handleFiles = useCallback(async (files: File[]) => {
    const imageFiles = files.filter(f => f.type.startsWith('image/'))
    if (imageFiles.length === 0) return
    if (!uploadCtx) {
      setUploadError('Upload not available in this context')
      return
    }
    setUploadError(null)
    setUploadState({ done: 0, total: imageFiles.length })
    const added: EntityImage[] = []
    try {
      for (const file of imageFiles) {
        const result = await uploadCtx.sdk.uploads.upload({
          file,
          projectId: uploadCtx.projectId,
          context: 'entity',
        })
        added.push({ url: result.url })
        setUploadState(s => (s ? { ...s, done: s.done + 1 } : s))
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setUploadState(null)
    }
    if (added.length > 0) {
      commit({ images: [...images, ...added], thumbnail })
    }
  }, [uploadCtx, images, thumbnail, commit])

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    if (files.length > 0) void handleFiles(files)
    e.target.value = ''
  }, [handleFiles])

  const handleRemove = useCallback((url: string) => {
    commit({ images: images.filter(img => img.url !== url), thumbnail })
  }, [images, thumbnail, commit])

  const handleSetThumbnail = useCallback((url: string) => {
    commit({ images, thumbnail: { url } })
  }, [images, commit])

  const handleCropSave = useCallback((crop: ThumbnailCrop) => {
    if (!thumbnail) return
    setCropOpen(false)
    commit({ images, thumbnail: { url: thumbnail.url, crop } })
  }, [images, thumbnail, commit])

  const handleImageChange = useCallback((index: number, patch: Partial<EntityImage>) => {
    const next = images.map((img, i) => {
      if (i !== index) return img
      const merged: EntityImage = { ...img, ...patch }
      // Empty strings mean "cleared" — drop the key entirely.
      for (const key of Object.keys(patch) as (keyof EntityImage)[]) {
        if (key !== 'url' && !merged[key]) delete merged[key]
      }
      return merged
    })
    commit({ images: next, thumbnail })
  }, [images, thumbnail, commit])

  // Space picks a tile up from the keyboard; Enter stays free to open the image.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  )
  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const from = images.findIndex(img => img.url === active.id)
    const to = images.findIndex(img => img.url === over.id)
    if (from < 0 || to < 0) return
    commit({ images: arrayMove(images, from, to), thumbnail })
  }, [images, thumbnail, commit])

  const thumbnailIndex = thumbnail ? images.findIndex(img => img.url === thumbnail.url) : -1
  const heroIndex = 0
  // Image whose credit shows under the primary: the hero for hero layouts,
  // else the designated thumbnail (falling back to the first image).
  const primaryImage =
    variant === 'hero'
      ? images[heroIndex] ?? null
      : images[thumbnailIndex >= 0 ? thumbnailIndex : 0] ?? null

  if (images.length === 0 && !canEdit) return null

  // --- Primary image -------------------------------------------------------

  let primary: React.ReactNode = null
  if (images.length === 0) {
    // Edit-mode empty state: dropzone.
    primary = (
      <button
        type="button"
        onDrop={e => {
          e.preventDefault()
          setDragOver(false)
          void handleFiles(Array.from(e.dataTransfer.files))
        }}
        onDragOver={e => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onClick={() => fileInputRef.current?.click()}
        className={`w-full ${variant === 'hero' ? 'min-h-[120px]' : 'aspect-[3/4]'} border-2 border-dashed rounded-lg flex flex-col items-center justify-center cursor-pointer transition-all ${
          dragOver
            ? 'border-blue-400 bg-blue-50/50 dark:bg-blue-900/20'
            : 'border-gray-300/60 dark:border-gray-600/60 hover:border-gray-400 dark:hover:border-gray-500 bg-gray-50/50 dark:bg-gray-800/30'
        }`}
      >
        {uploadState ? (
          <span className="text-xs text-gray-500 dark:text-gray-400">
            Uploading {uploadState.done + 1}/{uploadState.total}…
          </span>
        ) : (
          <div className="flex flex-col items-center gap-1.5 text-gray-500 dark:text-gray-400 px-4 py-6">
            <svg className="w-9 h-9 opacity-40" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <span className="text-sm text-center">Drop images or click to browse</span>
          </div>
        )}
      </button>
    )
  } else if (variant === 'hero') {
    const hero = images[heroIndex]!
    primary = (
      <div className={`w-full ${heroHeightClass} relative overflow-hidden`}>
        <button
          type="button"
          onClick={() => setLightboxIndex(heroIndex)}
          className="block h-full w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
        >
          <img src={hero.url} alt={imageAltText(hero, entity.name || 'Entity')} className="w-full h-full object-cover" />
        </button>
        {overlay}
      </div>
    )
  } else {
    const aspectClass = variant === 'square' ? 'aspect-square' : 'aspect-[3/4]'
    const cropStyles = cropToCssStyles(thumbnail?.crop)
    const primaryIndex = thumbnailIndex >= 0 ? thumbnailIndex : 0
    const primaryAlt = imageAltText(images[primaryIndex], entity.name || 'Entity')
    primary = (
      <div
        className={`relative w-full ${aspectClass} overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700 shadow-md bg-gray-100 dark:bg-gray-800 cursor-pointer group/primary`}
        onClick={() => setLightboxIndex(primaryIndex)}
      >
        {cropStyles ? (
          <div style={cropStyles.box}>
            <img src={thumbnail!.url} alt={primaryAlt} style={cropStyles.image} draggable={false} />
          </div>
        ) : (
          <img
            src={thumbnail?.url ?? images[0]!.url}
            alt={primaryAlt}
            className="absolute inset-0 h-full w-full object-cover"
            draggable={false}
          />
        )}
        {/* Its click bubbles to the frame, which opens the viewer. */}
        <button type="button" aria-label="View images" className="absolute inset-0 cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500" />
        {overlay}
        {canEdit && (
          <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1.5 pb-2 opacity-0 transition-opacity group-hover/primary:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
            <button
              type="button"
              onClick={e => { e.stopPropagation(); setCropOpen(true) }}
              className="px-2.5 py-1 bg-white/90 text-gray-800 rounded text-xs font-medium hover:bg-white cursor-pointer"
            >
              Adjust crop
            </button>
          </div>
        )}
      </div>
    )
  }

  // --- Thumbnail strip ------------------------------------------------------

  const showStrip = images.length > 1 || (canEdit && images.length > 0)
  const strip = showStrip ? (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={images.map(img => img.url)} strategy={horizontalListSortingStrategy}>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {images.map((img, i) => (
            <StripTile
              key={img.url}
              image={img}
              isThumbnail={i === thumbnailIndex}
              canEdit={canEdit}
              onOpen={() => setLightboxIndex(i)}
              onSetThumbnail={() => handleSetThumbnail(img.url)}
              onAdjustCrop={() => setCropOpen(true)}
              onRemove={() => handleRemove(img.url)}
            />
          ))}
          {canEdit && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!!uploadState}
              title="Add images"
              aria-label="Add images"
              className="flex h-14 w-14 items-center justify-center rounded-md border-2 border-dashed border-gray-300/70 text-xl text-gray-500 transition-colors hover:border-gray-400 hover:text-gray-800 dark:border-gray-600/70 dark:text-gray-400 dark:hover:border-gray-500 disabled:opacity-50"
            >
              {uploadState ? (
                <span className="text-[10px] tabular-nums">{uploadState.done + 1}/{uploadState.total}</span>
              ) : (
                <PlusIcon />
              )}
            </button>
          )}
        </div>
      </SortableContext>
    </DndContext>
  ) : null

  return (
    <div>
      {primary}
      {inheritedFrom && images.length > 0 && (
        <div
          className={`flex items-center gap-1 pt-1 text-[11px] text-gray-500 dark:text-gray-400 ${
            variant === 'hero' ? 'px-4' : ''
          }`}
          title={
            canEdit
              ? `Carried forward from ${inheritedFrom}. Adding or reordering images here gives this one its own gallery; removing them all restores the inherited one.`
              : `Carried forward from ${inheritedFrom}`
          }
        >
          <svg className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 010 5.656l-3 3a4 4 0 01-5.656-5.656l1.5-1.5m4.5-4.5l1.5-1.5a4 4 0 015.656 5.656l-3 3a4 4 0 01-5.656 0" />
          </svg>
          <span className="truncate">from {inheritedFrom}</span>
        </div>
      )}
      <ImageCredit image={primaryImage} className={variant === 'hero' ? 'px-4 pt-1.5' : 'pt-1'} />
      {strip}

      {canEdit && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          multiple
          onChange={handleFileInput}
          className="hidden"
        />
      )}
      {uploadError && <p className="mt-1 text-xs text-red-700 dark:text-red-300">{uploadError}</p>}

      {lightboxIndex !== null && (
        <ImageLightbox
          images={images}
          startIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onImageChange={canEdit ? handleImageChange : undefined}
        />
      )}
      {cropOpen && thumbnail && (
        <ThumbnailCropModal
          imageUrl={thumbnail.url}
          initialCrop={thumbnail.crop}
          onSave={handleCropSave}
          onClose={() => setCropOpen(false)}
        />
      )}
    </div>
  )
}

function StripTile({
  image,
  isThumbnail,
  canEdit,
  onOpen,
  onSetThumbnail,
  onAdjustCrop,
  onRemove,
}: {
  image: EntityImage
  isThumbnail: boolean
  canEdit: boolean
  onOpen: () => void
  onSetThumbnail: () => void
  onAdjustCrop: () => void
  onRemove: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: image.url,
    disabled: !canEdit,
  })

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`group/tile relative h-14 w-14 overflow-hidden rounded-md border ${
        isThumbnail
          ? 'border-blue-500 ring-1 ring-blue-500'
          : 'border-gray-200 dark:border-gray-700'
      } ${isDragging ? 'z-10 opacity-70' : ''} cursor-pointer bg-gray-100 dark:bg-gray-800`}
      title={image.caption || undefined}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        onClick={onOpen}
        className="block h-full w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
      >
        <img src={image.url} alt={imageAltText(image)} className="h-full w-full object-cover" draggable={false} />
      </button>
      {isThumbnail && (
        <span
          className="pointer-events-none absolute left-0.5 top-0.5 rounded bg-blue-600 px-1 text-[10px] font-semibold leading-3 text-white"
          title="Shown as the card thumbnail"
        >
          Thumb
        </span>
      )}
      {canEdit && (
        <div className="absolute inset-x-0 bottom-0 flex justify-center gap-0.5 bg-black/45 py-0.5 opacity-0 transition-opacity group-hover/tile:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
          {isThumbnail ? (
            <button
              type="button"
              onClick={e => { e.stopPropagation(); onAdjustCrop() }}
              title="Adjust thumbnail crop"
              aria-label="Adjust thumbnail crop"
              className="flex h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6 items-center justify-center rounded text-white hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <svg aria-hidden className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 3v14h14M3 7h14v14" /></svg>
            </button>
          ) : (
            <button
              type="button"
              onClick={e => { e.stopPropagation(); onSetThumbnail() }}
              title="Use as thumbnail"
              aria-label="Use as thumbnail"
              className="flex h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6 items-center justify-center rounded text-white hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <svg aria-hidden className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m12 4 2.5 5 5.5.8-4 3.9.9 5.5L12 16.6l-4.9 2.6.9-5.5-4-3.9 5.5-.8L12 4z" /></svg>
            </button>
          )}
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onRemove() }}
            title="Remove image"
            aria-label="Remove image"
            className="flex h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6 items-center justify-center rounded text-white hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <CloseIcon className="h-3 w-3" />
          </button>
        </div>
      )}
    </div>
  )
}
