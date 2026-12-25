'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { trackEvent } from '@bobbinry/sdk'
import { apiFetch } from '@/lib/api'
import { SiteNav } from '@/components/SiteNav'
import { buttonPrimary, buttonQuiet, buttonSecondary, errorBox, field, focusRing, textLink } from '@/lib/ui'

interface Template {
  id: string
  name: string
  description: string
  bobbins: string[]
}

// Manuscript is core: the API auto-installs it on every project create, so
// templates only list the bobbins they add on top of it.
const templates: Template[] = [
  {
    id: 'blank',
    name: 'Blank project',
    description: 'Just the Manuscript editor. Add other bobbins as you need them.',
    bobbins: [],
  },
  {
    id: 'novel',
    name: 'Novel',
    description: 'Chapters, scenes and planning, with Manuscript and Corkboard.',
    bobbins: ['corkboard'],
  },
  {
    id: 'worldbuilding',
    name: 'Worldbuilding',
    description: 'Build your world alongside the text, with Manuscript, Corkboard and Entities.',
    bobbins: ['corkboard', 'entities'],
  },
  {
    id: 'serial-fiction',
    name: 'Serial fiction',
    description: 'Release chapters on the web, with Manuscript, Corkboard and publishing tools.',
    bobbins: ['corkboard', 'web-publisher'],
  }
]

export default function NewProjectPage() {
  return (
    <Suspense>
      <NewProjectContent />
    </Suspense>
  )
}

function NewProjectContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const collectionId = searchParams.get('collectionId')
  const { data: session } = useSession()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [selectedTemplate, setSelectedTemplate] = useState<string>('blank')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [atLimit, setAtLimit] = useState(false)
  const [limitChecked, setLimitChecked] = useState(false)
  const [activeProjects, setActiveProjects] = useState<Array<{ id: string; name: string }>>([])

  const tier = (session?.user as any)?.membershipTier || 'free'
  const badges: string[] = (session?.user as any)?.badges || []
  const isOwner = badges.includes('owner')
  const limit = tier === 'supporter' ? 25 : 3

  // Check current project count (owners are exempt)
  useEffect(() => {
    if (!session?.apiToken || isOwner) return
    apiFetch('/api/projects', session.apiToken)
      .then(res => res.json())
      .then(data => {
        const nonArchived = (data as any[]).filter((p: any) => !p.isArchived)
        setActiveProjects(nonArchived)
        setAtLimit(nonArchived.length >= limit)
      })
      // The server enforces the limit too, so a failed check just shows the form.
      .catch(() => {})
      .finally(() => setLimitChecked(true))
  }, [session?.apiToken, limit, isOwner])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!name.trim()) {
      setError('Give the project a name.')
      return
    }

    if (!session?.user?.id || !session?.apiToken) {
      setError('Your session ended. Sign in again to create a project.')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const projectRes = await apiFetch('/api/projects', session.apiToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          ownerId: session.user.id
        })
      })

      if (!projectRes.ok) {
        const errorData = await projectRes.json().catch(() => ({}))
        if (errorData.limit !== undefined) {
          setAtLimit(true)
          setLoading(false)
          return
        }
        throw new Error(errorData.error || 'The project was not created. Try again.')
      }

      const project = await projectRes.json()
      const projectId = project.id

      trackEvent('project_created', {
        projectId,
        template: selectedTemplate || 'none',
      })

      const template = templates.find(t => t.id === selectedTemplate)
      const failedInstalls: string[] = []
      if (template && template.bobbins.length > 0) {
        // Install sequentially — later bobbins may depend on earlier ones
        for (const bobbinId of template.bobbins) {
          try {
            const installRes = await apiFetch(
              `/api/projects/${projectId}/bobbins/install`,
              session.apiToken,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  manifestPath: `bobbins/${bobbinId}/manifest.yaml`
                })
              }
            )
            if (!installRes.ok) failedInstalls.push(bobbinId)
          } catch {
            failedInstalls.push(bobbinId)
          }
        }
      }

      if (failedInstalls.length > 0) {
        router.push(`/projects/${projectId}/bobbins?setup=template-failed`)
        return
      }

      if (collectionId) {
        await apiFetch(
          `/api/collections/${collectionId}/projects/${projectId}`,
          session.apiToken,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderIndex: 0 }),
          }
        ).catch(() => {})
      }

      router.push(`/projects/${projectId}`)
    } catch (err) {
      console.error('Failed to create project:', err)
      setError(err instanceof Error ? err.message : 'The project was not created. Try again.')
      setLoading(false)
    }
  }

  const checking = !isOwner && !limitChecked && !atLimit

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <SiteNav />

      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-gray-100 mb-6">New project</h1>

        {checking ? (
          <div role="status" className="space-y-4 animate-pulse">
            <span className="sr-only">Checking your project limit</span>
            <div className="h-10 rounded-md bg-gray-200 dark:bg-gray-800" />
            <div className="h-24 rounded-md bg-gray-200 dark:bg-gray-800" />
          </div>
        ) : atLimit ? (
          <div className="space-y-6">
            <div>
              <h2 className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100">
                You&apos;ve reached your project limit
              </h2>
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                {tier === 'free' ? 'Free' : 'Supporter'} accounts can have {limit} active projects.
                {tier === 'free' ? ' Upgrade to Supporter for up to 25, or archive or delete a project to make room.' : ' Archive or delete a project to make room.'}
              </p>
            </div>
            {tier === 'free' && (
              <Link href="/membership" className={buttonPrimary}>
                Upgrade to Supporter
              </Link>
            )}
            {activeProjects.length > 0 && (
              <ul className="divide-y divide-gray-200 dark:divide-gray-700 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
                {activeProjects.map(project => (
                  <li key={project.id} className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-2">
                    <span className="min-w-0 font-story font-semibold text-gray-900 dark:text-gray-100 break-words">{project.name}</span>
                    <Link
                      href={`/projects/${project.id}/settings`}
                      aria-label={`Archive or delete ${project.name}`}
                      className={`${buttonQuiet} -mr-2.5`}
                    >
                      Archive or delete
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/dashboard" className={`inline-block py-2.5 text-sm ${textLink}`}>
              Back to your projects
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label htmlFor="name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                Project name
              </label>
              <input
                type="text"
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={`${field} w-full font-story sm:text-base`}
                placeholder="The Great Novel"
                disabled={loading}
                required
              />
            </div>

            <div>
              <label htmlFor="description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                Description <span className="font-normal text-gray-500 dark:text-gray-400">(optional)</span>
              </label>
              <textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className={`${field} w-full py-2 font-story resize-y`}
                placeholder="What is it about?"
                disabled={loading}
              />
            </div>

            <fieldset disabled={loading}>
              <legend className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Start from</legend>
              <div className="divide-y divide-gray-200 dark:divide-gray-700 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
                {templates.map((template) => (
                  <label key={template.id} className="flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/40">
                    <input
                      type="radio"
                      name="template"
                      value={template.id}
                      checked={selectedTemplate === template.id}
                      onChange={() => setSelectedTemplate(template.id)}
                      aria-labelledby={`template-${template.id}`}
                      aria-describedby={`template-${template.id}-about`}
                      className={`mt-1 h-4 w-4 accent-blue-600 ${focusRing}`}
                    />
                    <span>
                      <span id={`template-${template.id}`} className="block text-sm font-medium text-gray-900 dark:text-gray-100">{template.name}</span>
                      <span id={`template-${template.id}-about`} className="block text-sm text-gray-500 dark:text-gray-400">{template.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {error && <p role="alert" className={errorBox}>{error}</p>}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Link href="/dashboard" className={buttonSecondary}>
                Cancel
              </Link>
              <button type="submit" disabled={loading || !name.trim()} className={buttonPrimary}>
                {loading ? 'Creating…' : 'Create project'}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  )
}
