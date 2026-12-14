import type { StatusTone } from '../ui/StatusPill'

/**
 * JSON с упорядоченными ключами: одно и то же содержимое — одна строка, в каком бы порядке ни
 * пришли ключи. Postgres (jsonb) отдаёт ключи в своём порядке, редактор пишет в своём
 */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (typeof inner !== 'object' || inner === null || Array.isArray(inner)) return inner
    const record = inner as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, record[key]]),
    )
  })
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Форма после ответа сохранения. sent — форма, которую отправили, current — какая она сейчас,
 * saved — форма из ответа API (он приводит значения к одному виду). Поле, которое человек
 * поменял, пока шёл запрос, остаётся его; остальные берут сохранённое. Объекты сверяются по
 * ключам вглубь, списки и строки — целиком: правка внутри списка оставляет весь список как есть
 */
export function keepEditedDuringSave<T>(sent: T, current: T, saved: T): T {
  if (stableJson(current) === stableJson(sent)) return saved
  if (!isRecord(sent) || !isRecord(current) || !isRecord(saved)) return current
  const merged: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(current), ...Object.keys(saved)])) {
    const value = keepEditedDuringSave(sent[key], current[key], saved[key])
    if (value !== undefined) merged[key] = value
  }
  return merged as T
}

/** Страница так, как её последний раз отдал API: черновик и опубликованная версия */
export type ServerPage = {
  title: string
  draft: unknown
  publishedTitle: string | null
  published: unknown
  publishedAt: string | null
}

/**
 * Что с черновиком — словами для плашки в полосе редактора и тоном. Сохранённое и опубликованное
 * сравниваются по смыслу (stableJson), заголовок страницы — тоже часть опубликованного
 */
export function draftState(dirty: boolean, page: ServerPage): { label: string; tone: StatusTone } {
  if (dirty) return { label: 'Есть несохранённые правки', tone: 'warning' }
  if (page.publishedAt === null || page.published === null) {
    return { label: 'Черновик сохранён · не опубликован', tone: 'warning' }
  }
  return samePublished(page)
    ? { label: 'Опубликовано', tone: 'success' }
    : { label: 'Сохранено · правки не опубликованы', tone: 'warning' }
}

/** На сайте ровно сохранённый черновик: публиковать нечего */
export function samePublished(page: ServerPage): boolean {
  if (page.publishedAt === null || page.published === null) return false
  return page.title === page.publishedTitle && stableJson(page.draft) === stableJson(page.published)
}
