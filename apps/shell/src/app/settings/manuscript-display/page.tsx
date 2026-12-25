'use client'

import { useState, useEffect, useCallback, useId } from 'react'
import { useSession } from 'next-auth/react'
import { redirect } from 'next/navigation'
import { apiFetch } from '@/lib/api'
import { SiteNav } from '@/components/SiteNav'
import { SkeletonPanel } from '@/components/LoadingState'
import { HintTip } from '@/components/HintTip'
import { Switch } from '@/components/Switch'
import { BackToSettings } from '@/components/BackToSettings'
import { buttonSecondary, errorBox, field } from '@/lib/ui'

const HINTS = {
  paragraphSpacing:
    'Standard adds extra space between paragraphs (HTML style). Manuscript removes that space — the look readers expect from printed novels.',
  paragraphIndent:
    'Whether paragraphs start with a tab indent. First-line is conventional for prose; every is rare; none is HTML style.',
  codeBlockWrap:
    'Wraps long lines inside code blocks instead of scrolling sideways. Useful when you use code blocks for in-fiction system messages (LitRPG, etc.).',
  sceneBreakStyle:
    'How horizontal rules (---) display between scenes. Asterism (* * *) is the publishing standard.',
  dropCaps:
    'Large ornamental first letter on the first paragraph after each heading. Editorial flourish — best used sparingly.',
  chapterNumbering:
    'Shows chapters as "Chapter N: Title", counted from their order in the manuscript, so moving or inserting a chapter renumbers everything. Titles are never edited. Restart in each book counts again from 1 inside every top-level folder. Each project can override this.',
  showFormattingMarks:
    'Adds pilcrows (¶) and break markers in the editor only. Helps spot extra blank lines or stray paragraph breaks while writing.',
}
import {
  DISPLAY_PRESETS,
  PARAGRAPH_SPACING_VALUES,
  PARAGRAPH_INDENT_VALUES,
  SCENE_BREAK_VALUES,
  CHAPTER_NUMBERING_VALUES,
  type ParagraphSpacing,
  type ParagraphIndent,
  type SceneBreakStyle,
  type ChapterNumbering,
} from '@bobbinry/types'

interface UserDisplaySettings {
  paragraphSpacing: ParagraphSpacing
  paragraphIndent: ParagraphIndent
  codeBlockWrap: boolean
  sceneBreakStyle: SceneBreakStyle
  dropCaps: boolean
  chapterNumbering: ChapterNumbering
  showFormattingMarks: boolean
}

const defaults: UserDisplaySettings = {
  paragraphSpacing: 'standard',
  paragraphIndent: 'none',
  codeBlockWrap: false,
  sceneBreakStyle: 'asterism',
  dropCaps: false,
  chapterNumbering: 'off',
  showFormattingMarks: false,
}

// Short enough to fit a phone-width select; the hint beside each label explains.
const PARAGRAPH_SPACING_LABEL: Record<ParagraphSpacing, string> = {
  standard: 'Standard, space between paragraphs',
  manuscript: 'Manuscript, no space between',
}
const PARAGRAPH_INDENT_LABEL: Record<ParagraphIndent, string> = {
  none: 'No indent',
  'first-line': 'Indent after the first paragraph',
  every: 'Indent every paragraph',
}
const SCENE_BREAK_LABEL: Record<SceneBreakStyle, string> = {
  asterism: 'Asterism (* * *)',
  rule: 'Horizontal rule',
  'blank-line': 'Blank line',
}

const CHAPTER_NUMBERING_LABEL: Record<ChapterNumbering, string> = {
  off: 'Off, titles as written',
  continuous: 'Continuous across the project',
  'per-book': 'Restart in each top-level folder',
}

function Toggle({
  enabled,
  onToggle,
  label,
  description,
  hint,
}: {
  enabled: boolean
  onToggle: () => void
  label: string
  description?: string
  hint?: string
}) {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="inline-flex items-center text-sm font-medium text-gray-900 dark:text-gray-100">
          <span id={`${id}-label`}>{label}</span>
          {hint && <HintTip>{hint}</HintTip>}
        </p>
        {description && (
          <p id={`${id}-description`} className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{description}</p>
        )}
      </div>
      <Switch
        checked={enabled}
        onChange={onToggle}
        labelledBy={`${id}-label`}
        describedBy={description ? `${id}-description` : undefined}
      />
    </div>
  )
}

function SelectField<T extends string>({
  label,
  hint,
  value,
  options,
  labels,
  onChange,
  disabled,
}: {
  label: string
  hint: string
  value: T
  options: readonly T[]
  labels: Record<T, string>
  onChange: (value: T) => void
  disabled: boolean
}) {
  const id = useId()
  return (
    <div>
      <div className="mb-1 flex items-center">
        <label htmlFor={id} className="text-sm font-medium text-gray-900 dark:text-gray-100">{label}</label>
        <HintTip>{hint}</HintTip>
      </div>
      <select
        id={id}
        className={`${field} w-full min-w-0 cursor-pointer`}
        value={value}
        onChange={e => onChange(e.target.value as T)}
        disabled={disabled}
      >
        {options.map(v => (
          <option key={v} value={v}>{labels[v]}</option>
        ))}
      </select>
    </div>
  )
}

export default function ManuscriptDisplaySettingsPage() {
  const { data: session, status } = useSession()
  const apiToken = session?.apiToken
  const [settings, setSettings] = useState<UserDisplaySettings>(defaults)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    if (status === 'unauthenticated') redirect('/login')
  }, [status])

  const load = useCallback(async () => {
    if (!apiToken) return
    setLoading(true)
    try {
      const res = await apiFetch('/api/users/me/manuscript-display-settings', apiToken)
      if (!res.ok) throw new Error(`Settings failed (${res.status})`)
      const data = await res.json()
      setSettings({ ...defaults, ...data.settings })
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [apiToken])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    load()
  }, [load])

  async function save(patch: Partial<UserDisplaySettings>) {
    if (!apiToken) return
    setSaving(true)
    setError(null)
    setSuccess(null)
    const optimistic = { ...settings, ...patch }
    setSettings(optimistic)
    try {
      const res = await apiFetch('/api/users/me/manuscript-display-settings', apiToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) {
        setSettings(settings)
        setError('Your change was not saved. Try again.')
        return
      }
      setSuccess('Saved')
      setTimeout(() => setSuccess(null), 1500)
    } catch {
      setSettings(settings)
      setError('Your change was not saved. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        <SiteNav />
        <div className="max-w-3xl mx-auto px-4 py-10">
          <SkeletonPanel />
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <SiteNav />
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div className="mb-2">
          <BackToSettings />
        </div>

        <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">
          Manuscript display
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
          Your defaults for how prose is rendered while you write and on your public reader page.
          Each project and each chapter can override these.
        </p>

        {error && (
          <div role="alert" className="mb-4 px-4 py-2 rounded bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-sm">{error}</div>
        )}
        {success && (
          <div role="status" className="mb-4 px-4 py-2 rounded bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300 text-sm">{success}</div>
        )}

        {loadFailed ? (
          <div role="alert" className={`${errorBox} flex flex-wrap items-center justify-between gap-3`}>
            <p>Your display settings didn&apos;t load. Nothing was changed.</p>
            <button type="button" onClick={() => void load()} className={buttonSecondary}>
              Try again
            </button>
          </div>
        ) : (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 sm:p-6 space-y-5">
          <SelectField
            label="Paragraph spacing"
            hint={HINTS.paragraphSpacing}
            value={settings.paragraphSpacing}
            options={PARAGRAPH_SPACING_VALUES}
            labels={PARAGRAPH_SPACING_LABEL}
            onChange={paragraphSpacing => save({ paragraphSpacing })}
            disabled={saving}
          />

          <SelectField
            label="Paragraph indent"
            hint={HINTS.paragraphIndent}
            value={settings.paragraphIndent}
            options={PARAGRAPH_INDENT_VALUES}
            labels={PARAGRAPH_INDENT_LABEL}
            onChange={paragraphIndent => save({ paragraphIndent })}
            disabled={saving}
          />

          <SelectField
            label="Scene break style"
            hint={HINTS.sceneBreakStyle}
            value={settings.sceneBreakStyle}
            options={SCENE_BREAK_VALUES}
            labels={SCENE_BREAK_LABEL}
            onChange={sceneBreakStyle => save({ sceneBreakStyle })}
            disabled={saving}
          />

          <SelectField
            label="Chapter numbering"
            hint={HINTS.chapterNumbering}
            value={settings.chapterNumbering}
            options={CHAPTER_NUMBERING_VALUES}
            labels={CHAPTER_NUMBERING_LABEL}
            onChange={chapterNumbering => save({ chapterNumbering })}
            disabled={saving}
          />

          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            <Toggle
              enabled={settings.codeBlockWrap}
              onToggle={() => save({ codeBlockWrap: !settings.codeBlockWrap })}
              label="Wrap long lines in code blocks"
              description="Useful when you use code blocks for in-fiction system messages."
              hint={HINTS.codeBlockWrap}
            />
            <Toggle
              enabled={settings.dropCaps}
              onToggle={() => save({ dropCaps: !settings.dropCaps })}
              label="Drop caps"
              description="Large first letter on the first paragraph after each heading."
              hint={HINTS.dropCaps}
            />
            <Toggle
              enabled={settings.showFormattingMarks}
              onToggle={() => save({ showFormattingMarks: !settings.showFormattingMarks })}
              label="Show formatting marks while editing"
              description="Pilcrows and line-break arrows in the editor only. Doesn’t affect the reader."
              hint={HINTS.showFormattingMarks}
            />
          </div>

          <div className="pt-4 border-t border-gray-100 dark:border-gray-700">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Quick styles</span>
              <HintTip>
                One-click sets every field above to a known style. The individual selects still override afterwards.
              </HintTip>
            </div>
            <div className="flex flex-wrap gap-2">
              {DISPLAY_PRESETS
                // User defaults have no layer above to inherit from.
                .filter(preset => preset.id !== 'inherit')
                .map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => save(preset.values as Partial<UserDisplaySettings>)}
                    disabled={saving}
                    title={preset.description}
                    className={buttonSecondary}
                  >
                    {preset.name}
                  </button>
                ))}
            </div>
            <p className="hidden sm:block text-xs text-gray-500 dark:text-gray-400 mt-3 leading-snug">
              Hover a preset to see what it sets.
            </p>
          </div>
        </div>
        )}
      </div>
    </div>
  )
}
