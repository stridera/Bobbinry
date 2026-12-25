import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from '@jest/globals'
import { eq } from 'drizzle-orm'
import { db } from '../../db/connection'
import {
  bobbinsInstalled,
  entities,
  projectCollections,
  projectCollectionMemberships,
  subscriptionTiers,
  subscriptions,
  users,
} from '../../db/schema'
import {
  createTestApp,
  createTestToken,
  createTestUser,
  createLiveTestProject,
  cleanupAllTestData,
} from '../../__tests__/test-helpers'

const TYPE_COLLECTION = 'entity_type_definitions'

async function installEntitiesBobbin(projectId: string) {
  await db.insert(bobbinsInstalled).values({
    projectId,
    bobbinId: 'entities',
    scope: 'project',
    enabled: true,
    version: '1.0.0',
    manifestJson: { id: 'entities', name: 'entities', version: '1.0.0' },
  })
}

async function seedType(projectId: string, typeId: string, overrides: {
  isPublished?: boolean
  publishOrder?: number
  minimumTierLevel?: number
  label?: string
  icon?: string
} = {}) {
  const [row] = await db.insert(entities).values({
    id: crypto.randomUUID(),
    projectId,
    scope: 'project',
    bobbinId: 'entities',
    collectionName: TYPE_COLLECTION,
    entityData: {
      type_id: typeId,
      label: overrides.label ?? typeId,
      icon: overrides.icon ?? '📋',
      custom_fields: [],
      list_layout: { display: 'grid', showFields: ['name'] },
      editor_layout: { template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] },
    },
    isPublished: overrides.isPublished ?? false,
    publishOrder: overrides.publishOrder ?? 0,
    minimumTierLevel: overrides.minimumTierLevel ?? 0,
  }).returning()
  return row!
}

async function seedEntity(projectId: string, typeId: string, name: string, overrides: {
  isPublished?: boolean
  publishOrder?: number
  minimumTierLevel?: number
} = {}) {
  const [row] = await db.insert(entities).values({
    id: crypto.randomUUID(),
    projectId,
    scope: 'project',
    bobbinId: 'entities',
    collectionName: typeId,
    entityData: { name },
    isPublished: overrides.isPublished ?? false,
    publishOrder: overrides.publishOrder ?? 0,
    minimumTierLevel: overrides.minimumTierLevel ?? 0,
  }).returning()
  return row!
}

async function seedActiveSubscription(subscriberId: string, authorId: string, tierLevel: number) {
  const [tier] = await db.insert(subscriptionTiers).values({
    authorId,
    name: `Tier ${tierLevel}`,
    tierLevel,
    earlyAccessDays: 0,
  }).returning()
  await db.insert(subscriptions).values({
    subscriberId,
    authorId,
    tierId: tier!.id,
    status: 'active',
    currentPeriodStart: new Date(),
    currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  })
  return tier!
}

/** A published tier with nobody subscribed to it — the target of ?viewAs=tier:<id>. */
async function seedTier(authorId: string, tierLevel: number) {
  const [tier] = await db.insert(subscriptionTiers).values({
    authorId,
    name: `Tier ${tierLevel}`,
    tierLevel,
    earlyAccessDays: 0,
  }).returning()
  return tier!
}

describe('Public Reader — Entities', () => {
  let app: any

  beforeAll(async () => {
    app = await createTestApp()
  })

  afterAll(async () => {
    await app.close()
  })

  afterEach(async () => {
    await cleanupAllTestData()
  })

  describe('GET /public/projects/:projectId/entities', () => {
    it('returns installed:false when the entities bobbin is not installed', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      expect(body.installed).toBe(false)
      expect(body.types).toEqual([])
    })

    it('returns published types + entities in publishOrder for an anonymous reader', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedType(project.id, 'races', { isPublished: true, publishOrder: 1, label: 'Races' })
      await seedType(project.id, 'characters', { isPublished: true, publishOrder: 0, label: 'Characters' })
      // Draft type — must not appear
      await seedType(project.id, 'spells', { isPublished: false, label: 'Spells' })

      const velka = await seedEntity(project.id, 'characters', 'Velka', { isPublished: true, publishOrder: 0 })
      const thorn = await seedEntity(project.id, 'characters', 'Thorn', { isPublished: true, publishOrder: 1 })
      // Draft entity — must not appear
      await seedEntity(project.id, 'characters', 'Draft Hero', { isPublished: false })
      const elves = await seedEntity(project.id, 'races', 'Elves', { isPublished: true })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      expect(body.installed).toBe(true)
      expect(body.types.map((t: any) => t.typeId)).toEqual(['characters', 'races'])

      const chars = body.types[0]
      expect(chars.label).toBe('Characters')
      expect(chars.entities.map((e: any) => e.id)).toEqual([velka.id, thorn.id])

      const races = body.types[1]
      expect(races.entities.map((e: any) => e.id)).toEqual([elves.id])
    })

    it('hides tier-gated types and entities from anonymous readers but counts them in lockedPreviews', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedType(project.id, 'characters', { isPublished: true })
      // Section entirely gated at tier 1
      await seedType(project.id, 'spells', { isPublished: true, minimumTierLevel: 1 })

      await seedEntity(project.id, 'characters', 'Velka', { isPublished: true })
      await seedEntity(project.id, 'characters', 'Premium Character', { isPublished: true, minimumTierLevel: 1 })
      // In gated section — won't count separately since section is hidden
      await seedEntity(project.id, 'spells', 'Fireball', { isPublished: true })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)

      // Only characters is visible, spells is gated
      expect(body.types).toHaveLength(1)
      expect(body.types[0].typeId).toBe('characters')
      // The gated character within a visible section is hidden
      expect(body.types[0].entities.map((e: any) => e.name)).toEqual(['Velka'])

      expect(body.lockedPreviews.types).toBe(1)
      expect(body.lockedPreviews.entities).toBe(1)
    })

    it('lets active subscribers at the required tier see gated content', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const subscriber = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, subscriber.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedActiveSubscription(subscriber.id, author.id, 1)

      await seedType(project.id, 'characters', { isPublished: true })
      await seedEntity(project.id, 'characters', 'Velka', { isPublished: true })
      await seedEntity(project.id, 'characters', 'Premium', { isPublished: true, minimumTierLevel: 1 })

      const token = await createTestToken(subscriber.id)
      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      const names = body.types[0].entities.map((e: any) => e.name).sort()
      expect(names).toEqual(['Premium', 'Velka'])
      expect(body.lockedPreviews.entities).toBe(0)
    })

    it('hides individual published variants whose effective tier exceeds the caller', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedType(project.id, 'characters', { isPublished: true, label: 'Characters' })
      // Velka is public; her variants have mixed tier requirements
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: {
          name: 'Velka',
          _variants: {
            order: ['book1', 'book2', 'book3'],
            items: {
              book1: { label: 'Book 1', overrides: {} },
              book2: { label: 'Book 2', overrides: {} },
              book3: { label: 'Book 3', overrides: {} },
            },
          },
        },
        isPublished: true,
        publishBase: true,
        publishedVariantIds: ['book1', 'book2', 'book3'],
        variantAccessLevels: { book2: 1, book3: 2 },
      })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      const velka = body.types[0].entities[0]
      // Anonymous caller (tier 0) sees base + book1 only
      expect(velka.publishBase).toBe(true)
      expect(velka.publishedVariantIds).toEqual(['book1'])
      expect(velka.lockedVariantCount).toBe(2)
      expect(body.lockedPreviews.variants).toBe(2)
    })

    it('reveals per-variant views to callers at the required tier', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const subscriber = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, subscriber.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)
      await seedActiveSubscription(subscriber.id, author.id, 1)

      await seedType(project.id, 'characters', { isPublished: true })
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: {
          name: 'Velka',
          _variants: {
            order: ['book1', 'book2', 'book3'],
            items: {
              book1: { label: 'Book 1', overrides: {} },
              book2: { label: 'Book 2', overrides: {} },
              book3: { label: 'Book 3', overrides: {} },
            },
          },
        },
        isPublished: true,
        publishBase: true,
        publishedVariantIds: ['book1', 'book2', 'book3'],
        variantAccessLevels: { book2: 1, book3: 2 },
      })

      const token = await createTestToken(subscriber.id)
      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(res.statusCode).toBe(200)
      const velka = JSON.parse(res.payload).types[0].entities[0]
      // Tier-1 subscriber sees base + book1 + book2 but not book3
      expect(velka.publishedVariantIds).toEqual(['book1', 'book2'])
      expect(velka.lockedVariantCount).toBe(1)
    })

    it('strips hidden variant content and unpublished fields out of entityData', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      // Type with a versionable custom field so variants can override it
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: TYPE_COLLECTION,
        entityData: {
          type_id: 'characters',
          label: 'Characters',
          icon: '👤',
          custom_fields: [{ name: 'backstory', type: 'text', versionable: true }],
          list_layout: { display: 'grid', showFields: ['name'] },
          editor_layout: { template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] },
        },
        isPublished: true,
      })

      // Base is public; 'book1' is public, 'book5' is tier-gated, 'secret' is
      // unpublished entirely. The raw record used to ship all three.
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: {
          name: 'Wade',
          backstory: 'A regular guy',
          _variants: {
            axis_id: 'timeline',
            active: 'secret',
            order: ['book1', 'book5', 'secret'],
            items: {
              book1: { label: 'Book 1', overrides: {} },
              book5: { label: 'Book 5', overrides: { backstory: 'SPOILER: sim built on future brains' } },
              secret: { label: 'Ending', overrides: { backstory: 'SPOILER: the substrate ending' } },
            },
          },
        },
        isPublished: true,
        publishBase: true,
        publishedVariantIds: ['book1', 'book5'],
        variantAccessLevels: { book5: 2 },
      })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
      })
      expect(res.statusCode).toBe(200)
      const wade = JSON.parse(res.payload).types[0].entities[0]

      // Metadata says book1 only — and now entityData agrees.
      expect(wade.publishedVariantIds).toEqual(['book1'])
      expect(Object.keys(wade.entityData._variants.items)).toEqual(['book1'])
      expect(wade.entityData._variants.order).toEqual(['book1'])
      expect(wade.entityData._variants.active).toBeNull()
      expect(res.payload).not.toContain('SPOILER')
    })

    it('drops base values of versionable fields that every visible variant overrides when the base is hidden', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: TYPE_COLLECTION,
        entityData: {
          type_id: 'characters',
          label: 'Characters',
          icon: '👤',
          custom_fields: [
            { name: 'backstory', type: 'text', versionable: true },
            { name: 'motivation', type: 'text', versionable: true },
          ],
          list_layout: { display: 'grid', showFields: ['name'] },
          editor_layout: { template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] },
        },
        isPublished: true,
      })

      // Base unpublished; only 'book1' visible. 'backstory' is overridden by the
      // visible variant → base value must not ship. 'motivation' is not
      // overridden → the variant renders the base value, so it must ship.
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: {
          name: 'Wade',
          backstory: 'SPOILER: base backstory',
          motivation: 'Wants to go home',
          _variants: {
            order: ['book1'],
            items: {
              book1: { label: 'Book 1', overrides: { backstory: 'Safe early-book backstory' } },
            },
          },
        },
        isPublished: true,
        publishBase: false,
        publishedVariantIds: ['book1'],
      })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
      })
      expect(res.statusCode).toBe(200)
      const wade = JSON.parse(res.payload).types[0].entities[0]
      expect(wade.publishBase).toBe(false)
      expect(wade.entityData.backstory).toBeUndefined()
      expect(wade.entityData.motivation).toBe('Wants to go home')
      expect(wade.entityData._variants.items.book1.overrides.backstory).toBe('Safe early-book backstory')
      expect(res.payload).not.toContain('SPOILER')
    })

    /**
     * Forward inheritance: on an ordered axis a field may declare that an era
     * with no override of its own inherits from the nearest *earlier* era
     * rather than falling back to base. The drop rule and the card projection
     * both have to agree with that, and the fill must never reach through an
     * era the caller can't see.
     */
    describe('forward-era inheritance', () => {
      async function seedForwardType(projectId: string, inheritance: Record<string, string>) {
        await db.insert(entities).values({
          id: crypto.randomUUID(),
          projectId,
          scope: 'project',
          bobbinId: 'entities',
          collectionName: TYPE_COLLECTION,
          entityData: {
            type_id: 'characters',
            label: 'Characters',
            icon: '👤',
            custom_fields: [{ name: 'backstory', type: 'text', versionable: true }],
            variant_axis: { id: 'era', label: 'Era', kind: 'ordered' },
            variant_inheritance: inheritance,
            list_layout: { display: 'grid', showFields: ['name'] },
            editor_layout: { template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] },
          },
          isPublished: true,
        })
      }

      /** book1 (1) sets backstory, book3 (3) sets it, book5 (5) sets nothing. */
      async function seedForwardEntity(
        projectId: string,
        opts: { publishBase: boolean; published: string[]; access?: Record<string, number> }
      ) {
        await db.insert(entities).values({
          id: crypto.randomUUID(),
          projectId,
          scope: 'project',
          bobbinId: 'entities',
          collectionName: 'characters',
          entityData: {
            name: 'Velka',
            backstory: 'BASEVALUE original backstory',
            _variants: {
              axis_id: 'era',
              // Deliberately out of axis order — resolution must sort by axis_value.
              order: ['book5', 'book1', 'book3'],
              items: {
                book1: { label: 'Book 1', axis_value: 1, overrides: { backstory: 'a squire' } },
                book3: { label: 'Book 3', axis_value: 3, overrides: { backstory: 'EARLYACCESS a knight' } },
                book5: { label: 'Book 5', axis_value: 5, overrides: {} },
              },
            },
          },
          isPublished: true,
          publishBase: opts.publishBase,
          publishedVariantIds: opts.published,
          variantAccessLevels: opts.access ?? {},
        })
      }

      it('drops the base value when the earliest visible era covers a forward field', async () => {
        const author = await createTestUser()
        await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
        const project = await createLiveTestProject(author.id)
        await installEntitiesBobbin(project.id)
        await seedForwardType(project.id, { backstory: 'forward' })
        await seedForwardEntity(project.id, { publishBase: false, published: ['book1', 'book3', 'book5'] })

        const res = await app.inject({ method: 'GET', url: `/api/public/projects/${project.id}/entities` })
        expect(res.statusCode).toBe(200)
        const velka = JSON.parse(res.payload).types[0].entities[0]
        // book5 inherits book3, book3 and book1 have their own — nothing renders
        // the base value, so it must not ship.
        expect(velka.entityData.backstory).toBeUndefined()
        expect(res.payload).not.toContain('BASEVALUE')
      })

      it('keeps the base value when the earliest visible era does not cover it', async () => {
        const author = await createTestUser()
        await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
        const project = await createLiveTestProject(author.id)
        await installEntitiesBobbin(project.id)
        await seedForwardType(project.id, { backstory: 'forward' })
        // Only book5 published: it has no override and nothing earlier is
        // visible, so it renders the base value — which must still ship.
        await seedForwardEntity(project.id, { publishBase: false, published: ['book5'] })

        const res = await app.inject({ method: 'GET', url: `/api/public/projects/${project.id}/entities` })
        const velka = JSON.parse(res.payload).types[0].entities[0]
        expect(velka.entityData.backstory).toBe('BASEVALUE original backstory')
      })

      it('never inherits through an era gated above the caller tier', async () => {
        const author = await createTestUser()
        await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
        const project = await createLiveTestProject(author.id)
        await installEntitiesBobbin(project.id)
        await seedForwardType(project.id, { backstory: 'forward' })
        // book3 is early-access (tier 2). A tier-0 reader viewing book5 must
        // fall back to book1's text, never read the paywalled era's.
        await seedForwardEntity(project.id, {
          publishBase: false,
          published: ['book1', 'book3', 'book5'],
          access: { book3: 2 },
        })

        const res = await app.inject({ method: 'GET', url: `/api/public/projects/${project.id}/entities` })
        expect(res.statusCode).toBe(200)
        const velka = JSON.parse(res.payload).types[0].entities[0]
        expect(velka.publishedVariantIds).toEqual(['book1', 'book5'])
        expect(res.payload).not.toContain('EARLYACCESS')
        // book1 still covers the whole visible chain, so base stays dropped.
        expect(velka.entityData.backstory).toBeUndefined()
      })

      it('leaves base-mode fields falling back to base', async () => {
        const author = await createTestUser()
        await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
        const project = await createLiveTestProject(author.id)
        await installEntitiesBobbin(project.id)
        await seedForwardType(project.id, {}) // backstory defaults to 'base'
        await seedForwardEntity(project.id, { publishBase: false, published: ['book1', 'book3', 'book5'] })

        const res = await app.inject({ method: 'GET', url: `/api/public/projects/${project.id}/entities` })
        const velka = JSON.parse(res.payload).types[0].entities[0]
        // book5 has no override and doesn't inherit, so it renders base —
        // exactly the pre-feature behaviour.
        expect(velka.entityData.backstory).toBe('BASEVALUE original backstory')
      })

      it('projects the card name from the first era in axis order, not toggle order', async () => {
        const author = await createTestUser()
        await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
        const project = await createLiveTestProject(author.id)
        await installEntitiesBobbin(project.id)
        await db.insert(entities).values({
          id: crypto.randomUUID(),
          projectId: project.id,
          scope: 'project',
          bobbinId: 'entities',
          collectionName: TYPE_COLLECTION,
          entityData: {
            type_id: 'characters',
            label: 'Characters',
            icon: '👤',
            custom_fields: [],
            versionable_base_fields: ['name'],
            variant_axis: { id: 'era', label: 'Era', kind: 'ordered' },
            list_layout: { display: 'grid', showFields: ['name'] },
            editor_layout: { template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] },
          },
          isPublished: true,
        })
        await db.insert(entities).values({
          id: crypto.randomUUID(),
          projectId: project.id,
          scope: 'project',
          bobbinId: 'entities',
          collectionName: 'characters',
          entityData: {
            name: 'BASEVALUE',
            _variants: {
              axis_id: 'era',
              order: ['book1', 'book5'],
              items: {
                book1: { label: 'Book 1', axis_value: 1, overrides: { name: 'Squire Velka' } },
                book5: { label: 'Book 5', axis_value: 5, overrides: { name: 'Queen Velka' } },
              },
            },
          },
          isPublished: true,
          publishBase: false,
          // Stored in toggle order — the later era first. Indexing this array
          // directly would title the card "Queen Velka" and spoil book 5.
          publishedVariantIds: ['book5', 'book1'],
        })

        const res = await app.inject({ method: 'GET', url: `/api/public/projects/${project.id}/entities` })
        expect(res.statusCode).toBe(200)
        const velka = JSON.parse(res.payload).types[0].entities[0]
        expect(velka.name).toBe('Squire Velka')
      })
    })

    it('returns an empty entityData when no view of the entity is visible', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedType(project.id, 'characters', { isPublished: true })
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: { name: 'Hidden', description: 'SPOILER: secret description' },
        isPublished: true,
        publishBase: true,
        publishedVariantIds: [],
        variantAccessLevels: { __base__: 3 },
      })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
      })
      expect(res.statusCode).toBe(200)
      const hidden = JSON.parse(res.payload).types[0].entities[0]
      expect(hidden.publishBase).toBe(false)
      expect(hidden.entityData).toEqual({})
      expect(hidden.name).toBeNull()
      expect(res.payload).not.toContain('SPOILER')
    })

    it('keeps the full raw entityData for the owner', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedType(project.id, 'characters', { isPublished: true })
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: {
          name: 'Wade',
          _variants: {
            order: ['secret'],
            items: { secret: { label: 'Ending', overrides: { name: 'Spoiler Name' } } },
          },
        },
        isPublished: true,
        publishBase: true,
        publishedVariantIds: [],
      })

      const token = await createTestToken(author.id)
      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(res.statusCode).toBe(200)
      const wade = JSON.parse(res.payload).types[0].entities[0]
      expect(wade.entityData._variants.items.secret.overrides.name).toBe('Spoiler Name')
    })

    it('grants the owner visibility regardless of publish/tier state', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedType(project.id, 'characters', { isPublished: true })
      await seedEntity(project.id, 'characters', 'Public', { isPublished: true })
      await seedEntity(project.id, 'characters', 'Tier5', { isPublished: true, minimumTierLevel: 5 })

      const token = await createTestToken(author.id)
      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      expect(body.types[0].entities).toHaveLength(2)
      expect(body.callerTierLevel).toBe(-1) // owner sentinel
    })
  })

  describe('GET /public/projects/:projectId/entities/:entityId', () => {
    it('strips hidden variant content out of entityData for the single-entity view', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedType(project.id, 'characters', { isPublished: true })
      const [wade] = await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: {
          name: 'Wade',
          _variants: {
            order: ['book1', 'secret'],
            items: {
              book1: { label: 'Book 1', overrides: {} },
              secret: { label: 'Ending', overrides: { description: 'SPOILER: the substrate ending' } },
            },
          },
        },
        isPublished: true,
        publishBase: true,
        publishedVariantIds: ['book1'],
      }).returning()

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/${wade!.id}`,
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      expect(body.entity.publishedVariantIds).toEqual(['book1'])
      expect(Object.keys(body.entity.entityData._variants.items)).toEqual(['book1'])
      expect(res.payload).not.toContain('SPOILER')
    })

    it('returns 404 rather than a paywall for an entity whose type is unpublished', async () => {
      const author = await createTestUser()
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedType(project.id, 'factions', { isPublished: false })
      const faction = await seedEntity(project.id, 'factions', 'The Guild', { isPublished: true })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/${faction.id}`,
      })
      expect(res.statusCode).toBe(404)
      expect(JSON.parse(res.payload).minimumTierLevel).toBeUndefined()
    })
  })

  describe('GET /public/projects/:projectId/entities/published-names', () => {
    it('hides name overrides of tier-gated variants from lower-tier callers', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: TYPE_COLLECTION,
        entityData: {
          type_id: 'characters',
          label: 'Characters',
          icon: '👤',
          custom_fields: [],
          versionable_base_fields: ['name'],
          list_layout: { display: 'grid', showFields: ['name'] },
          editor_layout: { template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] },
        },
        isPublished: true,
      })

      // Both variants published, but the post-reveal form needs tier 1.
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: {
          name: 'Velka',
          _variants: {
            order: ['human', 'werewolf'],
            items: {
              human: { label: 'Human', overrides: { name: 'Velka' } },
              werewolf: { label: 'Werewolf', overrides: { name: 'Valkyr the Beast' } },
            },
          },
        },
        isPublished: true,
        publishBase: false,
        publishedVariantIds: ['human', 'werewolf'],
        variantAccessLevels: { werewolf: 1 },
      })

      const anonRes = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/published-names`,
      })
      expect(anonRes.statusCode).toBe(200)
      const anonNames = JSON.parse(anonRes.payload).entities.map((e: any) => e.name).sort()
      expect(anonNames).toEqual(['Velka'])

      const subscriber = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, subscriber.id))
      await seedActiveSubscription(subscriber.id, author.id, 1)
      const token = await createTestToken(subscriber.id)
      const subRes = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/published-names`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(subRes.statusCode).toBe(200)
      const subNames = JSON.parse(subRes.payload).entities.map((e: any) => e.name).sort()
      expect(subNames).toEqual(['Valkyr the Beast', 'Velka'])
    })

    it('returns the EntityEntry-shaped list, tier-filtered', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedType(project.id, 'characters', { isPublished: true, label: 'Characters', icon: '👤' })
      await seedEntity(project.id, 'characters', 'Velka', { isPublished: true })
      await seedEntity(project.id, 'characters', 'Gated', { isPublished: true, minimumTierLevel: 1 })
      await seedEntity(project.id, 'characters', 'Draft', { isPublished: false })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/published-names`,
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      expect(body.installed).toBe(true)
      expect(body.entities).toHaveLength(1)
      expect(body.entities[0]).toMatchObject({
        name: 'Velka',
        typeId: 'characters',
        typeLabel: 'Characters',
        typeIcon: '👤',
      })
    })

    it('returns installed:false when bobbin not installed', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/published-names`,
      })
      expect(res.statusCode).toBe(200)
      expect(JSON.parse(res.payload)).toEqual({ installed: false, entities: [] })
    })

    it('emits one alias per published variant when the name field is versionable', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      // Type with versionable_base_fields=['name'] — character forms use case
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: TYPE_COLLECTION,
        entityData: {
          type_id: 'characters',
          label: 'Characters',
          icon: '👤',
          custom_fields: [],
          versionable_base_fields: ['name'],
          list_layout: { display: 'grid', showFields: ['name'] },
          editor_layout: { template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] },
        },
        isPublished: true,
      })

      // Entity with two forms. Publish only the human form, not the werewolf form.
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: {
          name: 'Velka',
          _variants: {
            order: ['human', 'werewolf'],
            items: {
              human: { label: 'Human', overrides: { name: 'Velka' } },
              werewolf: { label: 'Werewolf', overrides: { name: 'Valkyr the Beast' } },
            },
          },
        },
        isPublished: true,
        publishBase: false,
        publishedVariantIds: ['human'],
      })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/published-names`,
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      const names = body.entities.map((e: any) => e.name).sort()
      // Only the published form's name appears; the werewolf alias is hidden.
      expect(names).toEqual(['Velka'])
    })

    it('includes collection-scoped entities when the project belongs to the collection', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)

      // Create a collection and add the project to it
      const [collection] = await db.insert(projectCollections).values({
        userId: author.id,
        name: 'Test Saga',
      }).returning()
      await db.insert(projectCollectionMemberships).values({
        collectionId: collection!.id,
        projectId: project.id,
      })

      // Install the entities bobbin at collection scope
      await db.insert(bobbinsInstalled).values({
        collectionId: collection!.id,
        bobbinId: 'entities',
        scope: 'collection',
        enabled: true,
        version: '1.0.0',
        manifestJson: { id: 'entities', name: 'entities', version: '1.0.0' },
      })

      // Type + entity at collection scope (no project_id)
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        collectionId: collection!.id,
        scope: 'collection',
        bobbinId: 'entities',
        collectionName: TYPE_COLLECTION,
        entityData: {
          type_id: 'characters',
          label: 'Characters',
          icon: '👤',
          custom_fields: [],
          list_layout: { display: 'grid', showFields: ['name'] },
          editor_layout: { template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] },
        },
        isPublished: true,
      })
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        collectionId: collection!.id,
        scope: 'collection',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: { name: 'Lira' },
        isPublished: true,
      })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities`,
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      expect(body.installed).toBe(true)
      expect(body.types).toHaveLength(1)
      expect(body.types[0].entities.map((e: any) => e.name)).toEqual(['Lira'])
    })

    it('emits both names when both variants with versionable names are published', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: TYPE_COLLECTION,
        entityData: {
          type_id: 'characters',
          label: 'Characters',
          icon: '👤',
          custom_fields: [],
          versionable_base_fields: ['name'],
          list_layout: { display: 'grid', showFields: ['name'] },
          editor_layout: { template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] },
        },
        isPublished: true,
      })
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: {
          name: 'Velka',
          _variants: {
            order: ['human', 'werewolf'],
            items: {
              human: { label: 'Human', overrides: { name: 'Velka' } },
              werewolf: { label: 'Werewolf', overrides: { name: 'Valkyr the Beast' } },
            },
          },
        },
        isPublished: true,
        publishBase: false,
        publishedVariantIds: ['human', 'werewolf'],
      })

      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/published-names`,
      })
      expect(res.statusCode).toBe(200)
      const names = JSON.parse(res.payload).entities.map((e: any) => e.name).sort()
      expect(names).toEqual(['Valkyr the Beast', 'Velka'])
    })
  })
  // The owner's Infinity tier bypass has to fall away under ?viewAs=, or the
  // audience preview shows the author their own full-access view and quietly
  // lies about what a visitor or subscriber can reach.
  describe('?viewAs= audience preview', () => {
    async function seedPreviewProject() {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)

      await seedType(project.id, 'characters', { isPublished: true })
      // A section gated above tier 1 entirely.
      await seedType(project.id, 'spells', { isPublished: true, minimumTierLevel: 2 })

      const free = await seedEntity(project.id, 'characters', 'Velka', { isPublished: true })
      const tier1 = await seedEntity(project.id, 'characters', 'Premium', { isPublished: true, minimumTierLevel: 1 })
      const draft = await seedEntity(project.id, 'characters', 'Draft Hero', { isPublished: false })

      return { author, project, free, tier1, draft }
    }

    it('drops the owner to visitor access under viewAs=visitor', async () => {
      const { author, project, free } = await seedPreviewProject()

      const token = await createTestToken(author.id)
      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities?viewAs=visitor`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)

      // Owner sentinel is gone: they are being served as a tier-0 caller.
      expect(body.callerTierLevel).toBe(0)
      // The tier-2 section is hidden entirely, and counted.
      expect(body.types.map((t: any) => t.typeId)).toEqual(['characters'])
      expect(body.lockedPreviews.types).toBe(1)
      // Only the free entity survives; the draft never counts as locked.
      expect(body.types[0].entities.map((e: any) => e.id)).toEqual([free.id])
      expect(body.lockedPreviews.entities).toBe(1)
      expect(body.types[0].lockedByTier).toEqual({ 1: 1 })
    })

    it('serves the simulated tier level under viewAs=tier:<id>', async () => {
      const { author, project, free, tier1 } = await seedPreviewProject()
      const tier = await seedTier(author.id, 1)

      const token = await createTestToken(author.id)
      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities?viewAs=tier:${tier.id}`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)

      expect(body.callerTierLevel).toBe(1)
      // Tier 1 reaches the gated entity but still not the tier-2 section.
      expect(body.types.map((t: any) => t.typeId)).toEqual(['characters'])
      expect(body.types[0].entities.map((e: any) => e.id).sort()).toEqual([free.id, tier1.id].sort())
    })

    it('treats viewAs=beta as tier 0 for the codex', async () => {
      const { author, project, free } = await seedPreviewProject()

      const token = await createTestToken(author.id)
      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities?viewAs=beta`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      expect(body.callerTierLevel).toBe(0)
      expect(body.types[0].entities.map((e: any) => e.id)).toEqual([free.id])
    })

    it('ignores viewAs from a non-owner — it can only ever downgrade', async () => {
      const { author, project } = await seedPreviewProject()
      const tier = await seedTier(author.id, 5)
      const stranger = await createTestUser()

      const token = await createTestToken(stranger.id)
      const res = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities?viewAs=tier:${tier.id}`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(res.statusCode).toBe(200)
      const body = JSON.parse(res.payload)
      // Still a tier-0 stranger: no privilege escalation through the param.
      expect(body.callerTierLevel).toBe(0)
      expect(body.types[0].entities).toHaveLength(1)
    })

    it('paywalls a gated entity on the single-entity route under viewAs=visitor', async () => {
      const { author, project, tier1, draft } = await seedPreviewProject()
      const token = await createTestToken(author.id)

      const gated = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/${tier1.id}?viewAs=visitor`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(gated.statusCode).toBe(403)
      expect(JSON.parse(gated.payload).minimumTierLevel).toBe(1)

      // An unpublished entity is a 404 to a visitor, not a paywall.
      const unpublished = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/${draft.id}?viewAs=visitor`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(unpublished.statusCode).toBe(404)
    })

    it('hides a locked variant name from published-names under viewAs=visitor', async () => {
      const author = await createTestUser()
      await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, author.id))
      const project = await createLiveTestProject(author.id)
      await installEntitiesBobbin(project.id)
      // `name` must be versionable for a variant's name override to resolve.
      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: TYPE_COLLECTION,
        entityData: {
          type_id: 'characters',
          label: 'Characters',
          icon: '📋',
          custom_fields: [],
          versionable_base_fields: ['name'],
          list_layout: { display: 'grid', showFields: ['name'] },
          editor_layout: { template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] },
        },
        isPublished: true,
      })

      await db.insert(entities).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        scope: 'project',
        bobbinId: 'entities',
        collectionName: 'characters',
        entityData: {
          name: 'Velka',
          _variants: {
            order: ['human', 'werewolf'],
            items: {
              human: { label: 'Human', overrides: { name: 'Velka' } },
              werewolf: { label: 'Werewolf', overrides: { name: 'Valkyr the Beast' } },
            },
          },
        },
        isPublished: true,
        publishBase: false,
        publishedVariantIds: ['human', 'werewolf'],
        variantAccessLevels: { werewolf: 2 },
      })

      const token = await createTestToken(author.id)

      // As themselves the author sees the spoiler name...
      const asSelf = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/published-names`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(JSON.parse(asSelf.payload).entities.map((e: any) => e.name).sort())
        .toEqual(['Valkyr the Beast', 'Velka'])

      // ...but previewing as a visitor it must be gone.
      const asVisitor = await app.inject({
        method: 'GET',
        url: `/api/public/projects/${project.id}/entities/published-names?viewAs=visitor`,
        headers: { authorization: `Bearer ${token}` },
      })
      expect(JSON.parse(asVisitor.payload).entities.map((e: any) => e.name)).toEqual(['Velka'])
    })
  })
})
