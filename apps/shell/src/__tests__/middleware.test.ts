/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server'
import middleware from '../middleware'
import { safeCallbackPath } from '../lib/auth-redirect'

jest.mock('@/auth', () => ({ auth: (handler: unknown) => handler }))

const run = middleware as unknown as (req: NextRequest & { auth: unknown }) => Response

function loginRedirect(url: string): URL {
  const res = run(Object.assign(new NextRequest(url), { auth: null }))
  return new URL(res.headers.get('location')!)
}

describe('middleware login redirect', () => {
  it('keeps the query string in callbackUrl, encoded as one parameter', () => {
    const location = loginRedirect('https://bobbinry.test/settings?tab=billing&q=a%20b%26c')

    expect(location.pathname).toBe('/login')
    expect([...location.searchParams.keys()]).toEqual(['callbackUrl'])
    const callbackUrl = location.searchParams.get('callbackUrl')
    expect(callbackUrl).toBe('/settings?tab=billing&q=a%20b%26c')
    expect(safeCallbackPath(callbackUrl)).toBe(callbackUrl)
  })

  it('returns a signed-in user to the full destination', () => {
    const url = `https://bobbinry.test/login?callbackUrl=${encodeURIComponent('/settings?tab=billing')}`
    const res = run(Object.assign(new NextRequest(url), { auth: { user: {} } }))

    expect(res.headers.get('location')).toBe('https://bobbinry.test/settings?tab=billing')
  })

  it('still refuses an external callbackUrl', () => {
    const url = `https://bobbinry.test/login?callbackUrl=${encodeURIComponent('//evil.example/?x=1')}`
    const res = run(Object.assign(new NextRequest(url), { auth: { user: {} } }))

    expect(res.headers.get('location')).toBe('https://bobbinry.test/dashboard')
  })

  it('shows the offline page without a sign-in', () => {
    const res = run(Object.assign(new NextRequest('https://bobbinry.test/offline'), { auth: null }))
    expect(res.headers.get('location')).toBeNull()
  })
})
