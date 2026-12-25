import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { signIn } from 'next-auth/react'
import LoginPage from '../page'

const mockPush = jest.fn()

jest.mock('next-auth/react', () => ({ signIn: jest.fn() }))
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

const mockSignIn = signIn as jest.Mock

describe('LoginPage two-factor step', () => {
  const fetchMock = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ requiresTwoFactor: true, userId: 'user-1', challengeToken: 'challenge-1' }),
    })
    global.fetch = fetchMock as unknown as typeof fetch
  })

  async function submitCode(code: string) {
    render(<LoginPage />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'hunter22' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    fireEvent.change(await screen.findByLabelText('Verification Code'), { target: { value: code } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  }

  it('leaves the single verification of the code to signIn', async () => {
    mockSignIn.mockResolvedValue({ ok: true })
    await submitCode('backup-code')

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/dashboard'))
    expect(mockSignIn).toHaveBeenCalledTimes(1)
    expect(mockSignIn).toHaveBeenCalledWith('credentials', expect.objectContaining({
      totpCode: 'backup-code',
      userId: 'user-1',
      challengeToken: 'challenge-1',
    }))
    // Only the password step may hit the API from the page itself.
    expect(fetchMock.mock.calls.map(([url]) => String(url)).filter(url => url.includes('/totp/verify'))).toEqual([])
  })

  it('shows an error when signIn rejects the code', async () => {
    mockSignIn.mockResolvedValue({ ok: true, error: 'Configuration' })
    await submitCode('000000')

    expect(await screen.findByText('Invalid verification code')).toBeTruthy()
    expect(mockPush).not.toHaveBeenCalled()
  })
})
