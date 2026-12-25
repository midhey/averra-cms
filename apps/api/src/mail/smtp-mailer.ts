import { lookup } from 'node:dns/promises'
import { connect as netConnect, type Socket } from 'node:net'
import { createTransport } from 'nodemailer'
import SMTPConnection from 'nodemailer/lib/smtp-connection'
import { composeMail, messageOf } from './compose'
import {
  checkOutgoing,
  type DiagnosisStep,
  type Mailer,
  MailSendError,
  type MailStep,
  maskSecrets,
  type OutgoingMail,
  type SmtpDiagnosis,
  type SmtpSettings,
  smtpSecrets,
} from './mailer'
import type { SmtpFactory } from './runtime'

export type { DiagnosisStep, SmtpSettings }

/**
 * Откуда настройки: из окружения (SMTP_*) или из админки. От этого зависит только, что
 * подсказывают сообщения об ошибках: имена переменных или поля на странице «Почта»
 */
export type SmtpOrigin = 'env' | 'admin'

export type SmtpOptions = {
  /**
   * Свой корневой сертификат, которому доверяем вместо системных. Только из кода (тесты
   * с самоподписанным сервером): переменной окружения для него нет. Это не выключает
   * проверку — сертификат сервера по-прежнему должен быть подписан им и подходить к имени
   */
  ca?: string
  /** Тайм-ауты в миллисекундах. Тесты ставят короче */
  timeouts?: Partial<typeof DEFAULT_TIMEOUTS>
  /** Поиск имени в DNS для шага «DNS» в diagnoseSmtp. Тесты подменяют его медленным */
  lookup?: (host: string) => Promise<{ address: string }[]>
  /** Откуда настройки — для подсказок в ошибках. По умолчанию окружение */
  origin?: SmtpOrigin
  /**
   * Куда подключаться на самом деле — только для тестов: настройки из админки пускают лишь
   * порты 465 и 587, а тестовый SMTP-сервер слушает свободный порт. Из API его не задать,
   * из окружения — только в учебном режиме (DEV_SMTP_CONNECT_PORT у API e2e, config.ts).
   * В сообщениях — порт из настроек
   */
  connectPort?: (port: number) => number
}

const DEFAULT_TIMEOUTS = {
  connection: 15_000,
  greeting: 15_000,
  socket: 60_000,
  dns: 10_000,
}

/**
 * Параметры nodemailer. Шифрование обязательно: secure для TLS сразу, requireTLS для STARTTLS
 * (сервер без STARTTLS — ошибка, а не письмо открытым текстом). rejectUnauthorized задан явно:
 * явный параметр сильнее NODE_TLS_REJECT_UNAUTHORIZED=0 в окружении, так что проверку
 * сертификата не выключить и через него. ignoreTLS и opportunisticTLS не задаются никогда
 */
function smtpConnectionOptions(settings: SmtpSettings, options: SmtpOptions = {}) {
  const timeouts = { ...DEFAULT_TIMEOUTS, ...options.timeouts }
  return {
    host: settings.host,
    port: options.connectPort?.(settings.port) ?? settings.port,
    secure: settings.security === 'tls',
    requireTLS: settings.security === 'starttls',
    tls: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2' as const,
      ...(options.ca === undefined ? {} : { ca: options.ca }),
    },
    connectionTimeout: timeouts.connection,
    greetingTimeout: timeouts.greeting,
    socketTimeout: timeouts.socket,
    dnsTimeout: timeouts.dns,
    // Без журналов nodemailer: в отладочном журнале было бы и содержимое писем
    logger: false,
    debug: false,
  }
}

type NodemailerFailure = Error & {
  code?: string
  originalCode?: string
  responseCode?: number
  response?: string
  timeoutType?: string
  /** Команда SMTP, на которую сервер ответил отказом: 'MAIL FROM', 'RCPT TO', 'DATA'… */
  command?: string
}

const TLS_CODES = /CERT|SELF_SIGNED|UNABLE_TO_|ERR_TLS|ERR_SSL|EPROTO|HANDSHAKE/i

/**
 * Сервер отказал адресу отправителя. Так отвечают, когда адрес не принадлежит ящику, под которым
 * вошли («553 Sender address rejected: not owned by auth user» у Яндекс 360), или на лимит
 * отправителя (4xx). Отказ получит любое письмо, а не только это
 */
const isSenderRejection = (error: NodemailerFailure) =>
  error.code === 'EENVELOPE' && error.command === 'MAIL FROM'

/**
 * Соединение было, а приветствия SMTP нет. В режиме STARTTLS так бывает, когда порт ждёт TLS
 * сразу (465): сервер молча ждёт рукопожатия TLS, клиент — приветствия
 */
const isGreetingTimeout = (error: NodemailerFailure) => error.timeoutType === 'GREETING_TIMEOUT'

/** На каком шаге сломалось, по коду ошибки nodemailer и системы */
function stepOf(error: NodemailerFailure, settings: SmtpSettings): MailStep {
  const codes = `${error.code ?? ''} ${error.originalCode ?? ''}`
  if (error.code === 'EDNS') return 'dns'
  if (error.code === 'EAUTH' || error.code === 'ENOAUTH') return 'auth'
  if (error.code === 'EENVELOPE' || error.code === 'EMESSAGE') return 'send'
  if (
    error.code === 'ETLS' ||
    error.timeoutType === 'UPGRADE_TIMEOUT' ||
    (isGreetingTimeout(error) && settings.security === 'starttls') ||
    TLS_CODES.test(codes) ||
    /certificate|ssl|tls/i.test(error.message)
  ) {
    return 'tls'
  }
  if (['ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'EPROTOCOL'].includes(error.code ?? '')) {
    return 'connection'
  }
  return 'send'
}

/** Сломалось соединение или шифрование, а не отказ сервера в ответ на команду */
const serverStepOf = (error: NodemailerFailure, settings: SmtpSettings) => {
  const step = stepOf(error, settings)
  return step === 'connection' || step === 'tls'
}

/** Что поправить — имена переменных окружения или полей на странице «Почта» */
const hints: Record<
  SmtpOrigin,
  Record<'host' | 'hostPort' | 'mode' | 'tlsOn587' | 'tlsFirst' | 'login' | 'sender', string>
> = {
  env: {
    host: 'проверь SMTP_HOST',
    hostPort: 'проверь SMTP_HOST и SMTP_PORT',
    mode: 'проверь SMTP_PORT и SMTP_SECURITY',
    tlsOn587: 'для 587 нужен SMTP_SECURITY=starttls',
    tlsFirst: 'для 465 нужен SMTP_SECURITY=tls',
    login: ' (SMTP_USER, SMTP_PASSWORD)',
    sender: 'Проверь MAIL_FROM и SMTP_USER',
  },
  admin: {
    host: 'проверьте поле «Сервер SMTP»',
    hostPort: 'проверьте сервер и порт',
    mode: 'проверьте порт и шифрование',
    tlsOn587: 'для 587 выберите STARTTLS',
    tlsFirst: 'выберите «465 — TLS сразу»',
    login: ' SMTP: проверьте логин и пароль (у Яндекса — пароль приложения)',
    sender: 'Проверьте поля «Адрес отправителя» и «Логин»',
  },
}

/** Что известно о сбое кроме самой ошибки: например, TCP-соединение уже было */
export type FailureContext = {
  /**
   * TCP-соединение уже открылось (шаг «соединение» проверки пройден). Тогда обрыв — не файрвол:
   * сервер принял соединение и закрыл его или ответил не по протоколу SMTP
   */
  connected?: boolean
  /** Сервер уже принял вход: обрыв случился на самом письме, а сервер в порядке */
  loggedIn?: boolean
  /** Письмо передано целиком, ждали только ответа о приёме */
  bodySent?: boolean
}

function explain(
  step: MailStep,
  error: NodemailerFailure,
  settings: SmtpSettings,
  origin: SmtpOrigin,
  { connected = false, loggedIn = false, bodySent = false }: FailureContext = {},
) {
  const where = `${settings.host}:${settings.port}`
  const hint = hints[origin]
  switch (step) {
    case 'dns':
      return error.originalCode === 'ETIMEOUT'
        ? `DNS не ответил, где сервер ${settings.host}: проверь сеть и DNS-сервер этого компьютера`
        : `Имя сервера ${settings.host} не нашлось в DNS: ${hint.host}`
    case 'connection':
      if (isGreetingTimeout(error)) {
        return `${where} принял соединение, но не прислал приветствие SMTP: ${hint.mode}`
      }
      if (error.code === 'EPROTOCOL') return `${where} ответил не как SMTP-сервер: ${hint.mode}`
      // Порт открыт, раз TCP-соединение было: про файрвол здесь говорить нечего
      return connected
        ? `${where} принял соединение и сразу закрыл его или ответил не как SMTP-сервер: ${hint.mode}`
        : `Не удалось соединиться с ${where}: ${hint.hostPort} и что порт не закрыт файрволом`
    case 'tls':
      if (isGreetingTimeout(error)) {
        return `${where} принял соединение, но не прислал приветствие SMTP — похоже, порт ждёт TLS сразу: ${hint.tlsFirst}`
      }
      if (
        /STARTTLS/i.test(`${error.message} ${error.response ?? ''}`) &&
        !TLS_CODES.test(`${error.originalCode ?? ''}`)
      ) {
        return `${where} не включил шифрование STARTTLS, а без него письма не уходят: ${hint.mode}`
      }
      return settings.security === 'tls'
        ? `Не удалось установить TLS с ${where}: сертификат сервера не прошёл проверку или сервер на этом порту не говорит TLS (${hint.tlsOn587})`
        : `Не удалось включить шифрование STARTTLS с ${where}: сертификат сервера не прошёл проверку`
    case 'auth':
      return `Сервер не принял логин или пароль${hint.login}`
    case 'send':
      if (isSenderRejection(error) && (error.responseCode ?? 0) < 500) {
        // 4xx — временный отказ (обычно лимит писем отправителя): настройки верные, их не трогать
        return (
          `Сервер временно не принимает письма от ${settings.from.address}` +
          ` (ответ ${error.responseCode ?? '4xx'}: обычно это лимит писем отправителя). ` +
          'Настройки менять не нужно: письма подождут в очереди и уйдут позже'
        )
      }
      if (isSenderRejection(error)) {
        return (
          `Сервер не принял адрес отправителя ${settings.from.address}: он должен принадлежать ` +
          `ящику, под которым идёт вход (${settings.user}), а у Яндекс 360 — совпадать с логином ` +
          `или быть его алиасом. ${hint.sender}`
        )
      }
      if (loggedIn && serverStepOf(error, settings)) {
        return bodySent && error.responseCode === undefined
          ? 'Сервер получил письмо, но не подтвердил приём: оно могло дойти до получателя'
          : 'Сервер разорвал соединение или перестал отвечать посреди этого письма'
      }
      if (error.command === 'RCPT TO') return 'Сервер не принял адрес получателя'
      return error.code === 'EENVELOPE'
        ? 'Сервер не принял адрес отправителя или получателя'
        : 'Сервер не принял письмо'
  }
}

/**
 * Ошибка nodemailer → MailSendError по-русски, с шагом и подробностями от сервера. Пароль и его
 * base64-формы из текста убираются: сервер мог повторить в ответе то, что ему прислали
 */
export function smtpFailure(
  error: unknown,
  settings: SmtpSettings,
  origin: SmtpOrigin = 'env',
  context: FailureContext = {},
) {
  if (error instanceof MailSendError) return error
  const failure = (error instanceof Error ? error : new Error(String(error))) as NodemailerFailure
  // Обрыв после входа — сбой этого письма: сервер доступен, и другие письма он может принять.
  // Сам nodemailer такой обрыв не отличает от недоступного сервера
  const broken = serverStepOf(failure, settings)
  const step = context.loggedIn && broken ? 'send' : stepOf(failure, settings)
  const details = maskSecrets(failure.message, smtpSecrets(settings.user, settings.password))
  const rejectedSender = isSenderRejection(failure)
  // Окончательный отказ — только 5xx на адрес получателя или на само письмо (RCPT TO, DATA):
  // сервер отказал именно этому письму, повторять бессмысленно. Отказ на MAIL FROM таким не
  // считается: его получит любое письмо, пока не поправят настройки (rejectedSender)
  const permanent =
    step === 'send' &&
    (failure.command === 'RCPT TO' || failure.command === 'DATA') &&
    (failure.responseCode ?? 0) >= 500
  return new MailSendError(
    `${explain(step, failure, settings, origin, context)}. Подробности: ${details}`,
    permanent,
    step,
    rejectedSender,
    // С кодом ответа сервер отказал явно, без него — неизвестно, принял ли
    Boolean(context.bodySent) && broken && failure.responseCode === undefined,
  )
}

/** Отправка через SMTP с обязательным шифрованием. Одно соединение на письмо */
export function smtpMailer(settings: SmtpSettings, options: SmtpOptions = {}): Mailer {
  const connect = () =>
    createTransport({
      ...smtpConnectionOptions(settings, options),
      auth: { user: settings.user, pass: settings.password },
    })
  return {
    info: {
      kind: 'smtp',
      host: settings.host,
      port: settings.port,
      security: settings.security,
      user: settings.user,
      from: settings.from,
    },
    async send(mail) {
      const message = messageOf(settings.from, mail)
      // Соединение и так своё у каждого письма, поэтому и транспорт свой: по чтению тела видно,
      // докуда дошла именно эта отправка. Поток тела nodemailer открывает сразу после входа,
      // а дочитывает, когда сервер согласился его принять
      const progress: FailureContext = {}
      const transport = connect()
      transport.use('stream', (item, done) => {
        const open = item.message.createReadStream.bind(item.message)
        item.message.createReadStream = (...args) => {
          progress.loggedIn = true
          return open(...args).once('end', () => {
            progress.bodySent = true
          })
        }
        done()
      })
      try {
        const info = await transport.sendMail(message)
        return { messageId: info.messageId }
      } catch (error) {
        throw smtpFailure(error, settings, options.origin, progress)
      } finally {
        transport.close()
      }
    },
    // Соединение закрывается вместе с письмом: держать между письмами нечего
    async close() {},
  }
}

const systemLookup = (host: string) => lookup(host, { all: true })

/**
 * Ждёт обещание не дольше ms. dns.lookup не принимает ни тайм-аут, ни AbortSignal, а медленный
 * резолвер может думать долго: шаг DNS ломается по тайм-ауту, а не висит. Сам запрос в DNS
 * доживает в фоне, его результат никому не нужен
 */
function withTimeout<T>(promise: Promise<T>, ms: number, timeoutError: () => Error) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timeoutError()), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

const promisify = <T>(run: (done: (error?: Error | null, result?: T) => void) => void) =>
  new Promise<T | undefined>((resolve, reject) => {
    run((error, result) => (error ? reject(error) : resolve(result)))
  })

/**
 * TCP-соединение без TLS и SMTP: отдельный шаг, чтобы отличить «порт закрыт» от «TLS не вышел».
 * Открытый сокет потом получает nodemailer (параметр connection) и поверх него поднимает TLS
 * или SMTP: второе соединение к серверу не нужно
 */
function tcpConnect(host: string, port: number, timeoutMs: number) {
  return new Promise<Socket>((resolve, reject) => {
    const socket = netConnect({ host, port })
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => {
      socket.setTimeout(0)
      socket.removeAllListeners('timeout')
      socket.removeAllListeners('error')
      resolve(socket)
    })
    socket.once('timeout', () => {
      socket.destroy()
      reject(Object.assign(new Error(`нет ответа за ${timeoutMs / 1000} с`), { code: 'ETIMEDOUT' }))
    })
    socket.once('error', (error) => {
      socket.destroy()
      reject(
        Object.assign(error, {
          code: 'ECONNECTION',
          originalCode: (error as NodemailerFailure).code,
        }),
      )
    })
  })
}

/**
 * Прощается с сервером (QUIT) и ждёт, пока соединение закроется. После сбоя TLS nodemailer
 * закрывает его сам. Не дожидаться закрытия нельзя: команда завершится, пока сокет TLS ещё
 * закрывается, а на Windows такой выход процесса иногда падал с ошибкой доступа к памяти
 */
async function closeConnection(connection: SMTPConnection) {
  if (connection.destroyed) return
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      connection.close()
      resolve()
    }, 2000)
    connection.once('end', () => {
      clearTimeout(timer)
      resolve()
    })
    connection.quit()
  })
}

/**
 * Проверка отправки по шагам для pnpm mail:test и кнопки «Проверить подключение» в админке:
 * DNS, соединение, TLS, вход, отправка. Останавливается на первом сломанном шаге и объясняет,
 * что не так. Пароль не печатается ни в одном сообщении (smtpFailure)
 */
export async function diagnoseSmtp(
  settings: SmtpSettings,
  mail: OutgoingMail,
  options: SmtpOptions = {},
  onStep: (step: DiagnosisStep) => void = () => {},
): Promise<SmtpDiagnosis> {
  const steps: DiagnosisStep[] = []
  const pass = (step: MailStep, message: string) => {
    const result = { step, ok: true, message }
    steps.push(result)
    onStep(result)
  }
  const fail = (step: MailStep, error: unknown) => {
    const failure = smtpFailure(error, settings, options.origin)
    const result = { step, ok: false, message: failure.message }
    steps.push(result)
    onStep(result)
    return { ok: false as const, steps }
  }
  const timeouts = { ...DEFAULT_TIMEOUTS, ...options.timeouts }

  let checked: OutgoingMail
  try {
    checked = checkOutgoing(mail)
  } catch (error) {
    return fail('send', error)
  }

  try {
    const addresses = await withTimeout(
      (options.lookup ?? systemLookup)(settings.host),
      timeouts.dns,
      () =>
        Object.assign(new Error(`нет ответа за ${timeouts.dns / 1000} с`), {
          originalCode: 'ETIMEOUT',
        }),
    )
    pass('dns', `${settings.host} → ${addresses.map((address) => address.address).join(', ')}`)
  } catch (error) {
    return fail('dns', Object.assign(error as Error, { code: 'EDNS' }))
  }

  let socket: Socket
  try {
    socket = await tcpConnect(
      settings.host,
      options.connectPort?.(settings.port) ?? settings.port,
      timeouts.connection,
    )
    pass('connection', `${settings.host}:${settings.port} принимает соединения`)
  } catch (error) {
    return fail('connection', error)
  }

  const connection = new SMTPConnection({
    ...smtpConnectionOptions(settings, options),
    connection: socket,
  })
  // Сбой соединения SMTPConnection сообщает событием error, а не в колбэк connect: ждём одно из
  // двух. Обработчик error остаётся и после: без него поздняя ошибка сокета уронила бы процесс
  let lastError: Error | undefined
  connection.on('error', (error) => {
    lastError = error
  })
  try {
    try {
      await new Promise<void>((resolve, reject) => {
        connection.once('error', reject)
        connection.connect(() => {
          connection.off('error', reject)
          // Сервер, закрывший сокет сразу после TCP, nodemailer тоже доводит до колбэка connect,
          // хотя ни приветствия, ни шифрования не было. Это сбой, а не «TLS установлен»
          if (connection.destroyed || !connection.secure) {
            reject(
              lastError ??
                Object.assign(new Error('Соединение закрыто до приветствия SMTP'), {
                  code: 'ECONNECTION',
                }),
            )
            return
          }
          resolve()
        })
      })
      pass(
        'tls',
        settings.security === 'tls'
          ? 'TLS установлен, сертификат сервера проверен'
          : 'STARTTLS включён, сертификат сервера проверен',
      )
    } catch (error) {
      // Шаг «соединение» уже пройден: TCP открыт. Всё, что сломалось дальше, до входа (TLS,
      // приветствие SMTP), — шаг TLS, а не второй итог соединения
      return fail(
        'tls',
        smtpFailure(error ?? lastError, settings, options.origin, { connected: true }),
      )
    }

    try {
      await promisify<boolean>((done) =>
        connection.login({ user: settings.user, pass: settings.password }, done),
      )
      pass('auth', `Сервер принял вход ${settings.user}`)
    } catch (error) {
      return fail('auth', error)
    }

    try {
      const { raw } = await composeMail(settings.from, checked)
      await promisify((done) =>
        connection.send({ from: settings.from.address, to: [checked.to] }, raw, done),
      )
      pass('send', `Письмо для ${checked.to} принято сервером`)
    } catch (error) {
      return fail('send', error)
    }
    return { ok: true as const, steps }
  } finally {
    await closeConnection(connection)
  }
}

/**
 * Тайм-ауты кнопки «Проверить подключение»: короче, чем у команды, — человек ждёт ответа
 * на экране, а не в терминале
 */
const ADMIN_CHECK_TIMEOUTS = {
  dns: 5000,
  connection: 10_000,
  greeting: 10_000,
  socket: 20_000,
}

/**
 * SMTP из настроек админки для MailRuntime: подсказки в ошибках называют поля формы, а не
 * переменные окружения. options — только из кода: тесты передают CA тестового сервера и порт
 */
export const adminSmtp = (options: SmtpOptions = {}): SmtpFactory => ({
  mailer: (settings) => smtpMailer(settings, { ...options, origin: 'admin' }),
  diagnose: (settings, mail) =>
    diagnoseSmtp(settings, mail, { timeouts: ADMIN_CHECK_TIMEOUTS, ...options, origin: 'admin' }),
})
