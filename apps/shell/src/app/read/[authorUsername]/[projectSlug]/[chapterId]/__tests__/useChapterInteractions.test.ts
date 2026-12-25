import { act, renderHook } from '@testing-library/react'
import { readerApi } from '../reader-api'
import { useChapterInteractions } from '../useChapterInteractions'

jest.mock('../reader-api', () => ({
  readerApi: { fetchReactions: jest.fn(), fetchComments: jest.fn(async () => []) },
}))
jest.mock('@bobbinry/sdk', () => ({ trackEvent: jest.fn() }))

const fetchReactions = readerApi.fetchReactions as jest.Mock
const reaction = (type: string) => [{ reactionType: type, count: 1 }]

describe('useChapterInteractions', () => {
  let answers: Array<(value: unknown) => void>
  beforeEach(() => {
    answers = []
    fetchReactions.mockImplementation(() => new Promise(resolve => { answers.push(resolve) }))
  })

  const setup = () => renderHook(
    ({ chapterId }) => useChapterInteractions({ chapterId, projectId: 'p1', apiToken: 'token' }),
    { initialProps: { chapterId: 'one' } },
  )

  it('ignores a retry that answers after the reader has moved to another chapter', async () => {
    const { result, rerender } = setup()
    act(() => { void result.current.reloadReactions() })
    rerender({ chapterId: 'two' })
    await act(async () => answers[2]!(reaction('second-chapter')))
    await act(async () => answers[1]!(reaction('first-chapter')))
    expect(result.current.reactions).toEqual(reaction('second-chapter'))
  })

  it('ignores an earlier request that answers after a newer one', async () => {
    const { result } = setup()
    act(() => { void result.current.reloadReactions() })
    await act(async () => answers[1]!(reaction('new')))
    await act(async () => answers[0]!(reaction('old')))
    expect(result.current.reactions).toEqual(reaction('new'))
  })

  it("does not start a load for a chapter that is no longer open", async () => {
    const { result, rerender } = setup()
    const reloadFirst = result.current.reloadReactions
    rerender({ chapterId: 'two' })
    await act(async () => { await reloadFirst() })
    expect(answers).toHaveLength(2)
  })
})
