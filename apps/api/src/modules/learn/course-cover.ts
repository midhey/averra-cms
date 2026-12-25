import { and, eq, isNotNull, sql } from 'drizzle-orm'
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

/** Обложка опубликованного курса: только такую кабинет отдаёт без входа */
export async function courseUsesCover(db: Db | Tx, siteId: string, mediaId: string) {
  const [course] = await db
    .select({ id: learnCourses.id })
    .from(learnCourses)
    .where(
      and(
        eq(learnCourses.siteId, siteId),
        isNotNull(learnCourses.published),
        eq(sql<string>`${learnCourses.published}->>'coverMediaId'`, mediaId),
      ),
    )
    .limit(1)
  return Boolean(course)
}

/**
 * Обложки всех курсов, в черновике и опубликованные. Один список для карточки медиатеки и отказа
 * удалить: картинка не бывает «нигде не стоит», если удалить её нельзя
 */
export async function courseCoverIds(db: Db | Tx, siteId: string) {
  const rows = await db
    .select({
      draft: sql<string | null>`${learnCourses.draft}->>'coverMediaId'`,
      published: sql<string | null>`${learnCourses.published}->>'coverMediaId'`,
    })
    .from(learnCourses)
    .where(eq(learnCourses.siteId, siteId))
  return new Set(rows.flatMap((row) => [row.draft, row.published]).filter((id) => id !== null))
}
