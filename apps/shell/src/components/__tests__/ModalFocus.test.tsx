import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { ConfirmModal } from '@bobbinry/sdk'
import { Menu, MenuItem, ModalFrame } from '@bobbinry/ui-components'

function Opener({ children }: { children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      {open && children(() => setOpen(false))}
    </>
  )
}

function open() {
  const opener = screen.getByRole('button', { name: 'Open' })
  opener.focus()
  fireEvent.click(opener)
  return opener
}

describe('ModalFrame', () => {
  it('takes focus, keeps Tab inside and gives focus back on close', () => {
    render(
      <Opener>
        {close => (
          <ModalFrame onClose={close} ariaLabel="Test">
            <button>First</button>
            <button>Last</button>
          </ModalFrame>
        )}
      </Opener>
    )
    const opener = open()
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveFocus()

    screen.getByText('Last').focus()
    fireEvent.keyDown(screen.getByText('Last'), { key: 'Tab' })
    expect(screen.getByText('First')).toHaveFocus()
    fireEvent.keyDown(screen.getByText('First'), { key: 'Tab', shiftKey: true })
    expect(screen.getByText('Last')).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(opener).toHaveFocus()
  })

  it('skips controls hidden by CSS', () => {
    render(
      <ModalFrame onClose={() => {}}>
        <button>First</button>
        <button>Last</button>
        <input type="file" aria-label="Hidden" />
      </ModalFrame>
    )
    // jsdom has no layout, so stand in for the browser's visibility check.
    ;(screen.getByLabelText('Hidden') as any).checkVisibility = () => false
    screen.getByText('Last').focus()
    fireEvent.keyDown(screen.getByText('Last'), { key: 'Tab' })
    expect(screen.getByText('First')).toHaveFocus()
  })

  it('leaves an autofocused field focused', () => {
    render(
      <Opener>
        {close => (
          <ModalFrame onClose={close}>
            <input autoFocus aria-label="Name" />
          </ModalFrame>
        )}
      </Opener>
    )
    const opener = open()
    expect(screen.getByLabelText('Name')).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(opener).toHaveFocus()
  })
})

describe('ConfirmModal', () => {
  it('does not move focus back to Cancel when its parent re-renders', () => {
    const modal = () => (
      <ConfirmModal open title="Delete?" description="" confirmLabel="Delete" onConfirm={() => {}} onCancel={() => {}} />
    )
    const { rerender } = render(modal())
    screen.getByRole('button', { name: 'Delete' }).focus()
    rerender(modal())
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveFocus()
  })
})

describe('Menu', () => {
  it('closes with Escape and returns focus even when every item is disabled', () => {
    render(
      <Opener>
        {close => (
          <Menu at={{ x: 0, y: 0 }} label="Actions" onClose={close}>
            <MenuItem disabled onSelect={() => {}}>Move up</MenuItem>
          </Menu>
        )}
      </Opener>
    )
    const opener = open()
    expect(screen.getByRole('menu')).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })
})
