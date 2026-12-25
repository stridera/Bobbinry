import { act, renderHook } from '@testing-library/react'
import { useChapterPersistence } from '../../hooks/useChapterPersistence'
import { loadDraft, saveDraft } from '../../lib/drafts'

jest.mock('@bobbinry/sdk', () => ({ AuthError: class extends Error {}, ConflictError: class extends Error {} }))
jest.mock('@bobbinry/types', () => ({ isContentType: () => false, sanitizeDisplaySettings: () => ({}) }))

describe('entity-version-changed in the editor', () => {
  function editorAtVersion(version: number) {
    const activeEntityRef = { current: null as string | null }
    const { result } = renderHook(() => useChapterPersistence({
      sdk: {} as never,
      editor: null,
      editorRef: { current: null },
      entityId: 'c1',
      entityType: 'content',
      activeEntityRef,
      onContentApplied: () => {},
      onContentType: () => {},
      onContentDisplay: () => {},
    }))
    result.current.versionRef.current = version
    saveDraft('c1', { html: '<p>mine</p>', version })
    return result.current.versionRef
  }

  function announce(detail: { version: number; previousVersion?: number }) {
    act(() => {
      window.dispatchEvent(new CustomEvent('bobbinry:entity-version-changed', { detail: { entityId: 'c1', ...detail } }))
    })
  }

  afterEach(() => localStorage.clear())

  it('advances when the write built on the version the editor holds', () => {
    const versionRef = editorAtVersion(3)
    announce({ version: 4, previousVersion: 3 })
    expect(versionRef.current).toBe(4)
    expect(loadDraft('c1')!.version).toBe(4)
  })

  it('keeps its stale version so the next save conflicts', () => {
    const versionRef = editorAtVersion(3)
    // Another session saved version 4; this write went on top of it.
    announce({ version: 5, previousVersion: 4 })
    expect(versionRef.current).toBe(3)
    expect(loadDraft('c1')!.version).toBe(3)
  })

  it('advances for events that do not say what they built on', () => {
    const versionRef = editorAtVersion(3)
    announce({ version: 5 })
    expect(versionRef.current).toBe(5)
  })
})
