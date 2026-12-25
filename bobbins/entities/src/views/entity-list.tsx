/**
 * Entity List View
 *
 * Grid/list view of entities with search, filtering, and pagination
 */

import { ArrowUpIcon, ArrowDownIcon, DocumentIcon, PlusIcon } from '@bobbinry/ui-components'
import { newEntryLabel } from '../labels'
import { useState, useEffect, useMemo } from 'react'
import type { BobbinrySDK } from '@bobbinry/sdk'
import type { EntityTypeDefinition } from '../types'
import { normalizeTypeConfig } from '../types'
import { cropToCssStyles, getEntityThumbnail, type EntityThumbnail } from '../images'

interface EntityListViewProps {
  projectId: string
  bobbinId: string
  viewId: string
  sdk: BobbinrySDK
  entityType?: string
}

const ITEMS_PER_PAGE = 20

/**
 * Resized-variant URL for an upload (mirrors `variantKey` in
 * apps/api/src/lib/image-variants.ts and `getVariantUrl` in the shell, which
 * this package can't import). Older uploads may predate variants, so callers
 * must fall back to the original on error.
 */
function thumbVariantUrl(originalUrl: string): string {
  const lastDot = originalUrl.lastIndexOf('.')
  if (lastDot === -1) return `${originalUrl}__thumb.webp`
  return `${originalUrl.substring(0, lastDot)}__thumb.webp`
}

/**
 * Card thumbnail honouring the author's crop rect, so the editor's list
 * matches the reader cards (which render through CroppedImage). Falls back to
 * object-cover for entities with no crop.
 *
 * The frame the caller supplies should be THUMBNAIL_ASPECT (3:4). Crops are
 * locked to that aspect and `cropToCssStyles` centres the crop in the frame,
 * so a wider frame shows only the crop's middle band — which for a portrait
 * is the torso, not the face.
 */
function CardThumb({
  thumbnail,
  alt,
  className,
}: {
  thumbnail: EntityThumbnail
  alt: string
  className: string
}) {
  const [src, setSrc] = useState(() => thumbVariantUrl(thumbnail.url))
  useEffect(() => {
    setSrc(thumbVariantUrl(thumbnail.url))
  }, [thumbnail.url])

  const cropStyles = cropToCssStyles(thumbnail.crop)
  const handleError = () => {
    if (src !== thumbnail.url) setSrc(thumbnail.url)
  }
  return (
    <div className={`relative overflow-hidden bg-gray-100 dark:bg-gray-700 ${className}`}>
      {cropStyles ? (
        <div style={cropStyles.box}>
          <img
            src={src}
            alt={alt}
            style={cropStyles.image}
            loading="lazy"
            draggable={false}
            onError={handleError}
          />
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          className="absolute inset-0 h-full w-full object-cover"
          loading="lazy"
          draggable={false}
          onError={handleError}
        />
      )}
    </div>
  )
}

export default function EntityListView({
  sdk,
  projectId,
  entityType,
}: EntityListViewProps) {
  const [typeConfig, setTypeConfig] = useState<EntityTypeDefinition | null>(null)
  const [entities, setEntities] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Search & Filter state
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [sortBy, setSortBy] = useState<'name' | 'created' | 'updated'>('created')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1)

  useEffect(() => {
    if (entityType) {
      loadTypeConfig()
      loadEntities()
    }
  }, [entityType])

  async function loadTypeConfig() {
    try {
      setError(null)
      console.log('[EntityList] Loading type config for:', entityType)

      const result = await sdk.entities.query({ collection: 'entity_type_definitions' })
      const config = result.data.find((t: any) =>
        (t.type_id || t.typeId) === entityType
      )

      if (!config) {
        console.warn(`[EntityList] Entity type "${entityType}" not found in entity_type_definitions`)
        setError(`Entity type "${entityType}" is not managed by the entities bobbin`)
        setLoading(false)
        return
      }

      const normalized = normalizeTypeConfig(config)
      setTypeConfig(normalized)
      console.log('[EntityList] Loaded type config:', normalized)
    } catch (err: any) {
      console.error('[EntityList] Failed to load type config:', err)
      setError(err.message || 'Failed to load entity type configuration')
    }
  }

  async function loadEntities() {
    try {
      setLoading(true)
      setError(null)

      console.log('[EntityList] Loading entities for:', entityType)

      const result = await sdk.entities.query({ collection: entityType!, limit: 1000 })
      setEntities(result.data)
      console.log('[EntityList] Loaded entities:', result.data)

      setLoading(false)
    } catch (err: any) {
      console.error('[EntityList] Failed to load entities:', err)
      setError(err.message || 'Failed to load entities')
      setLoading(false)
    }
  }

  // Get all unique tags from entities
  const allTags = useMemo(() => {
    const tagSet = new Set<string>()
    entities.forEach(entity => {
      if (Array.isArray(entity.tags)) {
        entity.tags.forEach((tag: string) => tagSet.add(tag))
      }
    })
    return Array.from(tagSet).sort()
  }, [entities])

  // Filter and search entities
  const filteredEntities = useMemo(() => {
    let filtered = [...entities]

    // Apply search filter
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase()
      filtered = filtered.filter(entity => {
        const nameMatch = entity.name?.toLowerCase().includes(term)
        const descMatch = entity.description?.toLowerCase().includes(term)

        // Also search in subtitle fields if configured
        const subtitleMatch = typeConfig?.subtitleFields.some(fieldName => {
          const value = entity[fieldName]
          return value?.toString().toLowerCase().includes(term)
        })

        return nameMatch || descMatch || subtitleMatch
      })
    }

    // Apply tag filter
    if (selectedTags.length > 0) {
      filtered = filtered.filter(entity => {
        if (!Array.isArray(entity.tags)) return false
        return selectedTags.every(tag => entity.tags.includes(tag))
      })
    }

    // Apply sorting
    filtered.sort((a, b) => {
      let aVal, bVal

      if (sortBy === 'name') {
        aVal = a.name || ''
        bVal = b.name || ''
      } else if (sortBy === 'created') {
        aVal = a.created_at || 0
        bVal = b.created_at || 0
      } else {
        aVal = a.updated_at || 0
        bVal = b.updated_at || 0
      }

      if (sortOrder === 'asc') {
        return aVal > bVal ? 1 : -1
      } else {
        return aVal < bVal ? 1 : -1
      }
    })

    return filtered
  }, [entities, searchTerm, selectedTags, sortBy, sortOrder, typeConfig])

  // Paginate filtered results
  const paginatedEntities = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE
    const end = start + ITEMS_PER_PAGE
    return filteredEntities.slice(start, end)
  }, [filteredEntities, currentPage])

  const totalPages = Math.ceil(filteredEntities.length / ITEMS_PER_PAGE)

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, selectedTags, sortBy, sortOrder])

  function handleCreateNew() {
    console.log('[EntityList] Creating new entity')

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bobbinry:navigate', {
        detail: {
          entityType,
          entityId: 'new',
          bobbinId: 'entities',
          metadata: {
            view: 'entity-editor',
            isNew: true,
            typeConfig
          }
        }
      }))
    }
  }

  function handleAllTypes() {
    if (typeof window === 'undefined') return
    window.dispatchEvent(new CustomEvent('bobbinry:navigate', {
      detail: {
        entityType: 'entity_type_definitions',
        entityId: 'publishing',
        bobbinId: 'entities',
        metadata: { view: 'publishing', typeLabel: 'Types', typeIcon: '📚' },
      },
    }))
  }

  function handleEditType() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bobbinry:navigate', {
        detail: {
          entityType: 'entity_type_definitions',
          entityId: 'config',
          bobbinId: 'entities',
          metadata: { view: 'config', editTypeId: entityType }
        }
      }))
    }
  }

  function handleEntityClick(entity: any) {
    console.log('[EntityList] Opening entity:', entity.id)

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bobbinry:navigate', {
        detail: {
          entityType,
          entityId: entity.id,
          bobbinId: 'entities',
          metadata: {
            view: 'entity-editor',
            isNew: false,
            typeConfig
          }
        }
      }))
    }
  }

  function toggleTag(tag: string) {
    setSelectedTags(prev =>
      prev.includes(tag)
        ? prev.filter(t => t !== tag)
        : [...prev, tag]
    )
  }

  function humanizeFieldName(name: string): string {
    return name
      .split('_')
      .map(part => (part ? part[0]!.toUpperCase() + part.slice(1) : part))
      .join(' ')
  }

  function getSubtitleText(entity: any): string {
    if (!typeConfig?.subtitleFields.length) return ''

    return typeConfig.subtitleFields
      .map(fieldName => {
        const value = entity[fieldName]
        if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) {
          return null
        }
        const fieldDef = typeConfig.customFields.find((f: any) => f.name === fieldName)
        // Relations resolve to raw ids here — skip rather than show a UUID.
        if (fieldDef?.type === 'relation') return null
        const label = fieldDef?.label ?? humanizeFieldName(fieldName)
        const rendered = Array.isArray(value) ? value.join(', ') : String(value)
        return `${label} ${rendered}`
      })
      .filter((x): x is string => Boolean(x))
      .join(' • ')
  }

  function stripHtml(html: string): string {
    return html
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim()
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-gray-600 dark:text-gray-400">Loading...</div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-full p-6">
        <div className="max-w-md p-6 bg-red-50 dark:bg-red-900/20 border border-red-300 dark:border-red-700 rounded-lg">
          <h2 className="text-lg font-semibold text-red-700 dark:text-red-300 mb-2">
            Error loading entities
          </h2>
          <p className="text-red-600 dark:text-red-400">{error}</p>
        </div>
      </div>
    )
  }

  const displayStyle = typeConfig?.listLayout?.display || 'grid'
  const cardSize = typeConfig?.listLayout?.cardSize || 'medium'

  // Grid cards carry a full-bleed 3:4 portrait, so column counts are tuned
  // for that height rather than the old wide-strip thumbnail: a 3-up medium
  // grid would be ~700px tall per card on a wide editor.
  const gridClasses = {
    small: 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8',
    medium: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5',
    large: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  }[cardSize]

  // The portrait well is only earned when the type actually has artwork.
  // Types with no images at all (spells, items…) render as text cards rather
  // than rows of tall empty icon wells; types with some art get an icon well
  // on the art-less entries so the rows stay aligned.
  const typeHasArt = entities.some(entity => getEntityThumbnail(entity) !== null)

  return (
    <div className="flex flex-col h-full bg-gray-50 dark:bg-gray-900">
      {/* Header */}
      <div className="border-b border-gray-200 dark:border-gray-700 p-4 sm:p-8 bg-white dark:bg-gray-800">
        <button
          type="button"
          onClick={handleAllTypes}
          className="group mb-3 inline-flex min-h-10 lg:min-h-0 items-center gap-1 rounded text-xs text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
          title="Back to all types"
        >
          <svg aria-hidden className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          All types
        </button>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex min-w-0 items-center gap-3">
            {typeConfig && <span className="text-4xl">{typeConfig.icon}</span>}
            <div>
              <h1 className="mb-1 break-words font-display text-2xl sm:text-3xl font-semibold text-gray-900 dark:text-gray-100">
                {typeConfig?.label || 'Entities'}
              </h1>
              <p className="text-sm text-gray-600 dark:text-gray-400">
                {filteredEntities.length} {filteredEntities.length === 1 ? 'item' : 'items'}
                {entities.length !== filteredEntities.length && ` (${entities.length} total)`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleEditType}
              className="flex min-h-10 min-w-10 items-center justify-center px-3 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
              title="Edit entity type"
              aria-label="Edit entity type"
            >
              <svg aria-hidden className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
            </button>
            <button
              onClick={handleCreateNew}
              className="inline-flex min-h-10 items-center gap-1.5 px-4 py-2 bg-blue-600 dark:bg-blue-700 text-white rounded-lg hover:bg-blue-700 dark:hover:bg-blue-600 font-medium cursor-pointer"
            >
              <PlusIcon /> {newEntryLabel(typeConfig?.label || 'Entities')}
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="space-y-3">
          <input
            type="text"
            placeholder="Search by name, description..."
            aria-label="Search entries"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
          />

          <div className="flex items-center gap-4 flex-wrap">
            {/* Tag filter */}
            {allTags.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm text-gray-600 dark:text-gray-400">Tags:</span>
                {allTags.map(tag => (
                  <button
                    key={tag}
                    onClick={() => toggleTag(tag)}
                    aria-pressed={selectedTags.includes(tag)}
                    className={`min-h-10 lg:min-h-0 px-3 py-1 rounded-full text-sm ${
                      selectedTags.includes(tag)
                        ? 'bg-blue-600 dark:bg-blue-700 text-white'
                        : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            )}

            {/* Sort controls */}
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-sm text-gray-600 dark:text-gray-400">Sort:</span>
              <select
                aria-label="Sort by"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="min-h-10 lg:min-h-0 px-3 py-1 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm"
              >
                <option value="name">Name</option>
                <option value="created">Created</option>
                <option value="updated">Updated</option>
              </select>
              <button
                onClick={() => setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}
                aria-label={sortOrder === 'asc' ? 'Sorted ascending' : 'Sorted descending'}
                className="flex min-h-10 min-w-10 lg:min-h-7 lg:min-w-0 items-center justify-center px-3 py-1 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                {sortOrder === 'asc' ? <ArrowUpIcon /> : <ArrowDownIcon />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-auto p-4 sm:p-8">
        {filteredEntities.length === 0 ? (
          <div className="text-center text-gray-600 dark:text-gray-400 mt-12">
            {searchTerm || selectedTags.length > 0 ? (
              <>
                <p className="text-lg mb-2">No matching entities found</p>
                <p className="text-sm">Try adjusting your search or filters</p>
              </>
            ) : (
              <>
                <p className="text-lg mb-2">No entities yet</p>
                <p className="text-sm">Use "{newEntryLabel(typeConfig?.label || 'Entities')}" to get started</p>
              </>
            )}
          </div>
        ) : (
          <>
            {/* Grid/List Display */}
            <div
              className={
                displayStyle === 'grid'
                  ? `grid ${gridClasses} gap-6`
                  : 'mx-auto max-w-4xl space-y-4'
              }
            >
              {paginatedEntities.map(entity => {
                const subtitle = getSubtitleText(entity)
                const rawDescription =
                  typeof entity.description === 'string' ? entity.description : ''
                const description = stripHtml(rawDescription)
                const showDescriptionFallback = !subtitle && description.length > 0
                // Resolve through the gallery so entities whose data carries
                // `images` without a synced `image_url` still show a thumb.
                const thumbnail = getEntityThumbnail(entity)
                return (
                  <div
                    key={entity.id}
                    onClick={() => handleEntityClick(entity)}
                    className={`group border-2 border-gray-200 dark:border-gray-700 rounded-lg hover:border-blue-400 dark:hover:border-blue-600 has-[:focus-visible]:border-blue-500 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-500 cursor-pointer bg-white dark:bg-gray-800 transition-colors overflow-hidden min-w-0 ${
                      displayStyle === 'list' ? 'flex items-center gap-4 p-4' : 'flex flex-col'
                    }`}
                  >
                    {displayStyle === 'list' ? (
                      thumbnail ? (
                        <CardThumb
                          thumbnail={thumbnail}
                          alt={entity.name}
                          className="w-12 h-16 flex-shrink-0 rounded"
                        />
                      ) : (
                        <div className="w-12 h-16 flex-shrink-0 flex items-center justify-center rounded bg-gray-100 dark:bg-gray-700 text-2xl">
                          {typeConfig?.icon ?? <DocumentIcon className="h-6 w-6 text-gray-500 dark:text-gray-400" />}
                        </div>
                      )
                    ) : thumbnail ? (
                      // Full-bleed portrait at the crop's own 3:4 aspect, so the
                      // author's chosen crop is shown whole — never re-cropped
                      // to a wide strip.
                      <div className="w-full overflow-hidden">
                        <CardThumb
                          thumbnail={thumbnail}
                          alt={entity.name}
                          className="w-full aspect-[3/4]"
                        />
                      </div>
                    ) : typeHasArt ? (
                      // Icon well matches the image aspect so rows of mixed cards align.
                      <div className="flex w-full aspect-[3/4] items-center justify-center bg-gray-100 dark:bg-gray-700/60 text-5xl opacity-60">
                        {typeConfig?.icon ?? <DocumentIcon className="h-6 w-6 text-gray-500 dark:text-gray-400" />}
                      </div>
                    ) : null}
                    <div className={`flex-1 min-w-0 ${displayStyle === 'list' ? '' : 'p-4'}`}>
                      <h3 className="mb-1">
                        {/* Its click bubbles to the card, which opens the entry. */}
                        <button type="button" className="block min-h-10 lg:min-h-0 w-full truncate text-left text-base font-semibold text-gray-900 dark:text-gray-100 cursor-pointer focus:outline-none group-hover:text-blue-700 dark:group-hover:text-blue-400">
                          {entity.name || 'Untitled'}
                        </button>
                      </h3>
                      {subtitle ? (
                        <p className="text-sm text-gray-600 dark:text-gray-400 mb-2 line-clamp-2">
                          {subtitle}
                        </p>
                      ) : showDescriptionFallback ? (
                        <p className="text-sm text-gray-600 dark:text-gray-400 mb-2 line-clamp-2">
                          {description}
                        </p>
                      ) : null}
                      {entity.tags && entity.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-2">
                          {entity.tags.map((tag: string, i: number) => (
                            <span
                              key={i}
                              className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded text-xs"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 mt-8">
                <button
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  disabled={currentPage === 1}
                  className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-gray-700"
                >
                  Previous
                </button>

                <span className="text-sm text-gray-600 dark:text-gray-400">
                  Page {currentPage} of {totalPages}
                </span>

                <button
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  disabled={currentPage === totalPages}
                  className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-gray-700"
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
