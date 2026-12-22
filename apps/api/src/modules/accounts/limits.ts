import { checkDailyMail, dailyMailLimits } from '../../mail/daily-limits'
import type { DbOrTx } from '../../mail/outbox'

/** Одни лимиты запроса и проверки кода для всех мест входа. В памяти, на процесс API */
export const requestCodeLimits = { ip: 10, email: 3, windowMs: 15 * 60_000 } as const
export const verifyCodeLimits = { ip: 30, email: 15, windowMs: 10 * 60_000 } as const
/**
 * Коды входа на весь сайт за час — как общий лимит приёма заявок. Тратят его только запросы,
 * прошедшие лимиты IP и ящика: с разных IP аноним не разошлёт больше
 */
export const requestCodeSiteLimit = { max: 100, windowMs: 60 * 60_000 } as const

/**
 * Можно ли сегодня отправить ещё один код. Суточные пределы — по очереди писем, они переживают
 * перезапуск API: на ящик (перебор кода) и на весь сайт (почта клиента не уходит в лимит
 * провайдера и спам). Знакомым адресам — весь предел, новым — без запаса: рассылка на чужие адреса
 * не запирает вход тем, у кого аккаунт уже есть
 */
export async function loginCodeAllowance(
  db: DbOrTx,
  { siteId, email, known, now }: { siteId: string; email: string; known: boolean; now: Date },
) {
  const mailbox = await checkDailyMail(db, dailyMailLimits.loginCodesPerMailbox, {
    now,
    recipient: email,
    siteId,
  })
  if (!mailbox.allowed)
    return { allowed: false, reason: 'mailbox', retryAfterMs: mailbox.retryAfterMs } as const
  const limit = known ? dailyMailLimits.loginCodes : dailyMailLimits.loginCodesNewAddresses
  const daily = await checkDailyMail(db, limit, { now })
  if (!daily.allowed)
    return { allowed: false, reason: 'site', retryAfterMs: daily.retryAfterMs, limit } as const
  return { allowed: true } as const
}
