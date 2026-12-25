import Link from 'next/link'
import { LandingDemo } from './LandingDemo'
import { Spool } from '@/components/Spool'

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-950'
const PRIMARY = `inline-flex items-center justify-center min-h-11 px-5 rounded-md font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors ${FOCUS}`
const TEXT_LINK = `inline-flex items-center min-h-11 font-medium text-gray-900 dark:text-gray-100 underline decoration-blue-600 dark:decoration-blue-400 decoration-1 hover:decoration-2 underline-offset-4 rounded-sm ${FOCUS}`
const NAV_LINK = `inline-flex items-center min-h-11 text-sm font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 transition-colors rounded-sm ${FOCUS}`

const RELEASES = [
  { title: 'First Thread', state: 'Published', tone: 'text-green-700 dark:text-green-400' },
  { title: 'The Observatory', state: 'Published', tone: 'text-green-700 dark:text-green-400' },
  { title: 'Unraveling', state: 'Friday for everyone, today for subscribers', tone: 'text-purple-700 dark:text-purple-400' },
  { title: 'The Restricted Archive', state: 'Shared with beta readers', tone: 'text-plum-600 dark:text-plum-300' },
  { title: 'The Keeper', state: 'Draft', tone: 'text-gray-600 dark:text-gray-400' },
]

const BOBBINS = [
  { name: 'Manuscript', use: 'Books, chapters and scenes in one tree.' },
  { name: 'Entities', use: 'Characters, places, spells: whatever your world runs on.' },
  { name: 'Corkboard', use: 'Move scenes around as cards.' },
  { name: 'Timeline', use: 'Keep plot and history in order.' },
  { name: 'Relationships', use: 'See who is tied to whom.' },
  { name: 'Reader Feedback', use: 'Typos and reactions, pinned to the line they mention.' },
]

export function LandingPage() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <header className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center gap-5 sm:gap-7">
        <span className="font-story text-xl font-semibold text-gray-900 dark:text-gray-100">Bobbinry</span>
        <nav aria-label="Main" className="flex flex-1 items-center gap-5 sm:gap-7">
          <Link href="/explore" className={NAV_LINK}>Explore</Link>
          <Link href="/bobbins" className={NAV_LINK}>Bobbins</Link>
          <Link href="/login" className={`${NAV_LINK} ml-auto`}>Sign in</Link>
        </nav>
      </header>

      <main>
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 sm:pt-16 pb-16 sm:pb-24">
          <h1 className="font-story text-balance text-[2.1rem] sm:text-5xl lg:text-6xl font-semibold tracking-tight leading-[1.1] text-gray-900 dark:text-gray-100">
            <span className="sm:block">Start with a blank page.</span>{' '}
            <span className="sm:block">Add only the tools you need.</span>
          </h1>
          <p className="mt-5 text-lg text-gray-600 dark:text-gray-400 max-w-[36em] leading-relaxed">
            Bobbinry is a writing desk made of small tools called bobbins. Draft here, publish chapter by
            chapter, and keep your readers in one place.
          </p>
          <div className="mt-7 mb-10 sm:mb-14 flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href="/signup" className={PRIMARY}>Start writing for free</Link>
            <Link href="/explore" className={TEXT_LINK}>Read something first</Link>
          </div>
          <LandingDemo />
        </section>

        <section className="bg-white dark:bg-gray-900 border-y border-gray-200 dark:border-gray-800">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24 grid gap-10 md:grid-cols-[2fr_3fr] md:gap-16 items-start">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-gray-900 dark:text-gray-100">
                Publish one chapter at a time
              </h2>
              <p className="mt-4 text-gray-600 dark:text-gray-400 leading-relaxed">
                Set a release schedule and keep writing. Subscribers can read early, beta readers can see
                drafts you choose to share, and everyone else gets the next chapter on the day you picked.
              </p>
            </div>
            <ul className="divide-y divide-gray-200 dark:divide-gray-800">
              {RELEASES.map(r => (
                <li key={r.title} className="py-3.5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5">
                  <span className="font-story text-lg text-gray-900 dark:text-gray-100">{r.title}</span>
                  <span className={`text-sm ${r.tone}`}>{r.state}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24">
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-gray-900 dark:text-gray-100">
            A few of the bobbins
          </h2>
          <ul className="mt-8 grid gap-x-10 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
            {BOBBINS.map((b, i) => (
              <li key={b.name} className="flex gap-4">
                <Spool dye={i} className="w-8 h-9 shrink-0" />
                <div>
                  <h3 className="font-semibold text-gray-900 dark:text-gray-100">{b.name}</h3>
                  <p className="mt-0.5 text-gray-600 dark:text-gray-400 leading-relaxed">{b.use}</p>
                </div>
              </li>
            ))}
          </ul>
          <Link href="/bobbins" className={`${TEXT_LINK} mt-7`}>See every bobbin</Link>
        </section>

        <section className="border-t border-gray-200 dark:border-gray-800">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 flex flex-wrap items-center justify-between gap-x-10 gap-y-6">
            <h2 className="font-story text-2xl sm:text-4xl font-semibold tracking-tight text-gray-900 dark:text-gray-100">
              The page is blank. The rest is up to you.
            </h2>
            <Link href="/signup" className={PRIMARY}>Start writing for free</Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-gray-200 dark:border-gray-800">
        <nav aria-label="Footer" className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center gap-x-6">
          <Link href="/explore" className={NAV_LINK}>Explore</Link>
          <Link href="/bobbins" className={NAV_LINK}>Bobbins</Link>
          <Link href="/docs" className={NAV_LINK}>Developers</Link>
          <Link href="/ai-policy" className={NAV_LINK}>AI policy</Link>
          <Link href="/login" className={NAV_LINK}>Sign in</Link>
        </nav>
      </footer>
    </div>
  )
}
