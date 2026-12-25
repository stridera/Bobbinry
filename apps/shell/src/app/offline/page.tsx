'use client'

import { buttonPrimary, buttonSecondary } from '@/lib/ui'

export default function OfflinePage() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-4">
      <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6 sm:p-8 max-w-md mx-auto text-center">
        <div className="mb-6">
          <svg
            className="w-16 h-16 mx-auto text-gray-500 dark:text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0"
            />
          </svg>
        </div>

        <h1 className="font-display text-2xl font-semibold text-gray-900 dark:text-gray-100 mb-4">
          You're offline
        </h1>

        <p className="text-gray-600 dark:text-gray-300 mb-6">
          It looks like you've lost your internet connection. You can still work on your projects offline.
        </p>

        <div className="space-y-4">
          <button
            onClick={() => window.location.reload()}
            className={`${buttonPrimary} w-full`}
          >
            Try again
          </button>

          <button
            onClick={() => window.history.back()}
            className={`${buttonSecondary} w-full`}
          >
            Go back
          </button>
        </div>

        <div className="mt-6 text-sm text-gray-500 dark:text-gray-400">
          <p>Your work is automatically saved locally and will sync when you're back online.</p>
        </div>
      </div>
    </div>
  )
}
