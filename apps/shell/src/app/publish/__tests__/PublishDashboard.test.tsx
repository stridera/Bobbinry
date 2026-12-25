import { fireEvent, render, screen } from '@testing-library/react'
import { PublishDashboard } from '../PublishDashboard'
import { apiFetch } from '@/lib/api'

jest.mock('@/lib/api', () => ({
  apiFetch: jest.fn(),
}))

const push = jest.fn()
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

jest.mock('@/components/SiteNav', () => ({
  SiteNav: () => <div>SiteNav</div>,
}))

jest.mock('@/components/UsernameNudge', () => ({
  UsernameNudge: () => null,
}))

const mockedApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>

function response(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

const project = (id: string, name: string, shortUrl: string | null) => ({
  id,
  name,
  shortUrl,
  description: null,
  isArchived: false,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
})

/** Loads succeed; `failing` names the request ("METHOD path-suffix") that returns a 500. */
function mockPublisher(projects: unknown[], failing: string) {
  const [method, suffix] = failing.split(' ')
  mockedApiFetch.mockImplementation(async (path: string, _token?: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === method && path.endsWith(suffix!)) return response({}, 500)
    if (path.startsWith('/api/users/me/projects/grouped')) return response({ uncategorized: projects, collections: [] })
    if (path.includes('/publications')) return response({ publications: [] })
    return response({ profile: { username: 'writer' } })
  })
}

const user = { id: 'user-1', email: 'writer@example.com' }
const renderDashboard = () => render(<PublishDashboard user={user} apiToken="token" />)

describe('PublishDashboard', () => {
  beforeEach(() => {
    mockedApiFetch.mockReset()
    push.mockReset()
  })

  it('reports a failed publish, reloads the list and stays on the page', async () => {
    mockPublisher([project('p1', 'Draft Book', null)], 'PUT /publish-config')
    renderDashboard()

    fireEvent.click(await screen.findByRole('button', { name: 'Publish project' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('the project may be published')
    expect(push).not.toHaveBeenCalled()
    const loads = mockedApiFetch.mock.calls.filter(([path]) => path.startsWith('/api/users/me/projects/grouped'))
    expect(loads).toHaveLength(2)
  })

  it('asks before unpublishing and never claims success when it fails', async () => {
    mockPublisher([project('p1', 'Live Book', 'live-book')], 'PUT /publish-config')
    renderDashboard()

    fireEvent.click(await screen.findByRole('button', { name: 'Unpublish project Live Book' }))
    expect(mockedApiFetch).not.toHaveBeenCalledWith('/api/projects/p1/publish-config', 'token', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Unpublish project' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The project is still published. Try again.')
    expect(screen.queryByText('Project unpublished.')).not.toBeInTheDocument()
    expect(mockedApiFetch).not.toHaveBeenCalledWith('/api/projects/p1/short-url', 'token', { method: 'DELETE' })
  })
})
