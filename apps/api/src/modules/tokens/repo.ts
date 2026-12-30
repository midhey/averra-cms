import { DRAFTS_ONLY, type TokenRights, type TokenRightsPatch } from '@averra/schema'
import { constantTimeEqual } from 'better-auth/crypto'
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { apiTokens, sites, users } from '../../db/schema'
import { randomSecret, sha256 } from '../../secrets'

// Токен: cms_<id строки в api_tokens>_<секрет: 32 случайных байта в hex>.
// По id строка находится индексом, а секрет сверяется сравнением хешей за постоянное время:
// поиск по самому хешу в базе превратил бы сравнение секрета в поиск по индексу
const TOKEN_FORMAT =
  /^cms_(?:voice_)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_[0-9a-f]{64}$/

// После отката API не должен принять коннектор за токен редактора.
export const LEARN_AUDIO_TOKEN_PREFIX = 'cms_voice_'

/** Что отвечают API и CLI на попытку поменять права отозванному токену */
export const REVOKED_TOKEN_MESSAGE = 'Токен отозван: права ему уже не нужны. Выпустите новый'

/** Права токена из строки api_tokens */
const rightsOf = (row: {
  blocksDraft: boolean
  designDraft: boolean
  canPublish: boolean
  canDelete: boolean
}) =>
  ({
    blocksDraft: row.blocksDraft,
    designDraft: row.designDraft,
    publish: row.canPublish,
    delete: row.canDelete,
  }) satisfies TokenRights

/** Права в колонки api_tokens: только названные */
const columnsOf = (rights: TokenRightsPatch) => ({
  ...(rights.blocksDraft === undefined ? {} : { blocksDraft: rights.blocksDraft }),
  ...(rights.designDraft === undefined ? {} : { designDraft: rights.designDraft }),
  ...(rights.publish === undefined ? {} : { canPublish: rights.publish }),
  ...(rights.delete === undefined ? {} : { canDelete: rights.delete }),
})

const rightsColumns = {
  blocksDraft: apiTokens.blocksDraft,
  designDraft: apiTokens.designDraft,
  canPublish: apiTokens.canPublish,
  canDelete: apiTokens.canDelete,
}

export function tokensRepo(db: Pick<Db, 'select' | 'insert' | 'update'>) {
  async function revoke(id: string, siteId?: string) {
    const [row] = await db
      .update(apiTokens)
      .set({ revokedAt: sql`coalesce(${apiTokens.revokedAt}, now())` })
      .where(
        and(
          eq(apiTokens.id, id),
          eq(apiTokens.learnAudio, siteId !== undefined),
          siteId === undefined ? undefined : eq(apiTokens.siteId, siteId),
        ),
      )
      .returning({ id: apiTokens.id })
    return Boolean(row)
  }

  return {
    /**
     * Новый токен. Сам токен возвращается один раз: в базе остаётся только его хеш. Права — все
     * явно, по умолчанию «только черновики»: DEFAULT колонок — для вставок прежней версии API
     */
    async create({
      siteId,
      name,
      createdBy,
      rights = DRAFTS_ONLY,
      learnAudio = false,
    }: {
      siteId: string
      name: string
      createdBy?: string
      rights?: TokenRights
      learnAudio?: boolean
    }) {
      const id = crypto.randomUUID()
      const prefix = learnAudio ? LEARN_AUDIO_TOKEN_PREFIX : 'cms_'
      const token = `${prefix}${id}_${randomSecret()}`
      const [row] = await db
        .insert(apiTokens)
        .values({
          id,
          siteId,
          name,
          createdBy,
          learnAudio,
          ...columnsOf(learnAudio ? DRAFTS_ONLY : rights),
          tokenHash: await sha256(token),
        })
        .returning({ createdAt: apiTokens.createdAt })
      if (!row) throw new Error('Токен не записался')
      return { id, token, createdAt: row.createdAt }
    },

    /** Действующий токен → его id, сайт и права. Чужой формат, неизвестный или отозванный — undefined */
    async verify(token: string) {
      const id = TOKEN_FORMAT.exec(token)?.[1]
      if (!id) return undefined
      const [row] = await db
        .select({
          siteId: apiTokens.siteId,
          tokenHash: apiTokens.tokenHash,
          revokedAt: apiTokens.revokedAt,
          learnAudio: apiTokens.learnAudio,
          ...rightsColumns,
        })
        .from(apiTokens)
        .where(eq(apiTokens.id, id))
      if (!row || row.revokedAt || row.learnAudio !== token.startsWith(LEARN_AUDIO_TOKEN_PREFIX))
        return undefined
      if (!constantTimeEqual(await sha256(token), row.tokenHash)) return undefined
      await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, id))
      return {
        id,
        siteId: row.siteId,
        rights: rightsOf(row),
        ...(row.learnAudio && { learnAudio: true as const }),
      }
    },

    /** false — такого токена нет. Повторный отзыв не сдвигает время первого */
    revoke: (id: string) => revoke(id),
    revokeAudioComputer: (siteId: string, id: string) => revoke(id, siteId),

    /** Подключён ли ещё компьютер: ждущий запрос очереди живёт дольше проверки токена на входе */
    async isAudioComputer(siteId: string, id: string) {
      const [row] = await db
        .select({ id: apiTokens.id })
        .from(apiTokens)
        .where(
          and(
            eq(apiTokens.id, id),
            eq(apiTokens.siteId, siteId),
            eq(apiTokens.learnAudio, true),
            isNull(apiTokens.revokedAt),
          ),
        )
      return Boolean(row)
    },

    listAudioComputers(siteId: string) {
      return db
        .select({
          id: apiTokens.id,
          name: apiTokens.name,
          createdAt: apiTokens.createdAt,
          lastUsedAt: apiTokens.lastUsedAt,
        })
        .from(apiTokens)
        .where(
          and(
            eq(apiTokens.siteId, siteId),
            eq(apiTokens.learnAudio, true),
            isNull(apiTokens.revokedAt),
          ),
        )
        .orderBy(desc(apiTokens.createdAt))
    },

    /**
     * Поменять названные права, остальные остаются. Действует сразу: права читаются при каждом
     * запросе. undefined — такого токена нет; иначе — права после правки
     */
    async setRights(id: string, patch: TokenRightsPatch) {
      const [row] = await db
        .update(apiTokens)
        .set(columnsOf(patch))
        .where(and(eq(apiTokens.id, id), eq(apiTokens.learnAudio, false)))
        .returning(rightsColumns)
      return row && rightsOf(row)
    },

    /** Все токены без хешей: для экрана «Доступ для ИИ» и команды token:list */
    async list() {
      const rows = await db
        .select({
          id: apiTokens.id,
          name: apiTokens.name,
          siteId: apiTokens.siteId,
          siteName: sites.name,
          createdBy: users.email,
          createdByName: users.name,
          createdAt: apiTokens.createdAt,
          ...rightsColumns,
          lastUsedAt: apiTokens.lastUsedAt,
          revokedAt: apiTokens.revokedAt,
        })
        .from(apiTokens)
        .innerJoin(sites, eq(sites.id, apiTokens.siteId))
        .leftJoin(users, eq(users.id, apiTokens.createdBy))
        .where(eq(apiTokens.learnAudio, false))
        .orderBy(asc(apiTokens.createdAt))
      return rows.map(({ blocksDraft, designDraft, canPublish, canDelete, ...row }) => ({
        ...row,
        rights: rightsOf({ blocksDraft, designDraft, canPublish, canDelete }),
      }))
    },
  }
}
