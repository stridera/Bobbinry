import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, jest } from '@jest/globals'
import { eq } from 'drizzle-orm'
import { db } from '../../db/connection'
import {
  users,
  projects,
  projectPublishConfig,
  entities,
  chapterPublications,
  userProfiles,
  userFollowers,
  projectFollows,
  betaReaders,
  accessGrants,
  subscriptions,
  subscriptionTiers,
  userPaymentConfig,
  notifications,
  chapterAnnotations,
  rssFeedTokens,
} from '../../db/schema'
import {
  createTestApp,
  createTestToken,
  createTestUser,
  createTestProject,
  cleanupAllTestData,
} from '../../__tests__/test-helpers'
import { getStripe } from '../../lib/stripe'
import { hashRssToken } from '../rss-tokens'
import { serverEventBus, contentPublished, contentAvailable } from '../../lib/event-bus'
import { processSubscriptionExpiration } from '../../jobs/subscription-expiration'

jest.mock('../../lib/stripe', () => {
  const actual = jest.requireActual('../../lib/stripe') as object & { getStripe: () => unknown }
  return { ...actual, getStripe: jest.fn(actual.getStripe) }
})
jest.mock('../../lib/email', () => ({
  ...(jest.requireActual('../../lib/email') as object),
  sendNewChapterEmail: jest.fn(async () => true),
  sendSubscribersDowngradedEmail: jest.fn(async () => true),
}))
const mockGetStripe = getStripe as unknown as jest.Mock<() => unknown>

const DAY = 86_400_000
const BODY = 'Lanterns over the harbour.'
let counter = 0

async function seedAuthor(opts: { payments?: boolean } = {}) {
  counter++
  const user = await createTestUser()
  await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, user.id))
  await db.insert(userProfiles).values({ userId: user.id, username: `rules-${counter}-${Date.now()}`, displayName: 'Author' })
  if (opts.payments) {
    await db.insert(userPaymentConfig).values({ userId: user.id, stripeAccountId: 'acct_test', stripeOnboardingComplete: true })
  }
  return user
}

async function seedTier(authorId: string) {
  const [tier] = await db.insert(subscriptionTiers).values({ authorId, name: 'Supporter', tierLevel: 1, priceMonthly: '5.00' }).returning()
  return tier!
}

interface ProjectOptions {
  projectVisibility?: string
  defaultVisibility?: string
  publishingMode?: string
  noConfig?: boolean
}

async function seedProject(ownerId: string, o: ProjectOptions = {}) {
  counter++
  const project = await createTestProject(ownerId, { description: 'About the book' })
  const shortUrl = `rules-project-${counter}-${Date.now()}`
  await db.update(projects).set({ shortUrl }).where(eq(projects.id, project.id))
  if (!o.noConfig) {
    await db.insert(projectPublishConfig).values({
      projectId: project.id,
      publishingMode: o.publishingMode ?? 'live',
      projectVisibility: o.projectVisibility ?? 'public',
      defaultVisibility: o.defaultVisibility ?? 'public',
    })
  }
  return { ...project, shortUrl }
}

async function seedChapter(projectId: string, o: { publicReleaseDate?: Date; isPublished?: boolean; betaShared?: boolean } = {}) {
  const [chapter] = await db.insert(entities).values({
    projectId,
    bobbinId: 'manuscript',
    collectionName: 'content',
    contentType: 'chapter',
    entityData: { title: 'The Harbour', body: `<p>${BODY}</p>` },
  }).returning()
  const past = new Date(Date.now() - 60_000)
  await db.insert(chapterPublications).values({
    projectId,
    chapterId: chapter!.id,
    publishStatus: o.isPublished === false ? 'draft' : 'published',
    isPublished: o.isPublished ?? true,
    betaShared: o.betaShared ?? false,
    publishedAt: past,
    publicReleaseDate: o.publicReleaseDate ?? past,
  })
  return chapter!
}

const addBeta = (authorId: string, readerId: string, projectId: string | null = null) =>
  db.insert(betaReaders).values({ authorId, readerId, projectId })

async function addGrant(authorId: string, grantedTo: string, o: { projectId?: string | null; chapterId?: string } = {}) {
  await db.insert(accessGrants).values({
    authorId, grantedTo, grantedBy: authorId, grantType: 'comp',
    projectId: o.projectId ?? null, chapterId: o.chapterId ?? null,
  })
}

async function addSubscription(
  subscriberId: string,
  authorId: string,
  tierId: string,
  o: { currentPeriodEnd?: Date; stripeSubscriptionId?: string | null } = {},
) {
  const [sub] = await db.insert(subscriptions).values({
    subscriberId, authorId, tierId, status: 'active',
    currentPeriodStart: new Date(Date.now() - 30 * DAY),
    currentPeriodEnd: o.currentPeriodEnd ?? new Date(Date.now() + 30 * DAY),
    stripeSubscriptionId: o.stripeSubscriptionId === undefined ? `sub_${++counter}` : o.stripeSubscriptionId,
  }).returning()
  return sub!
}

async function configOf(projectId: string) {
  const [config] = await db.select().from(projectPublishConfig).where(eq(projectPublishConfig.projectId, projectId))
  return { projectVisibility: config!.projectVisibility, defaultVisibility: config!.defaultVisibility }
}

describe('Reader access rules', () => {
  let app: any

  beforeAll(async () => { app = await createTestApp() })
  afterAll(async () => { await app.close() })
  beforeEach(() => { mockGetStripe.mockReturnValue(null) })
  afterEach(async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET
    await cleanupAllTestData()
  })

  async function request(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, userId?: string, payload?: object) {
    const headers = userId ? { authorization: `Bearer ${await createTestToken(userId)}` } : {}
    return app.inject({ method, url: `/api${url}`, headers, ...(payload ? { payload } : {}) })
  }
  const toc = (projectId: string, userId?: string, query = '') =>
    request('GET', `/public/projects/${projectId}/toc${query}`, userId)
  const read = (projectId: string, chapterId: string, userId?: string, query = '') =>
    request('GET', `/public/projects/${projectId}/chapters/${chapterId}${query}`, userId)
  const feedOf = async (viewerId: string) =>
    JSON.parse((await request('GET', `/users/${viewerId}/feed`, viewerId)).payload).feed as Array<{ projectId: string; locked: boolean }>

  describe('access grants', () => {
    it.each(['author-wide', 'project'])(
      'grants only apply to the granting author\'s projects (%s grant)',
      async (scope) => {
        const author = await seedAuthor()
        const other = await seedAuthor()
        const reader = await createTestUser()
        await db.insert(userFollowers).values({ followerId: reader.id, followingId: author.id })

        const privateProject = await seedProject(author.id, { projectVisibility: 'private' })
        const hidden = await seedChapter(privateProject.id)
        const openProject = await seedProject(author.id)
        const embargoed = await seedChapter(openProject.id, { publicReleaseDate: new Date(Date.now() + 7 * DAY) })

        for (const p of [privateProject, openProject]) {
          await addGrant(other.id, reader.id, { projectId: scope === 'project' ? p.id : null })
        }

        expect((await toc(privateProject.id, reader.id)).statusCode).toBe(404)
        expect((await read(privateProject.id, hidden.id, reader.id)).statusCode).toBe(404)

        expect(JSON.parse((await toc(openProject.id, reader.id)).payload).toc[0].locked).toBe(true)
        expect((await read(openProject.id, embargoed.id, reader.id)).statusCode).toBe(403)

        const feed = await feedOf(reader.id)
        expect(feed.filter(f => f.projectId === privateProject.id)).toEqual([])
        expect(feed.filter(f => f.projectId === openProject.id && !f.locked)).toEqual([])
      }
    )

    it.each(['author-wide', 'project', 'chapter'])('a grant from the project owner opens it (%s)', async (scope) => {
      const author = await seedAuthor()
      const reader = await createTestUser()
      await db.insert(userFollowers).values({ followerId: reader.id, followingId: author.id })
      const project = await seedProject(author.id, { projectVisibility: 'private' })
      const chapter = await seedChapter(project.id, { publicReleaseDate: new Date(Date.now() + 7 * DAY) })
      await addGrant(author.id, reader.id, {
        projectId: scope === 'author-wide' ? null : project.id,
        ...(scope === 'chapter' ? { chapterId: chapter.id } : {}),
      })

      expect((await toc(project.id, reader.id)).statusCode).toBe(200)
      expect((await read(project.id, chapter.id, reader.id)).statusCode).toBe(200)
      expect((await feedOf(reader.id)).map(f => f.projectId)).toContain(project.id)
    })

    it('creates grants only for the caller\'s own projects and known grant types', async () => {
      const author = await seedAuthor()
      const other = await seedAuthor()
      const reader = await createTestUser()
      const mine = await seedProject(author.id)
      const theirs = await seedProject(other.id)
      const post = (body: object) => request('POST', `/authors/${author.id}/access-grants`, author.id, {
        grantedTo: reader.id, grantType: 'comp', ...body,
      })

      expect((await post({ projectId: theirs.id })).statusCode).toBe(404)
      expect((await post({ projectId: crypto.randomUUID() })).statusCode).toBe(404)
      expect((await post({ grantType: 'other' })).statusCode).toBe(400)
      expect(await db.select().from(accessGrants)).toEqual([])

      expect((await post({ projectId: mine.id })).statusCode).toBe(201)
      expect((await post({})).statusCode).toBe(201)
    })
  })

  describe('single-chapter grants', () => {
    it('stay in the feed when the subscribers-only author stops taking subscriptions', async () => {
      const author = await seedAuthor()
      const reader = await createTestUser()
      await db.insert(userFollowers).values({ followerId: reader.id, followingId: author.id })
      const project = await seedProject(author.id, { defaultVisibility: 'subscribers_only' })
      const granted = await seedChapter(project.id)
      await seedChapter(project.id)
      await addGrant(author.id, reader.id, { projectId: project.id, chapterId: granted.id })

      expect(await feedOf(reader.id)).toEqual([expect.objectContaining({ chapterId: granted.id, locked: false })])
    })

    async function scenario(options: ProjectOptions) {
      const author = await seedAuthor()
      const reader = await createTestUser()
      const project = await seedProject(author.id, options)
      const granted = await seedChapter(project.id)
      const other = await seedChapter(project.id)
      await addGrant(author.id, reader.id, { projectId: project.id, chapterId: granted.id })
      return { author, reader, project, granted, other }
    }

    it.each([
      ['private', { projectVisibility: 'private' }],
      ['draft', { publishingMode: 'draft' }],
    ])('open only the granted chapters of a %s project', async (_name, options) => {
      const { author, reader, project, granted, other } = await scenario(options)
      // A subscription does not widen what the grant names.
      await addSubscription(reader.id, author.id, (await seedTier(author.id)).id)

      const rows = JSON.parse((await toc(project.id, reader.id)).payload).toc
      const row = (id: string) => rows.find((c: any) => c.id === id)
      expect(row(granted.id).locked).toBeUndefined()
      expect(row(other.id)).toMatchObject({ locked: true, lockReason: 'not_shared' })

      for (const [chapter, open] of [[granted, true], [other, false]] as const) {
        expect((await read(project.id, chapter.id, reader.id)).statusCode).toBe(open ? 200 : 403)

        const meta = await request('GET', `/public/projects/${project.id}/chapters/${chapter.id}/metadata`, reader.id)
        expect(meta.payload.includes(BODY)).toBe(open)

        const comments = await request('GET', `/public/chapters/${chapter.id}/comments`, reader.id)
        expect(comments.statusCode).toBe(open ? 200 : 404)
        const comment = await request('POST', `/public/chapters/${chapter.id}/comments`, reader.id, { content: 'Lovely' })
        expect(comment.statusCode).toBe(open ? 201 : 404)
        const reaction = await request('POST', `/public/chapters/${chapter.id}/reactions`, reader.id, { reactionType: 'heart' })
        expect(reaction.statusCode).toBe(open ? 201 : 404)
      }

      const token = 'rss-token-for-grantee'
      await db.insert(rssFeedTokens).values({ userId: reader.id, name: 'feed', tokenHash: hashRssToken(token) })
      const rss = await request('GET', `/public/projects/${project.id}/feed.xml?reader=${token}`)
      expect(rss.payload).toContain(granted.id)
      expect(rss.payload).not.toContain(other.id)
    })

    it('leave a public live project open as usual', async () => {
      const { reader, project, granted, other } = await scenario({})

      for (const chapter of [granted, other]) {
        expect((await read(project.id, chapter.id, reader.id)).statusCode).toBe(200)
      }
    })
  })

  describe('annotations', () => {
    const note = (projectId: string) => ({
      projectId, anchorQuote: 'Lanterns', annotationType: 'feedback', content: 'A note', chapterVersion: 1,
    })
    const annotate = (projectId: string, chapterId: string, userId: string) =>
      request('POST', `/public/chapters/${chapterId}/annotations`, userId, note(projectId))
    const allowAnnotations = (projectId: string) =>
      db.update(projectPublishConfig)
        .set({ enableAnnotations: true, annotationAccess: 'all_authenticated' })
        .where(eq(projectPublishConfig.projectId, projectId))

    it.each([
      ['private project', { projectVisibility: 'private' }, {}],
      ['draft project', { publishingMode: 'draft' }, {}],
      ['embargoed chapter', {}, { publicReleaseDate: new Date(Date.now() + 7 * DAY) }],
      ['unpublished chapter', {}, { isPublished: false }],
    ])('need a chapter the reader can open (%s)', async (_name, projectOptions, chapterOptions) => {
      const author = await seedAuthor()
      const reader = await createTestUser()
      const project = await seedProject(author.id, projectOptions)
      await allowAnnotations(project.id)
      const chapter = await seedChapter(project.id, chapterOptions)

      const res = await annotate(project.id, chapter.id, reader.id)
      expect(res.statusCode).toBe(404)
      expect(JSON.parse(res.payload).error).toBe('Chapter not found')
      expect(await db.select().from(chapterAnnotations)).toEqual([])

      expect((await annotate(project.id, chapter.id, author.id)).statusCode).toBe(201)
    })

    it('are open to beta readers on chapters shared with them, until access ends', async () => {
      const author = await seedAuthor()
      const reader = await createTestUser()
      const project = await seedProject(author.id, { publishingMode: 'draft' })
      await allowAnnotations(project.id)
      const chapter = await seedChapter(project.id, { isPublished: false, betaShared: true })
      await addBeta(author.id, reader.id, project.id)

      const created = await annotate(project.id, chapter.id, reader.id)
      expect(created.statusCode).toBe(201)
      const url = `/public/chapters/${chapter.id}/annotations/${JSON.parse(created.payload).annotation.id}`
      expect((await request('PUT', url, reader.id, { content: 'Revised' })).statusCode).toBe(200)

      await db.update(betaReaders).set({ isActive: false }).where(eq(betaReaders.readerId, reader.id))
      expect((await request('PUT', url, reader.id, { content: 'Again' })).statusCode).toBe(404)
      // The reader can still retract their own note.
      expect((await request('DELETE', url, reader.id)).statusCode).toBe(200)
    })
  })

  describe('chapter metadata', () => {
    const metadata = async (projectId: string, chapterId: string, userId?: string) => {
      const res = await request('GET', `/public/projects/${projectId}/chapters/${chapterId}/metadata`, userId)
      expect(res.statusCode).toBe(200)
      return { payload: res.payload as string, meta: JSON.parse(res.payload).metadata }
    }

    it.each([
      ['embargoed', {}, { publicReleaseDate: new Date(Date.now() + 7 * DAY) }],
      ['subscribers-only', { defaultVisibility: 'subscribers_only' }, {}],
    ])('describes a locked chapter without its body (%s)', async (_name, projectOptions, chapterOptions) => {
      const author = await seedAuthor()
      const project = await seedProject(author.id, projectOptions)
      const chapter = await seedChapter(project.id, chapterOptions)

      const { payload, meta } = await metadata(project.id, chapter.id)
      expect(payload).not.toContain(BODY)
      expect(meta.openGraph.title).toBe('The Harbour')
      for (const d of [meta.description, meta.openGraph.description, meta.twitter.description, meta.structuredData.description]) {
        expect(d).toBe('About the book')
      }

      // Someone who can open the chapter still gets the excerpt.
      expect((await metadata(project.id, chapter.id, author.id)).meta.description).toContain(BODY)
    })

    it('keeps the excerpt for an open chapter', async () => {
      const author = await seedAuthor()
      const project = await seedProject(author.id)
      const chapter = await seedChapter(project.id)

      expect((await metadata(project.id, chapter.id)).meta.description).toContain(BODY)
    })
  })

  describe('project availability', () => {
    it.each([
      ['draft', { publishingMode: 'draft' }],
      ['scheduled', { publishingMode: 'scheduled' }],
      ['unconfigured', { noConfig: true }],
    ])('a %s project is open only to its owner, beta readers and grantees', async (_name, options) => {
      const author = await seedAuthor()
      const project = await seedProject(author.id, options)
      const chapter = await seedChapter(project.id)
      const stranger = await createTestUser()
      const beta = await createTestUser()
      const grantee = await createTestUser()
      await addBeta(author.id, beta.id, project.id)
      await addGrant(author.id, grantee.id, { projectId: project.id })

      for (const userId of [undefined, stranger.id]) {
        expect((await toc(project.id, userId)).statusCode).toBe(404)
        expect((await read(project.id, chapter.id, userId)).statusCode).toBe(404)
      }
      for (const userId of [author.id, beta.id, grantee.id]) {
        expect((await toc(project.id, userId)).statusCode).toBe(200)
        expect((await read(project.id, chapter.id, userId)).statusCode).toBe(200)
      }

      const bySlug = await request('POST', '/public/projects/by-slugs', stranger.id, { slugs: [project.shortUrl] })
      expect(JSON.parse(bySlug.payload).projects).toEqual([])
    })

    it('lets the owner preview a draft as another audience', async () => {
      const author = await seedAuthor()
      const tier = await seedTier(author.id)
      const project = await seedProject(author.id, { publishingMode: 'draft' })
      const chapter = await seedChapter(project.id)

      for (const viewAs of ['visitor', 'beta', `tier:${tier.id}`]) {
        expect((await toc(project.id, author.id, `?viewAs=${viewAs}`)).statusCode).toBe(200)
        expect((await read(project.id, chapter.id, author.id, `?viewAs=${viewAs}`)).statusCode).toBe(200)
      }
    })

    it('a trashed project is closed to everyone', async () => {
      const author = await seedAuthor()
      const project = await seedProject(author.id)
      const chapter = await seedChapter(project.id)
      const beta = await createTestUser()
      await addBeta(author.id, beta.id, project.id)
      await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, project.id))

      for (const userId of [undefined, beta.id, author.id]) {
        expect((await toc(project.id, userId)).statusCode).toBe(404)
        expect((await read(project.id, chapter.id, userId)).statusCode).toBe(404)
      }
      expect((await toc(project.id, author.id, '?viewAs=beta')).statusCode).toBe(404)
    })
  })

  describe('subscribers-only projects when the author stops taking subscriptions', () => {
    const open = { projectVisibility: 'public', defaultVisibility: 'subscribers_only' }
    const downgraded = { projectVisibility: 'private', defaultVisibility: 'public' }

    async function scenario(sub: Parameters<typeof addSubscription>[3] = {}) {
      const author = await seedAuthor({ payments: true })
      const tier = await seedTier(author.id)
      const project = await seedProject(author.id, { defaultVisibility: 'subscribers_only' })
      const chapter = await seedChapter(project.id)
      const subscriber = await createTestUser()
      const row = await addSubscription(subscriber.id, author.id, tier.id, sub)
      return { author, tier, project, chapter, subscriber, sub: row }
    }
    const deactivate = (tierId: string) =>
      db.update(subscriptionTiers).set({ isActive: false }).where(eq(subscriptionTiers.id, tierId))

    it('a deleted tier leaves an active subscriber their access', async () => {
      const { author, tier, project, chapter, subscriber } = await scenario()
      const stranger = await createTestUser()

      const res = await request('DELETE', `/users/${author.id}/subscription-tiers/${tier.id}`, author.id)
      expect(res.statusCode).toBe(200)

      expect(await configOf(project.id)).toEqual(open)
      expect((await read(project.id, chapter.id, subscriber.id)).statusCode).toBe(200)
      expect((await read(project.id, chapter.id, stranger.id)).statusCode).toBe(403)
      expect((await request('GET', '/discover/projects')).payload).not.toContain(project.id)
      await db.insert(userFollowers).values({ followerId: stranger.id, followingId: author.id })
      expect(await feedOf(stranger.id)).toEqual([])
    })

    it('downgrades once the expiry job ends the last subscription', async () => {
      const { tier, project, sub } = await scenario({ currentPeriodEnd: new Date(Date.now() - DAY) })
      await deactivate(tier.id)
      mockGetStripe.mockReturnValue({
        subscriptions: {
          retrieve: jest.fn(async () => ({ status: 'canceled', items: { data: [{ current_period_start: 0, current_period_end: 0 }] } })),
        },
      })

      await processSubscriptionExpiration()

      const [row] = await db.select().from(subscriptions).where(eq(subscriptions.id, sub.id))
      expect(row!.status).toBe('canceled')
      expect(await configOf(project.id)).toEqual(downgraded)
    })

    it('downgrades after a subscription without billing lapses', async () => {
      const { tier, project } = await scenario({ currentPeriodEnd: new Date(Date.now() - DAY), stripeSubscriptionId: null })
      await deactivate(tier.id)

      await processSubscriptionExpiration()

      expect(await configOf(project.id)).toEqual(downgraded)
    })

    it('waits for the last running subscription, then downgrades on the webhook', async () => {
      const { author, tier, project, sub } = await scenario()
      const second = await createTestUser()
      const other = await addSubscription(second.id, author.id, tier.id)
      await deactivate(tier.id)
      process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret'
      const end = async (stripeSubscriptionId: string) => {
        const event = { id: 'evt_end', type: 'customer.subscription.deleted', data: { object: { id: stripeSubscriptionId } } }
        mockGetStripe.mockReturnValue({ webhooks: { constructEvent: () => event } })
        const res = await app.inject({
          method: 'POST',
          url: '/api/stripe/webhook',
          headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=test' },
          payload: JSON.stringify(event),
        })
        expect(res.statusCode).toBe(200)
      }

      await end(sub.stripeSubscriptionId!)
      expect(await configOf(project.id)).toEqual(open)
      await end(other.stripeSubscriptionId!)
      expect(await configOf(project.id)).toEqual(downgraded)
    })

    it('retries a downgrade that nothing will trigger again', async () => {
      // The state a failed downgrade leaves behind: tier gone, subscription
      // already terminal, project still subscribers-only.
      const { tier, project, sub } = await scenario()
      await deactivate(tier.id)
      await db.update(subscriptions).set({ status: 'canceled' }).where(eq(subscriptions.id, sub.id))

      await processSubscriptionExpiration()

      expect(await configOf(project.id)).toEqual(downgraded)
    })

    it.each([
      ['past_due', { status: 'past_due' }],
      ['past its period but unverified with Stripe', { currentPeriodEnd: new Date(Date.now() - DAY) }],
    ])('waits while a billed subscription is %s', async (_name, state) => {
      const { tier, project, sub } = await scenario()
      await deactivate(tier.id)
      await db.update(subscriptions).set(state).where(eq(subscriptions.id, sub.id))

      await processSubscriptionExpiration()

      expect(await configOf(project.id)).toEqual(open)
    })

    it('leaves an author with paused payments and no subscribers alone', async () => {
      const author = await seedAuthor({ payments: true })
      await seedTier(author.id)
      const project = await seedProject(author.id, { defaultVisibility: 'subscribers_only' })
      await db.update(userPaymentConfig).set({ stripeOnboardingComplete: false }).where(eq(userPaymentConfig.userId, author.id))

      await processSubscriptionExpiration()

      expect(await configOf(project.id)).toEqual(open)
    })
  })

  describe('new chapter notifications', () => {
    const recipients = async () =>
      (await db.select().from(notifications).where(eq(notifications.type, 'new_chapter'))).map(n => n.recipientId).sort()

    async function follow(projectId: string) {
      const user = await createTestUser()
      await db.insert(projectFollows).values({ followerId: user.id, projectId })
      return user.id
    }

    it.each([
      ['private', { projectVisibility: 'private' }],
      ['draft', { publishingMode: 'draft' }],
    ])('go only to followers who can open a %s project', async (_name, options) => {
      const author = await seedAuthor()
      const project = await seedProject(author.id, options)
      const chapter = await seedChapter(project.id)
      await follow(project.id)
      const beta = await follow(project.id)
      await addBeta(author.id, beta, project.id)
      const chapterGrantee = await follow(project.id)
      await addGrant(author.id, chapterGrantee, { projectId: project.id, chapterId: chapter.id })
      const otherChapterGrantee = await follow(project.id)
      const otherChapter = await seedChapter(project.id)
      await addGrant(author.id, otherChapterGrantee, { projectId: project.id, chapterId: otherChapter.id })

      await serverEventBus.emit(contentPublished(project.id, chapter.id, author.id, true))
      expect(await recipients()).toEqual([beta, chapterGrantee].sort())

      await db.delete(notifications)
      await serverEventBus.emit(contentAvailable(project.id, chapter.id, 'public', 0))
      expect(await recipients()).toEqual([beta, chapterGrantee].sort())
    })

    it('go to subscribers and beta readers of a subscribers-only project', async () => {
      const author = await seedAuthor({ payments: true })
      const tier = await seedTier(author.id)
      const project = await seedProject(author.id, { defaultVisibility: 'subscribers_only' })
      const chapter = await seedChapter(project.id)
      await follow(project.id)
      const subscriber = await follow(project.id)
      await addSubscription(subscriber, author.id, tier.id)
      const beta = await follow(project.id)
      await addBeta(author.id, beta)

      await serverEventBus.emit(contentPublished(project.id, chapter.id, author.id, true))
      expect(await recipients()).toEqual([subscriber, beta].sort())
    })

    it('go to every follower of a public project', async () => {
      const author = await seedAuthor()
      const project = await seedProject(author.id)
      const chapter = await seedChapter(project.id)
      const follower = await follow(project.id)

      await serverEventBus.emit(contentPublished(project.id, chapter.id, author.id, true))
      expect(await recipients()).toEqual([follower])
    })
  })

  describe('beta reading list', () => {
    it('counts published and beta-shared chapters', async () => {
      const author = await seedAuthor()
      const reader = await createTestUser()
      const project = await seedProject(author.id, { publishingMode: 'draft' })
      await addBeta(author.id, reader.id, project.id)
      await seedChapter(project.id)
      await seedChapter(project.id, { isPublished: false, betaShared: true })
      await seedChapter(project.id, { isPublished: false })
      const trashed = await seedChapter(project.id)
      await db.update(entities).set({ deletedAt: new Date() }).where(eq(entities.id, trashed.id))

      const res = await request('GET', `/users/${reader.id}/beta-reading`, reader.id)
      expect(JSON.parse(res.payload).betaReading[0].publishedChapterCount).toBe(2)
    })
  })
})
