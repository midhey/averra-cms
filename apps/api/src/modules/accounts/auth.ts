import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthEndpoint } from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { z } from 'zod'
import { hashVerificationIdentifier } from '../../auth/password-reset'
import type { Db } from '../../db/client'
import { siteAccounts, siteSessions, siteUsers, siteVerifications } from '../../db/schema'
import type { DbOrTx, Tx } from '../../mail/outbox'
import { toHex } from '../../secrets'
import { dropCode } from './repo'

// Общий механизм входа людей сайта: одноразовый код на почту, сессия, cookie. Один код для всех,
// кому нужен вход (Learn, кабинет сайта): каждый создаёт свой экземпляр со своим адресом и
// cookie, а люди и сессии лежат в одних таблицах. О том, кто им пользуется, модуль не знает:
// письма, согласия и свои записи о человеке — дело вызывающего, в той же транзакции

const secondsPerDay = 86_400
const wrongCode = new Set(['INVALID_OTP', 'OTP_EXPIRED', 'TOO_MANY_ATTEMPTS'])

const SignIn = z.object({ siteId: z.string(), email: z.string(), name: z.string() })

// Только с сервера: вызывающий уже проверил код или подтверждение почты в этой же транзакции.
const signInPlugin = {
  id: 'site-account-sign-in',
  endpoints: {
    signInVerified: createAuthEndpoint.serverOnly({ method: 'POST', body: SignIn }, async (ctx) => {
      const { siteId, email, name } = ctx.body
      const { internalAdapter } = ctx.context
      const known = await internalAdapter.findUserByEmail(email)
      const user =
        known?.user ??
        (await internalAdapter.createUser(
          { siteId, email, name, emailVerified: true },
          { method: 'email-otp' },
        ))
      const session = await internalAdapter.createSession(user.id)
      await setSessionCookie(ctx, { session, user })
      return { id: user.id, email: user.email, name: user.name }
    }),
  },
}

/**
 * Секрет подписи сессий и кодов людей сайта — отдельный от секрета админки. Строки salt и info
 * прежние, со времён входа только в Learn: с другими все вышли бы из аккаунтов
 */
export async function deriveAccountSecret(authSecret: string) {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(authSecret), 'HKDF', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode('averra-learn-auth/v1'),
      info: encoder.encode('student-sessions-and-otp'),
    },
    key,
    256,
  )
  return toHex(new Uint8Array(bits))
}

export type AccountAuthOptions = {
  /** Адрес, с которого человек входит */
  origin: string
  /** Имя cookie сессии без префикса: с HTTPS к нему добавляется __Host- */
  cookieName: string
  secure: boolean
  secret: string
  codeMinutes: number
}

export function createAccountAuth(
  db: Db,
  { origin, cookieName: baseName, secure, secret, codeMinutes }: AccountAuthOptions,
) {
  const cookieName = secure ? `__Host-${baseName}` : baseName
  function authFor(connection: DbOrTx) {
    return betterAuth({
      baseURL: origin,
      // Наружу обработчик Better Auth не подключён: маршруты входа у каждого свои
      basePath: '/api/accounts/auth',
      trustedOrigins: [origin],
      secret,
      database: drizzleAdapter(connection, {
        provider: 'pg',
        schema: {
          site_users: siteUsers,
          site_sessions: siteSessions,
          site_verifications: siteVerifications,
          site_accounts: siteAccounts,
        },
        transaction: true,
      }),
      user: {
        modelName: 'site_users',
        additionalFields: { siteId: { type: 'string', input: false, required: true } },
      },
      session: {
        modelName: 'site_sessions',
        expiresIn: 7 * secondsPerDay,
        disableSessionRefresh: true,
      },
      account: { modelName: 'site_accounts' },
      verification: {
        modelName: 'site_verifications',
        storeIdentifier: { hash: hashVerificationIdentifier },
      },
      databaseHooks: {
        // IP человека в сессии не пишем (152-ФЗ): Better Auth кладёт его туда сам
        session: {
          create: { before: async (session) => ({ data: { ...session, ipAddress: null } }) },
        },
      },
      advanced: {
        // Имя __Host- задаём целиком: оно требует Secure, Path=/ и запрещает Domain.
        useSecureCookies: false,
        cookies: {
          session_token: {
            name: cookieName,
            attributes: {
              secure,
              sameSite: 'strict',
              // Path=/ и в разработке: страницу после оплаты /pay/<id> браузер иначе открывает
              // без входа, а на сервере путь и так «/» (этого требует имя __Host-)
              path: '/',
            },
          },
        },
        cookiePrefix: baseName,
        database: { generateId: 'uuid' },
      },
      telemetry: { enabled: false },
      logger: { disabled: true },
      plugins: [
        signInPlugin,
        emailOTP({
          expiresIn: codeMinutes * 60,
          allowedAttempts: 5,
          storeOTP: 'encrypted',
          // Письмо ставит в очередь вызывающий, в одной транзакции с записью кода.
          sendVerificationOTP: async () => {
            throw new Error('Для кода входа используется очередь писем')
          },
        }),
      ],
    })
  }

  const auth = authFor(db)
  function accountHeaders(request: Request) {
    const headers = new Headers()
    const cookie = request.headers
      .get('cookie')
      ?.split(';')
      .map((part) => part.trim())
      .filter((part) => part.startsWith(`${cookieName}=`))
    if (cookie?.length === 1 && cookie[0]) headers.set('cookie', cookie[0])
    return headers
  }

  const sessionCookie = (headers: Headers) =>
    headers.getSetCookie().find((value) => value.startsWith(`${cookieName}=`))

  return {
    /** Новый код входа. Прежний код этого адреса больше не действует */
    async issueCode(tx: Tx, email: string): Promise<string> {
      await dropCode(tx, email)
      return authFor(tx).api.createVerificationOTP({ body: { email, type: 'sign-in' } })
    },

    /**
     * Верен ли код. Неверный тратит попытку — поэтому транзакцию после false не откатывают.
     * Верный остаётся действующим: гасит его тот, кто им воспользовался (dropCode)
     */
    async checkCode(tx: Tx, email: string, code: string) {
      try {
        await authFor(tx).api.checkVerificationOTP({ body: { email, type: 'sign-in', otp: code } })
        return true
      } catch (error) {
        if (!(error instanceof APIError)) throw error
        const reason = String(error.body?.code)
        // Человека с такой почтой ещё нет — это плагин говорит уже после проверки кода
        if (reason === 'USER_NOT_FOUND') return true
        if (wrongCode.has(reason)) return false
        throw error
      }
    },

    /**
     * Войти с подтверждённой почтой: новая сессия, а человека ещё нет — и он сам. Проверить код
     * или подтверждение почты в этой же транзакции — обязанность вызывающего. Имя — только новому
     */
    async signIn(
      tx: Tx,
      person: { siteId: string; email: string; name?: string | undefined },
      request: Request,
    ) {
      const { response, headers } = await authFor(tx).api.signInVerified({
        body: { ...person, name: person.name ?? '' },
        headers: accountHeaders(request),
        returnHeaders: true,
      })
      const cookie = sessionCookie(headers)
      if (!cookie) throw new Error('Не удалось создать сессию')
      return { user: response, cookie }
    },

    /** Есть ли в запросе cookie сессии (одна, по точному имени). Действует ли — решает session */
    hasSession(request: Request) {
      return accountHeaders(request).has('cookie')
    },

    async session(request: Request, siteId: string) {
      const headers = accountHeaders(request)
      if (!headers.has('cookie')) return undefined
      const session = await auth.api.getSession({ headers })
      if (!session || session.user.siteId !== siteId) return undefined
      const { id, email, name } = session.user
      return { id, email, name }
    },

    async signOut(request: Request) {
      const { headers } = await auth.api.signOut({
        headers: accountHeaders(request),
        returnHeaders: true,
      })
      return sessionCookie(headers)
    },
  }
}

export type AccountAuth = ReturnType<typeof createAccountAuth>
