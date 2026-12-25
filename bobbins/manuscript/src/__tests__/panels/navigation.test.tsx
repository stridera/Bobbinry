import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import NavigationPanel from '../../panels/navigation'

const mockUpdate = jest.fn(async (..._args: any[]) => ({}))
const mockRows: Record<string, any[]> = {
  containers: [{ id: 'book', title: 'Book One', order: 100 }],
  content: [
    { id: 'first', title: 'Arrival', containerId: 'book', order: 100 },
    { id: 'second', title: 'Departure', containerId: 'book', order: 200 },
  ],
}

jest.mock('@bobbinry/sdk', () => ({
  BobbinrySDK: class {
    api = { setAuthToken: () => {} }
    setProject() {}
    entities = {
      query: async ({ collection }: { collection: string }) => ({ data: mockRows[collection] ?? [] }),
      update: (...args: any[]) => mockUpdate(...args),
    }
  },
  PanelActions: ({ children }: any) => <div>{children}</div>,
  PanelIconButton: ({ children, ...props }: any) => <button type="button" {...props}>{children}</button>,
  fuzzyMatch: () => true,
  registerShortcuts: () => () => {},
}))

/** Which rows were saved, in what order — the timestamp differs every run. */
const saved = () => mockUpdate.mock.calls.map(([collection, id, data]) => [collection, id, data.order])

async function renderTree() {
  render(<NavigationPanel context={{ projectId: 'project', apiToken: 'token' }} />)
  return screen.findByRole('button', { name: 'Arrival' })
}

const row = (id: string) => document.querySelector(`[data-node-id="${id}"]`) as HTMLElement

describe('manuscript navigation tree', () => {
  beforeEach(() => {
    mockUpdate.mockClear()
    ;(globalThis as any).CSS = { escape: (value: string) => value }
    Element.prototype.scrollIntoView = () => {}
    global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({}) })) as any
  })
  afterEach(cleanup)

  it('opens a chapter from a focusable button and marks it current', async () => {
    await renderTree()
    const opened: string[] = []
    const listen = (event: Event) => opened.push((event as CustomEvent).detail.entityId)
    window.addEventListener('bobbinry:navigate', listen)

    const open = screen.getByRole('button', { name: 'Departure' })
    open.focus()
    expect(document.activeElement).toBe(open)
    fireEvent.click(open)

    expect(opened).toContain('second')
    await waitFor(() => expect(open.getAttribute('aria-current')).toBe('page'))
    window.removeEventListener('bobbinry:navigate', listen)
  })

  it('marks the chapter it opens on load as automatic, and a chosen one not', async () => {
    window.history.replaceState(null, '')
    localStorage.setItem('bobbinry:lastNav:project', JSON.stringify({ entityId: 'first' }))
    const opened: any[] = []
    const listen = (event: Event) => opened.push((event as CustomEvent).detail)
    window.addEventListener('bobbinry:navigate', listen)
    await renderTree()
    await waitFor(() => expect(opened).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Departure' }))

    expect(opened.map(detail => [detail.entityId, detail.automatic])).toEqual([['first', true], ['second', undefined]])
    window.removeEventListener('bobbinry:navigate', listen)
    localStorage.clear()
  })

  it('says whether a folder is open', async () => {
    await renderTree()
    const toggle = screen.getByRole('button', { name: 'Contents of Book One' })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: 'Arrival' })).toBeNull()
  })

  it('saves Move down from the row menu exactly as a drag does', async () => {
    await renderTree()
    const dataTransfer = { setData: () => {}, setDragImage: () => {}, effectAllowed: '', dropEffect: '' }
    fireEvent.dragStart(row('first'), { dataTransfer })
    fireEvent.dragOver(row('second'), { dataTransfer })
    fireEvent.drop(row('second'), { dataTransfer })
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(2))
    const dragged = saved()

    cleanup()
    mockUpdate.mockClear()

    await renderTree()
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Arrival' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move down' }))
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(2))

    expect(saved()).toEqual(dragged)
    expect(dragged).toEqual([['content', 'second', 100], ['content', 'first', 200]])
  })
})
