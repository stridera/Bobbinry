import { describe, it, expect, beforeAll, afterAll, afterEach } from '@jest/globals'
import { db } from '../../db/connection'
import { entities, chapterPublications, projectPublishConfig } from '../../db/schema'
import {
  createTestApp,
  createTestToken,
  createTestUser,
  createTestProject,
  cleanupAllTestData,
} from '../../__tests__/test-helpers'

/** Outlines and reference docs stay listed but add nothing to word totals. */
describe('word totals', () => {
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

  async function seed() {
    const user = await createTestUser()
    const project = await createTestProject(user.id)
    await db.insert(projectPublishConfig).values({
      projectId: project.id,
      publishingMode: 'live',
      projectVisibility: 'public',
      defaultVisibility: 'public',
    })
    // Distinct powers of two, so a wrong sum names the row that leaked in.
    const rows: Array<[string | null, number]> = [['chapter', 1], [null, 2], ['prologue', 4], ['outline', 8], ['supporting_doc', 16]]
    for (const [order, [contentType, words]] of rows.entries()) {
      const [entity] = await db.insert(entities).values({
        projectId: project.id,
        bobbinId: 'manuscript',
        collectionName: 'content',
        contentType,
        entityData: { title: `Row ${order}`, body: '<p>x</p>', order, word_count: words },
      }).returning()
      await db.insert(chapterPublications).values({
        projectId: project.id,
        chapterId: entity!.id,
        publishStatus: 'published',
        isPublished: true,
        publishedAt: new Date(Date.now() - 60_000),
        publicReleaseDate: new Date(Date.now() - 60_000),
      })
    }
    return { user, project }
  }

  it('reader TOC counts narrative rows only and still lists every row', async () => {
    const { project } = await seed()
    const res = await app.inject({ method: 'GET', url: `/api/public/projects/${project.id}/toc` })
    const body = JSON.parse(res.payload)
    expect(body.totalWords).toBe(7)
    expect(body.toc).toHaveLength(5)
  })

  it('public profile counts narrative rows only', async () => {
    const { user } = await seed()
    const res = await app.inject({ method: 'GET', url: `/api/users/${user.id}/published-projects` })
    expect(JSON.parse(res.payload).projects[0].wordCount).toBe(7)
  })

  it('export snapshot keeps every row and reports 0 words for non-narrative ones', async () => {
    const { user, project } = await seed()
    const res = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/export/snapshot`,
      headers: { authorization: `Bearer ${await createTestToken(user.id)}` },
    })
    const counts = JSON.parse(res.payload).content.map((c: { wordCount: number }) => c.wordCount)
    expect(counts).toEqual([1, 2, 4, 0, 0])
  })
})
