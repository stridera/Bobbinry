import { render, screen } from '@testing-library/react'
import { ThreadCover, wrapTitle } from '../ThreadCover'

describe('ThreadCover', () => {
  it('draws the same cover for the same title', () => {
    const { container: a } = render(<ThreadCover title="The Last Starweaver" />)
    const { container: b } = render(<ThreadCover title="The Last Starweaver" />)
    expect(a.innerHTML).toBe(b.innerHTML)
  })

  it('names the cover unless the title is written beside it', () => {
    render(<ThreadCover title="Clockwork Dreams" />)
    expect(screen.getByRole('img', { name: 'Cover of Clockwork Dreams' })).toBeInTheDocument()

    const { container } = render(<ThreadCover title="Clockwork Dreams" decorative />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('wrapTitle', () => {
  it('keeps to three lines and marks what it cuts', () => {
    expect(wrapTitle('The Last Starweaver', 12)).toEqual(['The Last', 'Starweaver'])
    const long = wrapTitle('A Very Long Title That Goes On And On Forever', 12)
    expect(long).toHaveLength(3)
    expect(long[2]).toMatch(/…$/)
    expect(wrapTitle('Supercalifragilisticexpialidocious', 12)).toEqual(['Supercalifra…'])
  })

  it('copes with an empty title', () => {
    expect(wrapTitle('   ', 12)).toEqual([])
  })
})
