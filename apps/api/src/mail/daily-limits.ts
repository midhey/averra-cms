import { and, count, eq, gte, inArray, min } from 'drizzle-orm'
import { mailOutbox } from '../db/schema'
import { mailboxKey } from './mailbox-key'
import type { DbOrTx } from './outbox'
import type { MailTemplateId } from './templates'

// Суточные пределы писем на чужие адреса. Письма уходят с ящика клиента, а у Яндекса и Mail.ru
// суточный лимит ящика — сотни писем: выбрать его кодами входа или приглашениями — значит
// остановить и уведомления о заявках, и коды настоящих учеников. Считаем по mail_outbox за
// последние сутки, а не в памяти: счёт переживает перезапуск API (обновление, падение)

export const DAY_MS = 24 * 60 * 60 * 1000

export type DailyMailLimit = {
  /** Какие письма считаются */
  templates: readonly MailTemplateId[]
  /** Сколько таких писем за сутки */
  max: number
  /** Считать только письма на этот ящик (mailboxKey), а не все */
  perMailbox?: true
}

const loginCodeTemplates = ['learn-login', 'account-login'] as const

export const dailyMailLimits = {
  /**
   * Коды входа в кабинет сайта и кабинет ученика на все адреса: их запрашивает аноним, и предел у
   * них общий — ящик клиента один. 200 в сутки хватает школе, где
   * ученик входит раз в неделю (сессия — 7 дней), и оставляет запас ящика заявкам
   */
  loginCodes: { templates: loginCodeTemplates, max: 200 },
  /**
   * Коды входа на адреса, которых нет среди учеников и приглашённых сайта, — тот же счёт, что
   * у loginCodes, но потолок ниже: последние 50 кодов суток — запас для тех, кто уже учится.
   * Рассылка на чужие адреса упирается сюда и не запирает кабинет настоящим ученикам
   */
  loginCodesNewAddresses: { templates: loginCodeTemplates, max: 150 },
  /**
   * Коды входа на один ящик: 10 кодов по 5 попыток — не больше 50 угадываний кода в сутки,
   * а не ~1 440, как давали лимиты в памяти, которые обнуляет перезапуск
   */
  loginCodesPerMailbox: { templates: loginCodeTemplates, max: 10, perMailbox: true },
  /**
   * Приглашения участников сайта и учеников — один общий предел: класс или группа за день
   * влезают, а увёденная сессия администратора не разошлёт тысячи писем
   */
  invitations: { templates: ['invitation', 'learn-invitation'], max: 150 },
  /**
   * Подтверждения посетителям «заявка получена» с одного сайта: их ставит аноним с формы, на
   * любые адреса. Сотня в сутки — с запасом для сайта-визитки и оставляет ящик клиента письмам
   * о заявках и кодам входа. Исчерпан — заявка сохраняется и владельцы о ней узнают, просто без
   * письма посетителю
   */
  leadConfirmations: { templates: ['lead-received'], max: 100 },
} as const satisfies Record<string, DailyMailLimit>

/**
 * При какой доле суточного предела кодов входа владельцам уходит предупреждение: до потолка ещё
 * есть время разобраться, рассылка это или наплыв учеников
 */
export const LOGIN_CODES_WARN_SHARE = 0.8

export type DailyMailCheck = { allowed: true } | { allowed: false; retryAfterMs: number }

/**
 * Можно ли поставить ещё одно письмо под предел limit. Нельзя — через сколько освободится
 * место: когда из окна выйдет самое старое письмо. recipient — адрес для предела на ящик,
 * siteId — считать только письма этого сайта, unsent — запросы без письма, которые занимают место
 * наравне с письмами.
 * Проверка до постановки, без блокировки: два одновременных запроса могут перешагнуть предел
 * на единицы, это безвредно — объём держат ещё и лимиты на IP и ящик. Коды входа просит аноним,
 * поэтому их запросы проверяются по одному (modules/accounts/limits.ts)
 */
export async function checkDailyMail(
  db: DbOrTx,
  limit: DailyMailLimit,
  { unsent, ...options }: DailyMailOptions & { unsent?: DailyMailUsage } = {},
): Promise<DailyMailCheck> {
  const { now = new Date() } = options
  const sent = await dailyMailUsage(db, limit, options)
  if (sent.count + (unsent?.count ?? 0) < limit.max) return { allowed: true }
  const start = Math.min(...[sent.oldest, unsent?.oldest].map((time) => (time ?? now).getTime()))
  return { allowed: false, retryAfterMs: Math.max(start + DAY_MS - now.getTime(), 1000) }
}

type DailyMailOptions = { now?: Date; recipient?: string; siteId?: string }
type DailyMailUsage = { count: number; oldest: Date | undefined }

/**
 * Сколько писем под пределом limit ушло за последние сутки и когда самое старое из них: для
 * отказа (checkDailyMail) и для предупреждения владельцам, пока до потолка ещё далеко
 */
export async function dailyMailUsage(
  db: DbOrTx,
  limit: DailyMailLimit,
  { now = new Date(), recipient, siteId }: DailyMailOptions = {},
): Promise<DailyMailUsage> {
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
  return {
    count: Number(row?.count ?? 0),
    oldest: row?.oldest ? new Date(row.oldest) : undefined,
  }
}
