'use client'

import { useState } from 'react'
import { Spool } from '@/components/Spool'

type BobbinId = 'entities' | 'notes' | 'dictionary' | 'goals'

const BOBBINS: Array<{ id: BobbinId; name: string; dye: number; edge: string; stitch: string }> = [
  { id: 'entities', name: 'Entities', dye: 1, edge: 'border-t-[#a83445]', stitch: 'decoration-[#a83445] dark:decoration-[#e58391]' },
  { id: 'notes', name: 'Notes', dye: 2, edge: 'border-t-[#c08a1c]', stitch: 'decoration-[#b98212] dark:decoration-[#e0b04c]' },
  { id: 'dictionary', name: 'Dictionary', dye: 3, edge: 'border-t-[#3a5887]', stitch: 'decoration-[#3a5887] dark:decoration-[#8fb0de]' },
  { id: 'goals', name: 'Goals', dye: 0, edge: 'border-t-[#1f6f68]', stitch: '' },
]

function Panel({ id }: { id: BobbinId }) {
  const term = 'font-medium text-gray-900 dark:text-gray-100'
  const detail = 'text-gray-600 dark:text-gray-400'
  switch (id) {
    case 'entities':
      return (
        <dl className="space-y-3">
          <div>
            <dt className={term}>Lira</dt>
            <dd className={detail}>Weaves starlight. Granddaughter of the keeper.</dd>
          </div>
          <div>
            <dt className={term}>Thornhaven</dt>
            <dd className={detail}>The town below the Observatory.</dd>
          </div>
        </dl>
      )
    case 'notes':
      return <p className={detail}>Grandmother’s warning pays off in the Restricted Archive. Don’t explain it here.</p>
    case 'dictionary':
      return (
        <dl className="space-y-3">
          <div>
            <dt className={term}>loosen</dt>
            <dd className={detail}>To make less tight.</dd>
          </div>
          <div>
            <dt className={term}>Similar words</dt>
            <dd className={detail}>slacken, undo, unbind, ease</dd>
          </div>
        </dl>
      )
    case 'goals':
      return (
        <div className={detail}>
          <p className={term}>128 of 500 words today</p>
          <div className="mt-2 h-2 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
            <div className="h-full w-1/4 bg-blue-600 dark:bg-blue-400" />
          </div>
          <p className="mt-2">Nine days in a row.</p>
        </div>
      )
  }
}

/** A page of manuscript with swappable bobbins. Picking one stitches what it knows into the text. */
export function LandingDemo() {
  const [active, setActive] = useState<BobbinId>('entities')
  const current = BOBBINS.find(b => b.id === active)!

  const stitched = (bobbin: BobbinId, text: string) => (
    <span
      className={bobbin === active
        ? `underline decoration-dashed decoration-2 underline-offset-[5px] ${current.stitch}`
        : undefined}
    >
      {text}
    </span>
  )

  return (
    <div className="grid grid-cols-1 md:grid-cols-[1fr_6rem_15rem] rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
      <div className="p-6 sm:p-10">
        <p className="font-story text-2xl sm:text-3xl font-semibold text-gray-900 dark:text-gray-100">Unraveling</p>
        <p className="font-story mt-4 text-[17px] sm:text-lg leading-[1.75] text-gray-800 dark:text-gray-200 max-w-[36em]">
          But every thread she pulled {stitched('dictionary', 'loosened')} another. By the third
          night {stitched('entities', 'Lira')} could no longer tell which constellations were hers and
          which had always hung there, patient and indifferent, above {stitched('entities', 'Thornhaven')}.
          Her grandmother had warned her. {stitched('notes', '“The sky keeps its own accounts.”')}
        </p>
        <p className="hidden sm:block font-story mt-4 text-lg leading-[1.75] text-gray-800 dark:text-gray-200 max-w-[36em]">
          Below them the Restricted Archive stood dark. Somewhere inside, the Keeper was already awake, and
          already writing her name in the ledger.
        </p>
      </div>

      <div
        role="group"
        aria-label="Try a bobbin"
        className="flex md:flex-col justify-between md:justify-start gap-1 p-2 bg-gray-50 dark:bg-gray-950 border-y md:border-y-0 md:border-x border-gray-200 dark:border-gray-700"
      >
        {BOBBINS.map(b => (
          <button
            key={b.id}
            type="button"
            aria-pressed={b.id === active}
            onClick={() => setActive(b.id)}
            className={`flex-1 md:flex-none flex flex-col items-center gap-1.5 rounded-md px-1 py-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              b.id === active
                ? 'bg-white dark:bg-gray-800 font-semibold text-gray-900 dark:text-gray-100'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100'
            }`}
          >
            <Spool dye={b.dye} />
            {b.name}
          </button>
        ))}
      </div>

      <div aria-live="polite" className={`min-h-44 p-5 border-t-4 text-sm leading-relaxed ${current.edge}`}>
        <h2 className="font-display text-base font-semibold text-gray-900 dark:text-gray-100 mb-3">{current.name}</h2>
        <Panel id={active} />
      </div>
    </div>
  )
}
