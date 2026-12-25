import { collectMediaRefs, type MediaMimeType } from '@averra/schema'
import { and, desc, eq, or, sql } from 'drizzle-orm'
import type { Actor } from '../../auth/access'
import type { Db } from '../../db/client'
import { apiTokens, media, pages, type StoredVariant, sites, users } from '../../db/schema'
import type { conflict } from '../../errors'
import type { Tx } from '../../mail/outbox'
import { courseCoverIds } from '../learn/course-cover'
import { withUrls } from '../shared/media-library'
import { cabinetLogoIds } from './usage'

/**
 * Кто загрузил: имя человека или название токена. Почту не отдаём — медиатеку видят все роли
 * сайта
 */
export type MediaAuthor = { kind: 'user' | 'token'; name: string } | null

export type NewMedia = {
  id: string
  siteId: string
  originalName: string
  mimeType: MediaMimeType
  width: number
  height: number
  size: number
  variants: StoredVariant[]
  originalFile: string
}

/** Где используется картинка: адрес и заголовок страницы, в черновике и/или на сайте */
export type MediaUsage = { slug: string; title: string; draft: boolean; published: boolean }

export function mediaRepo(db: Db | Tx) {
  const listColumns = {
    id: media.id,
    originalName: media.originalName,
    mimeType: media.mimeType,
    width: media.width,
    height: media.height,
    size: media.size,
    variants: media.variants,
    createdAt: media.createdAt,
    userName: users.name,
    tokenName: apiTokens.name,
  }

  type Row = {
    id: string
    variants: StoredVariant[]
    userName: string | null
    tokenName: string | null
  }
  const view = <T extends Row>({ userName, tokenName, variants, ...row }: T) => {
    const author: MediaAuthor =
      userName !== null
        ? { kind: 'user', name: userName }
        : tokenName !== null
          ? { kind: 'token', name: tokenName }
          : null
    return { ...row, author, variants: withUrls(row.id, variants) }
  }

  // Ссылка на картинку в JSON страницы — это поле mediaId где угодно в блоках. Сравниваем без
  // учёта регистра: схема приводит id к строчным, но промах здесь означал бы удаление картинки,
  // которая стоит на странице, поэтому не полагаемся на то, как id записан в JSON
  const mentions = (column: typeof pages.draft | typeof pages.published, mediaId: string) =>
    sql<boolean>`exists (select 1 from jsonb_path_query(${column}, '$.**.mediaId') as ref where lower(ref #>> '{}') = lower(${mediaId}::text))`

  async function find(siteId: string, mediaId: string) {
    const [row] = await db
      .select(listColumns)
      .from(media)
      .leftJoin(users, eq(users.id, media.uploadedBy))
      .leftJoin(apiTokens, eq(apiTokens.id, media.uploadedByToken))
      .where(and(eq(media.siteId, siteId), eq(media.id, mediaId)))
    return row && view(row)
  }

  return {
    /** Медиатека сайта, новые сверху */
    async list(siteId: string) {
      const rows = await db
        .select(listColumns)
        .from(media)
        .leftJoin(users, eq(users.id, media.uploadedBy))
        .leftJoin(apiTokens, eq(apiTokens.id, media.uploadedByToken))
        .where(eq(media.siteId, siteId))
        .orderBy(desc(media.createdAt), desc(media.id))
      return rows.map(view)
    },

    find,

    async create(values: NewMedia, actor: Actor) {
      await db.insert(media).values({
        ...values,
        uploadedBy: actor.kind === 'user' ? actor.user.id : null,
        uploadedByToken: actor.kind === 'token' ? actor.tokenId : null,
      })
      const created = await find(values.siteId, values.id)
      if (!created) throw new Error('База не вернула загруженную картинку')
      return created
    },

    /** Страницы сайта, в черновике или опубликованной версии которых есть картинка */
    usage(siteId: string, mediaId: string): Promise<MediaUsage[]> {
      const draft = mentions(pages.draft, mediaId)
      const published = mentions(pages.published, mediaId)
      return db
        .select({ slug: pages.slug, title: pages.title, draft, published })
        .from(pages)
        .where(and(eq(pages.siteId, siteId), or(draft, published)))
        .orderBy(pages.slug)
    },

    /**
     * Удаляет запись, если картинка нигде не стоит. Проверка и удаление — в одной транзакции под
     * блокировкой строки сайта: ссылка, которую в это время сохраняют, либо уже видна проверке,
     * либо ждёт конца удаления и получит отказ (mediaGone). refusal — места, которые знает маршрут:
     * его ответ возвращается как есть
     */
    delete(
      siteId: string,
      mediaId: string,
      refusal: (tx: Tx) => Promise<ReturnType<typeof conflict> | undefined> = async () => undefined,
    ) {
      return db.transaction(async (tx) => {
        const [site] = await tx
          .select({ settings: sites.settings })
          .from(sites)
          .where(eq(sites.id, siteId))
          .for('update')
        const refused = await refusal(tx)
        if (refused) return refused
        if (collectMediaRefs(site?.settings.achievements).some((ref) => ref.mediaId === mediaId))
          return 'achievement'
        if (cabinetLogoIds(site?.settings.logo).includes(mediaId)) return 'cabinet-logo'
        if ((await courseCoverIds(tx, siteId)).has(mediaId)) return 'course-cover'
        const deleted = await tx
          .delete(media)
          .where(and(eq(media.siteId, siteId), eq(media.id, mediaId)))
          .returning({ id: media.id })
        return deleted.length > 0 ? 'deleted' : 'missing'
      })
    },
  }
}
