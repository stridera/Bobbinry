import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { RedoIcon, UndoIcon } from '@bobbinry/ui-components'
import { DisplayDropdown, type DisplaySettingsState } from '../views/display-settings'

interface ToolbarButtonProps {
  onClick: () => void
  isActive?: boolean
  disabled?: boolean
  title: string
  /** Accessible name, when the title isn't one. */
  label?: string
  children: React.ReactNode
}

export function ToolbarButton({ onClick, isActive, disabled, title, label, children }: ToolbarButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      // The title carries the shortcut; the name is just what the button does.
      aria-label={label ?? title.replace(/ \(.*\)$/, '')}
      aria-pressed={isActive}
      className={`inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded px-1.5 text-sm font-medium transition-colors max-lg:h-10 max-lg:min-w-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
        isActive
          ? 'bg-gray-200 dark:bg-gray-600 text-gray-900 dark:text-gray-100'
          : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 hover:text-gray-700 dark:hover:text-gray-200'
      } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      {children}
    </button>
  )
}

export function ToolbarDivider() {
  return <div aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-gray-200 dark:bg-gray-600" />
}

/** Icons for the block controls, in the same line style as the rest. */
const glyph = (d: string) => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
)

interface EditorToolbarProps {
  editor: Editor | null
  onFocusMode: () => void
  onInsertImage: () => void
  displayState: DisplaySettingsState
}

/** Formatting toolbar above the writing surface. Re-renders on editor transactions (rAF-batched). */
export function EditorToolbar({ editor, onFocusMode, onInsertImage, displayState }: EditorToolbarProps) {
  const [, setForceUpdate] = useState(0)
  const rafRef = useRef(0)

  // Re-render toolbar when editor state changes (selection, formatting).
  // Batched with rAF so rapid transactions (e.g. during setContent) only
  // trigger one re-render per frame instead of one per transaction.
  useEffect(() => {
    if (!editor) return
    const handler = () => {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = requestAnimationFrame(() => setForceUpdate(n => n + 1))
    }
    editor.on('selectionUpdate', handler)
    editor.on('transaction', handler)
    return () => {
      cancelAnimationFrame(rafRef.current)
      editor.off('selectionUpdate', handler)
      editor.off('transaction', handler)
    }
  }, [editor])

  if (!editor) return null

  return (
    <div className="flex items-center gap-0.5 px-2 py-1.5 border-b border-gray-200/50 dark:border-gray-700/40">
      {/* Formatting scrolls inside its own strip where it doesn't fit; the page never does. */}
      <div role="group" aria-label="Formatting" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
      {/* Undo / Redo */}
      <ToolbarButton
        onClick={() => editor.chain().focus().undo().run()}
        disabled={!editor.can().undo()}
        title="Undo (Ctrl+Z)"
      >
        <UndoIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().redo().run()}
        disabled={!editor.can().redo()}
        title="Redo (Ctrl+Shift+Z)"
      >
        <RedoIcon />
      </ToolbarButton>

      <ToolbarDivider />

      {/* Text formatting */}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleBold().run()}
        isActive={editor.isActive('bold')}
        title="Bold (Ctrl+B)"
      >
        <strong>B</strong>
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleItalic().run()}
        isActive={editor.isActive('italic')}
        title="Italic (Ctrl+I)"
      >
        <em>I</em>
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleStrike().run()}
        isActive={editor.isActive('strike')}
        title="Strikethrough (Ctrl+Shift+S)"
      >
        <s>S</s>
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleCode().run()}
        isActive={editor.isActive('code')}
        title="Inline code (Ctrl+E)"
      >
        <code aria-hidden className="text-xs">&lt;/&gt;</code>
      </ToolbarButton>

      <ToolbarDivider />

      {/* Headings */}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        isActive={editor.isActive('heading', { level: 1 })}
        title="Heading 1"
      >
        H1
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        isActive={editor.isActive('heading', { level: 2 })}
        title="Heading 2"
      >
        H2
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        isActive={editor.isActive('heading', { level: 3 })}
        title="Heading 3"
      >
        H3
      </ToolbarButton>

      <ToolbarDivider />

      {/* Lists */}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        isActive={editor.isActive('bulletList')}
        title="Bullet list"
      >
        {glyph('M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01')}
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        isActive={editor.isActive('orderedList')}
        title="Numbered list"
      >
        {glyph('M10 6h10M10 12h10M10 18h10M4 4.5L5.5 4v5M4 15.5c0-1.6 2.5-1.6 2.5 0 0 .9-2.5 2.2-2.5 3.5h2.7')}
      </ToolbarButton>

      <ToolbarDivider />

      {/* Block elements */}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
        isActive={editor.isActive('blockquote')}
        title="Blockquote"
      >
        {glyph('M5 5v14M10 8h9M10 12h9M10 16h6')}
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleCodeBlock().run()}
        isActive={editor.isActive('codeBlock')}
        title="Code block"
      >
        {glyph('M4 5h16v14H4zM10 9.5L7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5')}
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().setHorizontalRule().run()}
        title="Horizontal rule"
      >
        {glyph('M4 12h16')}
      </ToolbarButton>
      <ToolbarButton
        onClick={onInsertImage}
        title="Insert image"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      </ToolbarButton>

      <div className="flex-1" />

      <ToolbarButton
        label="Formatting marks"
        onClick={() => displayState.toggleFormattingMarks()}
        isActive={displayState.showFormattingMarks}
        title={displayState.showFormattingMarks ? 'Hide formatting marks' : 'Show formatting marks (¶, ↵)'}
      >
        <span aria-hidden className="text-sm leading-none">¶</span>
      </ToolbarButton>

      </div>

      <DisplayDropdown state={displayState} />

      <ToolbarDivider />

      <ToolbarButton
        onClick={onFocusMode}
        title="Focus mode (Ctrl+Shift+F)"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
        </svg>
      </ToolbarButton>
    </div>
  )
}
