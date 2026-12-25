import { fireEvent, render, screen } from '@testing-library/react'
import NotificationsSettingsPage from '../page'
import { apiFetch } from '@/lib/api'

jest.mock('@/lib/api', () => ({
  apiFetch: jest.fn(),
}))

const mockSession = { data: { apiToken: 'token', user: { id: 'user-1' } }, status: 'authenticated' }
jest.mock('next-auth/react', () => ({
  useSession: () => mockSession,
}))

jest.mock('next/navigation', () => ({
  redirect: jest.fn(),
}))

jest.mock('@/components/SiteNav', () => ({
  SiteNav: () => <div>SiteNav</div>,
}))

const mockedApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>

function response(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

describe('NotificationsSettingsPage', () => {
  beforeEach(() => {
    mockedApiFetch.mockReset()
  })

  it('offers no toggles until preferences load, then shows the real ones', async () => {
    let prefsStatus = 500
    mockedApiFetch.mockImplementation(async (path: string) =>
      path.endsWith('/follows')
        ? response({ follows: [] })
        : response({ preferences: { emailNewChapter: false } }, prefsStatus)
    )
    render(<NotificationsSettingsPage />)

    expect(await screen.findByRole('alert')).toHaveTextContent("Your email preferences didn't load")
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(mockedApiFetch).not.toHaveBeenCalledWith(expect.anything(), 'token', expect.objectContaining({ method: 'PUT' }))

    prefsStatus = 200
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('switch', { name: 'New chapters' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
