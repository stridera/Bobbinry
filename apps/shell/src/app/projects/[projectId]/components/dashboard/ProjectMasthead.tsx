'use client'

import { useState, useCallback, useRef, type ReactNode } from 'react'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { apiFetch } from '@/lib/api'
import { OptimizedImage } from '@/components/OptimizedImage'
import { SearchReplaceLauncher } from '@/components/SearchReplaceLauncher'
import { StatusBadge } from '@/components/project/StatusBadge'
import { ProjectActions } from '@/components/project/ProjectActions'
import { ThreadCover } from '@/components/ThreadCover'
import { ModalFrame } from '@bobbinry/ui-components'
import { buttonDanger, buttonPrimary, buttonQuiet, buttonSecondary, errorBox, field, focusRing } from '@/lib/ui'

export interface MastheadStats {
  /** Sum of word_count across active narrative-type entities. */
  words: number
  /** Active narrative-type entities (chapter/scene/prologue/epilogue/interlude). */
  chapters: number
  /** Chapters whose publication is currently `published`. */
  published: number
  reads: number
  comments: number
  /** Open + acknowledged annotations, or null when feedback is disabled. */
  openFeedback: number | null
}

interface ProjectMastheadProps {
  projectId: string
  name: string
  description: string | null
  coverImage: string | null
  publishingMode: string
  projectVisibility?: string | undefined
  /** Public reader URL for the project, or null when it has none yet. */
  readerHref: string | null
  stats: MastheadStats
  onUpdate: (updates: { name?: string; description?: string | null; coverImage?: string | null }) => void
  /** Rendered flush with the bottom edge of the band — the project tab row. */
  children?: ReactNode
}

/**
 * Identity strip at the top of every project page: cover thumbnail, name,
 * description, status badges, the at-a-glance numbers, and the primary
 * actions. Replaces the old page header + 240px cover banner pair.
 */
export function ProjectMasthead({
  projectId,
  name,
  description,
  coverImage,
  publishingMode,
  projectVisibility,
  readerHref,
  stats,
  onUpdate,
  children,
}: ProjectMastheadProps) {
  const { data: session } = useSession()
  const apiToken = session?.apiToken
  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState(name)
  const [editDescription, setEditDescription] = useState(description || '')
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [viewingCover, setViewingCover] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const coverButtonRef = useRef<HTMLButtonElement>(null)

  const isLive = publishingMode === 'live'

  const closeCover = () => {
    setViewingCover(false)
    coverButtonRef.current?.focus()
  }

  const startEditing = () => {
    setEditName(name)
    setEditDescription(description || '')
    setEditing(true)
  }

  const handleSave = async () => {
    if (!editName.trim() || !apiToken) return
    setSaving(true)
    setError(null)
    try {
      const response = await apiFetch(`/api/projects/${projectId}`, apiToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim() || null,
          coverImage
        })
      })
      if (!response.ok) throw new Error(`Save failed (${response.status})`)
      onUpdate({ name: editName.trim(), description: editDescription.trim() || null })
      setEditing(false)
    } catch (err) {
      console.error('Failed to save:', err)
      setError('Your changes were not saved. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  const handleUpload = useCallback(async (file: File) => {
    if (!apiToken) return
    if (!file.type.startsWith('image/')) {
      setError('That file is not an image. Choose a JPG, PNG, WebP or GIF.')
      return
    }
    setUploading(true)
    setError(null)
    try {
      const presignRes = await apiFetch('/api/uploads/presign', apiToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size, context: 'cover', projectId })
      })
      if (!presignRes.ok) {
        const errBody = await presignRes.json().catch(() => ({}))
        throw new Error(errBody.error || `Presign failed (${presignRes.status})`)
      }
      const { uploadUrl, fileKey } = await presignRes.json()
      const putRes = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file })
      if (!putRes.ok) {
        throw new Error(`Upload to storage failed (${putRes.status})`)
      }
      const confirmRes = await apiFetch('/api/uploads/confirm', apiToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileKey, filename: file.name, contentType: file.type, size: file.size, context: 'cover', projectId })
      })
      if (!confirmRes.ok) {
        const errBody = await confirmRes.json().catch(() => ({}))
        throw new Error(errBody.error || `Confirm failed (${confirmRes.status})`)
      }
      const { url } = await confirmRes.json()

      // Also persist to project
      const saveRes = await apiFetch(`/api/projects/${projectId}`, apiToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description, coverImage: url })
      })
      if (!saveRes.ok) {
        throw new Error(`Saving the cover failed (${saveRes.status})`)
      }
      onUpdate({ coverImage: url })
    } catch (err) {
      console.error('Cover upload failed:', err)
      setError('The cover was not uploaded. Check your connection and try again.')
    } finally {
      setUploading(false)
    }
  }, [apiToken, projectId, name, description, onUpdate])

  const handleRemoveCover = async () => {
    if (!apiToken) return
    setError(null)
    try {
      const res = await apiFetch(`/api/projects/${projectId}`, apiToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description, coverImage: null })
      })
      if (!res.ok) throw new Error(`Remove failed (${res.status})`)
      onUpdate({ coverImage: null })
    } catch (err) {
      console.error('Failed to remove cover:', err)
      setError('The cover was not removed. Check your connection and try again.')
    }
  }

  const statItems: Array<{ label: string; value: number; title?: string }> = [
    {
      label: 'words',
      value: stats.words,
      title: 'Words across all active chapters, scenes, prologues, epilogues, and interludes. Outlines and supporting docs are excluded.',
    },
    { label: stats.chapters === 1 ? 'chapter' : 'chapters', value: stats.chapters },
    { label: 'published', value: stats.published },
  ]
  if (isLive) {
    statItems.push({ label: 'reads', value: stats.reads, title: 'Total chapter views' })
    statItems.push({ label: 'comments', value: stats.comments })
    if (stats.openFeedback !== null) {
      statItems.push({ label: 'open feedback', value: stats.openFeedback, title: 'Reader annotations awaiting a response' })
    }
  }

  const openFilePicker = () => fileInputRef.current?.click()

  return (
    <>
    <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
          <Link href="/dashboard" className={`inline-flex min-h-10 sm:min-h-0 items-center rounded-sm hover:text-gray-900 dark:hover:text-gray-100 ${focusRing}`}>Projects</Link>
          <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
          <span className="font-story text-gray-700 dark:text-gray-200 truncate">{name}</span>
        </nav>

        <div className="mt-3 grid grid-cols-[72px_minmax(0,1fr)] sm:grid-cols-[88px_minmax(0,1fr)_auto] items-start gap-x-4 sm:gap-x-5 gap-y-3 sm:gap-y-2">
          {/* Cover thumbnail: a book cover, not a banner */}
          <div
            className="sm:row-span-3 flex flex-col items-center gap-1"
            onDrop={(e) => {
              e.preventDefault()
              const file = e.dataTransfer.files[0]
              if (file) handleUpload(file)
            }}
            onDragOver={(e) => e.preventDefault()}
          >
            <button
              ref={coverButtonRef}
              type="button"
              onClick={coverImage ? () => setViewingCover(true) : openFilePicker}
              disabled={uploading}
              aria-label={coverImage ? 'View cover' : 'Add a cover image'}
              title={coverImage ? 'View cover' : 'Add a cover image'}
              className={`block w-full aspect-[2/3] rounded-md overflow-hidden shadow-sm bg-gray-100 dark:bg-gray-700 cursor-pointer ${focusRing}`}
            >
              {coverImage ? (
                <OptimizedImage src={coverImage} variant="thumb" alt="" className="w-full h-full object-cover" />
              ) : (
                <ThreadCover title={name} decorative />
              )}
            </button>
            <button type="button" onClick={openFilePicker} disabled={uploading} className={`${buttonQuiet} w-full !px-0 !text-xs`}>
              {uploading ? 'Uploading…' : coverImage ? 'Change cover' : 'Add cover'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              aria-label="Cover image file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleUpload(file)
                e.target.value = ''
              }}
            />
          </div>

          {editing ? (
            <div className="min-w-0 sm:col-span-2 space-y-3">
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false) }}
                aria-label="Project name"
                className={`${field} w-full font-story !text-xl font-semibold`}
                placeholder="Project name"
                autoFocus
              />
              <textarea
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                rows={3}
                aria-label="Project description"
                className={`${field} w-full py-2 font-story resize-y`}
                placeholder="What is it about?"
              />
              <div className="flex gap-2">
                <button type="button" onClick={handleSave} disabled={saving || !editName.trim()} className={buttonPrimary}>
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button type="button" onClick={() => setEditing(false)} className={buttonSecondary}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h1
                  className="min-w-0 font-story text-2xl sm:text-[28px] leading-tight font-semibold text-gray-900 dark:text-gray-100 cursor-text break-words"
                  onClick={startEditing}
                  title="Click to edit"
                >
                  {name}
                </h1>
                <StatusBadge isLive={isLive} visibility={projectVisibility} />
                <button
                  type="button"
                  onClick={startEditing}
                  aria-label="Edit name and description"
                  title="Edit name and description"
                  className={`inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-md text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer ${focusRing}`}
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487z" />
                  </svg>
                </button>
              </div>

              <div className="col-span-2 sm:col-span-1">
                <ProjectActions projectId={projectId} readerHref={isLive ? readerHref : null}>
                  <SearchReplaceLauncher projectId={projectId} apiToken={apiToken} defaultScope="project" iconOnly />
                </ProjectActions>
              </div>

              <p
                className={`col-span-2 sm:col-start-2 font-story text-sm leading-relaxed cursor-text ${description ? 'text-gray-600 dark:text-gray-400' : 'text-gray-500 dark:text-gray-400 italic'}`}
                onClick={startEditing}
                title="Click to edit"
              >
                {description || 'Add a description'}
              </p>

              <dl className="col-span-2 sm:col-start-2 grid grid-cols-3 gap-x-3 gap-y-2 sm:flex sm:flex-wrap sm:items-baseline sm:gap-x-5">
                {statItems.map(item => (
                  <div key={item.label} className="flex flex-wrap items-baseline gap-x-1.5" title={item.title}>
                    <dd className="font-display text-lg font-semibold tabular-nums text-gray-900 dark:text-gray-100 leading-tight">
                      {item.value.toLocaleString()}
                    </dd>
                    <dt className="text-xs text-gray-500 dark:text-gray-400">{item.label}</dt>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>

        {error && <p role="alert" className={`${errorBox} mt-3`}>{error}</p>}

        {children}
      </div>
    </header>

    {/* Cover lightbox */}
    {coverImage && viewingCover && (
      <ModalFrame onClose={closeCover} ariaLabel={`Cover of ${name}`}>
        <div className="flex max-h-full flex-col items-center gap-3">
          <OptimizedImage
            src={coverImage}
            variant="medium"
            alt={`Cover of ${name}`}
            className="min-h-0 max-w-full max-h-[75vh] object-contain rounded-lg"
          />
          <div className="flex gap-2 rounded-lg bg-white dark:bg-gray-800 p-2">
            <button type="button" onClick={closeCover} autoFocus className={buttonSecondary}>Close</button>
            <button type="button" onClick={() => { closeCover(); openFilePicker() }} className={buttonSecondary}>Change cover</button>
            <button type="button" onClick={() => { closeCover(); void handleRemoveCover() }} className={buttonDanger}>Remove cover</button>
          </div>
        </div>
      </ModalFrame>
    )}
    </>
  )
}
