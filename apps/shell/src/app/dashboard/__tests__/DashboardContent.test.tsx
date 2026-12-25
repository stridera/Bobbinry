import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DashboardContent } from '../DashboardContent'
import { apiFetch } from '@/lib/api'

jest.mock('@/lib/api', () => ({
  apiFetch: jest.fn(),
}))

jest.mock('@/components/SiteNav', () => ({
  SiteNav: () => <div>SiteNav</div>,
}))

jest.mock('../RecentActivityPanel', () => ({
  RecentActivityPanel: () => <div>RecentActivityPanel</div>,
}))

jest.mock('../CreateCollectionModal', () => ({
  CreateCollectionModal: () => <div>CreateCollectionModal</div>,
}))

jest.mock('../SortableCollection', () => ({
  SortableCollection: ({ collection }: { collection: { name: string; projects: Array<{ name: string }> } }) => (
    <div data-testid={`collection-${collection.name}`}>
      {collection.projects.map(project => project.name).join(' > ')}
    </div>
  ),
}))

jest.mock('../ProjectCard', () => ({
  ProjectCard: ({ project }: { project: { name: string } }) => (
    <div data-testid="uncategorized-project">{project.name}</div>
  ),
}))

const mockedApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>

function jsonResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response
}

function mockDashboard(grouped: unknown, activity: unknown[] = []) {
  mockedApiFetch.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/users/me/projects/grouped')) return jsonResponse(grouped)
    if (path.startsWith('/api/dashboard/stats')) return jsonResponse({ stats: {} })
    return jsonResponse({ activity })
  })
}

const user = { id: 'user-1', email: 'writer@example.com', name: 'Writer', emailVerified: true }

describe('DashboardContent', () => {
  beforeEach(() => {
    mockedApiFetch.mockReset()
  })

  it('preserves collection order while sorting uncategorized projects', async () => {
    mockDashboard({
        collections: [
          {
            id: 'collection-1',
            name: 'Curated',
            description: null,
            coverImage: null,
            colorTheme: null,
            projects: [
              {
                id: 'project-zulu',
                name: 'Zulu',
                description: null,
                coverImage: null,
                shortUrl: null,
                isArchived: false,
                createdAt: '2026-03-01T00:00:00.000Z',
                updatedAt: '2026-03-01T00:00:00.000Z',
              },
              {
                id: 'project-alpha',
                name: 'Alpha',
                description: null,
                coverImage: null,
                shortUrl: null,
                isArchived: false,
                createdAt: '2026-03-02T00:00:00.000Z',
                updatedAt: '2026-03-02T00:00:00.000Z',
              },
            ],
          },
        ],
        uncategorized: [
          {
            id: 'project-uncat-zulu',
            name: 'Zulu',
            description: null,
            coverImage: null,
            shortUrl: null,
            isArchived: false,
            createdAt: '2026-03-01T00:00:00.000Z',
            updatedAt: '2026-03-03T00:00:00.000Z',
          },
          {
            id: 'project-uncat-alpha',
            name: 'Alpha',
            description: null,
            coverImage: null,
            shortUrl: null,
            isArchived: false,
            createdAt: '2026-03-02T00:00:00.000Z',
            updatedAt: '2026-03-01T00:00:00.000Z',
          },
        ],
    })

    render(
      <DashboardContent
        user={{ id: 'user-1', email: 'writer@example.com', name: 'Writer', emailVerified: true }}
        apiToken="test-token"
      />
    )

    expect(await screen.findByTestId('collection-Curated')).toHaveTextContent('Zulu > Alpha')
    expect(screen.getAllByTestId('uncategorized-project').map(node => node.textContent)).toEqual(['Zulu', 'Alpha'])

    fireEvent.change(screen.getByLabelText('Sort projects'), { target: { value: 'alphabetical' } })

    await waitFor(() => {
      expect(screen.getByTestId('collection-Curated')).toHaveTextContent('Zulu > Alpha')
      expect(screen.getAllByTestId('uncategorized-project').map(node => node.textContent)).toEqual(['Alpha', 'Zulu'])
    })
  })

  it('offers to keep writing the last edited chapter', async () => {
    mockDashboard({ collections: [], uncategorized: [] }, [{
      projectId: 'project-1',
      projectName: 'The Last Starweaver',
      entity: {
        id: 'chapter-9',
        projectId: 'project-1',
        bobbinId: 'manuscript',
        collectionName: 'content',
        entityData: { title: 'Unraveling', word_count: 128 },
        lastEditedAt: new Date(Date.now() - 60_000).toISOString(),
      },
    }])

    render(<DashboardContent user={user} apiToken="test-token" />)

    const block = await screen.findByTestId('continue-writing')
    expect(block).toHaveTextContent('Pick up where you left off')
    expect(block).toHaveTextContent('Unraveling')
    expect(block).toHaveTextContent('The Last Starweaver, 128 words, edited 1 minute ago')
    expect(screen.getByRole('link', { name: 'Keep writing' }))
      .toHaveAttribute('href', '/projects/project-1/manuscript/content/chapter-9')
  })

  it('hides the continue block when there is no chapter', async () => {
    mockDashboard({ collections: [], uncategorized: [] })

    render(<DashboardContent user={user} apiToken="test-token" />)

    expect(await screen.findByText('Your story begins here')).toBeInTheDocument()
    expect(screen.queryByTestId('continue-writing')).not.toBeInTheDocument()
  })

  it('shows an error with a retry, not the empty state, when loading fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    mockedApiFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) } as Response)

    render(<DashboardContent user={user} apiToken="test-token" />)

    expect(await screen.findByRole('alert')).toHaveTextContent("didn't load completely")
    expect(screen.queryByText('Your story begins here')).not.toBeInTheDocument()

    mockDashboard({ collections: [], uncategorized: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByText('Your story begins here')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
