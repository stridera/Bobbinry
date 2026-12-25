import { fireEvent, render, screen } from '@testing-library/react'
import { LandingPage } from '../LandingPage'

describe('LandingPage', () => {
  it('leads to signup and to reading', () => {
    render(<LandingPage />)
    expect(screen.getAllByRole('link', { name: 'Start writing for free' })[0]).toHaveAttribute('href', '/signup')
    expect(screen.getByRole('link', { name: 'Read something first' })).toHaveAttribute('href', '/explore')
  })

  it('swaps the demo panel and stitches the matching words', () => {
    render(<LandingPage />)
    expect(screen.getByText('Lira', { selector: 'span' })).toHaveClass('underline')

    fireEvent.click(screen.getByRole('button', { name: 'Dictionary' }))

    expect(screen.getByRole('button', { name: 'Dictionary' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('slacken, undo, unbind, ease')).toBeInTheDocument()
    expect(screen.getByText('loosened')).toHaveClass('underline')
    expect(screen.getByText('Lira', { selector: 'span' })).not.toHaveClass('underline')
  })
})
