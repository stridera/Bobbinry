import { describe, it, expect } from '@jest/globals'
import { OFFICIAL_TEMPLATES } from '../seed-templates'
import { templates } from '../../../../../bobbins/entities/src/templates'

describe('official template registry', () => {
  it('matches the built-in templates', () => {
    const registryFields = (t: { shareId?: string; version: number; label: string; icon: string; description: string; tags?: string[] }) =>
      ({ shareId: t.shareId, version: t.version, label: t.label, icon: t.icon, description: t.description, tags: t.tags })

    expect(OFFICIAL_TEMPLATES.map(registryFields)).toEqual(templates.map(registryFields))
  })
})
