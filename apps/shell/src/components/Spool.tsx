import { DYES, windThread } from './ThreadCover'

const THREAD = windThread(18, 22, 2.6, 7)

/** A bobbin of thread. `dye` indexes DYES. */
export function Spool({ dye, className = 'w-7 h-8' }: { dye: number; className?: string }) {
  const [ground, thread, highlight] = DYES[dye % DYES.length]!
  return (
    <svg viewBox="0 0 26 30" className={className} aria-hidden="true">
      <svg x="4" y="4" width="18" height="22" viewBox="0 0 18 22">
        <rect width="18" height="22" fill={ground} />
        <path d={THREAD.base} stroke={thread} strokeWidth="2" fill="none" />
        <path d={THREAD.light} stroke={highlight} strokeWidth="2" fill="none" />
      </svg>
      <rect width="26" height="4" rx="1.5" fill="#8b7355" />
      <rect y="26" width="26" height="4" rx="1.5" fill="#8b7355" />
    </svg>
  )
}
