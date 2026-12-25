/**
 * Generated cover for projects without an uploaded one: thread wound around a
 * card, with the title on a paper label. The title alone decides the dye and
 * the winding, so a project looks the same everywhere it appears.
 *
 * Fills its container; the caller sets the aspect ratio. `shape` picks the
 * layout closest to that ratio.
 */

interface ThreadCoverProps {
  title: string
  /** 'book' for 2:3 frames, 'wide' for 16:9 cards, 'swatch' for thumbnails too small for a label. */
  shape?: 'book' | 'wide' | 'swatch'
  /** Set when the title is already written next to the cover. */
  decorative?: boolean
  className?: string
}

/** [ground, thread, highlight], after traditional dyes. */
export const DYES = [
  ['#14514c', '#1f6f68', '#2f8a81'], // verdigris
  ['#7e2433', '#a83445', '#c4505f'], // madder
  ['#93670f', '#c08a1c', '#d9a63a'], // weld
  ['#284067', '#3a5887', '#5474a8'], // woad
  ['#4e3354', '#6b4a72', '#87638f'], // logwood
  ['#435323', '#5b6f33', '#76894b'], // lichen
] as const

const FRAMES = {
  book: { w: 120, h: 180, labelTop: 34, chars: 12, fontSize: 14.5, step: 3 },
  wide: { w: 320, h: 180, labelTop: 58, chars: 26, fontSize: 19, step: 3.6 },
  swatch: { w: 40, h: 58, labelTop: 0, chars: 0, fontSize: 0, step: 3.4 },
} as const

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  // FNV's low bits are weak on short strings, and the dye comes from a modulo.
  h ^= h >>> 15
  h = Math.imul(h, 2246822519)
  return (h ^ (h >>> 13)) >>> 0
}

/** Break a title into at most three lines, ending in an ellipsis if it runs over. */
export function wrapTitle(title: string, chars: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of title.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (next.length > chars && line) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  if (line) lines.push(line)

  const fitted = lines.slice(0, 3).map(l => (l.length > chars + 2 ? `${l.slice(0, chars)}…` : l))
  if (lines.length > 3) fitted[2] = `${fitted[2]!.replace(/…$/, '')}…`
  return fitted
}

/** Rounded so server and client markup agree. */
const n = (value: number) => value.toFixed(1)

/** Path data for thread wound across a w × h area, split into plain and lit strands. */
export function windThread(w: number, h: number, step: number, seed: number): { base: string; light: string } {
  let base = ''
  let light = ''
  let state = seed
  for (let y = -8; y < h + 8; y += step) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const random = state / 4294967296
    const drop = 3 + random * 3
    const strand = `M-2 ${n(y + drop)}Q${n(w / 2)} ${n(y + drop / 2 + 1.5)} ${w + 2} ${n(y)}`
    if (random > 0.66) light += strand
    else base += strand
  }
  return { base, light }
}

export function ThreadCover({ title, shape = 'book', decorative = false, className }: ThreadCoverProps) {
  const { w, h, labelTop, chars, fontSize, step } = FRAMES[shape]
  const seed = hash(title)
  const [ground, thread, highlight] = DYES[seed % DYES.length]!

  const { base, light } = windThread(w, h, step, seed)
  const lines = chars > 0 ? wrapTitle(title, chars) : []
  const lineHeight = fontSize * 1.2

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="xMidYMid slice"
      className={className ?? 'block w-full h-full'}
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': `Cover of ${title}` })}
    >
      <rect width={w} height={h} fill={ground} />
      <path d={base} stroke={thread} strokeWidth={step * 0.78} fill="none" />
      <path d={light} stroke={highlight} strokeWidth={step * 0.78} fill="none" />
      {lines.length > 0 && (
        <>
          <rect y={labelTop} width={w} height={lines.length * lineHeight + fontSize * 1.1} fill="#fbfcfa" />
          <text className="font-story" fontWeight={600} fontSize={fontSize} fill="#161e1d">
            {lines.map((line, i) => (
              <tspan key={i} x={shape === 'wide' ? 22 : 12} y={n(labelTop + fontSize * 1.42 + i * lineHeight)}>
                {line}
              </tspan>
            ))}
          </text>
        </>
      )}
    </svg>
  )
}
