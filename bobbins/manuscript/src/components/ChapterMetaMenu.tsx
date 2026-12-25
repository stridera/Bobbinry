import { useRef, useState } from 'react'
import {
  paletteClasses,
  isPaletteToken,
  PALETTE_TOKENS,
  Menu,
  MenuItem,
  MenuSeparator,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from '@bobbinry/ui-components'
import {
  characterInitial,
  type ChapterColorFields,
  type CharacterColorRef,
  type CharactersById,
} from '../lib/chapterColors'

export interface ChapterMetaPatch {
  pov_character_id?: string | null
  featured_character_ids?: string[]
  manual_color?: string | null
}

interface ChapterMetaMenuProps {
  chapterColor: ChapterColorFields
  characters: CharactersById
  /** Resolved stripe/swatch classes for the chapter's effective colour, or null. */
  colorClasses: ReturnType<typeof paletteClasses>
  povCharacter: CharacterColorRef | null
  featuredCharacters: CharacterColorRef[]
  onPatch: (patch: ChapterMetaPatch) => void
}

type MetaView = 'main' | 'pov' | 'featured' | 'color'

/**
 * POV character + colour picker. Combined dropdown: pick POV character, add
 * featured characters, or set a manual colour override. Mirrors the right-click
 * menu in the navigation panel; either path works.
 */
export function ChapterMetaMenu({ chapterColor, characters, colorClasses, povCharacter, featuredCharacters, onPatch }: ChapterMetaMenuProps) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<MetaView>('main')
  const close = () => { setOpen(false); setView('main') }
  const patchAndClose = (patch: ChapterMetaPatch) => { onPatch(patch); close() }

  const characterList: CharacterColorRef[] = Array.from(characters.values()).sort((a, b) =>
    (a.name ?? '').localeCompare(b.name ?? ''),
  )
  const triggerRef = useRef<HTMLButtonElement>(null)
  const box = open ? triggerRef.current?.getBoundingClientRect() : undefined
  const back = (label: string) => (
    <>
      <MenuItem keepOpen onSelect={() => setView('main')} aria-label={`Back from ${label}`}>
        <ChevronLeftIcon /> {label}
      </MenuItem>
      <MenuSeparator />
    </>
  )
  const submenu = (to: MetaView, label: string, current: React.ReactNode) => (
    <MenuItem keepOpen aria-haspopup="menu" onSelect={() => setView(to)}>
      <span className="flex-1">{label}</span>
      <span className="flex items-center gap-1 text-gray-500 dark:text-gray-400">{current}</span>
      <ChevronRightIcon />
    </MenuItem>
  )
  const hint = 'px-3 py-2 text-xs text-gray-500 dark:text-gray-400'
  const swatch = (color: CharacterColorRef['color']) => (
    <span aria-hidden className={`h-3 w-3 shrink-0 rounded-full ${paletteClasses(color)?.swatchBg ?? 'bg-gray-300 dark:bg-gray-600'}`} />
  )

  return (
    <div className="inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => { setOpen(o => !o); setView('main') }}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ring-1 ring-inset bg-white text-gray-700 ring-gray-200 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-200 dark:ring-gray-700 dark:hover:bg-gray-700/60 transition-colors lg:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        title={povCharacter?.name ? `POV: ${povCharacter.name}` : 'Set POV character'}
      >
        <span
          aria-hidden
          className={`inline-block h-3 w-3 rounded-full ${colorClasses?.swatchBg ?? 'bg-gray-300 dark:bg-gray-600'}`}
        />
        <span>
          {povCharacter?.name
            ? `POV: ${povCharacter.name}`
            : isPaletteToken(chapterColor.manual_color)
              ? 'Custom color'
              : 'POV'}
        </span>
        {featuredCharacters.length > 0 && (
          <span aria-hidden className="flex items-center gap-0.5 ml-1">
            {featuredCharacters.slice(0, 3).map(c => {
              const cls = paletteClasses(c.color)
              return (
                <span
                  key={c.id}
                  title={c.name ?? 'Unnamed'}
                  className={`inline-flex items-center justify-center h-3 w-3 rounded-full text-[7px] font-semibold text-white ring-1 ring-white dark:ring-gray-800 ${cls?.chipBg ?? 'bg-gray-300 dark:bg-gray-600'}`}
                >
                  {characterInitial(c.name)}
                </span>
              )
            })}
            {featuredCharacters.length > 3 && (
              <span className="text-[10px] text-gray-500 dark:text-gray-400">+{featuredCharacters.length - 3}</span>
            )}
          </span>
        )}
        <ChevronRightIcon className="h-3 w-3 rotate-90" />
      </button>
      {open && box && (
        <Menu at={{ x: box.left, y: box.bottom + 4 }} label="Point of view and color" page={view} onClose={close} className="w-64">
          {view === 'main' && (
            <>
              {submenu('pov', 'POV character', povCharacter
                ? <>{swatch(povCharacter.color)}<span className="truncate max-w-[100px]">{povCharacter.name}</span></>
                : 'none')}
              {submenu('featured', 'Featured characters', featuredCharacters.length || 'none')}
              {submenu('color', 'Custom color', isPaletteToken(chapterColor.manual_color)
                ? <>{swatch(chapterColor.manual_color)}<span>{paletteClasses(chapterColor.manual_color)?.label}</span></>
                : 'none')}
            </>
          )}

          {view === 'pov' && (
            <>
              {back('POV character')}
              <MenuItem role="menuitemradio" aria-checked={chapterColor.pov_character_id == null} onSelect={() => patchAndClose({ pov_character_id: null })}>
                <span aria-hidden className="h-3 w-3 rounded-full border border-gray-300 dark:border-gray-600" />
                <span className="flex-1 italic">None</span>
              </MenuItem>
              {characterList.length === 0 && <div className={hint}>No characters yet</div>}
              {characterList.map(char => {
                const isCurrent = char.id === chapterColor.pov_character_id
                return (
                  <MenuItem
                    key={char.id}
                    role="menuitemradio"
                    aria-checked={isCurrent}
                    onSelect={() => patchAndClose({ pov_character_id: char.id, manual_color: null })}
                  >
                    {swatch(char.color)}
                    <span className={`flex-1 truncate ${isCurrent ? 'font-semibold' : ''}`}>{char.name ?? 'Unnamed'}</span>
                    {isCurrent && <CheckIcon />}
                  </MenuItem>
                )
              })}
            </>
          )}

          {view === 'featured' && (
            <>
              {back('Featured characters')}
              {characterList.length === 0 && <div className={hint}>No characters yet</div>}
              {characterList.map(char => {
                const current = new Set(chapterColor.featured_character_ids ?? [])
                const isOn = current.has(char.id)
                return (
                  <MenuItem
                    key={char.id}
                    keepOpen
                    role="menuitemcheckbox"
                    aria-checked={isOn}
                    onSelect={() => {
                      const next = new Set(current)
                      if (isOn) next.delete(char.id)
                      else next.add(char.id)
                      onPatch({ featured_character_ids: Array.from(next) })
                    }}
                  >
                    <span aria-hidden className={`inline-flex items-center justify-center h-3.5 w-3.5 rounded border ${isOn ? 'bg-gray-900 dark:bg-gray-100 border-gray-900 dark:border-gray-100 text-white dark:text-gray-900' : 'border-gray-400 dark:border-gray-500'}`}>
                      {isOn && <CheckIcon className="h-3 w-3" />}
                    </span>
                    {swatch(char.color)}
                    <span className="truncate flex-1">{char.name ?? 'Unnamed'}</span>
                  </MenuItem>
                )
              })}
              <MenuSeparator />
              <MenuItem onSelect={() => {}}>Done</MenuItem>
            </>
          )}

          {view === 'color' && (
            <>
              {back('Custom color')}
              <div className={hint}>Overrides POV character color.</div>
              <div className="px-2 pb-2 grid grid-cols-6 gap-1 max-lg:grid-cols-5">
                {PALETTE_TOKENS.map(token => {
                  const cls = paletteClasses(token)
                  if (!cls) return null
                  const isCurrent = token === chapterColor.manual_color
                  return (
                    <button
                      key={token}
                      type="button"
                      role="menuitemradio"
                      tabIndex={-1}
                      aria-checked={isCurrent}
                      aria-label={cls.label}
                      title={cls.label}
                      onClick={() => patchAndClose({ manual_color: token })}
                      className={`h-6 w-6 max-lg:h-9 max-lg:w-9 cursor-pointer rounded-full ${cls.swatchBg} ring-offset-2 ring-offset-white dark:ring-offset-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isCurrent ? 'ring-2 ring-gray-900 dark:ring-gray-100' : 'hover:ring-2 hover:ring-gray-300 dark:hover:ring-gray-500'}`}
                    />
                  )
                })}
              </div>
              <MenuSeparator />
              <MenuItem onSelect={() => patchAndClose({ manual_color: null })}>Clear custom color</MenuItem>
            </>
          )}
        </Menu>
      )}
    </div>
  )
}
