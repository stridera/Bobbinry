import { publishProject } from '../publishing'
import { apiFetch } from '@/lib/api'

jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }))
const mockedApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>

type Answer = number | 'lost'

/** Answers each request in turn and returns the requests made, e.g. "PUT live". */
function answer(...answers: Answer[]) {
  const made: string[] = []
  mockedApiFetch.mockImplementation(async (_path: string, _token?: string, init?: RequestInit) => {
    const mode = init?.body ? JSON.parse(init.body as string).publishingMode : undefined
    made.push([init?.method, mode].filter(Boolean).join(' '))
    const next = answers.shift()
    if (next === undefined) throw new Error('unexpected request')
    if (next === 'lost') throw new TypeError('Failed to fetch')
    return { ok: next < 400, status: next, json: async () => ({}) } as Response
  })
  return made
}

const publish = () => publishProject('p1', 'token', 'my-book', 'public')

describe('publishProject', () => {
  it.each<Answer>(['lost', 500])('closes the project before releasing its address when saving answers %s', async saving => {
    const made = answer(200, saving, 200, 204)
    await expect(publish()).rejects.toThrow('The project was not published. Try again.')
    expect(made).toEqual(['POST', 'PUT live', 'PUT draft', 'DELETE'])
  })

  it('keeps the address and says so when the project could not be closed', async () => {
    const made = answer(200, 'lost', 'lost')
    await expect(publish()).rejects.toThrow('the project may be published')
    expect(made).toEqual(['POST', 'PUT live', 'PUT draft'])
  })

  it('only releases the address when saving was refused', async () => {
    const made = answer(200, 403, 204)
    await expect(publish()).rejects.toThrow('The project was not published. Try again.')
    expect(made).toEqual(['POST', 'PUT live', 'DELETE'])
  })

  it.each<Answer>(['lost', 500])('reports an address it could not release (%s)', async releasing => {
    answer(200, 403, releasing)
    await expect(publish()).rejects.toThrow('its address is still reserved')
  })
})
