import Link from 'next/link'
import { textLink } from '@/lib/ui'

export function BackToSettings() {
  return (
    <Link href="/settings" className={`${textLink} inline-flex min-h-10 items-center gap-1 sm:min-h-0`}>
      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
      </svg>
      Settings
    </Link>
  )
}
