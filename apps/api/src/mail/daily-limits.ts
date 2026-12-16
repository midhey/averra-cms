import { and, count, eq, gte, inArray, min } from 'drizzle-orm'
import { mailOutbox } from '../db/schema'
import { mailboxKey } from './mailbox-key'
import type { DbOrTx } from './outbox'
import type { MailTemplateId } from './templates'

// Суточные пределы писем на чужие адреса. Письма уходят с ящика клиента, а у Яндекса и Mail.ru
// суточный лимит ящика — сотни писем: выбрать его кодами входа или приглашениями — значит
// остановить и уведомления о заявках, и коды настоящих учеников. Считаем по mail_outbox за
// последние сутки, а не в памяти: счёт переживает перезапуск API (обновление, падение)

const DAY_MS = 24 * 60 * 60 * 1000

export type DailyMailLimit = {
  /** Какие письма считаются */
  templates: readonly MailTemplateId[]
  /** Сколько таких писем за сутки */
  max: number
  /** Считать только письма на этот ящик (mailboxKey), а не все */
  perMailbox?: true
}

export const dailyMailLimits = {
  /**
   * Коды входа ученика на все адреса: их запрашивает аноним. 200 в сутки хватает школе, где
   * ученик входит раз в неделю (сессия — 7 дней), и оставляет запас ящика заявкам
   */
  loginCodes: { templates: ['learn-login'], max: 200 },
  /**
   * Коды входа на один ящик: 10 кодов по 5 попыток — не больше 50 угадываний кода в сутки,
   * а не ~1 440, как давали лимиты в памяти, которые обнуляет перезапуск
   */
  loginCodesPerMailbox: { templates: ['learn-login'], max: 10, perMailbox: true },
  /**
   * Приглашения участников сайта и учеников — один общий предел: класс или группа за день
   * влезают, а увёденная сессия администратора не разошлёт тысячи писем
   */
  invitations: { templates: ['invitation', 'learn-invitation'], max: 150 },
} as const satisfies Record<string, DailyMailLimit>

export type DailyMailCheck = { allowed: true } | { allowed: false; retryAfterMs: number }

/**
 * Можно ли поставить ещё одно письмо под предел limit. Нельзя — через сколько освободится
 * место: когда из окна выйдет самое старое письмо. recipient — адрес для предела на ящик,
 * siteId — считать только письма этого сайта.
 * Проверка до постановки, без блокировки: два одновременных запроса могут перешагнуть предел
 * на единицы, это безвредно — объём держат ещё и лимиты на IP и ящик
 */
export async function checkDailyMail(
  db: DbOrTx,
  limit: DailyMailLimit,
  { now = new Date(), recipient, siteId }: { now?: Date; recipient?: string; siteId?: string } = {},
): Promise<DailyMailCheck> {
  const since = new Date(now.getTime() - DAY_MS)
  const [row] = await db
    .select({ count: count(), oldest: min(mailOutbox.createdAt) })
    .from(mailOutbox)
    .where(
      and(
        inArray(mailOutbox.template, [...limit.templates]),
        gte(mailOutbox.createdAt, since),
        // Сайт и ящик — по индексу mail_outbox_recipient_key_idx
        ...(siteId === undefined ? [] : [eq(mailOutbox.siteId, siteId)]),
        ...(limit.perMailbox && recipient !== undefined
          ? [eq(mailOutbox.recipientKey, mailboxKey(recipient))]
          : []),
      ),
    )
  if (Number(row?.count ?? 0) < limit.max) return { allowed: true }
  const oldest = row?.oldest ? new Date(row.oldest).getTime() : now.getTime()
  return { allowed: false, retryAfterMs: Math.max(oldest + DAY_MS - now.getTime(), 1000) }
}
