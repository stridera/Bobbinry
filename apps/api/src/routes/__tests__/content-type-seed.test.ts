import { describe, it, expect, beforeAll, afterAll, afterEach } from '@jest/globals'
import { readFileSync } from 'fs'
import { join } from 'path'
import { eq, sql } from 'drizzle-orm'
import { db } from '../../db/connection'
import { entities } from '../../db/schema'
import {
  createTestApp,
  createTestToken,
  createTestUser,
  createTestProject,
  cleanupAllTestData,
} from '../../__tests__/test-helpers'

describe('content_type on seeded and pre-existing rows', () => {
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

  it('bobbin-install seed rows get a content type on content only', async () => {
    const user = await createTestUser()
    const project = await createTestProject(user.id)
    const manifest = JSON.stringify({
      id: 'seeding-bobbin',
      name: 'Seeding Bobbin',
      version: '1.0.0',
      data: { collections: [{ name: 'content', fields: [{ name: 'title', type: 'text' }] }] },
      seed: [
        { collection: 'containers', data: { title: 'Folder' } },
        { collection: 'content', data: { title: 'Untitled' } },
      ],
    })

    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/bobbins/install`,
      headers: { authorization: `Bearer ${await createTestToken(user.id)}` },
      payload: { manifestContent: manifest, manifestType: 'json' },
    })
    expect(res.statusCode).toBe(200)

    const rows = await db.select().from(entities).where(eq(entities.projectId, project.id))
    expect(rows.map(r => [r.collectionName, r.contentType]).sort()).toEqual([
      ['containers', null],
      ['content', 'chapter'],
    ])
  })

  it('0052 backfills NULL content rows only, and re-running changes nothing', async () => {
    const user = await createTestUser()
    const project = await createTestProject(user.id)
    const insert = async (collectionName: string, contentType: string | null) => {
      const [row] = await db.insert(entities).values({
        projectId: project.id, bobbinId: 'manuscript', collectionName, contentType, entityData: {},
      }).returning()
      return row!.id
    }
    const ids = [await insert('content', null), await insert('content', 'outline'), await insert('containers', null)]
    const migration = readFileSync(
      join(__dirname, '../../../../../infra/db/migrations/0052_backfill_content_type.sql'),
      'utf8'
    )

    await db.execute(sql.raw(migration))
    const second = await db.execute(sql.raw(migration))

    expect((second as unknown as { count: number }).count).toBe(0)
    const rows = await db.select().from(entities).where(eq(entities.projectId, project.id))
    const typeOf = new Map(rows.map(r => [r.id, r.contentType]))
    expect(ids.map(id => typeOf.get(id))).toEqual(['chapter', 'outline', null])
  })
})
