import type { LeadAttribution, LeadSettings, LeadSource, LeadStatus } from '@averra/schema'
import { and, count, desc, eq, gt, sql } from 'drizzle-orm'
import { leads, pages, records, recordTypes, type StoredLeadField, sites } from '../../db/schema'
import type { DbOrTx } from '../../mail/outbox'
import { settingsDiffer } from '../../settings-version'
import type { LeadColumn } from './csv'

/** Сколько заявок отдаёт список в админке за раз: новые сверху */
const LEADS_LIST_LIMIT = 500

/** Последние заявки на обзоре сайта: сколько по умолчанию и сколько можно попросить */
export const RECENT_LEADS_DEFAULT = 3
export const RECENT_LEADS_MAX = 20

/** Порция выгрузки CSV: в памяти API лежит она, а не все заявки сайта */
export const LEADS_EXPORT_BATCH = 500

/**
 * Размер данных заявки в байтах — UTF-8 её JSON. Его пишет колонка data_bytes, по нему считаются
 * дневной предел объёма и порог «маленькой» заявки. Веб-стандартный TextEncoder, не Node API
 */
export function storedLeadBytes(data: readonly StoredLeadField[]) {
  return new TextEncoder().encode(JSON.stringify(data)).length
}

/** Курсор выгрузки: время последней строки порции текстом (с микросекундами) и её id */
export type ExportCursor = { at: string; id: string }

export type NewLead = {
  siteId: string
  /** null — страница записи или исходную страницу формы уже не установить */
  pageId: string | null
  recordId: string | null
  pageSlug: string
  blockId: string
  /** Блок «Форма» на странице или форма подвала */
  source: LeadSource
  formTitle: string
  attribution?: LeadAttribution
  data: StoredLeadField[]
  consentText: string
  consentPolicyUrl: string
  pageVersion: number | null
  /** Ключ отправки от скрипта сайта (leads.submission_key) */
  submissionKey?: string
  /** Человек, вошедший в кабинет */
  accountId?: string | undefined
  /** Заявку точно отправил гость: кабинет найдёт её по почте из формы */
  guest: boolean
  now: Date
}

/**
 * Адрес страницы или записи заявки: нынешний, если она ещё есть (её могли перенести), иначе — тот,
 * что был при отправке. Так название страницы, ссылка и отчёт по формам не расходятся после переноса
 */
const recordSlug = sql`(select ${pages.slug} || '/' || ${records.slug} from ${records} join ${recordTypes} on ${recordTypes.id} = ${records.typeId} join ${pages} on ${pages.id} = ${recordTypes.sectionPageId} where ${records.id} = ${leads.recordId})`
const currentSlug = sql<string>`coalesce((select ${pages.slug} from ${pages} where ${pages.id} = ${leads.pageId}), ${recordSlug}, ${leads.pageSlug})`

/** Название записи, с чьей страницы пришла заявка. null — форма на обычной странице или запись удалили */
const recordTitle = sql<
  string | null
>`(select ${records.title} from ${records} where ${records.id} = ${leads.recordId})`

const leadColumns = {
  id: leads.id,
  pageId: leads.pageId,
  pageSlug: currentSlug,
  recordId: leads.recordId,
  recordTitle,
  blockId: leads.blockId,
  source: leads.source,
  formTitle: leads.formTitle,
  attribution: leads.attribution,
  data: leads.data,
  consentText: leads.consentText,
  consentPolicyUrl: leads.consentPolicyUrl,
  pageVersion: leads.pageVersion,
  consentedAt: leads.consentedAt,
  status: leads.status,
  processedAt: leads.processedAt,
  createdAt: leads.createdAt,
}

export function leadsRepo(db: DbOrTx) {
  const leadIs = (siteId: string, id: string) => and(eq(leads.siteId, siteId), eq(leads.id, id))

  return {
    async summary(siteId: string, days: number, now = new Date()) {
      const since = new Date(now.getTime() - days * 86_400_000)
      const filter = and(
        eq(leads.siteId, siteId),
        sql`${leads.createdAt} >= ${since.toISOString()}::timestamptz`,
        sql`${leads.createdAt} <= ${now.toISOString()}::timestamptz`,
      )
      const source = sql<string>`coalesce(nullif(${leads.attribution}->>'utm_source', ''), nullif(${leads.attribution}->>'referrerDomain', ''), 'прямой заход')`
      const grouped = (label: ReturnType<typeof sql<string>>) =>
        db
          .select({ label, count: count() })
          .from(leads)
          .where(filter)
          .groupBy(label)
          .orderBy(desc(count()), label)
      const [total] = await db.select({ count: count() }).from(leads).where(filter)
      return {
        days,
        total: total?.count ?? 0,
        sources: await grouped(source),
        pages: await grouped(
          sql<string>`coalesce(nullif(${leads.attribution}->>'pageUrl', ''), case when ${leads.pageSlug} = 'index' then '/' else '/' || ${leads.pageSlug} end)`,
        ),
        forms: await db
          .select({
            pageSlug: currentSlug,
            blockId: leads.blockId,
            source: leads.source,
            label: leads.formTitle,
            count: count(),
          })
          .from(leads)
          .where(filter)
          .groupBy(currentSlug, leads.blockId, leads.source, leads.formTitle)
          .orderBy(desc(count()), currentSlug, leads.blockId, leads.source, leads.formTitle),
      }
    },

    /** Пишет заявку тем же объектом, что и письма о ней: откатится одно — откатится и другое */
    /**
     * Уже сохранённая заявка того же сайта с тем же ключом отправки и тем же содержимым — повтор
     * одной отправки. Содержимое сверяется, потому что ключ живёт, пока открыта страница: после
     * «Назад» браузер может вернуть форму с тем же ключом, а человек поправил поля
     */
    async findRepeat(tx: DbOrTx, siteId: string, submissionKey: string, data: StoredLeadField[]) {
      const [row] = await tx
        .select({ id: leads.id })
        .from(leads)
        .where(
          and(
            eq(leads.submissionKey, submissionKey),
            eq(leads.siteId, siteId),
            sql`${leads.data} = ${JSON.stringify(data)}::jsonb`,
          ),
        )
        .limit(1)
      return row
    },

    async insert(tx: DbOrTx, lead: NewLead) {
      const { now, ...values } = lead
      const [row] = await tx
        .insert(leads)
        .values({
          ...values,
          dataBytes: storedLeadBytes(values.data),
          consentedAt: now,
          createdAt: now,
        })
        .returning({ id: leads.id })
      if (!row) throw new Error('База не вернула сохранённую заявку')
      return row
    },

    /**
     * Заявки сайта, новые сверху, последние LEADS_LIST_LIMIT. status — только новые или только
     * обработанные. Все заявки сайта — порциями через exportBatch
     */
    list(siteId: string, { status }: { status?: LeadStatus } = {}) {
      return db
        .select(leadColumns)
        .from(leads)
        .where(
          status
            ? and(eq(leads.siteId, siteId), eq(leads.status, status))
            : eq(leads.siteId, siteId),
        )
        .orderBy(desc(leads.createdAt), desc(leads.id))
        .limit(LEADS_LIST_LIMIT)
    },

    /**
     * Последние limit заявок сайта, новые сверху, — только поля карточки обзора: откуда, кто,
     * что написал, новая ли и когда пришла
     */
    recent(siteId: string, limit: number) {
      return db
        .select({
          id: leads.id,
          pageId: leads.pageId,
          pageSlug: currentSlug,
          recordTitle,
          source: leads.source,
          formTitle: leads.formTitle,
          data: leads.data,
          status: leads.status,
          createdAt: leads.createdAt,
        })
        .from(leads)
        .where(eq(leads.siteId, siteId))
        .orderBy(desc(leads.createdAt), desc(leads.id))
        .limit(limit)
    },

    /**
     * Поля всех заявок сайта — колонки CSV: подпись и номер среди полей с этой подписью в одной
     * заявке (по ключу поля). Каждая колонка берётся из самой свежей заявки, где она есть
     * (distinct on), вместе со своим местом в ней. Порядок: поля свежих заявок слева и в порядке
     * полей этой заявки, старые справа. Переставили поля в форме — колонки идут как в новой форме
     */
    async exportColumns(siteId: string): Promise<LeadColumn[]> {
      const rows = await db.execute<{ label: string; nth: number }>(sql`
        select label, nth from (
          select distinct on (label, nth) label, nth, created_at, id, position from (
            select field.value ->> 'label' as label, l.created_at, l.id, field.position,
              row_number() over (
                partition by l.id, field.value ->> 'label'
                order by field.value ->> 'name' collate "C"
              )::int as nth
            from ${leads} l
              cross join lateral jsonb_array_elements(l.data) with ordinality as field(value, position)
            where l.site_id = ${siteId}
          ) fields
          order by label, nth, created_at desc, id desc
        ) latest
        order by created_at desc, id desc, position, label`)
      return rows.rows.map(({ label, nth }) => ({ label, nth: Number(nth) }))
    },

    /**
     * Следующая порция заявок сайта для выгрузки, новые сверху. after — курсор последней строки
     * прошлой порции (cursorAt и id из неё). Время ходит текстом timestamptz, без перевода в Date:
     * микросекунды не теряются, строки не повторяются и не пропадают. Курсор — значения, а не
     * ссылка на строку: удалили граничную заявку во время выгрузки (руками или чисткой по сроку) —
     * выгрузка продолжается со следующей
     */
    exportBatch(siteId: string, after?: ExportCursor, size = LEADS_EXPORT_BATCH) {
      const cursor = after
        ? sql`(${leads.createdAt}, ${leads.id}) < (${after.at}::timestamptz, ${after.id}::uuid)`
        : undefined
      return db
        .select({ ...leadColumns, cursorAt: sql<string>`${leads.createdAt}::text` })
        .from(leads)
        .where(cursor ? and(eq(leads.siteId, siteId), cursor) : eq(leads.siteId, siteId))
        .orderBy(desc(leads.createdAt), desc(leads.id))
        .limit(size)
    },

    /**
     * Сколько байт данных заявок сайт принял с момента since — для дневного предела объёма.
     * Считается в базе, поэтому переживает перезапуск API. Сумма колонки data_bytes по индексу
     * сайта и времени — jsonb заявок не распаковывается
     */
    async storedBytesSince(siteId: string, since: Date) {
      const [row] = await db
        .select({
          bytes: sql`coalesce(sum(${leads.dataBytes}), 0)`.mapWith(Number),
        })
        .from(leads)
        .where(and(eq(leads.siteId, siteId), gt(leads.createdAt, since)))
      return row?.bytes ?? 0
    },

    async find(siteId: string, id: string) {
      const [row] = await db.select(leadColumns).from(leads).where(leadIs(siteId, id))
      return row
    },

    /** Новая или обработанная. undefined — заявки нет (или она чужого сайта) */
    async setStatus(siteId: string, id: string, status: LeadStatus, now: Date) {
      const [row] = await db
        .update(leads)
        .set({ status, processedAt: status === 'processed' ? now : null })
        .where(leadIs(siteId, id))
        .returning(leadColumns)
      return row
    },

    /** false — такой заявки не было */
    async remove(siteId: string, id: string) {
      const deleted = await db.delete(leads).where(leadIs(siteId, id)).returning({ id: leads.id })
      return deleted.length > 0
    },

    async countNew(siteId: string) {
      const [row] = await db
        .select({ value: count() })
        .from(leads)
        .where(and(eq(leads.siteId, siteId), eq(leads.status, 'new')))
      return row?.value ?? 0
    },

    /**
     * Удаляет заявки старше срока своего сайта (lead_retention_days): в них персональные данные,
     * дольше срока они не лежат (152-ФЗ). Зовёт обработчик очереди писем раз в час
     */
    async cleanup(now: Date) {
      const deleted = await db
        .delete(leads)
        .where(
          sql`${leads.createdAt} < ${now.toISOString()}::timestamptz - make_interval(days => (select ${sites.leadRetentionDays} from ${sites} where ${sites.id} = ${leads.siteId}))`,
        )
        .returning({ id: leads.id })
      return deleted.length
    },

    async settings(siteId: string): Promise<LeadSettings | undefined> {
      const [row] = await db
        .select({
          retentionDays: sites.leadRetentionDays,
          confirmToVisitor: sites.leadConfirmation,
        })
        .from(sites)
        .where(eq(sites.id, siteId))
      return row
    },

    /** version — версия настроек, от которой шла правка: другая — ничего не записано */
    saveSettings(siteId: string, settings: LeadSettings, version?: string) {
      return db.transaction(async (tx) => {
        const [saved] = await tx
          .select({
            retentionDays: sites.leadRetentionDays,
            confirmToVisitor: sites.leadConfirmation,
          })
          .from(sites)
          .where(eq(sites.id, siteId))
          .for('update')
        if (!saved) return undefined
        if (settingsDiffer(version, saved, settings)) return 'changed'
        await tx
          .update(sites)
          .set({
            leadRetentionDays: settings.retentionDays,
            leadConfirmation: settings.confirmToVisitor,
          })
          .where(eq(sites.id, siteId))
        return settings
      })
    },
  }
}
