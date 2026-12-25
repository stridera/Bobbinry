import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import AIToolsPanel from '@bobbinry/ai-tools/panels/ai-panel'

const mockFetch = jest.fn()

jest.mock('@bobbinry/sdk', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <>{children}</>
  const Button = ({ children, onClick, title }: { children?: React.ReactNode; onClick?: () => void; title?: string }) => (
    <button onClick={onClick}>{children ?? title}</button>
  )
  return {
    BobbinrySDK: jest.fn(() => ({ api: { setAuthToken: jest.fn(), fetch: mockFetch }, setProject: jest.fn() })),
    PanelActions: Pass,
    PanelActionButton: Button,
    PanelBody: Pass,
    PanelCard: Pass,
    PanelEmptyState: Pass,
    PanelFrame: Pass,
    PanelIconButton: Button,
    PanelLoadingState: () => null,
    PanelPill: Pass,
    PanelSectionTitle: Pass,
    getSanitizedHtmlProps: (html: string) => ({ __html: html }),
  }
})

function reply(body: unknown) {
  return Promise.resolve({ ok: true, json: async () => body })
}

describe('AI Tools panel saves', () => {
  const versions: Array<{ entityId: string; version: number }> = []
  const listener = (e: Event) => versions.push((e as CustomEvent).detail)

  beforeEach(() => {
    versions.length = 0
    window.addEventListener('bobbinry:entity-version-changed', listener)
    mockFetch.mockImplementation((path: string) => {
      if (path === '/ai-tools/config') return reply({ configured: true, provider: 'anthropic', keyConfigured: true })
      if (path === '/ai-tools/synopsis') return reply({ synopsis: 'Short.', model: 'm' })
      if (path === '/ai-tools/synopsis/save') return reply({ success: true, version: 4 })
      if (path === '/ai-tools/review') return reply({ review: 'Solid.', model: 'm', generatedAt: '2026-01-01T00:00:00.000Z', version: 5 })
      return reply({ exists: false })
    })
  })

  afterEach(() => window.removeEventListener('bobbinry:entity-version-changed', listener))

  it('announces the new entity version after saving a synopsis and after a review', async () => {
    await act(async () => {
      render(<AIToolsPanel context={{ projectId: 'p1', apiToken: 't', bobbinId: 'manuscript', entityType: 'content', entityId: 'c1' }} />)
    })

    fireEvent.click(await screen.findByRole('button', { name: /generate synopsis/i }))
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Synopsis' }))
    await waitFor(() => expect(versions).toEqual([{ entityId: 'c1', version: 4 }]))

    fireEvent.click(screen.getByRole('button', { name: 'Get Feedback' }))
    await waitFor(() => expect(versions).toEqual([{ entityId: 'c1', version: 4 }, { entityId: 'c1', version: 5 }]))
  })
})
