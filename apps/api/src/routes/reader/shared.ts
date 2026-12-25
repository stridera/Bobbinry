/**
 * Helpers shared by the public reader route modules: chapter ordering,
 * author resolution, annotation access, project visibility and owner preview.
 */

import { db } from '../../db/connection'
import { chapterPublications, accessGrants, projects, projectPublishConfig, subscriptionTiers, userProfiles, users } from '../../db/schema'
import { eq, and, isNull, or, sql } from 'drizzle-orm'
import { env } from '../../lib/env'
import { getManuscriptOrder, manuscriptPosition } from '../../lib/manuscript-order'
import { checkChaptersAccess, canReadUnpublishedChapter, isActiveBetaReader, findActiveSubscription, type ViewSimulation } from '../../lib/chapter-access'
import { UUID_RE } from '../../lib/slugs'

// ============================================
// CHAPTER ORDERING
// ============================================

/**
 * Sort a project's chapters into reader order: manuscript order, the writing
 * tab's tree (see lib/manuscript-order). There is deliberately no separate
 * reader order — the tree is the one place an author arranges the book.
 */
export async function sortInReaderOrder<T extends { id: string }>(
  projectId: string,
  chapters: T[],
): Promise<T[]> {
  const manuscriptOrder = await getManuscriptOrder(projectId)
  return [...chapters].sort((a, b) =>
    manuscriptPosition(manuscriptOrder, a.id) - manuscriptPosition(manuscriptOrder, b.id))
}

// ============================================
// AUTHOR RESOLUTION
// ============================================

export interface ResolvedAuthor {
  userId: string
  username: string | null
  displayName: string | null
  avatarUrl: string | null
  bio: string | null
  userName: string | null
}

/** Resolve a public author by username or user ID (3-step fallback). */
export async function resolveAuthor(identifier: string): Promise<ResolvedAuthor | null> {
  // 1. Try by username
  let [author] = await db
    .select({
      userId: userProfiles.userId,
      username: userProfiles.username,
      displayName: userProfiles.displayName,
      avatarUrl: userProfiles.avatarUrl,
      bio: userProfiles.bio,
      userName: users.name,
    })
    .from(userProfiles)
    .innerJoin(users, eq(users.id, userProfiles.userId))
    .where(eq(userProfiles.username, identifier))
    .limit(1)

  // 2. Try as a user ID. Only for UUID-shaped identifiers: Postgres rejects a
  // plain unknown username as invalid uuid input, which surfaced as a 500 on
  // anonymous traffic instead of the 404 below.
  if (!author && UUID_RE.test(identifier)) {
    [author] = await db
      .select({
        userId: userProfiles.userId,
        username: userProfiles.username,
        displayName: userProfiles.displayName,
        avatarUrl: userProfiles.avatarUrl,
        bio: userProfiles.bio,
        userName: users.name,
      })
      .from(userProfiles)
      .innerJoin(users, eq(users.id, userProfiles.userId))
      .where(eq(userProfiles.userId, identifier))
      .limit(1)
  }

  // 3. Last resort: users table directly (no profile created yet)
  if (!author && UUID_RE.test(identifier)) {
    const [user] = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(eq(users.id, identifier))
      .limit(1)
    if (user) {
      return { userId: user.id, username: null, displayName: null, avatarUrl: null, bio: null, userName: user.name }
    }
  }

  return author ?? null
}

// ============================================
// ACCESS CONTROL
// ============================================

/**
 * Check whether a user can leave annotations on a project's chapters.
 * Annotations must be enabled via projectPublishConfig (like comments/reactions),
 * then annotationAccess controls who can annotate.
 */
export async function canUserAnnotate(
  userId: string,
  projectId: string
): Promise<boolean> {
  const [config] = await db
    .select({
      enableAnnotations: projectPublishConfig.enableAnnotations,
      annotationAccess: projectPublishConfig.annotationAccess
    })
    .from(projectPublishConfig)
    .where(eq(projectPublishConfig.projectId, projectId))
    .limit(1)

  if (!config || !config.enableAnnotations) return false

  const access = config.annotationAccess ?? 'beta_only'

  if (access === 'all_authenticated') return true

  // Check beta reader status
  if (await isActiveBetaReader(projectId, userId)) return true

  if (access === 'subscribers') {
    // Check active subscription to the project owner
    const [project] = await db
      .select({ ownerId: projects.ownerId })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1)

    if (project && await findActiveSubscription(userId, project.ownerId)) return true
  }

  return false
}

// ============================================
// PROJECT VISIBILITY & AUTHOR PREVIEW
// ============================================

/**
 * Owner-only "view as" preview. `visitor` is handled upstream by dropping the
 * userId; `beta` and `tier` replace the real beta/grant/subscription lookups
 * in the access checks. Only ever downgrades — non-owners can't invoke it.
 */
export interface EffectiveViewer {
  userId?: string | undefined
  simulate?: ViewSimulation
}

/**
 * Resolve the effective viewer for reader endpoints from the session user and
 * an optional ?viewAs= query param (visitor | beta | tier:<tierId>). The param
 * is honored only when the session user owns the project; otherwise it is
 * silently ignored.
 */
export async function resolveViewAs(
  projectId: string,
  userId: string | undefined,
  viewAsRaw: string | undefined
): Promise<EffectiveViewer> {
  if (!viewAsRaw || !userId) return { userId }

  const [project] = await db
    .select({ ownerId: projects.ownerId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1)
  if (!project || project.ownerId !== userId) return { userId }

  if (viewAsRaw === 'visitor') return { simulate: { kind: 'visitor' } }
  if (viewAsRaw === 'beta') return { userId, simulate: { kind: 'beta' } }
  if (viewAsRaw.startsWith('tier:')) {
    const tierId = viewAsRaw.slice('tier:'.length)
    if (UUID_RE.test(tierId)) {
      const [tier] = await db
        .select({
          earlyAccessDays: subscriptionTiers.earlyAccessDays,
          tierLevel: subscriptionTiers.tierLevel,
        })
        .from(subscriptionTiers)
        .where(and(
          eq(subscriptionTiers.id, tierId),
          eq(subscriptionTiers.authorId, userId)
        ))
        .limit(1)
      if (tier) {
        return {
          userId,
          simulate: {
            kind: 'tier',
            earlyAccessDays: tier.earlyAccessDays ?? 0,
            // Chapter embargo reads earlyAccessDays; the codex gates on tier level.
            tierLevel: tier.tierLevel ?? 0,
          },
        }
      }
    }
  }
  return { userId }
}

/**
 * Whether a viewer may see a project at all. Trashed projects are closed to
 * everyone. A live project that is public or unlisted is open to everyone
 * (unlisted just isn't discoverable). A private project, or one that is not
 * live (draft, scheduled, or no publish config), admits only the owner, active
 * beta readers, and active access grantees. Owner preview ignores the
 * publishing mode so drafts can be previewed.
 */
export async function canViewProject(
  projectId: string,
  userId: string | undefined,
  simulate?: ViewSimulation
): Promise<boolean> {
  const [project] = await db
    .select({
      ownerId: projects.ownerId,
      publishingMode: projectPublishConfig.publishingMode,
      projectVisibility: projectPublishConfig.projectVisibility,
    })
    .from(projects)
    .leftJoin(projectPublishConfig, eq(projectPublishConfig.projectId, projects.id))
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
    .limit(1)
  if (!project) return false

  const isPrivate = project.projectVisibility === 'private'
  // Owner previewing as another audience: of a private project, only a beta reader would get in.
  if (simulate) return !isPrivate || simulate.kind === 'beta'

  if (!isPrivate && project.publishingMode === 'live') return true
  if (!userId) return false
  if (project.ownerId === userId) return true

  if (await isActiveBetaReader(projectId, userId)) return true

  const [grant] = await db
    .select({ id: accessGrants.id })
    .from(accessGrants)
    .where(and(
      eq(accessGrants.authorId, project.ownerId),
      or(eq(accessGrants.projectId, projectId), isNull(accessGrants.projectId)),
      eq(accessGrants.grantedTo, userId),
      eq(accessGrants.isActive, true),
      or(isNull(accessGrants.expiresAt), sql`${accessGrants.expiresAt} > NOW()`)
    ))
    .limit(1)
  return !!grant
}

export interface ReadableChapter {
  projectId: string
  enableComments: boolean | null
  enableReactions: boolean | null
}

/**
 * Whether the caller may read a public chapter at all: the project must be
 * visible to them and the chapter must pass the full access rules in
 * lib/chapter-access (published, not embargoed, subscribers-only, tier early
 * access) — or unpublished but shared with beta readers, for that audience.
 * Comment and reaction reads, interaction writes and view tracking all gate on this, so nothing leaks from — or can be pushed onto — a chapter
 * the reader could not open. `projectId`, when given, must match the row.
 */
export async function resolveReadableChapter(
  chapterId: string,
  userId: string | undefined,
  projectId?: string,
): Promise<ReadableChapter | null> {
  const [row] = await db
    .select({
      projectId: chapterPublications.projectId,
      isPublished: chapterPublications.isPublished,
      betaShared: chapterPublications.betaShared,
      publishedAt: chapterPublications.publishedAt,
      publicReleaseDate: chapterPublications.publicReleaseDate,
      defaultVisibility: projectPublishConfig.defaultVisibility,
      enableComments: projectPublishConfig.enableComments,
      enableReactions: projectPublishConfig.enableReactions,
    })
    .from(chapterPublications)
    .leftJoin(projectPublishConfig, eq(projectPublishConfig.projectId, chapterPublications.projectId))
    .where(projectId
      ? and(eq(chapterPublications.chapterId, chapterId), eq(chapterPublications.projectId, projectId))
      : eq(chapterPublications.chapterId, chapterId))
    .limit(1)

  if (!row) return null
  // Unpublished chapters are readable only when shared with the beta audience.
  if (!row.isPublished && !(await canReadUnpublishedChapter(row, row.projectId, userId))) return null
  if (!(await canViewProject(row.projectId, userId))) return null

  const access = await checkChaptersAccess(
    [{ chapterId, publishedAt: row.publishedAt, publicReleaseDate: row.publicReleaseDate }],
    row.projectId, userId, row.defaultVisibility ?? 'public',
  )
  if (!access.get(chapterId)?.canAccess) return null

  return { projectId: row.projectId, enableComments: row.enableComments, enableReactions: row.enableReactions }
}

/**
 * Gate for reader interactions on a public chapter: the caller must be able
 * to read it, and the author must not have switched the feature off.
 */
export async function checkInteractionAllowed(
  chapterId: string,
  userId: string | undefined,
  feature: 'comments' | 'reactions'
): Promise<{ ok: true } | { ok: false; status: 403 | 404; error: string }> {
  const readable = await resolveReadableChapter(chapterId, userId)
  if (!readable) return { ok: false, status: 404, error: 'Chapter not found' }
  const enabled = feature === 'comments' ? readable.enableComments : readable.enableReactions
  if (enabled === false) {
    return { ok: false, status: 403, error: `${feature === 'comments' ? 'Comments' : 'Reactions'} are disabled for this project` }
  }
  return { ok: true }
}

/** Look up the projectId a published chapter belongs to (for chapter-scoped routes). */

export async function getChapterProjectId(chapterId: string): Promise<string | null> {
  const [row] = await db
    .select({ projectId: chapterPublications.projectId })
    .from(chapterPublications)
    .where(eq(chapterPublications.chapterId, chapterId))
    .limit(1)
  return row?.projectId ?? null
}

/**
 * Pretty reader base URL (`<origin>/read/<author>/<shortUrl>`) for a project,
 * or null when the project has no claimed short URL — callers fall back to
 * the legacy /projects/<uuid> form.
 */
export async function getReaderProjectBase(projectId: string): Promise<string | null> {
  const [row] = await db
    .select({
      shortUrl: projects.shortUrl,
      ownerId: projects.ownerId,
      username: userProfiles.username
    })
    .from(projects)
    .leftJoin(userProfiles, eq(userProfiles.userId, projects.ownerId))
    .where(eq(projects.id, projectId))
    .limit(1)
  if (!row?.shortUrl) return null
  return `${env.WEB_ORIGIN}/read/${row.username || row.ownerId}/${row.shortUrl}`
}
