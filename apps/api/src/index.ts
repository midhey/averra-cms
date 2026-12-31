import { mkdirSync, readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import {
  SEARCH_FRAME_PATH,
  SEARCH_INDEX_FILE,
  SITE_CSP_FILE,
  setupZodMessages,
} from '@averra/schema'
import { serve } from '@hono/node-server'
import { createApp } from './app'
import { createAuth } from './auth/auth'
import { serverFetch } from './client-ip'
import { loadConfig, parseApiArgs } from './config'
import { aesGcmSecretBox } from './crypto/aes-gcm'
import { createDb, dbTargetOf } from './db/client'
import { DbLockedError, lockDb } from './db/lock'
import { migrateDb } from './db/migrate'
import { seedDevOwner } from './db/seed'
import { prepareInstallationSite } from './installation-site'
import { errorForLog } from './log-error'
import { mailSources } from './mail/create-mailer'
import { localLinkWarning } from './mail/link-warning'
import { describeMailer } from './mail/mailer'
import { createMailRuntime } from './mail/runtime'
import { adminSmtp } from './mail/smtp-mailer'
import { startMailWorker } from './mail/worker'
import { diskStorage } from './media/disk-storage'
import { sharpIcons } from './media/sharp-favicon'
import { sharpProcessor } from './media/sharp-processor'
import { mediaKey } from './media/storage'
import { deriveAccountSecret } from './modules/accounts/auth'
import { createCabinet } from './modules/cabinet/service'
import { invitationsRepo } from './modules/invitations/repo'
import { leadsRepo } from './modules/leads/repo'
import { learnAudioRepo } from './modules/learn/audio-repo'
import { startLearnVoice } from './modules/learn/audio-server'
import { learnPaymentsService } from './modules/learn/payments'
import { learnProgressRepo } from './modules/learn/progress-repo'
import { startRefundWatch } from './modules/learn/refund-watch'
import { createLearnAuth, learnAccountAddon } from './modules/learn/student-auth'
import { restoreRecordTemplates } from './modules/records/types-repo'
import type { SearchSource } from './modules/search/routes'
import { findMediaFiles } from './modules/shared/media-library'
import { sitesRepo } from './modules/sites/repo'
import { collectStatus } from './modules/status/service'
import { cleanupSessions } from './modules/users/repo'
import { createChannels } from './notifications/channels'
import { type NotificationDeps, notifyDepsOf } from './notifications/deps'
import { probePublicHttps, publicTargets } from './notifications/public-probe'
import { runPublicWatch } from './notifications/public-watch'
import { notificationSettingsRepo } from './notifications/settings'
import { telegramBinder } from './notifications/telegram/binder'
import { botApi } from './notifications/telegram/bot-api'
import {
  failedBuilds,
  installationLabel,
  lastMailSentAt,
  serviceSignals,
  startServiceWatch,
} from './notifications/watch'
import { startNotificationWorker } from './notifications/worker'
import { sharpOgCards } from './og/sharp-og'
import type { PaymentProvider } from './payments/provider'
import { yookassaProvider } from './payments/yookassa'
import {
  installationAccountFrame,
  installationNotFoundPage,
  installationSearch,
} from './publish/installation-link'
import { publishedSite } from './publish/published-site'
import { createPublishQueue } from './publish/queue'
import { siteReleases } from './publish/releases'
import { defaultRendererDir, rendererProcess } from './publish/renderer'
import { releaseOutdated, staticSiteBuilder } from './publish/site-builder'
import { SHUTDOWN_DEADLINE_MS, shutdownApi } from './shutdown'
import { diskTargets, hostStatus } from './status/host'
import { voiceHost } from './voice/client'

setupZodMessages()
// --dev включает учебный режим (см. isLocalDev в config.ts). Его ставят только скрипт dev
// и e2e: без флага API не стартует на учебном секрете, даже если переменных нет вовсе
const args = parseApiArgs()
if (!args.success) {
  // Как ошибки конфига: короткое сообщение и код 1, без стека
  console.error(args.error)
  process.exit(1)
}
const config = loadConfig({ dev: args.dev })

// База: PostgreSQL по DATABASE_URL (сервер) или встроенный PGlite в PGLITE_DIR (разработка)
const target = dbTargetOf(config)
if (target.kind === 'pglite' && target.dataDir) {
  const dataDir = target.dataDir
  mkdirSync(dataDir, { recursive: true })
  // Замок нужен только встроенной базе: PostgreSQL сам держит много соединений и процессов
  const unlock = await lockDb(dataDir, { waitMs: 5000 }).catch((error: unknown) => {
    if (!(error instanceof DbLockedError)) throw error
    console.error(
      `База ${dataDir} уже открыта процессом ${error.pid ?? '(неизвестно)'}. ` +
        'Встроенная база не выдерживает два процесса сразу: останови второй API или команду.\n' +
        error.hint,
    )
    process.exit(1)
  })
  // Замок снимается при любом выходе, в том числе по ошибке старта
  process.on('exit', unlock)
}
const { db, close } = createDb(target)
console.log(
  target.kind === 'postgres'
    ? 'База: PostgreSQL (DATABASE_URL)'
    : `База: PGlite в ${target.dataDir}`,
)
await migrateDb(db)
await restoreRecordTemplates(db)

// Куда подключается SMTP из админки вместо 465 и 587: DEV_SMTP_CONNECT_PORT, только в учебном
// режиме (config.ts) — тестовый SMTP e2e слушает свободный порт
const devSmtpPort = config.smtpConnectPort

// Почта: окружение (SMTP_* или MAIL_TRANSPORT) главнее настроек SMTP из админки, без обоих —
// файловый ящик в учебном режиме или выключена (src/mail/runtime.ts). Пароль SMTP из админки
// лежит в базе зашифрованным ключом MAIL_ENCRYPTION_KEY; нет ключа — SMTP в админке только
// для чтения. Обработчик очереди в этом же процессе берёт провайдера перед каждым письмом:
// настройки меняются без перезапуска. Выключена почта — обработчик писем не шлёт, а только чистит
// очередь. Обработчик запускается до Better Auth: письмо сброса пароля будит его сразу
const mail = createMailRuntime({
  db,
  ...mailSources(config.mail),
  secretBox: config.mailEncryptionKey ? aesGcmSecretBox(config.mailEncryptionKey) : undefined,
  keyKind: config.mailKeyKind,
  smtp: adminSmtp(devSmtpPort === undefined ? {} : { connectPort: () => devSmtpPort }),
  // Ошибка базы — через errorForLog: в ней бывают параметры запроса (log-error.ts)
  logError: (message, error) => console.error(message, errorForLog(error)),
})
await mail.reload()
const mailSettings = {
  maxAttempts: config.mail.maxAttempts,
  retentionDays: config.mail.retentionDays,
}
const accountSecret = await deriveAccountSecret(config.AUTH_SECRET)
// Рамки кабинета и поиска собирает рендерер вместе с сайтом. В разработке сборки нет — берём их у
// dev-сервера сайта; он не запущен — кабинет откроется в простой рамке, а поиска не будет
const { PUBLISH_DIR, SITE_URL } = config
const devSiteFile = async (path: string) => {
  const response = await fetch(new URL(path, SITE_URL)).catch(() => undefined)
  return response?.ok ? response.text() : undefined
}
const accountFrame = PUBLISH_DIR
  ? installationAccountFrame(PUBLISH_DIR)
  : config.loopbackOnly && SITE_URL
    ? () => devSiteFile('/_averra/account/')
    : undefined
const searchSource: SearchSource | undefined = PUBLISH_DIR
  ? installationSearch(PUBLISH_DIR)
  : config.loopbackOnly && SITE_URL
    ? async () => ({
        version: undefined,
        read: async () => {
          const frame = await devSiteFile(`/${SEARCH_FRAME_PATH}/`)
          if (frame === undefined) return undefined
          const [csp, index] = await Promise.all([
            devSiteFile(`/${SITE_CSP_FILE}`),
            devSiteFile(`/${SEARCH_INDEX_FILE}`),
          ])
          return { frame, csp, index }
        },
      })
    : undefined
const cabinet = config.SITE_URL
  ? createCabinet(db, {
      origin: new URL(config.SITE_URL).origin,
      secret: accountSecret,
      secretBox: mail.secretBox,
      addons: [learnAccountAddon],
    })
  : undefined
const learnAuth =
  config.LEARN_ENABLED && config.learnLoginUrl
    ? createLearnAuth(db, {
        origin: new URL(config.learnLoginUrl).origin,
        loginUrl: config.learnLoginUrl,
        secure: config.learnLoginUrl.startsWith('https:'),
        secret: accountSecret,
        secretBox: mail.secretBox,
      })
    : undefined
const storage = diskStorage(config.MEDIA_DIR)
const learnAudio = config.LEARN_ENABLED ? learnAudioRepo(db, storage) : undefined
// Закрытые приглашения (в них адрес человека) живут столько же, сколько письма, а заявки —
// столько, сколько задано у их сайта (lead_retention_days)
const mailWorker = startMailWorker({
  db,
  mailer: mail.mailer,
  // Секреты писем в очереди (ссылки, коды) зашифрованы этим ключом: открываются перед отправкой
  secretBox: mail.secretBox,
  ...mailSettings,
  log: console.log,
  cleanupAlso: [
    { what: 'приглашения', run: (before) => invitationsRepo(db).cleanup(before) },
    { what: 'просроченные сессии админки', run: (_before, now) => cleanupSessions(db, now) },
    { what: 'заявки', run: (_before, now) => leadsRepo(db).cleanup(now) },
    // После выключения кабинета сроки хранения уже полученных данных продолжают действовать.
    {
      what: 'попытки, коды и сессии учеников',
      run: (_before, now) =>
        learnProgressRepo(db, config.LEARN_ATTEMPT_RETENTION_DAYS).cleanup(now),
    },
    // Последней: сбой одного шага не даёт идти следующим
    { what: 'ненужные записи озвучки', run: async (_before, now) => learnAudio?.cleanup(now) ?? 0 },
  ],
})
const mailStatus = mail.status()
const mailSourceNote = { env: 'окружение', database: 'настройки из админки', none: 'по умолчанию' }
console.log(
  mailStatus.enabled
    ? `Почта (${mailSourceNote[mail.source()]}): ${describeMailer(mailStatus.provider)}`
    : mailStatus.reason,
)
// Ссылки из писем по SMTP ведут на localhost — забытый ADMIN_URL. Не отказ, а предупреждение:
// в pnpm dev так бывает нарочно (mail/link-warning.ts). Его же показывает страница «Почта»
const linkWarning = localLinkWarning(config.ADMIN_URL, mailStatus)
if (linkWarning) console.warn(linkWarning)
// Окружение решило почту само — SMTP из админки не действует, и ключ ему не нужен
if (config.mailKeyKind === 'dev' && !config.mail.fromEnv) {
  console.log(
    'Пароль SMTP из админки шифруется учебным ключом из репозитория (pnpm dev): настоящий пароль от почты здесь не вводи',
  )
}
if (devSmtpPort !== undefined && !config.mail.fromEnv) {
  console.log(
    `SMTP из админки подключается к порту ${devSmtpPort} вместо 465 и 587 (DEV_SMTP_CONNECT_PORT, только для разработки и e2e)`,
  )
}

const auth = createAuth({
  db,
  secret: config.AUTH_SECRET,
  baseURL: config.API_URL,
  adminUrl: config.ADMIN_URL,
  secureCookies: config.secureCookies,
  onMailQueued: () => mailWorker.wake(),
  // Ссылка сброса лежит в очереди зашифрованной, пока письмо ждёт
  secretBox: mail.secretBox,
})

if (config.devSeed) {
  const owner = await seedDevOwner(db, auth, config.devOwner)
  if (owner === 'created') console.log(`Создан владелец для разработки: ${config.devOwner?.email}`)
  if (owner === 'missing') {
    console.log(
      'В базе нет пользователей. Задай DEV_OWNER_EMAIL и DEV_OWNER_PASSWORD в apps/api/.env ' +
        'или создай владельца: pnpm user:create --email … --name …',
    )
  }
}

// Одна установка — один сайт: при первом запуске API создаёт его сам, в учебном режиме это
// демо-сайт; ссылка main в PUBLISH_DIR ведёт на него (installation-site.ts)
const sites = sitesRepo(db)
const { site: installationSite, lines: siteLines } = await prepareInstallationSite(db, config)
for (const line of siteLines) console.log(line)

// Публикация на сервере: после «Опубликовать» API собирает сайт отдельным процессом
// Astro в новую папку релиза в PUBLISH_DIR и подменяет ею текущую. Без PUBLISH_DIR — выключена
const icons = sharpIcons()
const ogCards = sharpOgCards()
const publishDir = config.PUBLISH_DIR
const publishQueue = publishDir
  ? createPublishQueue({
      db,
      log: console.log,
      // Ждущие сборки, заведённые командами сервера (импорт шаблона), берутся за секунды
      pollMs: 5000,
      releaseOf: (siteId, buildId) => siteReleases(join(publishDir, siteId)).madeBy(buildId),
      build: staticSiteBuilder({
        publishDir,
        keepReleases: config.PUBLISH_KEEP_RELEASES,
        storage,
        images: {
          card: ogCards.published,
          icon: ({ siteId, ...key }) =>
            icons(key, async () => {
              const files = await findMediaFiles(db, key.mediaId)
              if (!files || files.siteId !== siteId) return undefined
              return storage.get(mediaKey(siteId, files.id, files.originalFile))
            }),
        },
        log: console.log,
        render: rendererProcess({
          rendererDir: config.RENDERER_DIR ?? defaultRendererDir(),
          // Сборщик берёт снимок сайта у этого же API напрямую, мимо прокси
          apiUrl: `http://127.0.0.1:${config.PORT}`,
          cacheDir: join(publishDir, '.cache'),
          timeoutMs: config.PUBLISH_TIMEOUT_SECONDS * 1000,
          maxMemoryMb: config.PUBLISH_MAX_MEMORY_MB,
        }),
      }),
    })
  : undefined

// Сборки, прерванные прошлым перезапуском, помечаются до serve(): иначе публикация, пришедшая
// раньше этой пометки, начала бы сборку, которую сочли бы прерванной (publish/queue.ts)
const interruptedSites = publishQueue ? await publishQueue.markInterrupted() : []

// Уведомления (src/notifications): каналы «Почта» (поверх очереди писем) и «Telegram» (Bot API
// напрямую или через прокси). Обработчик очереди уведомлений — в этом же процессе, как у писем;
// привязка чатов опрашивает Telegram, только пока есть живые коды; наблюдение за состоянием раз
// в 5 минут шлёт служебные уведомления на переходах (бэкап, диск, сборка, почта)
const telegram = botApi({ baseUrl: config.telegramApiUrl })
const channels = createChannels({ telegram })
const mailDeps = {
  runtime: mail,
  settings: mailSettings,
  wake: (force?: boolean) => mailWorker.wake(force),
}
const notificationWorker = startNotificationWorker({
  db,
  channels,
  secretBox: mail.secretBox,
  readiness: () => notifyDepsOf(mailDeps, notifications).readiness,
  maxAttempts: config.mail.maxAttempts,
  retentionDays: config.mail.retentionDays,
  log: console.log,
  cleanupAlso: [
    {
      what: 'коды привязки чатов',
      run: (now) =>
        notificationSettingsRepo(db).cleanupLinkCodes(
          new Date(now.getTime() - 24 * 60 * 60 * 1000),
        ),
    },
  ],
})
const binder = telegramBinder({
  db,
  deps: () => notifyDepsOf(mailDeps, notifications),
  telegram,
  log: console.log,
})
const notifications: NotificationDeps = {
  channels,
  telegram,
  wake: (resetPauses) => notificationWorker.wake(resetPauses),
  bind: () => binder.wake(),
  bindProblem: () => binder.problem(),
}
// Код привязки, выданный до перезапуска, ещё жив: опрос возобновляется сам
binder.wake()
const host = hostStatus({
  stateDir: config.STATE_DIR,
  requestsDir: config.REQUESTS_DIR,
  disks: diskTargets(config),
  dbExternal: config.DATABASE_EXTERNAL,
})
const publicCheckTargets = publicTargets(config)
const serviceWatch = startServiceWatch({
  db,
  deps: () => notifyDepsOf(mailDeps, notifications),
  read: async () => {
    const site = await sites.installationSite()
    const context = {
      installation: installationLabel(site?.name ?? installationSite.name, config.SITE_URL),
      adminUrl: config.ADMIN_URL,
    }
    const { queued } = await runPublicWatch({
      db,
      deps: notifyDepsOf(mailDeps, notifications),
      targets: publicCheckTargets,
      probe: probePublicHttps,
      context,
      onFailure: ({ key }) => console.log(`Публичная проверка «${key}» не сохранена, повторим`),
    })
    if (queued > 0) {
      mailWorker.wake()
      notificationWorker.wake()
    }
    const state = mail.status()
    const facts = await collectStatus(db, {
      version: config.AVERRA_VERSION,
      host,
      publishEnabled: publishQueue !== undefined,
      mail: state.enabled ? { enabled: true, reason: null } : state,
    })
    // База не ответила — ничего не знаем: круг пропускается, а не «все проблемы ушли»
    if (!facts.db.up) return undefined
    return serviceSignals(
      facts,
      await failedBuilds(db),
      context,
      new Date(),
      await lastMailSentAt(db),
    )
  },
  onQueued: () => {
    mailWorker.wake()
    notificationWorker.wake()
  },
  log: console.log,
})

// Голос на сервере: контейнер voice записывает фразы, пока в админке выбран «Сервер» или «Оба»
const learnVoice =
  learnAudio &&
  startLearnVoice({
    audio: learnAudio,
    host: voiceHost({ url: config.VOICE_URL, diskPath: config.MEDIA_DIR }),
    log: console.log,
  })

export function serveApi(
  paymentProvider: PaymentProvider | undefined = config.learnPayment &&
    yookassaProvider(config.learnPayment),
) {
  const app = createApp({
    db,
    auth,
    trustedOrigins: [config.ADMIN_URL, config.API_URL],
    log: console.log,
    storage,
    images: sharpProcessor(),
    icons,
    ogCards,
    mediaMaxBytes: config.MEDIA_MAX_BYTES,
    mail: mailDeps,
    notifications,
    adminUrl: config.ADMIN_URL,
    siteUrl: config.SITE_URL,
    learnEnabled: config.LEARN_ENABLED,
    learnVoiceConnector: config.LEARN_ENABLED
      ? readFileSync(
          new URL('./modules/learn/voice-connector/averra-voice.mjs', import.meta.url),
          'utf8',
        )
      : undefined,
    learnAudio,
    learnVoice,
    learnAppUrl: config.learnLoginUrl && new URL('./', config.learnLoginUrl).href,
    learnAuth,
    cabinet,
    accountFrame,
    searchSource,
    paymentProvider,
    learnAttemptRetentionDays: config.LEARN_ATTEMPT_RETENTION_DAYS,
    publisher: publishQueue,
    published: config.PUBLISH_DIR ? publishedSite(config.PUBLISH_DIR) : undefined,
    notFoundPage: config.PUBLISH_DIR ? installationNotFoundPage(config.PUBLISH_DIR) : undefined,
    version: config.AVERRA_VERSION,
    // Состояние установки: итоги бэкапов и обновлений от deploy/averra.sh и место на дисках
    host,
  })

  // Возвраты, которые кабинет начал сам: провайдер мог не ответить или завершить их позже
  const refundWatch =
    config.LEARN_ENABLED && paymentProvider
      ? startRefundWatch({
          check: learnPaymentsService(db, paymentProvider, {
            wake: () => mailWorker.wake(),
            adminUrl: config.ADMIN_URL,
            log: console.log,
          }).checkRefunds,
        })
      : undefined

  const server = serve(
    {
      fetch: serverFetch(app, {
        trustProxy: config.TRUST_PROXY,
        loopbackOnly: config.loopbackOnly,
      }),
      port: config.PORT,
    },
    (info) => {
      console.log(`API: http://localhost:${info.port}/api/health`)
      if (publishQueue && config.PUBLISH_DIR) {
        const publishDir = config.PUBLISH_DIR
        console.log(`Публикация на сервере: сайты собираются в ${publishDir}`)
        // Сборщик ходит в этот API, поэтому очередь оживает, когда сервер уже слушает порт.
        // Прерванные перезапуском сборки и опубликованные сайты без текущей версии на диске
        // (свежая установка, потерянный том) или с версией, собранной до нынешнего формата
        // релиза (после обновления Averra), собираются заново
        void (async () => {
          const published = await sites.sitesWithPublishedPages()
          const missing: string[] = []
          for (const siteId of published) {
            if (await releaseOutdated(publishDir, siteId)) missing.push(siteId)
          }
          await publishQueue.resume(interruptedSites, missing)
        })().catch((error: unknown) =>
          console.error('Не удалось возобновить сборки сайтов:', errorForLog(error)),
        )
      }
      if (config.loopbackOnly) {
        console.log(
          'Учебный режим (--dev, учебный секрет AUTH_SECRET): только для разработки. ' +
            'API отвечает лишь на запросы к localhost с этого компьютера',
        )
      }
    },
  )

  let shuttingDown = false

  async function shutdown() {
    // Второй Ctrl+C, пока API ждёт обработчик писем, — выйти сразу. Письмо, которое отправлялось,
    // останется «отправляется» и после аренды уйдёт снова (см. outbox.ts)
    if (shuttingDown) {
      console.log('Выход без ожидания отправки письма')
      process.exit(1)
    }
    shuttingDown = true
    if (mailWorker.busy()) {
      console.log(
        `API дожидается письма, которое уже отправляется (не дольше ${SHUTDOWN_DEADLINE_MS / 1000} с). ` +
          'Ctrl+C ещё раз — выйти сразу',
      )
    }
    const clean = await shutdownApi({
      server: server as Server,
      workers: [
        // Идущая сборка сайта прерывается и соберётся заново при следующем старте (publish/queue.ts)
        ['сборка сайта', async () => publishQueue?.stop()],
        ['озвучка', async () => learnVoice?.stop()],
        ['возвраты', async () => refundWatch?.stop()],
        ['наблюдение за состоянием', serviceWatch.stop],
        ['привязка Telegram', binder.stop],
        ['уведомления', notificationWorker.stop],
        ['письма', mailWorker.stop],
      ],
      close: async () => {
        await mail.close()
        await close()
      },
      log: console.log,
    })
    process.exit(clean ? 0 : 1)
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  return server
}

if (import.meta.main) serveApi()
