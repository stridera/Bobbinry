import { render, screen } from '@testing-library/react'
import { useSession } from 'next-auth/react'
import EntitySubpage from '../page'

jest.mock('next-auth/react', () => ({ useSession: jest.fn() }))
jest.mock('next/navigation', () => {
  const params = { authorUsername: 'alice', projectSlug: 'book', entityId: 'aldric' }
  const searchParams = new URLSearchParams()
  const router = { push: jest.fn() }
  return { useParams: () => params, useSearchParams: () => searchParams, useRouter: () => router }
})
jest.mock('@/components/ReaderNav', () => ({ ReaderNav: () => null }))
jest.mock('../../../EntityView', () => function MockEntityView({ entity }: { entity: { name: string } }) {
  return <h1>{entity.name}</h1>
})
jest.mock('../../../ViewAsBar', () => () => null)

const mockUseSession = useSession as jest.Mock

function respond(status: number, body: unknown = {}) {
  return Promise.resolve({ ok: status < 400, status, json: async () => body })
}

describe('entity page refetch', () => {
  it('drops the earlier error once a later load succeeds', async () => {
    global.fetch = jest.fn((url: string, init?: RequestInit) => {
      if (url.includes('by-author-and-slug')) return respond(200, { project: { id: 'p1' }, author: {} })
      const signedIn = !!(init?.headers as Record<string, string> | undefined)?.['Authorization']
      return signedIn
        ? respond(200, { type: {}, entity: { id: 'e1', name: 'Aldric' }, callerTierLevel: 0 })
        : respond(404)
    }) as unknown as typeof fetch

    mockUseSession.mockReturnValue({ data: null })
    const { rerender } = render(<EntitySubpage />)
    expect(await screen.findByText('Failed to load entity (404)')).toBeTruthy()

    mockUseSession.mockReturnValue({ data: { apiToken: 'token' } })
    rerender(<EntitySubpage />)

    expect(await screen.findByText('Aldric')).toBeTruthy()
    expect(screen.queryByText('Failed to load entity (404)')).toBeNull()
  })

  it('waits for the session, then sends the token with the project lookup', async () => {
    const fetchMock = jest.fn((...[url]: [string, RequestInit?]) =>
      url.includes('by-author-and-slug')
        ? respond(200, { project: { id: 'p1' }, author: {} })
        : respond(200, { type: {}, entity: { id: 'e1', name: 'Aldric' }, callerTierLevel: 0 }))
    global.fetch = fetchMock as unknown as typeof fetch

    mockUseSession.mockReturnValue({ data: null, status: 'loading' })
    const { rerender } = render(<EntitySubpage />)
    expect(fetchMock).not.toHaveBeenCalled()

    mockUseSession.mockReturnValue({ data: { apiToken: 'token' }, status: 'authenticated' })
    rerender(<EntitySubpage />)

    expect(await screen.findByText('Aldric')).toBeTruthy()
    const lookup = fetchMock.mock.calls.find(([url]) => url.includes('by-author-and-slug'))
    expect(lookup?.[1]?.headers).toEqual({ Authorization: 'Bearer token' })
  })

  it('shows the error when the project lookup fails', async () => {
    global.fetch = jest.fn(() => respond(404)) as unknown as typeof fetch

    mockUseSession.mockReturnValue({ data: null, status: 'unauthenticated' })
    render(<EntitySubpage />)

    expect(await screen.findByText('Project not found (404)')).toBeTruthy()
  })
})
