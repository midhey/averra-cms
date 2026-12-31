import type { MailTemplateText } from '@averra/schema'
import type { SecretBox } from '../crypto/secret-box'
import type { Db } from '../db/client'
import { errorLine } from '../log-error'
import { fallbackToOwners } from '../notifications/fallback'
import { type Mailer, MailSendError, type MailStep } from './mailer'
import { type ClaimedMail, LINK_EXPIRED_ERROR, outboxRepo, retryDelayMs } from './outbox'
import { unsealMailData } from './sealed-data'
import { siteMailStyleOf } from './template-store'
import { type EditableTemplate, validateTemplateText } from './template-text'
import { MailDataError, MailTemplateId, mailTemplates, renderMail } from './templates'

export type OutboxSettings = {
  /** Сколько раз пробовать отправить письмо */
  maxAttempts: number
  /** Через сколько дней удалять отправленные и неотправленные письма */
  retentionDays: number
}

/**
 * Откуда брать провайдера: настройки SMTP меняют в админке без перезапуска API, поэтому
 * обработчик спрашивает нынешнего перед каждым письмом. undefined — почта выключилась
 */
export type MailerSource = () => Promise<Mailer | undefined>

export type ProcessOptions = OutboxSettings & {
  db: Db
  /** Провайдер или откуда его брать перед каждым письмом (MailRuntime.mailer) */
  mailer: Mailer | MailerSource
  now?: () => Date
  /** Сколько писем брать за раз */
  batchSize?: number
  /** Остановлен ли обработчик: тогда письма пачки, до которых не дошло, ждут следующего запуска */
  stopped?: () => boolean
  /** Ключ, которым зашифрованы секреты писем в очереди (MAIL_ENCRYPTION_KEY). Нет — undefined */
  secretBox?: SecretBox | undefined
  log?: (message: string) => void
}

/**
 * Шаги, на которых ломается сервер, а не письмо: DNS, соединение, TLS, вход. Такая ошибка
 * повторится на любом письме, поэтому проход прерывается, а не тратит попытки всей пачки
 * и не логинится на сервер десять раз подряд (провайдеры за такое блокируют ящик)
 */
const SERVER_STEPS: ReadonlySet<MailStep> = new Set(['dns', 'connection', 'tls', 'auth'])

/**
 * Отказ адресу отправителя (MAIL FROM): адрес не того ящика, под которым вход, или лимит
 * отправителя. Ошибка настроек, а не письма — её получит любое письмо. Проход прерывается,
 * как при сбое сервера, но попытка не тратится и у этого письма: иначе за ночь с неверным
 * MAIL_FROM очередь по одному письму ушла бы в failed, а ссылки сброса и приглашений стёрлись бы
 */
const isSenderRejection = (error: unknown) =>
  error instanceof MailSendError && !error.permanent && error.rejectedSender

const isServerFailure = (error: unknown) =>
  error instanceof MailSendError &&
  !error.permanent &&
  error.step !== undefined &&
  SERVER_STEPS.has(error.step)

export { LINK_EXPIRED_ERROR }

export type ProcessResult = {
  claimed: number
  sent: number
  retry: number
  failed: number
  /** Письма пачки, которые за время прохода взял другой обработчик: их отправит он */
  skipped: number
  /**
   * Сломался сервер (DNS, соединение, TLS, вход) или он не принял адрес отправителя: остальные
   * письма отпущены, обработчику пора выждать
   */
  serverDown: boolean
  /** Почта выключилась посреди прохода: письма, до которых не дошло, отпущены */
  mailOff: boolean
  /** Проход прерван сбоем базы: письмо ушло, а записать это не вышло */
  aborted: boolean
}

/**
 * Один проход обработчика: забрать письма, которым пора, и отправить по одному. Перед каждым
 * письмом аренда продлевается: если его уже взял другой обработчик, письмо пропускается.
 * Сбой письма — следующая попытка с растущей паузой, после maxAttempts или при постоянном
 * отказе — failed. Сбой сервера — попытка не тратится ни у этого письма (оно откладывается
 * на минуту), ни у остальных писем пачки (они отпускаются). Обрыв после входа — сбой письма
 * (smtp-mailer.ts): остальные письма пачки идут дальше. Отказ адресу отправителя
 * (настройки) — отпускаются все, включая это письмо
 */
export async function processOutbox({
  db,
  mailer,
  maxAttempts,
  now = () => new Date(),
  batchSize = 10,
  stopped = () => false,
  log = () => {},
  secretBox,
}: ProcessOptions): Promise<ProcessResult> {
  const repo = outboxRepo(db)
  const result: ProcessResult = {
    claimed: 0,
    sent: 0,
    retry: 0,
    failed: 0,
    skipped: 0,
    serverDown: false,
    mailOff: false,
    aborted: false,
  }
  const currentMailer = typeof mailer === 'function' ? mailer : async () => mailer
  await db.transaction(async (tx) => {
    const stale = await outboxRepo(tx).failStale({ now: now(), maxAttempts })
    for (const mail of stale) {
      if (mail.template === 'lead-new') await fallbackToOwners(tx, mail, now())
    }
  })
  await repo.expireLinks(now())
  const batch = await repo.claimDue({ now: now(), limit: batchSize, maxAttempts })
  result.claimed = batch.length

  /** Без исключений: база может быть недоступна. Письмо вернётся в очередь само, когда истечёт аренда */
  const quietly = (write: Promise<void>) => write.catch(() => {})
  /** Отпустить письма, до которых проход не дойдёт */
  async function releaseRest(rest: ClaimedMail[]) {
    for (const mail of rest) await quietly(repo.release(mail, now()))
  }

  for (const [index, claimed] of batch.entries()) {
    if (stopped()) {
      // Остановка: письма пачки, до которых не дошло, отпускаем сразу, а не через пять минут аренды
      await releaseRest(batch.slice(index))
      break
    }
    // Провайдер — нынешний, на каждое письмо: настройки могли поменять, пока шла пачка. Пока
    // идёт смена настроек, ждём её конца (MailRuntime.exclusive): письмо, которое легло в очередь
    // вместе с новыми настройками, уйдёт уже по ним
    const sender = await currentMailer()
    if (!sender) {
      result.mailOff = true
      await releaseRest(batch.slice(index))
      break
    }
    // Срок ссылки мог выйти, пока шли письма перед этим
    if (claimed.expiresAt !== null && claimed.expiresAt <= now()) {
      const outcome = await repo.markFailedAttempt(claimed, {
        now: now(),
        error: LINK_EXPIRED_ERROR,
        permanent: true,
        maxAttempts,
      })
      result[outcome] += 1
      continue
    }
    // Аренда — на одно письмо: пачка могла идти дольше аренды, и письмо уже у другого обработчика
    const mail = await repo.startAttempt(claimed, now())
    if (!mail) {
      result.skipped += 1
      log(`Письмо ${claimed.id} (${claimed.template}) уже взял другой обработчик: пропускаем`)
      continue
    }

    let messageId: string
    try {
      // Данные из базы снова идут в работу — проверяем их нынешней схемой шаблона:
      // письмо в очереди могло лечь до того, как схема поменялась
      const template = MailTemplateId.safeParse(mail.template)
      if (!template.success) {
        throw new MailSendError(`Шаблона «${mail.template}» больше нет`, true)
      }
      // Секрет (ссылка, код) лежит в очереди зашифрованным: открываем прямо перед сборкой
      const data = unsealMailData(template.data, mail.data, mail.id, secretBox)
      let custom: MailTemplateText | undefined
      if (mail.custom != null) {
        try {
          custom = validateTemplateText(
            mailTemplates[template.data] as EditableTemplate,
            mail.custom,
          )
          renderMail(template.data, data, custom)
        } catch {
          custom = undefined
          // Содержимое снимка не логируем: текст мог быть испорчен внешней записью в базу.
          log(
            `Письмо ${mail.id}: снимок текста не прошёл проверку, используется стандартный шаблон`,
          )
        }
      }
      const rendered = renderMail(
        template.data,
        data,
        custom,
        await siteMailStyleOf(db, mail.siteId),
      )
      ;({ messageId } = await sender.send({ to: mail.recipient, ...rendered }))
    } catch (error) {
      if (isSenderRejection(error)) {
        // Письмо ни при чём: отпускаем его без траты попытки, но с причиной — её видно в очереди
        result.serverDown = true
        log(
          `Письмо ${mail.id} (${mail.template}) не отправлено: ${errorLine(error)}. ` +
            'Виновато не письмо, а настройки почты или лимит отправителя: попытка не засчитана, письма ждут',
        )
        await quietly(repo.returnAttempt(mail, { now: now(), error: errorLine(error) }))
        await releaseRest(batch.slice(index + 1))
        break
      }
      if (isServerFailure(error)) {
        // Сломался сервер, а не письмо: попытку не тратим, иначе за долгий сбой DNS или TLS
        // очередь сгорала бы по письму за проход и ссылки сброса и приглашений стирались бы
        result.serverDown = true
        log(
          `Письмо ${mail.id} (${mail.template}) не отправлено: ${errorLine(error)}. ` +
            'Сбой почтового сервера: попытка не засчитана, письма ждут',
        )
        await quietly(repo.deferAfterServerFailure(mail, { now: now(), error: errorLine(error) }))
        await releaseRest(batch.slice(index + 1))
        break
      }
      const permanent =
        error instanceof MailDataError || (error instanceof MailSendError && error.permanent)
      const failure = {
        now: now(),
        error: errorLine(error),
        permanent,
        unconfirmed: error instanceof MailSendError && error.unconfirmed,
        maxAttempts,
      }
      const outcome =
        mail.template === 'lead-new'
          ? await db.transaction(async (tx) => {
              const status = await outboxRepo(tx).markFailedAttempt(mail, failure)
              if (status === 'failed') await fallbackToOwners(tx, mail, failure.now)
              return status
            })
          : await repo.markFailedAttempt(mail, failure)
      result[outcome] += 1
      log(
        `Письмо ${mail.id} (${mail.template}) не отправлено, попытка ${mail.attempts}: ${errorLine(error)}`,
      )
      continue
    }

    // Письмо ушло. Сбой записи — не неудачная попытка: иначе письмо вернулось бы в очередь
    // и ушло ещё раз. Оно остаётся в sending до конца аренды, а проход прерывается: база,
    // скорее всего, недоступна
    result.sent += 1
    try {
      await repo.markSent(mail, { now: now(), messageId })
    } catch (error) {
      result.aborted = true
      log(
        `Письмо ${mail.id} (${mail.template}) отправлено, но записать это в базу не вышло: ${errorLine(error)}. ` +
          'Оно останется в статусе «отправляется» до конца аренды и потом может уйти повторно',
      )
      await releaseRest(batch.slice(index + 1))
      break
    }
  }
  return result
}

export type MailWorkerOptions = Omit<ProcessOptions, 'stopped' | 'mailer'> & {
  /**
   * Провайдер или откуда его брать (MailRuntime.mailer). Без него (почта выключена) обработчик
   * писем не шлёт, а только чистит очередь
   */
  mailer?: Mailer | MailerSource
  /** Как часто смотреть в очередь, мс */
  intervalMs?: number
  /** Как часто чистить старые письма, мс */
  cleanupEveryMs?: number
  /**
   * Что ещё чистить вместе с очередью: например, закрытые приглашения (index.ts) — по тому же
   * сроку retentionDays, или заявки — по сроку своего сайта. run удаляет записи, закрытые раньше
   * before (сейчас минус retentionDays), или считает свой срок от now, и говорит, сколько удалил
   */
  cleanupAlso?: ReadonlyArray<{ what: string; run: (before: Date, now: Date) => Promise<number> }>
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Дольше этого обработчик не ждёт, когда почтовый сервер недоступен: чинят его обычно быстрее */
const MAX_SERVER_PAUSE_MS = 30 * 60 * 1000

/**
 * Обработчик очереди в процессе API: раз в intervalMs забирает письма и отправляет их, раз
 * в cleanupEveryMs чистит старые и гасит письма с истёкшими ссылками. Сломался сервер (вход,
 * TLS, соединение) или он не принял адрес отправителя — выжидает с растущей паузой
 * до MAX_SERVER_PAUSE_MS. wake() будит его сразу, но паузу после сбоя сервера держит: письма
 * от посетителей (заявки, коды входа) иначе логинились бы на сломанный сервер на каждом запросе.
 * Паузу снимает только wake(true) — «Повторить» и смена настроек почты.
 * stop() больше не берёт писем, ждёт отправку, которая уже идёт, и только потом отпускает —
 * index.ts зовёт его до закрытия базы. Без mailer только чистит: письма с персональными
 * данными не лежат дольше срока, даже когда почта выключена
 */
export function startMailWorker({
  intervalMs = 5000,
  cleanupEveryMs = 60 * 60 * 1000,
  cleanupAlso = [],
  mailer,
  ...options
}: MailWorkerOptions) {
  const { db, retentionDays, now = () => new Date(), log = () => {} } = options
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | undefined
  let again = false
  let lastCleanup = Number.NEGATIVE_INFINITY
  // Сколько проходов подряд сломался сервер: от этого растёт пауза
  let serverFailures = 0
  // До какого времени (мс) выжидаем после сбоя сервера. Обычный wake() это время не сокращает
  let pausedUntil = 0
  // Пока шёл круг, его разбудили с force: пауза, которую круг поставит, не в счёт
  let againForced = false
  // С каким провайдером был прошлый круг: сменили настройки — пауза после сбоя сервера не в счёт
  let lastMailer: Mailer | undefined
  const currentMailer: MailerSource = typeof mailer === 'function' ? mailer : async () => mailer

  /** Один круг. Возвращает паузу до следующего */
  async function tick() {
    try {
      const time = now().getTime()
      if (time - lastCleanup >= cleanupEveryMs) {
        lastCleanup = time
        const repo = outboxRepo(db)
        await repo.expireLinks(now())
        const removed = await repo.cleanup({ now: now(), retentionDays })
        if (removed > 0) log(`Из очереди писем удалено старых: ${removed}`)
        const before = new Date(now().getTime() - retentionDays * DAY_MS)
        for (const { what, run } of cleanupAlso) {
          const count = await run(before, now())
          if (count > 0) log(`Удалено старых записей (${what}): ${count}`)
        }
      }
      const current = await currentMailer()
      if (current !== lastMailer) {
        lastMailer = current
        serverFailures = 0
        pausedUntil = 0
      }
      if (!current) return intervalMs
      // Полная пачка — в очереди, скорее всего, есть ещё: берём сразу следующую
      const batchSize = options.batchSize ?? 10
      while (!stopped) {
        const result = await processOutbox({
          ...options,
          mailer: currentMailer,
          stopped: () => stopped,
        })
        // Письма уходили — сервер жив: сбой в конце такого прохода начинает счёт пауз заново
        if (result.sent > 0) serverFailures = 0
        if (result.serverDown) {
          serverFailures += 1
          const pause = Math.min(
            Math.max(intervalMs, retryDelayMs(serverFailures)),
            MAX_SERVER_PAUSE_MS,
          )
          log(
            `Почтовый сервер не отвечает как надо, остальные письма ждут: следующая попытка через ${Math.round(pause / 1000)} с`,
          )
          pausedUntil = now().getTime() + pause
          return pause
        }
        pausedUntil = 0
        if (result.aborted || result.mailOff || result.claimed < batchSize) break
      }
    } catch (error) {
      // Сбой базы не должен ронять API: обработчик попробует снова на следующем круге
      log(`Обработчик писем: ${errorLine(error)}`)
    }
    return intervalMs
  }

  /** Круг сейчас, без оглядки на паузу: её уже проверил wake или таймер её же и дождался */
  function run() {
    if (stopped) return
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    if (running) {
      again = true
      return
    }
    running = tick().then((pause) => {
      running = undefined
      if (stopped) return
      if (againForced) pausedUntil = 0
      // Разбудили во время круга — следующий сразу, но не во время паузы после сбоя сервера:
      // иначе каждая заявка, пришедшая посреди неудачного прохода, давала бы ещё один вход
      const delay = again && now().getTime() >= pausedUntil ? 0 : pause
      again = false
      againForced = false
      timer = setTimeout(run, delay)
    })
  }

  /**
   * Разбудить. Во время паузы после сбоя сервера без force ничего не делает: круг уже назначен
   * на конец паузы. force — «Повторить» и смена настроек: пауза снимается
   */
  function wake(force = false) {
    if (stopped) return
    if (force) {
      pausedUntil = 0
      if (running) againForced = true
    } else if (now().getTime() < pausedUntil) {
      return
    }
    run()
  }

  run()

  return {
    /**
     * Посмотреть в очередь сейчас, не дожидаясь следующего круга. Пауза после сбоя сервера
     * держится, пока не придёт wake(true)
     */
    wake,
    /** Идёт ли круг прямо сейчас: stop() будет его ждать */
    busy: () => running !== undefined,
    async stop() {
      stopped = true
      if (timer !== undefined) clearTimeout(timer)
      await running
    },
  }
}

export type MailWorker = ReturnType<typeof startMailWorker>
