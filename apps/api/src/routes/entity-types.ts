/**
 * Entity Type Definitions API
 *
 * First-class CRUD endpoints for the `entity_type_definitions` collection.
 * Type defs are the schemas that define custom entity types (e.g. "characters",
 * "spells") within a project. Under the hood they're rows in the generic
 * `entities` table — these endpoints wrap that with proper validation,
 * server-side type_id uniqueness, and schema_version bumping.
 */

import { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { db } from '../db/connection'
import { entities } from '../db/schema'
import { eq, and, sql } from 'drizzle-orm'
import { requireAuth, requireScope , ownsProject } from '../middleware/auth'
import { getEffectiveBobbins, getCollectionIdsForProject, buildScopeCondition } from '../lib/effective-bobbins'
import { changeEventFromRow, diffEntityData, recordEntityChangesSafe, type EntityChangeAction } from '../lib/entity-changes'

const COLLECTION = 'entity_type_definitions'
const BOBBIN_ID = 'entities'

const TYPE_ID_RE = /^[a-z][a-z0-9_]{0,63}$/
const FIELD_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/

// Mirrors FieldType in bobbins/entities/src/types.ts; the official Characters
// template uses 'color', so a gap here rejects it at install.
const FIELD_TYPES = ['text', 'number', 'select', 'multi-select', 'boolean', 'date', 'json', 'rich-text', 'image', 'relation', 'color'] as const

const FieldDefinitionSchema = z.object({
  name: z.string().regex(FIELD_NAME_RE, 'Invalid field name'),
  type: z.enum(FIELD_TYPES),
  label: z.string().min(1).max(200),
  required: z.boolean().optional(),
  default: z.any().optional(),
  options: z.array(z.string()).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  multiline: z.boolean().optional(),
  schema: z.any().optional(),
  targetEntityType: z.string().optional(),
  allowMultiple: z.boolean().optional(),
  versionable: z.boolean().optional(),
}).passthrough()

const VariantAxisSchema = z.object({
  id: z.string().regex(FIELD_NAME_RE, 'Invalid axis id'),
  label: z.string().min(1).max(200),
  kind: z.enum(['ordered', 'unordered']),
  presets: z.array(z.string().min(1).max(200)).max(50).optional(),
}).passthrough()

const LayoutSectionSchema = z.object({
  title: z.string(),
  fields: z.array(z.string()),
  display: z.enum(['inline', 'stacked', 'json-editor', 'rich-text', 'progression', 'table']),
}).passthrough()

const EditorLayoutSchema = z.object({
  template: z.enum(['compact-card', 'hero-image', 'list-details', 'custom']),
  imagePosition: z.enum(['top-right', 'top-full-width', 'left-sidebar', 'none']),
  imageSize: z.enum(['small', 'medium', 'large']),
  headerFields: z.array(z.string()),
  sections: z.array(LayoutSectionSchema),
}).passthrough()

const ListLayoutSchema = z.object({
  display: z.enum(['grid', 'list']),
  cardSize: z.enum(['small', 'medium', 'large']).optional(),
  showFields: z.array(z.string()),
}).passthrough()

const EntityTypeBodySchema = z.object({
  type_id: z.string().regex(TYPE_ID_RE, 'type_id must match /^[a-z][a-z0-9_]{0,63}$/'),
  label: z.string().min(1).max(200),
  icon: z.string().max(10).default('📋'),
  base_fields: z.array(z.string()).optional(),
  versionable_base_fields: z.array(z.string()).optional(),
  custom_fields: z.array(FieldDefinitionSchema),
  editor_layout: EditorLayoutSchema,
  list_layout: ListLayoutSchema,
  subtitle_fields: z.array(z.string()).optional(),
  allow_duplicates: z.boolean().optional(),
  template_id: z.string().nullable().optional(),
  template_version: z.number().nullable().optional(),
  variant_axis: VariantAxisSchema.nullable().optional(),
  // Per-field `base` | `forward` inheritance for ordered axes, keyed by field
  // name. The gallery triple shares the canonical key `images`. Absent keys
  // take the default (base everywhere except the gallery).
  variant_inheritance: z
    .record(z.string().regex(FIELD_NAME_RE), z.enum(['base', 'forward']))
    .optional(),
})

const UpdateBodySchema = EntityTypeBodySchema.partial().extend({
  // type_id is immutable on update — ignore if supplied
  type_id: z.string().optional(),
})

const ProjectParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID format'),
})

const TypeParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID format'),
  typeId: z.string().regex(TYPE_ID_RE, 'Invalid type_id'),
})

function formatTypeResponse(row: typeof entities.$inferSelect) {
  return {
    id: row.id,
    ...(row.entityData as object),
    isPublished: row.isPublished,
    publishedAt: row.publishedAt,
    publishOrder: row.publishOrder,
    minimumTierLevel: row.minimumTierLevel,
    publishBase: row.publishBase,
    publishedVariantIds: row.publishedVariantIds ?? [],
    variantAccessLevels: row.variantAccessLevels ?? {},
    _meta: {
      bobbinId: row.bobbinId,
      collection: row.collectionName,
      scope: row.scope,
      version: row.version,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
  }
}

type FieldChangeSignature = { name: string; type: string; versionable?: boolean | undefined }

function detectFieldChanges(
  original: FieldChangeSignature[],
  updated: FieldChangeSignature[]
): boolean {
  const originalNames = new Set(original.map(f => f.name))
  const updatedNames = new Set(updated.map(f => f.name))
  for (const f of updated) {
    const o = original.find(x => x.name === f.name)
    if (o && o.type !== f.type) return true
    // Flipping the versionable flag is a schema change — entities saved under
    // the old definition may have data in places the new definition won't read.
    if (o && Boolean(o.versionable) !== Boolean(f.versionable)) return true
  }
  for (const f of updated) if (!originalNames.has(f.name)) return true
  for (const f of original) if (!updatedNames.has(f.name)) return true
  return false
}

function sendZodError(reply: any, error: z.ZodError) {
  return reply.status(400).send({
    error: 'Validation failed',
    issues: error.issues.map(issue => ({
      field: issue.path.join('.'),
      message: issue.message,
    })),
  })
}

/** Change-feed row for a type def, whose display name is `label` rather than title/name. */
async function recordTypeChange(
  action: EntityChangeAction,
  projectId: string,
  actor: string,
  row: typeof entities.$inferSelect,
  fieldsChanged?: string[]
): Promise<void> {
  await recordEntityChangesSafe(db, [changeEventFromRow(action, { projectId, actor }, row, {
    title: (row.entityData as Record<string, any>).label ?? null,
    ...(fieldsChanged ? { fieldsChanged } : {}),
  })])
}

const entityTypesPlugin: FastifyPluginAsync = async (fastify) => {

  // GET /projects/:projectId/entity-types — List all type defs for a project
  fastify.get<{
    Params: { projectId: string }
  }>('/projects/:projectId/entity-types', {
    preHandler: [requireAuth, requireScope('entities:read'), ownsProject()],
  }, async (request, reply) => {
    try {
      const { projectId } = ProjectParamsSchema.parse(request.params)

      const userId = request.user!.id
      const collectionIds = await getCollectionIdsForProject(projectId)
      const scopeFilter = buildScopeCondition(projectId, collectionIds, userId)

      const rows = await db
        .select()
        .from(entities)
        .where(and(
          scopeFilter,
          eq(entities.collectionName, COLLECTION)
        ))
        .orderBy(sql`${entities.entityData}->>'label' ASC`)

      return {
        entityTypes: rows.map(formatTypeResponse),
        total: rows.length,
      }
    } catch (error) {
      if (error instanceof z.ZodError) return sendZodError(reply, error)
      fastify.log.error(error, 'Failed to list entity types')
      return reply.status(500).send({ error: 'Failed to list entity types' })
    }
  })

  // GET /projects/:projectId/entity-types/:typeId — Get a single type def
  fastify.get<{
    Params: { projectId: string; typeId: string }
  }>('/projects/:projectId/entity-types/:typeId', {
    preHandler: [requireAuth, requireScope('entities:read'), ownsProject()],
  }, async (request, reply) => {
    try {
      const { projectId, typeId } = TypeParamsSchema.parse(request.params)

      const userId = request.user!.id
      const collectionIds = await getCollectionIdsForProject(projectId)
      const scopeFilter = buildScopeCondition(projectId, collectionIds, userId)

      const rows = await db
        .select()
        .from(entities)
        .where(and(
          scopeFilter,
          eq(entities.collectionName, COLLECTION),
          sql`${entities.entityData}->>'type_id' = ${typeId}`
        ))
        .limit(1)

      if (rows.length === 0) {
        return reply.status(404).send({ error: 'Entity type not found' })
      }

      return formatTypeResponse(rows[0]!)
    } catch (error) {
      if (error instanceof z.ZodError) return sendZodError(reply, error)
      fastify.log.error(error, 'Failed to get entity type')
      return reply.status(500).send({ error: 'Failed to get entity type' })
    }
  })

  // POST /projects/:projectId/entity-types — Create a type def
  fastify.post<{
    Params: { projectId: string }
    Body: z.infer<typeof EntityTypeBodySchema>
  }>('/projects/:projectId/entity-types', {
    preHandler: [requireAuth, requireScope('entities:write'), ownsProject()],
  }, async (request, reply) => {
    try {
      const { projectId } = ProjectParamsSchema.parse(request.params)
      const body = EntityTypeBodySchema.parse(request.body)

      const userId = request.user!.id
      const collectionIds = await getCollectionIdsForProject(projectId)
      const scopeFilter = buildScopeCondition(projectId, collectionIds, userId)

      // Check the entities bobbin is installed for this project
      const effective = await getEffectiveBobbins(projectId, userId)
      const entitiesBobbin = effective.find(b => b.bobbinId === BOBBIN_ID)
      if (!entitiesBobbin) {
        return reply.status(400).send({ error: 'Entities bobbin is not installed for this project' })
      }

      // Server-side type_id uniqueness within project scope
      const existing = await db
        .select({ id: entities.id })
        .from(entities)
        .where(and(
          scopeFilter,
          eq(entities.collectionName, COLLECTION),
          sql`${entities.entityData}->>'type_id' = ${body.type_id}`
        ))
        .limit(1)

      if (existing.length > 0) {
        return reply.status(409).send({
          error: `An entity type with type_id "${body.type_id}" already exists in this project`,
        })
      }

      const now = new Date().toISOString()
      const entityData = {
        type_id: body.type_id,
        label: body.label,
        icon: body.icon ?? '📋',
        template_id: body.template_id ?? null,
        template_version: body.template_version ?? null,
        base_fields: body.base_fields ?? ['name', 'description', 'tags', 'image_url'],
        versionable_base_fields: body.versionable_base_fields ?? [],
        custom_fields: body.custom_fields,
        editor_layout: body.editor_layout,
        list_layout: body.list_layout,
        subtitle_fields: body.subtitle_fields ?? [],
        allow_duplicates: body.allow_duplicates ?? true,
        variant_axis: body.variant_axis ?? null,
        variant_inheritance: body.variant_inheritance ?? {},
        schema_version: 1,
        _field_history: [],
        created_at: now,
        updated_at: now,
      }

      const insertValues: Record<string, any> = {
        id: crypto.randomUUID(),
        bobbinId: BOBBIN_ID,
        collectionName: COLLECTION,
        entityData,
        scope: entitiesBobbin.scope,
      }

      if (entitiesBobbin.scope === 'project') {
        insertValues.projectId = projectId
      } else if (entitiesBobbin.scope === 'collection') {
        insertValues.collectionId = entitiesBobbin.scopeOwnerId
      } else {
        insertValues.userId = userId
      }

      const result = await db
        .insert(entities)
        .values(insertValues as any)
        .returning()

      await recordTypeChange('created', projectId, userId, result[0]!, diffEntityData(null, entityData).fieldsChanged)

      return reply.status(201).send(formatTypeResponse(result[0]!))
    } catch (error) {
      if (error instanceof z.ZodError) return sendZodError(reply, error)
      fastify.log.error(error, 'Failed to create entity type')
      return reply.status(500).send({ error: 'Failed to create entity type' })
    }
  })

  // PUT /projects/:projectId/entity-types/:typeId — Update a type def
  fastify.put<{
    Params: { projectId: string; typeId: string }
    Body: Partial<z.infer<typeof EntityTypeBodySchema>>
  }>('/projects/:projectId/entity-types/:typeId', {
    preHandler: [requireAuth, requireScope('entities:write'), ownsProject()],
  }, async (request, reply) => {
    try {
      const { projectId, typeId } = TypeParamsSchema.parse(request.params)
      const body = UpdateBodySchema.parse(request.body)

      const userId = request.user!.id
      const collectionIds = await getCollectionIdsForProject(projectId)
      const scopeFilter = buildScopeCondition(projectId, collectionIds, userId)

      const current = await db
        .select()
        .from(entities)
        .where(and(
          scopeFilter,
          eq(entities.collectionName, COLLECTION),
          sql`${entities.entityData}->>'type_id' = ${typeId}`
        ))
        .limit(1)

      if (current.length === 0) {
        return reply.status(404).send({ error: 'Entity type not found' })
      }

      const row = current[0]!
      const existingData = row.entityData as Record<string, any>

      // type_id is immutable
      const merged: Record<string, any> = {
        ...existingData,
        ...body,
        type_id: existingData.type_id,
        updated_at: new Date().toISOString(),
      }

      // Schema version bump on custom_fields OR versionable_base_fields change —
      // either meaningfully changes how existing entity data is interpreted.
      //
      // `variant_inheritance` deliberately does NOT bump: flipping a field
      // versionable strands stored overrides (they stop being read), whereas
      // changing where a field falls back strands nothing — every stored
      // override is still read, just with a different fallback.
      if (body.custom_fields || body.versionable_base_fields) {
        const originalFields = (existingData.custom_fields || []) as FieldChangeSignature[]
        const updatedFields = (body.custom_fields ?? existingData.custom_fields ?? []) as FieldChangeSignature[]
        const fieldsChanged = detectFieldChanges(originalFields, updatedFields)

        const originalBase = (existingData.versionable_base_fields || []) as string[]
        const updatedBase = (body.versionable_base_fields ?? originalBase) as string[]
        const baseChanged =
          originalBase.length !== updatedBase.length ||
          originalBase.some(n => !updatedBase.includes(n)) ||
          updatedBase.some(n => !originalBase.includes(n))

        const currentVersion: number = existingData.schema_version || 1
        if (fieldsChanged || baseChanged) {
          const history = (existingData._field_history || []) as any[]
          merged._field_history = [
            ...history,
            {
              version: currentVersion,
              fields: originalFields,
              versionable_base_fields: originalBase,
              changedAt: new Date().toISOString(),
            },
          ]
          merged.schema_version = currentVersion + 1
        } else {
          merged.schema_version = currentVersion
        }
      }

      const newVersion = row.version + 1
      const result = await db
        .update(entities)
        .set({
          entityData: merged,
          version: newVersion,
          updatedAt: new Date(),
        })
        .where(and(
          eq(entities.id, row.id),
          eq(entities.version, row.version)
        ))
        .returning()

      if (result.length === 0) {
        return reply.status(409).send({ error: 'Conflict: entity type was modified concurrently' })
      }

      // updated_at is ignored by the diff, so a no-op save stays off the feed.
      const { fieldsChanged } = diffEntityData(existingData, merged)
      if (fieldsChanged.length > 0) {
        await recordTypeChange('updated', projectId, userId, result[0]!, fieldsChanged)
      }

      return formatTypeResponse(result[0]!)
    } catch (error) {
      if (error instanceof z.ZodError) return sendZodError(reply, error)
      fastify.log.error(error, 'Failed to update entity type')
      return reply.status(500).send({ error: 'Failed to update entity type' })
    }
  })

  // POST /projects/:projectId/entity-types/:typeId/detach — Detach from template
  // Clears template_id and template_version only; preserves custom_fields,
  // editor_layout, _field_history, schema_version, and all other fields. The
  // detached type stays standalone — future upstream template sync (invoked
  // from the UI) already skips types where templateId is null, so this is the
  // only action needed. Idempotent: detaching an already-detached type returns
  // 200 with was_linked: false.
  fastify.post<{
    Params: { projectId: string; typeId: string }
  }>('/projects/:projectId/entity-types/:typeId/detach', {
    preHandler: [requireAuth, requireScope('entities:write'), ownsProject()],
  }, async (request, reply) => {
    try {
      const { projectId, typeId } = TypeParamsSchema.parse(request.params)

      const userId = request.user!.id
      const collectionIds = await getCollectionIdsForProject(projectId)
      const scopeFilter = buildScopeCondition(projectId, collectionIds, userId)

      const current = await db
        .select()
        .from(entities)
        .where(and(
          scopeFilter,
          eq(entities.collectionName, COLLECTION),
          sql`${entities.entityData}->>'type_id' = ${typeId}`
        ))
        .limit(1)

      if (current.length === 0) {
        return reply.status(404).send({ error: 'Entity type not found' })
      }

      const row = current[0]!
      const existingData = row.entityData as Record<string, any>
      const previousTemplateId: string | null = existingData.template_id ?? null
      const wasLinked = previousTemplateId !== null || existingData.template_version != null

      if (!wasLinked) {
        return {
          detached: true,
          was_linked: false,
          previous_template_id: null,
          type: formatTypeResponse(row),
        }
      }

      const merged: Record<string, any> = {
        ...existingData,
        template_id: null,
        template_version: null,
        updated_at: new Date().toISOString(),
      }

      const newVersion = row.version + 1
      const result = await db
        .update(entities)
        .set({
          entityData: merged,
          version: newVersion,
          updatedAt: new Date(),
        })
        .where(and(
          eq(entities.id, row.id),
          eq(entities.version, row.version)
        ))
        .returning()

      if (result.length === 0) {
        return reply.status(409).send({ error: 'Conflict: entity type was modified concurrently' })
      }

      await recordTypeChange('updated', projectId, userId, result[0]!, diffEntityData(existingData, merged).fieldsChanged)

      return {
        detached: true,
        was_linked: true,
        previous_template_id: previousTemplateId,
        type: formatTypeResponse(result[0]!),
      }
    } catch (error) {
      if (error instanceof z.ZodError) return sendZodError(reply, error)
      fastify.log.error(error, 'Failed to detach entity type from template')
      return reply.status(500).send({ error: 'Failed to detach entity type from template' })
    }
  })

  // DELETE /projects/:projectId/entity-types/:typeId — Delete a type def
  // Note: this does NOT cascade — existing entities of this type remain but will
  // show as "unknown type" in the UI. Caller should decide whether to migrate
  // or delete them separately.
  fastify.delete<{
    Params: { projectId: string; typeId: string }
  }>('/projects/:projectId/entity-types/:typeId', {
    preHandler: [requireAuth, requireScope('entities:write'), ownsProject()],
  }, async (request, reply) => {
    try {
      const { projectId, typeId } = TypeParamsSchema.parse(request.params)

      const userId = request.user!.id
      const collectionIds = await getCollectionIdsForProject(projectId)
      const scopeFilter = buildScopeCondition(projectId, collectionIds, userId)

      const rows = await db
        .select()
        .from(entities)
        .where(and(
          scopeFilter,
          eq(entities.collectionName, COLLECTION),
          sql`${entities.entityData}->>'type_id' = ${typeId}`
        ))
        .limit(1)

      if (rows.length === 0) {
        return reply.status(404).send({ error: 'Entity type not found' })
      }

      await db.delete(entities).where(eq(entities.id, rows[0]!.id))

      await recordTypeChange('deleted', projectId, userId, rows[0]!)

      return { success: true, deleted: typeId }
    } catch (error) {
      if (error instanceof z.ZodError) return sendZodError(reply, error)
      fastify.log.error(error, 'Failed to delete entity type')
      return reply.status(500).send({ error: 'Failed to delete entity type' })
    }
  })
}

export default entityTypesPlugin
