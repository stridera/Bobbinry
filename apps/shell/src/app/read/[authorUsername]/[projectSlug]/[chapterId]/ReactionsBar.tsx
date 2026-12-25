import { useState } from 'react'
import { focusRing } from '@/lib/ui'
import { LoadError } from '@/components/LoadError'
import type { ReaderThemeClasses } from './reader-theme'
import { REACTION_EMOJIS, type ReactionCount } from './types'

interface ReactionsBarProps {
  theme: ReaderThemeClasses
  reactions: ReactionCount[]
  signedIn: boolean
  /** Resolves false when the server didn't take it. */
  onToggle: (reactionType: string) => Promise<boolean>
  loadFailed?: boolean
  onRetry?: () => void
}

/** Toggle buttons for a signed-in reader, read-only counts otherwise. Hidden when there is nothing to show. */
export function ReactionsBar({ theme, reactions, signedIn, onToggle, loadFailed = false, onRetry }: ReactionsBarProps) {
  const { borderColor, hoverBg, reactionActive } = theme
  const [failed, setFailed] = useState(false)
  const nonZero = reactions.filter(r => r.count > 0)
  if (!signedIn && nonZero.length === 0 && !loadFailed) return null

  const toggle = async (type: string) => {
    setFailed(false)
    if (!(await onToggle(type))) setFailed(true)
  }

  return (
    <div className={`mt-12 pt-6 border-t ${borderColor}`}>
      {loadFailed && (
        <LoadError message="Couldn't load reactions." onRetry={() => onRetry?.()} tone={theme.errorBox} className="mb-3" />
      )}
      <div className="flex flex-wrap gap-2">
        {signedIn ? (
          Object.entries(REACTION_EMOJIS).map(([type, emoji]) => {
            const count = reactions.find(r => r.reactionType === type)?.count ?? 0
            return (
              <button
                key={type}
                type="button"
                onClick={() => void toggle(type)}
                aria-label={count > 0 ? `React with ${type}, ${count} so far` : `React with ${type}`}
                className={`min-h-10 min-w-12 sm:min-h-9 cursor-pointer px-3 rounded-full border text-sm transition-colors ${focusRing} ${
                  count > 0 ? reactionActive : `${borderColor} ${hoverBg}`
                }`}
              >
                {emoji} {count > 0 && count}
              </button>
            )
          })
        ) : (
          nonZero.map(r => (
            <span key={r.reactionType} className={`px-3 py-1.5 rounded-full border text-sm ${reactionActive}`}>
              {REACTION_EMOJIS[r.reactionType] || r.reactionType} {r.count}
            </span>
          ))
        )}
      </div>
      {failed && (
        <p role="alert" className={`mt-2 text-sm ${theme.errorText}`}>Couldn&apos;t save your reaction. Try again.</p>
      )}
    </div>
  )
}
