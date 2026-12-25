'use client'

/**
 * Recent Activity Panel Component
 *
 * Shows recent edits across all user's projects
 */

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { formatDistanceToNow } from 'date-fns'
import { apiFetch } from '@/lib/api'
import { buttonQuiet, buttonSecondary, errorBox, focusRing } from '@/lib/ui'
import { activityHref, activityTitle, activityType, type Activity } from './activity'

const COLLAPSED = 8

export function RecentActivityPanel({ apiToken }: { userId: string; apiToken: string }) {
  const [activity, setActivity] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [showAll, setShowAll] = useState(false)

  const loadActivity = useCallback(async () => {
    try {
      const response = await apiFetch('/api/users/me/recent-activity?limit=20', apiToken)
      if (!response.ok) throw new Error(`Recent activity failed (${response.status})`)
      const data = await response.json()
      setActivity(data.activity || [])
      setFailed(false)
    } catch (error) {
      console.error('Failed to load recent activity:', error)
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [apiToken])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    loadActivity()
  }, [loadActivity])

  return (
    <section aria-labelledby="recent-activity">
      <h2 id="recent-activity" className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100 flex min-h-10 sm:min-h-9 items-center border-b border-gray-200 dark:border-gray-700 pb-2 mb-1">
        Recent activity
      </h2>

      {loading ? (
        <div className="space-y-4 pt-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="animate-pulse">
              <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-3/4 mb-2" />
              <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : failed ? (
        <div role="alert" className={`${errorBox} mt-3`}>
          <p className="mb-2">Recent activity didn&apos;t load. Check your connection and try again.</p>
          <button type="button" onClick={() => { setLoading(true); void loadActivity() }} className={buttonSecondary}>
            Try again
          </button>
        </div>
      ) : activity.length === 0 ? (
        <p className="pt-3 text-sm text-gray-500 dark:text-gray-400">Nothing edited yet.</p>
      ) : (
        <>
        <ul className="divide-y divide-gray-200 dark:divide-gray-800">
          {(showAll ? activity : activity.slice(0, COLLAPSED)).map((item) => (
            <li key={item.entity.id}>
              <Link href={activityHref(item)} className={`group block rounded-sm py-2.5 ${focusRing}`}>
                <div className="font-story text-sm font-medium text-gray-900 dark:text-gray-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 line-clamp-1">
                  {activityTitle(item)}
                </div>
                <div className="text-xs leading-5 text-gray-500 dark:text-gray-400">
                  {activityType(item.entity)} in {item.projectName}
                </div>
                <div className="text-xs leading-5 text-gray-500 dark:text-gray-400">
                  {formatDistanceToNow(new Date(item.entity.lastEditedAt), { addSuffix: true })}
                </div>
              </Link>
            </li>
          ))}
        </ul>
        {activity.length > COLLAPSED && (
          <button type="button" onClick={() => setShowAll(v => !v)} aria-expanded={showAll} className={`${buttonQuiet} -ml-2.5`}>
            {showAll ? 'Show less' : 'Show more'}
          </button>
        )}
        </>
      )}
    </section>
  )
}
