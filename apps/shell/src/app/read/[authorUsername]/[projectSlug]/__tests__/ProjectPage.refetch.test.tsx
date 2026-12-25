import { render, screen } from '@testing-library/react'
import { useSession } from 'next-auth/react'
import ProjectReadingPage from '../page'

jest.mock('next-auth/react', () => ({ useSession: jest.fn() }))
jest.mock('next/navigation', () => {
  const params = { authorUsername: 'alice', projectSlug: 'book' }
  const searchParams = new URLSearchParams()
  const router = { push: jest.fn(), replace: jest.fn() }
  return {
    useParams: () => params,
    useSearchParams: () => searchParams,
    useRouter: () => router,
    usePathname: () => '/read/alice/book',
  }
})
jest.mock('@bobbinry/sdk', () => ({ trackEvent: jest.fn() }))
jest.mock('@/components/ReaderNav', () => ({ ReaderNav: () => null }))
jest.mock('@/components/OptimizedImage', () => ({ OptimizedImage: () => null }))
jest.mock('../EntitiesTab', () => () => null)
jest.mock('../ViewAsBar', () => () => null)

const mockUseSession = useSession as jest.Mock
const update = jest.fn()

function respond(status: number, body: unknown = {}) {
  return Promise.resolve({ ok: status < 400, status, json: async () => body })
}

describe('project reading page refetch', () => {
  it('replaces "Project not found" once a later load succeeds', async () => {
    global.fetch = jest.fn((url: string, init?: RequestInit) => {
      const signedIn = !!(init?.headers as Record<string, string> | undefined)?.['Authorization']
      if (url.includes('by-author-and-slug')) {
        return signedIn
          ? respond(200, { project: { id: 'p1', name: 'The Private Book' }, author: { userId: 'u1' } })
          : respond(404)
      }
      return respond(404)
    }) as unknown as typeof fetch

    mockUseSession.mockReturnValue({ data: null, status: 'unauthenticated', update })
    const { rerender } = render(<ProjectReadingPage />)
    expect(await screen.findByText('Project not found')).toBeTruthy()

    mockUseSession.mockReturnValue({
      data: { apiToken: 'token', user: { id: 'u2' } },
      status: 'authenticated',
      update,
    })
    rerender(<ProjectReadingPage />)

    expect((await screen.findAllByText('The Private Book')).length).toBeGreaterThan(0)
    expect(screen.queryByText('Project not found')).toBeNull()
  })
})
