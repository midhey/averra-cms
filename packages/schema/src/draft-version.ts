import { z } from 'zod'

/**
 * JSON с упорядоченными ключами: одно и то же содержимое — одна строка, в каком бы порядке ни
 * пришли ключи. Postgres (jsonb) отдаёт ключи в своём порядке, админка и MCP пишут в своём
 */
export function stableJson(value: unknown): string {
  return (
    JSON.stringify(value, (_key, inner: unknown) => {
      if (typeof inner !== 'object' || inner === null || Array.isArray(inner)) return inner
      const record = inner as Record<string, unknown>
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, record[key]]),
      )
    }) ?? 'undefined'
  )
}

/** 53 бита cyrb53: быстро и без Node API — версия считается на каждом чтении списка */
function cyrb53(text: string, seed: number) {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let index = 0; index < text.length; index++) {
    const char = text.charCodeAt(index)
    h1 = Math.imul(h1 ^ char, 2654435761)
    h2 = Math.imul(h2 ^ char, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}

/**
 * Версия черновика темы, шапки, подвала, скрипта сайта, своего блока, письма, статьи справочника,
 * банка теста и юнита — отпечаток его содержимого. Колонка «когда изменён» для этого не нужна
 * (миграции нет), а сохранение того же содержимого, что уже лежит в базе, не считается чужой
 * правкой. Это не защита от подделки: только «черновик тот же, что видел человек или агент»
 */
export function draftVersion(draft: unknown): string {
  const text = stableJson(draft)
  return `${cyrb53(text, 1)}${cyrb53(text, 2)}`
}

/**
 * Версия группы настроек: отпечаток только тех полей, которые форма сохраняет. Настройки сайта
 * правят по частям и с разных экранов, поэтому правка соседней группы версию не меняет. Считают её
 * одинаково админка (из настроек, от которых шла правка) и API (из базы). Пустого поля и поля с
 * null для версии нет: null в запросе — «убрать», а после этого поля нет и в ответе
 */
export const settingsVersion = (values: object, fields: readonly string[]) =>
  draftVersion(
    Object.fromEntries(
      Object.entries(values).filter(([field, value]) => value !== null && fields.includes(field)),
    ),
  )

/** Версия черновика из ответа API: её присылают обратно при сохранении, публикации и возврате */
export const DraftVersion = z.string().min(1).max(64)
export type DraftVersion = z.infer<typeof DraftVersion>

/**
 * Версия черновика в адресе: ?version=<версия из GET>. В адресе, а не в теле: тело у этих
 * запросов — сам черновик строгой схемы, а лишний параметр адреса старые установки пропускают
 * молча. Без версии (старые клиенты и скрипты) — запись как раньше, без сверки
 */
export const DraftVersionQuery = z.object({ version: DraftVersion.optional() })
export type DraftVersionQuery = z.infer<typeof DraftVersionQuery>
