import { fireEvent, render, screen } from '@testing-library/react'
import { useSession } from 'next-auth/react'
import { apiFetch } from '@/lib/api'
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
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }))
jest.mock('@/components/ReaderNav', () => ({ ReaderNav: () => null }))
jest.mock('@/components/OptimizedImage', () => ({ OptimizedImage: () => null }))
jest.mock('../EntitiesTab', () => () => null)
jest.mock('../ViewAsBar', () => () => null)

const session = { data: { apiToken: 'token', user: { id: 'u2' } }, status: 'authenticated', update: jest.fn() }

function respond(status: number, body: unknown = {}) {
  return Promise.resolve({ ok: status < 400, status, json: async () => body })
}

describe('project reading page follow', () => {
  it('rolls Follow back and says so when the server refuses', async () => {
    ;(useSession as jest.Mock).mockReturnValue(session)
    ;(apiFetch as jest.Mock).mockImplementation((_path: string, _token: string, init?: RequestInit) =>
      init?.method === 'POST' ? respond(500) : respond(200, { subscriptions: [] })
    )
    global.fetch = jest.fn((url: string) => {
      if (url.includes('by-author-and-slug')) {
        return respond(200, { project: { id: 'p1', name: 'The Book' }, author: { userId: 'u1' } })
      }
      if (url.includes('follow-status')) return respond(200, { isFollowing: false, followerCount: 2 })
      if (url.includes('/toc')) return respond(200, { toc: [] })
      return respond(404)
    }) as unknown as typeof fetch

    render(<ProjectReadingPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Follow' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't follow")
    expect(screen.getByRole('button', { name: 'Follow' })).toBeEnabled()
    expect(screen.getByText('2 followers')).toBeInTheDocument()
  })
})
