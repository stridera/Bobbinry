import { fireEvent, render, screen } from '@testing-library/react'
import { useSession } from 'next-auth/react'
import { apiFetch } from '@/lib/api'
import LibraryPage from '../page'

jest.mock('next-auth/react', () => ({ useSession: jest.fn() }))
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }))
jest.mock('@/components/SiteNav', () => ({ SiteNav: () => null }))

const session = { data: { apiToken: 'token', user: { id: 'u1' } }, status: 'authenticated' }
const mockApiFetch = apiFetch as jest.Mock

function respond(status: number, body: unknown = {}) {
  return Promise.resolve({ ok: status < 400, status, json: async () => body })
}

describe('library load failure', () => {
  beforeEach(() => {
    ;(useSession as jest.Mock).mockReturnValue(session)
  })

  it('offers a retry instead of an empty list, and recovers', async () => {
    let down = true
    mockApiFetch.mockImplementation((path: string) =>
      path.includes('reading-progress') && down ? respond(500, { error: 'boom' }) : respond(200)
    )

    render(<LibraryPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your reading progress.")
    expect(screen.queryByText('No chapters in progress')).toBeNull()

    down = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No chapters in progress')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
