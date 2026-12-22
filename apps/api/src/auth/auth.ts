import { PASSWORD_LENGTH } from '@averra/schema'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError } from 'better-auth/api'
import { eq } from 'drizzle-orm'
import type { SecretBox } from '../crypto/secret-box'
import type { Db } from '../db/client'
import { accounts, sessions, users, verifications } from '../db/schema'
import { errorForLog, withoutQueryParams } from '../log-error'
import {
  hashVerificationIdentifier,
  PASSWORD_RESET_TTL_MINUTES,
  queuePasswordResetMail,
} from './password-reset'

/** Имя cookie сессии админки в проде. В разработке (HTTP) — better-auth.session_token */
export const ADMIN_SESSION_COOKIE = '__Host-averra_session'

export type AuthOptions = {
  db: Db
  secret: string
  /** Адрес API снаружи. Путь эндпоинтов Better Auth — /api/auth */
  baseURL: string
  /** Адрес админки: только с него принимаются запросы с cookie */
  adminUrl: string
  /** Cookie только по HTTPS и с префиксом __Host- (сессия) — в проде */
  secureCookies: boolean
  /** В тестах логи Better Auth (например, «не вижу IP клиента») только шумят */
  quiet?: boolean
  /** Письмо легло в очередь: разбудить обработчик, чтобы оно ушло сразу, а не через опрос */
  onMailQueued?: () => void
  /** Чем зашифровать ссылку сброса, пока письмо ждёт в очереди (MAIL_ENCRYPTION_KEY) */
  secretBox?: SecretBox | undefined
}

/**
 * Эндпоинты Better Auth, закрытые по HTTP (404). verify-password (проверить пароль вошедшего)
 * Better Auth открывает и по HTTP: пометка scope: 'server' доступа не закрывает, router закрывает
 * только SERVER_ONLY. С уведённой сессией через него подбирали бы пароль мимо общего счётчика
 * неудач (auth/confirm-password.ts) — с лимитом Better Auth по умолчанию, 100 запросов
 * за 10 секунд с IP. Нам он нужен только серверным вызовом auth.api.verifyPassword, а его
 * disabledPaths не трогает. Варианты написания путей не доходят и до Better Auth (routes.ts).
 * update-user (имя и картинка) закрыт тоже: имя меняет только PATCH /api/me с проверкой
 * ProfileUpdate (одна строка до 80 символов), а открытый эндпоинт принимал имя с переводом строки
 * и обходил эту проверку. Админка его не вызывает
 */
export const CLOSED_AUTH_PATHS = ['/verify-password', '/update-user'] as const

/** Отказ во входе тому, чей доступ отключён (раздел «Участники»). Код — как ApiError, по-русски */
export const ACCOUNT_DISABLED_MESSAGE =
  'Доступ к админке отключён. Если это ошибка, попросите владельца установки (студию) вернуть его'

/** Сколько запросов сброса пароля пускать с одного IP: за 15 минут. Считает обёртка (routes.ts) */
export const RESET_REQUESTS_PER_IP = { window: 15 * 60, max: 5 } as const

/**
 * Запасной лимит Better Auth на тот же путь: вдвое выше нашего. Обёртка пускает к Better Auth
 * не больше RESET_REQUESTS_PER_IP с IP, а варианты пути до него не доходят (routes.ts), так что
 * он не срабатывает. Он — на случай, если обёртку когда-нибудь обойдут
 */
export const RESET_REQUESTS_PER_IP_BACKSTOP = {
  window: RESET_REQUESTS_PER_IP.window,
  max: RESET_REQUESTS_PER_IP.max * 2,
} as const

/** Лимит попыток сброса пароля на IP для маршрута с нашей проверкой токена. */
export const RESET_PASSWORD_REQUESTS_PER_IP = { window: 60, max: 10 } as const

export function createAuth({
  db,
  secret,
  baseURL,
  adminUrl,
  secureCookies,
  quiet,
  onMailQueued,
  secretBox,
}: AuthOptions) {
  return betterAuth({
    secret,
    baseURL,
    basePath: '/api/auth',
    trustedOrigins: [adminUrl],
    disabledPaths: [...CLOSED_AUTH_PATHS],
    database: drizzleAdapter(db, {
      provider: 'pg',
      usePlural: true,
      transaction: true,
      schema: { users, sessions, accounts, verifications },
    }),
    emailAndPassword: {
      enabled: true,
      // Регистрации с сайта нет: пользователей заводит владелец командой pnpm user:create
      disableSignUp: true,
      minPasswordLength: PASSWORD_LENGTH.min,
      maxPasswordLength: PASSWORD_LENGTH.max,
      // Сброс пароля по ссылке из письма (см. auth/password-reset.ts; документация: Работа в
      // админке → Вход и восстановление пароля, Разработчику → Доступ и секреты).
      // Письмо — через очередь, ссылка ведёт в админку, а не в API. Better Auth ловит ошибку
      // этой функции и пишет её в лог, ответ на запрос от этого не меняется
      sendResetPassword: async ({ user, token }) => {
        await queuePasswordResetMail(db, { user, token, adminUrl, secretBox })
        onMailQueued?.()
      },
      resetPasswordTokenExpiresIn: PASSWORD_RESET_TTL_MINUTES * 60,
      // Сменили пароль — все входы пользователя завершаются: если пароль увели, увели и сессию
      revokeSessionsOnPasswordReset: true,
    },
    // Токены из ссылок (сброс пароля) лежат в verifications только хешем: утечка базы
    // не даёт рабочих ссылок. В базе — reset-password#<хеш>: # вместо двоеточия, чтобы запасной
    // поиск Better Auth «по строке как есть» не принял хеш за токен (auth/password-reset.ts)
    verification: { storeIdentifier: { hash: hashVerificationIdentifier } },
    // Отключённый участник (users.disabled_at) не входит: ни паролем, ни после сброса пароля, ни
    // сменой пароля. Все его сессии удаляет само отключение (modules/members), а здесь — новые.
    // IP в сессию не пишем (152-ФЗ, документация: Разработчику → Данные): Better Auth кладёт его
    // в sessions.ip_address сам. advanced.ipAddress.disableIpTracking не подходит — он выключает
    // и встроенные лимиты по IP (вход, сброс пароля), а IP как ключ счётчика в памяти нам нужен
    databaseHooks: {
      session: {
        create: {
          // Читаем через internalAdapter: смена пароля создаёт сессию внутри транзакции, и он
          // работает в ней же. Запрос мимо неё ждал бы второго соединения, а у PGlite оно одно —
          // смена пароля зависала бы. ctx пуст только у вызова не из эндпоинта: там транзакции нет
          before: async (session, ctx) => {
            const user = ctx
              ? await ctx.context.internalAdapter.findUserById(session.userId)
              : (await db.select().from(users).where(eq(users.id, session.userId)))[0]
            // Своих полей (additionalFields) в типе internalAdapter нет, но читает он их
            if (user && 'disabledAt' in user && user.disabledAt) {
              throw APIError.from('FORBIDDEN', {
                message: ACCOUNT_DISABLED_MESSAGE,
                code: 'ACCOUNT_DISABLED',
              })
            }
            return { data: { ...session, ipAddress: null } }
          },
        },
      },
    },
    user: {
      additionalFields: {
        // input: false — роль не поменять через эндпоинты Better Auth (даже если какой-то из них
        // когда-нибудь откроют: update-user сейчас закрыт целиком, CLOSED_AUTH_PATHS)
        role: { type: ['owner', 'member'], required: false, defaultValue: 'member', input: false },
        // Нужно только проверке перед новой сессией: наружу и в сессию не отдаётся
        disabledAt: { type: 'date', required: false, input: false, returned: false },
      },
    },
    // По умолчанию Better Auth включает лимит только в проде. Нам он нужен везде:
    // и чтобы тесты проверяли то же, что работает в проде. Для входа встроенное правило —
    // 3 попытки за 10 секунд с одного IP. У смены пароля такое же, но главный лимит у неё —
    // общий счётчик неудач пароля на пользователя (auth/confirm-password.ts)
    rateLimit: {
      enabled: true,
      storage: 'memory',
      customRules: {
        // Лимиты по IP и по адресу — свои, в modules/auth/routes.ts. Этот — запасной
        '/request-password-reset': RESET_REQUESTS_PER_IP_BACKSTOP,
        // Токен из 24 случайных символов не подобрать, но и перебирать его незачем
        '/reset-password': RESET_PASSWORD_REQUESTS_PER_IP,
      },
    },
    // Сессия в проде — под именем __Host-: такую cookie нельзя поставить с Domain= родительского
    // домена, поэтому сайт клиента или соседний поддомен не подложит админке свою сессию (cookie
    // tossing: «вечный выход» или вход под чужим аккаунтом). Имя __Host- задаём целиком, а префикс
    // Better Auth выключаем: он дописал бы __Secure-. Secure для всех cookie — атрибутом.
    // Старая cookie __Secure-better-auth.session_token после обновления не читается: один раз
    // придётся войти заново, как в кабинете (modules/learn/student-auth.ts)
    advanced: {
      useSecureCookies: false,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', secure: secureCookies },
      ...(secureCookies && {
        cookies: {
          session_token: { name: ADMIN_SESSION_COOKIE, attributes: { secure: true, path: '/' } },
        },
      }),
      database: { generateId: 'uuid' },
    },
    telemetry: { enabled: false },
    // Логи Better Auth — через errorForLog: ошибку базы он печатает с параметрами запроса, а там
    // токены сессий, хеши паролей и ссылка сброса пароля из очереди писем (log-error.ts)
    logger: quiet
      ? { disabled: true }
      : {
          level: 'warn',
          // Строка — как у логгера Better Auth по умолчанию, только без цветов. message по типам —
          // строка, но Better Auth 1.7 передаёт первым аргументом и саму ошибку (catch
          // в GET /list-sessions: logger.error(e)): логгер, который на ней падает, прятал бы сбой
          log: (level, message: unknown, ...args) => {
            const print = level === 'error' ? console.error : console.warn
            const head = `${new Date().toISOString()} ${level.toUpperCase()} [Better Auth]:`
            const first =
              typeof message === 'string'
                ? [`${head} ${withoutQueryParams(message)}`]
                : [head, errorForLog(message)]
            print(...first, ...args.map(errorForLog))
          },
        },
  })
}

export type Auth = ReturnType<typeof createAuth>
