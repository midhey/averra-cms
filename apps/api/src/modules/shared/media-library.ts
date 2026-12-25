import type { MediaMimeType } from '@averra/schema'
import { and, eq, inArray } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { media, type StoredVariant } from '../../db/schema'
import type { Tx } from '../../mail/outbox'

// Чтение медиатеки для всех, кто ставит или показывает картинки. Отдельно от modules/media: тот
// знает, где картинка стоит (страницы, шапка, тема, свои блоки), и сам зависит от этих модулей

/** Адрес файла варианта. Относительный: админка ходит через свой прокси, рендерер добавит хост */
const mediaFileUrl = (mediaId: string, file: string) => `/api/media/${mediaId}/${file}`

export const withUrls = (mediaId: string, variants: StoredVariant[]) =>
  variants.map(({ format, width, height, size, file }) => ({
    format,
    width,
    height,
    size,
    url: mediaFileUrl(mediaId, file),
  }))

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Id, которые можно искать в медиатеке. Не uuid (выдуманный токеном через MCP в примере
 * своего блока) в базу не отдаём: Postgres ответил бы ошибкой и запрос упал бы с 500, а такой
 * картинки просто нет — и поле получит обычное «картинки нет в медиатеке»
 */
export const searchableMediaIds = (ids: readonly string[]) => [
  ...new Set(ids.filter((id) => UUID_LIKE.test(id))),
]

/** Чужие, отсутствующие и не похожие на id картинки не попадают в набор. */
export async function mediaTypesForSite(db: Db | Tx, siteId: string, ids: readonly string[]) {
  const searchable = searchableMediaIds(ids)
  if (searchable.length === 0) return new Map<string, MediaMimeType>()
  const rows = await db
    .select({ id: media.id, mimeType: media.mimeType })
    .from(media)
    .where(and(eq(media.siteId, siteId), inArray(media.id, searchable)))
  return new Map(rows.map((row) => [row.id, row.mimeType]))
}

/**
 * Пропала ли какая-то из картинок из медиатеки сайта. Зовут в транзакции, которая ставит на них
 * ссылку, под блокировкой строки сайта: её же берёт удаление (mediaRepo.delete), поэтому после проверки
 * картинку уже не удалят, пока ссылка не записана
 */
export async function mediaGone(tx: Tx, siteId: string, ids: readonly string[]) {
  if (ids.length === 0) return false
  const known = await mediaTypesForSite(tx, siteId, ids)
  return ids.some((id) => !known.has(id))
}

/**
 * Запись для отдачи файла и удаления: id, сайт, варианты и оригинал. Ключи файлов строим
 * из id, которые вернула база, а не из запроса
 */
export async function findMediaFiles(db: Db | Tx, mediaId: string) {
  const [row] = await db
    .select({
      id: media.id,
      siteId: media.siteId,
      mimeType: media.mimeType,
      variants: media.variants,
      originalFile: media.originalFile,
    })
    .from(media)
    .where(eq(media.id, mediaId))
  return row
}

/** Справочник для блоков: id → размеры и варианты. Только картинки этого сайта */
export async function mediaFilesForSite(db: Db | Tx, siteId: string, ids: readonly string[]) {
  const searchable = searchableMediaIds(ids)
  if (searchable.length === 0) return {}
  const rows = await db
    .select({
      id: media.id,
      width: media.width,
      height: media.height,
      variants: media.variants,
    })
    .from(media)
    .where(and(eq(media.siteId, siteId), inArray(media.id, searchable)))
  return Object.fromEntries(
    rows.map(({ id, width, height, variants }) => [
      id,
      {
        width,
        height,
        variants: withUrls(id, variants).map(({ size: _, ...variant }) => variant),
      },
    ]),
  )
}
