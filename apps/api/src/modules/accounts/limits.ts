import { checkDailyMail, type DailyMailLimit, dailyMailLimits } from '../../mail/daily-limits'
import { mailboxKey } from '../../mail/mailbox-key'
import type { DbOrTx } from '../../mail/outbox'
import { createRateLimiter } from '../../rate-limit'

/** Одни лимиты запроса и проверки кода для всех мест входа. В памяти, на процесс API */
export const requestCodeLimits = { ip: 10, email: 3, windowMs: 15 * 60_000 } as const
export const verifyCodeLimits = { ip: 30, email: 15, windowMs: 10 * 60_000 } as const
/**
 * Коды входа на весь сайт за час. Место занимает только код, который действительно уходит. Новым
 * адресам — до newAddresses: остаток часа, как и запас суток, — для тех, у кого аккаунт уже есть
 */
export const requestCodeSiteLimit = { max: 100, newAddresses: 70, windowMs: 60 * 60_000 } as const

/** Журнал о суточном пределе — не чаще раза в час: строка о каждом отказе забила бы его */
const LIMIT_LOG_EVERY_MS = 60 * 60_000

type CodeRequest = {
  siteId: string
  email: string
  now: Date
  /** Есть ли у адреса аккаунт или приглашение: ему положен код из запаса */
  known: () => Promise<boolean>
  /** Выпустить код и поставить письмо в очередь */
  send: () => Promise<void>
}

type CodeAnswer =
  /** busy — новым адресам коды сейчас не уходят: человеку говорим, что письма может не быть */
  | { accepted: true; busy: boolean }
  | {
      accepted: false
      /** attempts — частые запросы, mailbox — сутки на ящик, day — сутки на всю установку */
      reason: 'attempts' | 'mailbox' | 'day'
      retryAfterMs: number
    }

/**
 * Пределы запроса кода — один порядок для кабинета сайта и Learn. Лимит по IP маршруты проверяют
 * сами, раньше разбора тела.
 *
 * Ответ не зависит от того, знаком ли адрес. Когда новые адреса выбрали свою часть, принимается
 * любой запрос, а код уходит только знакомому адресу: отказ новым выдал бы, у кого есть аккаунт.
 *
 * Запросы проверяются по одному: между счётом и записью письма не вклинится соседний, и пачка
 * одновременных запросов не перешагнёт предел. Очередь — на процесс и место входа, как и счётчики
 */
export function createLoginCodeGate(
  db: DbOrTx,
  { onDayLimit }: { onDayLimit: (limit: DailyMailLimit, now: Date) => void },
) {
  const byMailbox = createRateLimiter({
    max: requestCodeLimits.email,
    windowMs: requestCodeLimits.windowMs,
  })
  const byHour = createRateLimiter(requestCodeSiteLimit)
  let loggedAt = Number.NEGATIVE_INFINITY
  let queue: Promise<unknown> = Promise.resolve()

  function reportDayLimit(limit: DailyMailLimit, now: Date) {
    if (now.getTime() - loggedAt < LIMIT_LOG_EVERY_MS) return
    loggedAt = now.getTime()
    onDayLimit(limit, now)
  }

  async function decide({ siteId, email, now, known, send }: CodeRequest): Promise<CodeAnswer> {
    const { loginCodes, loginCodesNewAddresses, loginCodesPerMailbox } = dailyMailLimits
    const newToday = await checkDailyMail(db, loginCodesNewAddresses, { now })
    const today = newToday.allowed ? newToday : await checkDailyMail(db, loginCodes, { now })
    if (!today.allowed) {
      reportDayLimit(loginCodes, now)
      return { accepted: false, reason: 'day', retryAfterMs: today.retryAfterMs }
    }
    const hour = byHour.check(siteId)
    if (!hour.allowed)
      return { accepted: false, reason: 'attempts', retryAfterMs: hour.retryAfterMs }
    const busy =
      !newToday.allowed || !byHour.check(siteId, requestCodeSiteLimit.newAddresses).allowed

    const mailbox = await checkDailyMail(db, loginCodesPerMailbox, {
      now,
      recipient: email,
      siteId,
    })
    // Пока новым коды не уходят, их счёт на ящик не растёт: отказ здесь выдал бы знакомый адрес
    if (!mailbox.allowed)
      return busy
        ? { accepted: true, busy }
        : { accepted: false, reason: 'mailbox', retryAfterMs: mailbox.retryAfterMs }
    if (busy && !(await known())) {
      if (!newToday.allowed) reportDayLimit(loginCodesNewAddresses, now)
      return { accepted: true, busy }
    }
    byHour.take(siteId)
    await send()
    return { accepted: true, busy }
  }

  return async (request: CodeRequest): Promise<CodeAnswer> => {
    const attempts = byMailbox.take(mailboxKey(request.email))
    if (!attempts.allowed)
      return { accepted: false, reason: 'attempts', retryAfterMs: attempts.retryAfterMs }
    const answer = queue.then(() => decide(request))
    // Сбой одного запроса — его ошибка, а не всей очереди
    queue = answer.catch(() => {})
    return answer
  }
}
