'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { config } from '@/lib/config'
import { ReaderNav } from '@/components/ReaderNav'
import { OptimizedImage } from '@/components/OptimizedImage'
import { ReaderProjectCard } from '@/components/ReaderProjectCard'
import { ThreadCover } from '@/components/ThreadCover'
import { LoadError } from '@/components/LoadError'
import { buttonSecondary, textLink } from '@/lib/ui'

interface CollectionData {
  id: string
  name: string
  description: string | null
  coverImage: string | null
  colorTheme: string | null
}

interface AuthorInfo {
  userId: string
  username: string | null
  displayName: string | null
  avatarUrl: string | null
  userName: string | null
}

interface CollectionProject {
  id: string
  name: string
  description: string | null
  coverImage: string | null
  shortUrl: string | null
  createdAt: string
  orderIndex: number
}

export default function CollectionReadPage() {
  const params = useParams()
  const authorUsername = params.authorUsername as string
  const collectionId = params.collectionId as string

  const [collection, setCollection] = useState<CollectionData | null>(null)
  const [author, setAuthor] = useState<AuthorInfo | null>(null)
  const [projects, setProjects] = useState<CollectionProject[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadCollection = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(
        `${config.apiUrl}/api/public/collections/by-author/${encodeURIComponent(authorUsername)}/${encodeURIComponent(collectionId)}`
      )
      if (!res.ok) {
        setError(res.status === 404 ? 'Collection not found' : 'Failed to load collection')
        return
      }
      const data = await res.json()
      setCollection(data.collection)
      setAuthor(data.author)
      setProjects(data.projects || [])
    } catch {
      setError('Failed to load collection')
    } finally {
      setLoading(false)
    }
  }, [authorUsername, collectionId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    loadCollection()
  }, [loadCollection])

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <ReaderNav crumbs={[{ label: authorUsername, href: `/read/${authorUsername}` }]} />
        <div className="flex items-center justify-center py-32">
          <p className="text-gray-500 dark:text-gray-400">Loading...</p>
        </div>
      </div>
    )
  }

  if (error || !collection || !author) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <ReaderNav crumbs={[{ label: authorUsername, href: `/read/${authorUsername}` }]} />
        <div className="max-w-md mx-auto px-4 py-24 text-center">
          {error && error !== 'Collection not found' ? (
            <LoadError message="Couldn't load this series. Check your connection and try again." onRetry={() => void loadCollection()} />
          ) : (
            <>
              <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-gray-100 mb-4">
                Collection not found
              </h1>
              <Link href={`/read/${authorUsername}`} className={buttonSecondary}>
                View the author&apos;s works
              </Link>
            </>
          )}
        </div>
      </div>
    )
  }

  const authorName = author.displayName || author.userName || author.username || authorUsername

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <ReaderNav crumbs={[
        { label: authorName, href: `/read/${authorUsername}` },
        { label: collection.name }
      ]} />

      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Collection header */}
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] sm:grid-cols-[8rem_minmax(0,1fr)] content-start gap-x-4 sm:gap-x-6 gap-y-3 mb-8">
          <div className="sm:row-span-2">
            {collection.coverImage ? (
              <OptimizedImage
                src={collection.coverImage}
                variant="thumb"
                alt={collection.name}
                className="w-24 h-33 sm:w-32 sm:h-44 rounded-lg object-cover shadow-md"
              />
            ) : (
              <div className="aspect-[2/3] overflow-hidden rounded-lg shadow-md">
                <ThreadCover title={collection.name} decorative />
              </div>
            )}
          </div>
          <div className="min-w-0">
            <h1 className="font-story text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 break-words">
              {collection.name}
            </h1>
            <Link href={`/read/${authorUsername}`} className={`${textLink} inline-flex min-h-10 sm:min-h-8 items-center text-sm`}>
              by {authorName}
            </Link>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {projects.length} book{projects.length !== 1 ? 's' : ''} in this series
            </p>
          </div>
          {collection.description && (
            <p className="font-story col-span-2 sm:col-span-1 sm:col-start-2 max-w-prose text-gray-700 dark:text-gray-300 whitespace-pre-line">
              {collection.description}
            </p>
          )}
        </div>

        {/* Books grid */}
        <div className="grid gap-4 sm:grid-cols-2">
          {projects.map((project, index) => (
            <ReaderProjectCard
              key={project.id}
              href={`/read/${authorUsername}/${project.shortUrl}`}
              name={project.name}
              coverImage={project.coverImage}
              description={project.description}
              badge={`Book ${index + 1}`}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
