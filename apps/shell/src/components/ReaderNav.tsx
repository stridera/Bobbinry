'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { UserMenu } from './UserMenu'
import { loginHref } from '@/lib/auth-redirect'
import { buttonPrimary, focusRing } from '@/lib/ui'

interface Crumb {
  label: string
  href?: string
}

interface ReaderNavProps {
  /** Breadcrumb trail — last item is current page (no link) */
  crumbs?: Crumb[]
  /** Override colors for themed reader (chapter page) */
  themed?: {
    bg: string
    border: string
    text: string
    muted: string
    hover: string
  }
}

/**
 * Unified navigation for all /read/* pages.
 * Shows: Wordmark | Breadcrumbs | UserMenu
 *
 * Replaces the fragmented back-buttons and missing navs across
 * the reader experience with a consistent, slim breadcrumb bar.
 */
export function ReaderNav({ crumbs = [], themed }: ReaderNavProps) {
  const { data: session } = useSession()
  const pathname = usePathname()

  // Default (follows document dark mode)
  const bg = themed?.bg ?? 'bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm'
  const border = themed?.border ?? 'border-gray-200 dark:border-gray-700'
  const text = themed?.text ?? 'text-gray-900 dark:text-gray-100'
  const muted = themed?.muted ?? 'text-gray-500 dark:text-gray-400'
  const hover = themed?.hover ?? 'hover:text-gray-900 dark:hover:text-gray-100'

  const allCrumbs = session ? [{ label: 'Library', href: '/library' }, ...crumbs] : crumbs

  return (
    <nav className={`h-11 ${bg} border-b ${border} sticky top-0 z-40`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-full flex items-center justify-between gap-3">
        {/* Left: Wordmark + breadcrumbs */}
        <div className="flex flex-1 items-center gap-2 min-w-0">
          <Link
            href={session ? '/dashboard' : '/'}
            className={`font-story inline-flex h-10 items-center rounded-sm text-base font-bold ${text} tracking-tight shrink-0 ${focusRing}`}
          >
            Bobbinry
          </Link>

          {allCrumbs.length > 0 && (
            <ol className="flex items-center gap-1.5 min-w-0 overflow-hidden">
              {allCrumbs.map((crumb, i) => {
                const isLast = i === allCrumbs.length - 1
                // Phones have room for one: the way back. The page's own heading
                // says where you are.
                const onlyWide = i !== Math.max(0, allCrumbs.length - 2)
                return (
                  <li key={i} className={`${onlyWide ? 'hidden sm:flex' : 'flex'} items-center gap-1.5 min-w-0`}>
                    <span className={`${muted} text-xs shrink-0`} aria-hidden="true">/</span>
                    {isLast || !crumb.href ? (
                      <span
                        aria-current={isLast ? 'page' : undefined}
                        className={`text-sm ${isLast ? text : muted} truncate font-medium`}
                      >
                        {crumb.label}
                      </span>
                    ) : (
                      <Link
                        href={crumb.href}
                        className={`block truncate rounded-sm py-2.5 text-sm ${muted} ${hover} transition-colors focus-visible:ring-inset ${focusRing}`}
                      >
                        {crumb.label}
                      </Link>
                    )}
                  </li>
                )
              })}
            </ol>
          )}
        </div>

        {/* Right: Explore link + user */}
        <div className="flex items-center gap-3 shrink-0">
          <Link
            href="/explore"
            className={`text-sm ${muted} ${hover} transition-colors hidden sm:block`}
          >
            Explore
          </Link>
          {session?.user ? (
            <UserMenu user={session.user as { id: string; email: string; name?: string | null; badges?: string[] }} />
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href={loginHref(pathname)}
                className={`inline-flex h-10 items-center px-1 text-sm ${muted} ${hover} transition-colors rounded-sm ${focusRing}`}
              >
                Sign in
              </Link>
              <Link href="/signup" className={buttonPrimary}>
                Join
              </Link>
            </div>
          )}
        </div>
      </div>
    </nav>
  )
}
