import { learnAttemptRetentionDays } from '@averra/schema'
import { sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { logger } from 'hono/logger'
import { type Auth, RESET_PASSWORD_REQUESTS_PER_IP, RESET_REQUESTS_PER_IP } from './auth/auth'
import { createPasswordConfirmation } from './auth/confirm-password'
import { type AuthEnv, authenticate } from './auth/middleware'
import type { Db } from './db/client'
import { errorForLog } from './log-error'
import { dailyMailLimits } from './mail/daily-limits'
import type { IconRenderer } from './media/favicon'
import type { ImageProcessor } from './media/processor'
import type { MediaStorage } from './media/storage'
import { createLoginCodeGate } from './modules/accounts/limits'
import { authRoutes } from './modules/auth/routes'
import { buildsRoutes } from './modules/builds/routes'
import { cabinetAdminRoutes } from './modules/cabinet/admin-routes'
import { cabinetRoutes } from './modules/cabinet/routes'
import type { Cabinet } from './modules/cabinet/service'
import { customBlocksRoutes } from './modules/custom-blocks/routes'
import { exportRoutes, type PublishedSite } from './modules/export/routes'
import { footerRoutes } from './modules/footer/routes'
import { headerRoutes } from './modules/header/routes'
import { invitationsRoutes, siteInvitationsRoutes } from './modules/invitations/routes'
import { formsRoutes, type LeadLimits } from './modules/leads/public-routes'
import { leadsRoutes } from './modules/leads/routes'
import { learnAdminOverviewRoutes } from './modules/learn/admin-overview'
import { learnAdminSalesRoutes } from './modules/learn/admin-sales'
import { learnAdminStudentRoutes } from './modules/learn/admin-students'
import { revokeLearnPairings } from './modules/learn/audio-pairing'
import { type LearnAudioRepo, learnAudioRepo } from './modules/learn/audio-repo'
import { learnAudioPublicRoutes, learnAudioSiteRoutes } from './modules/learn/audio-routes'
import type { LearnVoice } from './modules/learn/audio-server'
import { learnForSite } from './modules/learn/landing'
import { learnMediaPlaces } from './modules/learn/media-places'
import { learnPaymentRoutes } from './modules/learn/payment-routes'
import { learnPaymentsService } from './modules/learn/payments'
import { learnReferenceRoutes } from './modules/learn/reference-routes'
import { learnAdminRoutes, learnAppRoutes } from './modules/learn/routes'
import type { LearnAuth } from './modules/learn/student-auth'
import { learnStudentRoutes } from './modules/learn/student-routes'
import { type MailDeps, mailRoutes } from './modules/mail/routes'
import { mailTemplateRoutes } from './modules/mail/template-routes'
import { mediaFilesRoutes, mediaRoutes } from './modules/media/routes'
import { membersRoutes } from './modules/members/routes'
import { notificationsRoutes, siteNotificationsRoutes } from './modules/notifications/routes'
import { ogRoutes } from './modules/og/routes'
import { previewLinksRoutes, publicPreviewRoutes } from './modules/preview/routes'
import { profileRoutes } from './modules/profile/routes'
import { recordsRoutes, recordTypesRoutes } from './modules/records/routes'
import { revisionsRoutes } from './modules/revisions/routes'
import { type SearchSource, searchRoutes } from './modules/search/routes'
import { iconsRoutes } from './modules/settings/icons'
import { settingsRoutes } from './modules/settings/routes'
import { FALLBACK_PREFIX, type ReleaseNotFoundPage, siteRoutes } from './modules/site/routes'
import { siteScriptRoutes } from './modules/site-script/routes'
import { sitesRepo } from './modules/sites/repo'
import { sitesRoutes } from './modules/sites/routes'
import { statusRoutes } from './modules/status/routes'
import { type HostStatus, noHostStatus } from './modules/status/service'
import { themeRoutes } from './modules/theme/routes'
import { tokensRoutes } from './modules/tokens/routes'
import { type NotificationDeps, notifyDepsOf } from './notifications/deps'
import type { OgCardRenderers } from './og/card'
import type { PaymentProvider } from './payments/provider'
import { YOOKASSA } from './payments/yookassa'
import type { SitePublisher } from './publish/queue'
import { createRateLimiter } from './rate-limit'

// Здесь не импортируем Node API (fs, process и т.п.): админка читает типы этого файла.
// Всё платформенное создаётся в index.ts и приходит через deps
export type AppDeps = {
  db: Db
  auth: Auth
  /** Откуда принимаем изменяющие запросы с cookie: адреса админки и самого API */
  trustedOrigins: readonly string[]
  log: (message: string) => void
  /** Где лежат файлы медиатеки: папка на диске, потом S3 */
  storage: MediaStorage
  /** Проверка и нарезка картинок (sharp) */
  images: ImageProcessor
  /** Самый большой файл медиатеки в байтах */
  mediaMaxBytes: number
  /** Набор иконок сайта из картинки медиатеки (sharp, с кешем): favicon.ico, PNG для манифеста */
  icons: IconRenderer
  /**
   * Карточки для соцсетей из заголовка страницы (sharp и Golos Text): опубликованные и
   * предпросмотр — с раздельными кешами и общей очередью
   */
  ogCards: OgCardRenderers
  /**
   * Почта: почта процесса (состояние без секретов, настройки SMTP из админки, проверка
   * подключения) и очередь. Провайдера берёт обработчик очереди (index.ts)
   */
  mail: MailDeps
  /**
   * Уведомления: каналы (почта, Telegram), HTTP-клиент Telegram и как разбудить обработчики
   * очереди уведомлений и привязки чатов (index.ts)
   */
  notifications: NotificationDeps
  /** Адрес админки: из него собираются ссылки в письмах (приглашение, сброс пароля) */
  adminUrl: string
  /**
   * Адрес опубликованного сайта (SITE_URL): его домен админка показывает в панели. Нет — не знаем
   */
  siteUrl?: string
  learnEnabled?: boolean
  learnAppUrl?: string
  learnAuth?: LearnAuth
  /** Личный кабинет сайта. Нет адреса сайта (SITE_URL) — нет и кабинета */
  cabinet?: Cabinet | undefined
  /** Рамка кабинета из текущей версии сайта: шапка, подвал и тема клиента */
  accountFrame?: (() => Promise<string | undefined>) | undefined
  /** Рамка и указатель поиска из текущей версии сайта */
  searchSource?: SearchSource | undefined
  paymentProvider?: PaymentProvider
  learnAttemptRetentionDays?: number
  /**
   * Через сколько миллисекунд, не раньше, отвечать на «Забыли пароль?»: по времени ответа
   * не должно быть видно, есть ли такой адрес. По умолчанию 300
   */
  resetResponseMs?: number
  /** Лимиты приёма заявок с форм: по умолчанию LEAD_LIMITS, тесты ставят свои */
  leadLimits?: LeadLimits
  /**
   * Сборка сайта на сервере после публикации: очередь из src/publish/queue.ts.
   * Нет (разработка, PUBLISH_DIR не задан) — публикация только меняет базу
   */
  publisher?: SitePublisher
  /**
   * Опубликованные сайты на диске — для выгрузки статическим архивом. Есть, когда задан
   * PUBLISH_DIR, вместе с publisher
   */
  published?: PublishedSite
  /**
   * Страница 404 текущей версии сайта на сервере (PUBLISH_DIR/main/current/404.html) с CSP той же
   * версии: её отдаёт API на адреса домена сайта, где нет файла и нет редиректа. Есть вместе с
   * publisher
   */
  notFoundPage?: () => Promise<ReleaseNotFoundPage | undefined>
  /** Версия установки (AVERRA_VERSION из образа). По умолчанию dev */
  version?: string
  /** Исходник коннектора озвучки, который скачивает владелец */
  learnVoiceConnector?: string
  /** Очередь озвучки с бронями: одна на процесс, её делят маршруты и генерация на сервере */
  learnAudio?: LearnAudioRepo
  /** Генерация голоса на сервере (контейнер voice) */
  learnVoice?: LearnVoice
  /**
   * Сведения с сервера для состояния установки: итоги бэкапов, обновлений и проверки новой версии
   * из папки состояния (deploy/averra.sh), место на диске и папка заявок на обновление. Нет — ни
   * бэкапов, ни дисков, ни обновления из админки (разработка)
   */
  host?: HostStatus
}

/** Запросов сброса пароля на один адрес: не больше трёх за 15 минут */
const RESET_REQUESTS_PER_EMAIL = { max: 3, windowMs: 15 * 60 * 1000 } as const

/**
 * Строка журнала запросов без строки запроса: в параметрах бывают почта и имя (поиск учеников
 * и заявок, ?q=…) — персональные данные в журнал не пишем (152-ФЗ). Путь остаётся: по нему
 * видно, что за запрос. Логгер Hono пишет «<-- GET /путь?запрос» и «--> GET /путь?запрос 200 5ms»,
 * пробелов в адресе нет — запрос кончается на первом пробеле или в конце строки
 */
export const withoutQueryString = (line: string) => line.replace(/\?\S*/, '')

export function createApp(deps: AppDeps) {
  const { db, auth, trustedOrigins, log, mail, adminUrl, notifications } = deps
  const learnAppUrl = deps.learnEnabled ? deps.learnAppUrl : undefined
  // Модули сайта не импортируют Learn: что им от него нужно, передаётся здесь
  const learnSite = learnForSite(db, learnAppUrl)
  const paymentProvider = deps.paymentProvider ?? YOOKASSA
  // Свои на каждый экземпляр API: глобального состояния нет, тесты не делят счётчики.
  // По IP — то же правило, что у Better Auth, но проверяется раньше счётчика адресов
  const resetLimits = {
    byIp: createRateLimiter({
      max: RESET_REQUESTS_PER_IP.max,
      windowMs: RESET_REQUESTS_PER_IP.window * 1000,
    }),
    byEmail: createRateLimiter(RESET_REQUESTS_PER_EMAIL),
    byPasswordIp: createRateLimiter({
      max: RESET_PASSWORD_REQUESTS_PER_IP.max,
      windowMs: RESET_PASSWORD_REQUESTS_PER_IP.window * 1000,
    }),
  }
  const requestCode = createLoginCodeGate(db, {
    onDayLimit: (limit, now) =>
      log(
        `[${now.toISOString()}] Вход на сайт: исчерпан суточный предел кодов входа ` +
          `(${limit.max} писем${limit === dailyMailLimits.loginCodes ? '' : ' на новые адреса'}), ` +
          'новые коды не отправляются. Похоже на рассылку на чужие адреса: проверьте запросы ' +
          '/api/account/code и /api/learn/app/auth/request',
      ),
  })
  // Один счётчик неудач на все пути, которыми вошедший проверяет свой пароль по HTTP:
  // повторный пароль для настроек почты и смена пароля. Двух счётчиков хватило бы на вдвое
  // больший перебор
  const passwords = createPasswordConfirmation(auth)
  const recordDeps = {
    db,
    siteUrl: deps.siteUrl,
    learnEnabled: deps.learnEnabled,
    learn: learnSite,
    publisher: deps.publisher,
    log,
  }
  const app = new Hono<AuthEnv>()
    // Адреса сайта без файла (fallback) — не построчно: туда идут /favicon.ico и сканеры
    // (/wp-login.php…) со всего интернета, и лог API утонул бы в них. Это не события API
    .use(
      logger((line) => {
        // Секрет предпросмотра находится в пути: в журнал запросов он попадать не должен
        if (line.includes(` ${FALLBACK_PREFIX}/`) || line.includes('/api/preview/')) return
        log(withoutQueryString(line))
      }),
    )
    .basePath('/api')
    // Закрыто всё, кроме короткого списка в auth/middleware.ts
    .use(
      authenticate({
        db,
        auth,
        trustedOrigins,
        learnEnabled: deps.learnEnabled,
        learnPaymentNotification: `/api/learn/app/payments/notify/${paymentProvider.id}`,
      }),
    )
    .get('/health', (c) => c.json({ status: 'ok' } as const))
    .route('/preview', publicPreviewRoutes({ db, siteUrl: deps.siteUrl, learn: learnSite }))
    .route('/sites/:siteId/preview-links', previewLinksRoutes({ db, adminUrl }))
    .get('/health/ready', async (c) => {
      try {
        await db.execute(sql`select 1`)
        return c.json({ status: 'ok', db: 'up' } as const)
      } catch {
        return c.json({ status: 'error', db: 'down' } as const, 503)
      }
    })
    .route(
      '/',
      authRoutes({
        auth,
        mail,
        passwords,
        trustedOrigins,
        resetLimits,
        resetResponseMs: deps.resetResponseMs ?? 300,
      }),
    )
    // Свой профиль: имя и входы на других устройствах (modules/profile)
    .route('/me', profileRoutes({ db, auth }))
    // Сайт установки без id в адресе: одна установка — один сайт (modules/site)
    .route(
      '/site',
      siteRoutes({ db, siteUrl: deps.siteUrl, learn: learnSite, notFoundPage: deps.notFoundPage }),
    )
    .route(
      '/sites',
      sitesRoutes({
        db,
        publisher: deps.publisher,
        log,
        siteUrl: deps.siteUrl,
        learnEnabled: deps.learnEnabled,
        learnAppUrl,
        learn: learnSite,
        smtpReady: () => {
          const state = mail.runtime.status()
          return state.enabled && state.provider.kind === 'smtp'
        },
      }),
    )
    // SEO и настройки сайта — владельцу и администратору сайта; иконки сайта открыты: их берёт
    // рендерер (modules/settings)
    .route(
      '/sites/:siteId/settings',
      settingsRoutes({
        db,
        siteUrl: deps.siteUrl,
        publisher: deps.publisher,
        log,
        storage: deps.storage,
        icons: deps.icons,
        notify: () => notifyDepsOf(mail, notifications),
      }),
    )
    // Тема сайта: черновик и публикация (modules/theme)
    .route('/sites/:siteId/theme', themeRoutes({ db, publisher: deps.publisher, log }))
    // Шапка сайта и меню: черновик и публикация (modules/header)
    .route(
      '/sites/:siteId/header',
      headerRoutes({ db, learn: learnSite, publisher: deps.publisher, log }),
    )
    // Подвал сайта: черновик и публикация (modules/footer)
    .route('/sites/:siteId/footer', footerRoutes({ db, publisher: deps.publisher, log }))
    .route(
      '/sites/:siteId/custom-blocks',
      customBlocksRoutes({ db, publisher: deps.publisher, log }),
    )
    // Свой JS на весь сайт и домены для CSP: черновик и публикация (modules/site-script)
    .route('/sites/:siteId/script', siteScriptRoutes({ db, publisher: deps.publisher, log }))
    .route('/sites/:siteId/icons', iconsRoutes({ db, storage: deps.storage, icons: deps.icons }))
    // Карточка из заголовка для соцсетей: открытая — сборке сайта, предпросмотр — админке
    .route('/sites/:siteId', ogRoutes({ db, siteUrl: deps.siteUrl, cards: deps.ogCards }))
    .route('/sites/:siteId/build', buildsRoutes({ db, publisher: deps.publisher }))
    .route('/sites/:siteId/pages/:slug/revisions', revisionsRoutes({ db }))
    // Услуги, портфолио и свои типы: настройки типа и сами записи (modules/records)
    .route('/sites/:siteId/record-types', recordTypesRoutes(recordDeps))
    .route('/sites/:siteId/records', recordsRoutes(recordDeps))
    .route(
      '/sites/:siteId/media',
      mediaRoutes({ ...deps, maxBytes: deps.mediaMaxBytes, places: learnMediaPlaces }),
    )
    .route('/media', mediaFilesRoutes(deps))
    .route('/sites/:siteId/invitations', siteInvitationsRoutes({ db, mail, adminUrl }))
    .route('/invitations', invitationsRoutes({ db, auth }))
    // Участники сайта: роль, отключение, передача владения, отвязка их получателей заявок
    // (modules/members)
    .route(
      '/sites/:siteId/members',
      membersRoutes({
        db,
        notify: () => notifyDepsOf(mail, notifications),
        revokeAlso: revokeLearnPairings,
      }),
    )
    .route('/sites/:siteId/mail-templates', mailTemplateRoutes(db, 'site', deps.learnEnabled))
    .route('/mail', mailRoutes({ db, mail, passwords, log, adminUrl }))
    // Токены API для MCP: выпуск, права, отзыв — только владельцу (modules/tokens)
    .route('/tokens', tokensRoutes({ db }))
    .route('/sites/:siteId/leads', leadsRoutes({ db, mail, notifications }))
    .route('/sites/:siteId/cabinet', cabinetAdminRoutes({ db, siteUrl: deps.siteUrl, mail }))
    // Уведомления: каналы и служебные события — владельцу, получатели заявок — владельцу и
    // администратору сайта
    .route('/notifications', notificationsRoutes({ db, mail, notifications, passwords, log }))
    .route(
      '/sites/:siteId/notifications',
      siteNotificationsRoutes({ db, mail, notifications, passwords, log }),
    )
    .route(
      '/sites/:siteId/export',
      exportRoutes({
        db,
        storage: deps.storage,
        version: deps.version ?? 'dev',
        published: deps.published,
        siteUrl: deps.siteUrl,
      }),
    )
    // Состояние установки и «Обновить до X» — только владельцу (modules/status)
    .route(
      '/status',
      statusRoutes({
        db,
        mail,
        notifications,
        version: deps.version ?? 'dev',
        host: deps.host ?? noHostStatus,
        publishEnabled: deps.publisher !== undefined,
        log,
        adminUrl,
        siteUrl: deps.siteUrl,
      }),
    )
    // Открытый приём заявок с форм опубликованного сайта (без входа, см. auth/middleware.ts)
    .route(
      '/forms',
      formsRoutes({
        db,
        auth,
        mail,
        notifications,
        adminUrl,
        log,
        ...(deps.leadLimits ? { limits: deps.leadLimits } : {}),
        accountOf: async (request, siteId) => (await deps.cabinet?.person(request, siteId))?.id,
      }),
    )
    .route(
      '/account',
      cabinetRoutes({
        db,
        cabinet: deps.cabinet,
        siteUrl: deps.siteUrl,
        mail,
        requestCode,
        frame: deps.accountFrame,
      }),
    )
    .route('/search', searchRoutes({ source: deps.searchSource, log }))

  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Не найдено' } }, 404))

  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      return c.json({ error: { code: 'http_error', message: err.message } }, err.status)
    }
    // Ошибка запроса к базе — без параметров: в них бывают секреты (log-error.ts)
    console.error(errorForLog(err))
    return c.json({ error: { code: 'internal', message: 'Внутренняя ошибка сервера' } }, 500)
  })

  const learn = {
    db,
    mail,
    learnAuth: deps.learnAuth,
    siteUrl: deps.siteUrl,
    attemptRetentionDays: deps.learnAttemptRetentionDays ?? learnAttemptRetentionDays.default,
    requestCode,
    log,
  }
  const sales =
    deps.learnEnabled && deps.learnAuth && deps.paymentProvider
      ? learnPaymentsService(db, deps.paymentProvider, { wake: mail.wake, adminUrl, log })
      : undefined
  const hasLearnSales = async (siteId: string) =>
    Boolean(sales) && (await sitesRepo(db).installationSite())?.id === siteId
  const audio = deps.learnAudio ?? learnAudioRepo(db, deps.storage)
  const withLearn = () =>
    app
      // Публикация урока, импорт или новые настройки: фразы записываются сразу, без опроса
      .use('/sites/:siteId/learn/*', async (c, next) => {
        await next()
        if (c.req.method === 'GET' || !c.res.ok) return
        audio.wake()
        deps.learnVoice?.wake()
      })
      .route(
        '/learn/app',
        learnAppRoutes(db, deps.storage, audio, learn.learnAuth, learn.siteUrl, Boolean(sales)),
      )
      .route('/learn/app', learnStudentRoutes(learn))
      .route('/learn/app', learnPaymentRoutes(learn, sales))
      .route(
        '/learn/app/reference',
        learnReferenceRoutes({
          db,
          appUrl: learnAppUrl,
          siteUrl: learn.siteUrl,
          accountsEnabled: Boolean(learn.learnAuth),
        }),
      )
      .route(
        '/sites/:siteId/learn',
        learnAdminRoutes(db, learnAppUrl, { publisher: deps.publisher, log }),
      )
      .route('/sites/:siteId/learn/audio', learnAudioSiteRoutes(db, audio, log, deps.learnVoice))
      .route(
        '/learn/audio',
        learnAudioPublicRoutes(db, auth, deps.learnVoiceConnector, deps.version),
      )
      .route(
        '/sites/:siteId/learn/overview',
        learnAdminOverviewRoutes(db, hasLearnSales, learn.attemptRetentionDays),
      )
      .route('/sites/:siteId/learn/students', learnAdminStudentRoutes(learn, hasLearnSales, log))
      .route('/sites/:siteId/learn/sales', learnAdminSalesRoutes(learn, paymentProvider, sales))
  // Типы RPC описывают маршруты продукта независимо от окружения установки.
  return deps.learnEnabled ? withLearn() : (app as ReturnType<typeof withLearn>)
}

export type AppType = ReturnType<typeof createApp>
