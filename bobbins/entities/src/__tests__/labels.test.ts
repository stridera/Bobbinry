import { newEntryLabel } from '../labels'

describe('newEntryLabel', () => {
  it('uses the singular of a type label', () => {
    expect(newEntryLabel('Characters')).toBe('New character')
    expect(newEntryLabel('Classes')).toBe('New class')
    expect(newEntryLabel('Races')).toBe('New race')
    expect(newEntryLabel('Abilities')).toBe('New ability')
    expect(newEntryLabel('Power Progressions')).toBe('New power progression')
    expect(newEntryLabel('Magic NPCs')).toBe('New magic NPC')
  })

  it('names the type when there is no reliable singular', () => {
    for (const label of ['Lore', 'Wolves', 'Heroes', 'Species', 'People']) {
      expect(newEntryLabel(label)).toBe(`New entry in ${label}`)
    }
  })
})
