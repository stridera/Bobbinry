/**
 * Full-screen image lightbox with prev/next navigation for entity galleries.
 * Grew out of the single-image lightbox that lived in CompactCardLayout.
 */

import { CloseIcon, ChevronLeftIcon, ChevronRightIcon } from '@bobbinry/ui-components'
import { useCallback, useEffect, useState } from 'react'
import { imageAltText, type EntityImage } from '../images'
import { ImageCredit } from './ImageCredit'
import { useSaveStatus } from './UploadContext'

interface ImageLightboxProps {
  images: EntityImage[]
  startIndex: number
  onClose: () => void
  /**
   * When set, image details (caption, alt text, artist credit) render as
   * editable inputs and changes commit here as a partial image patch.
   */
  onImageChange?: ((index: number, patch: Partial<EntityImage>) => void) | undefined
}

export function ImageLightbox({ images, startIndex, onClose, onImageChange }: ImageLightboxProps) {
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(startIndex, 0), Math.max(images.length - 1, 0))
  )
  // The editor's save pill sits in the header, which this overlay covers —
  // mirror it here so detail edits don't feel like they vanished.
  const saveStatus = useSaveStatus()

  const prev = useCallback(() => {
    setIndex(i => (i - 1 + images.length) % images.length)
  }, [images.length])
  const next = useCallback(() => {
    setIndex(i => (i + 1) % images.length)
  }, [images.length])

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        e.preventDefault()
        prev()
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        e.preventDefault()
        next()
      }
    }
    // Capture phase so Escape closes the lightbox before any enclosing
    // modal's own Escape handler closes the whole dialog.
    window.addEventListener('keydown', handleKey, true)
    return () => window.removeEventListener('keydown', handleKey, true)
  }, [onClose, prev, next, images.length])

  const current = images[index]
  if (!current) return null

  const navButtonClass =
    'absolute top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/15 hover:bg-white/30 text-white text-xl flex items-center justify-center cursor-pointer transition-colors'
  const detailInputClass =
    'rounded-md border border-white/20 bg-black/40 px-3 py-1.5 text-white placeholder:text-gray-400 focus:border-white/50 focus:outline-none'

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-8 cursor-pointer"
      onClick={onClose}
      role="dialog"
      aria-label="Image viewer"
    >
      <div
        className="relative flex max-h-[90vh] max-w-5xl flex-col items-center gap-3"
        onClick={e => e.stopPropagation()}
      >
        <img
          src={current.url}
          alt={imageAltText(current)}
          className="max-w-full max-h-[80vh] object-contain rounded-lg shadow-2xl cursor-default"
        />

        {onImageChange ? (
          <div className="flex w-full max-w-md flex-col gap-1.5">
            <input
              type="text"
              value={current.caption ?? ''}
              onChange={e => onImageChange(index, { caption: e.target.value })}
              placeholder="Add a caption…"
              aria-label="Caption"
              className={`${detailInputClass} text-center text-sm`}
            />
            <input
              type="text"
              value={current.alt ?? ''}
              onChange={e => onImageChange(index, { alt: e.target.value })}
              placeholder="Alt text (for screen readers)…"
              aria-label="Alt text"
              className={`${detailInputClass} text-xs`}
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                value={current.artist ?? ''}
                onChange={e => onImageChange(index, { artist: e.target.value })}
                placeholder="Illustrated by…"
              aria-label="Artist"
                className={`${detailInputClass} flex-1 text-xs`}
              />
              <input
                type="url"
                value={current.artistUrl ?? ''}
                onChange={e => onImageChange(index, { artistUrl: e.target.value })}
                placeholder="https://artist-link…"
              aria-label="Artist link"
                className={`${detailInputClass} flex-1 text-xs`}
              />
            </div>
            <div className="flex items-center justify-between gap-3 pt-0.5">
              <span
                className={`text-[11px] ${
                  saveStatus === 'saved'
                    ? 'text-green-400'
                    : saveStatus === 'saving'
                      ? 'text-purple-300'
                      : 'text-gray-400'
                }`}
                aria-live="polite"
              >
                {saveStatus === 'saved' && 'Saved'}
                {saveStatus === 'saving' && 'Saving…'}
                {saveStatus === 'unsaved' && 'Saving in a moment…'}
                {saveStatus === null && 'Changes save automatically'}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-md bg-white/15 px-3 py-1 text-xs font-medium text-white hover:bg-white/25 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : current.caption || current.artist ? (
          <div className="flex max-w-md flex-col items-center gap-0.5 text-center">
            {current.caption && <div className="text-sm text-gray-200">{current.caption}</div>}
            <ImageCredit image={current} className="!text-gray-400" />
          </div>
        ) : null}

        {images.length > 1 && (
          <div className="text-xs tabular-nums text-gray-400">
            {index + 1} / {images.length}
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          aria-label="Close image viewer"
          className="absolute -top-3 -right-3 w-8 h-8 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-full shadow-lg flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer text-lg"
        >
          <CloseIcon />
        </button>

        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={prev}
              aria-label="Previous image"
              className={`${navButtonClass} -left-14 max-sm:left-1`}
            >
              <ChevronLeftIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={next}
              aria-label="Next image"
              className={`${navButtonClass} -right-14 max-sm:right-1`}
            >
              <ChevronRightIcon className="h-5 w-5" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
