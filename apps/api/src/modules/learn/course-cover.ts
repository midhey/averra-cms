import { and, eq, isNotNull, or, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { learnCourses, media } from '../../db/schema'
import type { Issue } from '../../errors'
import type { Tx } from '../../mail/outbox'

export async function courseCoverIssue(
  tx: Tx,
  siteId: string,
  mediaId?: string | null,
): Promise<Issue | undefined> {
  if (!mediaId) return undefined
  const [picture] = await tx
    .select({ id: media.id })
    .from(media)
    .where(and(eq(media.siteId, siteId), eq(media.id, mediaId)))
  if (!picture)
    return { path: 'content.coverMediaId', message: 'Выберите картинку из медиатеки сайта' }
}

export async function courseUsesCover(
  db: Db | Tx,
  siteId: string,
  mediaId: string,
  scope: 'published' | 'draft-or-published',
) {
  const published = and(
    isNotNull(learnCourses.published),
    eq(sql<string>`${learnCourses.published}->>'coverMediaId'`, mediaId),
  )
  const cover =
    scope === 'published'
      ? published
      : or(published, eq(sql<string>`${learnCourses.draft}->>'coverMediaId'`, mediaId))
  const [course] = await db
    .select({ id: learnCourses.id })
    .from(learnCourses)
    .where(and(eq(learnCourses.siteId, siteId), cover))
    .limit(1)
  return Boolean(course)
}
