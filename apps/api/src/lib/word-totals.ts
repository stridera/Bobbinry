/**
 * Which manuscript rows count toward word totals. A NULL content_type is a
 * chapter (countsTowardWordCount alone would reject it).
 */

import { inArray, isNull, or, type SQL } from 'drizzle-orm'
import { countsTowardWordCount, NARRATIVE_TYPES, type ContentType } from '@bobbinry/types'
import { entities } from '../db/schema'

export function countsInWordTotals(contentType: string | null): boolean {
  return countsTowardWordCount((contentType ?? 'chapter') as ContentType)
}

/** SQL form of countsInWordTotals. */
export function narrativeContent(): SQL {
  return or(isNull(entities.contentType), inArray(entities.contentType, [...NARRATIVE_TYPES]))!
}
