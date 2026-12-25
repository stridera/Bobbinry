'use client'

import { useState } from 'react'
import { ModalFrame } from '@bobbinry/ui-components'
import { apiFetch } from '@/lib/api'
import { buttonPrimary, buttonQuiet, field } from '@/lib/ui'

interface CreateCollectionModalProps {
  apiToken: string
  onCreated: () => void
  onClose: () => void
}

export function CreateCollectionModal({ apiToken, onCreated, onClose }: CreateCollectionModalProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return

    setSubmitting(true)
    setError(null)

    try {
      const res = await apiFetch('/api/collections', apiToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), description: description.trim() || undefined }),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || 'The collection was not created. Try again.')
      }

      onCreated()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The collection was not created. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ModalFrame onClose={onClose} ariaLabel="New collection">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-md p-6">
        <h2 className="font-display text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">
          New collection
        </h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="collection-name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Name
            </label>
            <input
              id="collection-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. The Ember Trilogy"
              className={`${field} w-full font-story`}
              autoFocus
              required
            />
          </div>

          <div>
            <label htmlFor="collection-desc" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Description <span className="text-gray-500 dark:text-gray-400 font-normal">(optional)</span>
            </label>
            <textarea
              id="collection-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="A short description of this collection"
              rows={3}
              className={`${field} w-full py-2 resize-none`}
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className={buttonQuiet}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !name.trim()}
              className={buttonPrimary}
            >
              {submitting ? 'Creating…' : 'Create collection'}
            </button>
          </div>
        </form>
      </div>
    </ModalFrame>
  )
}
