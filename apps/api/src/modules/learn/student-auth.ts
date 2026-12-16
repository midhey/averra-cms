import {
  LearnRegistration,
  type LearnStudentProfile,
  type LearnVerifyRequest,
  learnConsentText,
  learnRegistrationConsent,
} from '@averra/schema'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthEndpoint } from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { and, eq, gt, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm'
import { hashVerificationIdentifier } from '../../auth/password-reset'
import type { SecretBox } from '../../crypto/secret-box'
import type { Db } from '../../db/client'
import {
  learnAccounts,
  learnInvitations,
  learnPayments,
  learnSessions,
  learnStudents,
  learnVerifications,
  mailOutbox,
} from '../../db/schema'
import { type DbOrTx, enqueueMail, type Tx } from '../../mail/outbox'
import { learnOtpMinutes } from '../../mail/templates/learn-login'
import { toMailLine } from '../../mail/templates/line'
import { toHex } from '../../secrets'
import { acceptInvitation, findInvitation, lockLearnEmail } from './student-invitations'

const localCookie = 'averra_learn_session'
const secureCookie = `__Host-${localCookie}`
const secondsPerDay = 86_400
const registrationMinutes = 5
const otpErrors = new Set(['INVALID_OTP', 'OTP_EXPIRED', 'TOO_MANY_ATTEMPTS'])
const consentRequired = (error: unknown) =>
  error instanceof APIError && error.body?.code === 'LEARN_CONSENT_REQUIRED'

class StudentFromAnotherSite extends Error {}

// Этот метод получает данные только из транзакции, которая погасила подтверждение почты.
const registrationPlugin = {
  id: 'learn-registration',
  endpoints: {
    enrollStudent: createAuthEndpoint.serverOnly(
      { method: 'POST', body: LearnRegistration.pick({ email: true, name: true }) },
      async (ctx) => {
        const { email, name = '' } = ctx.body
        const user = await ctx.context.internalAdapter.createUser(
          { email, name, emailVerified: true },
          { method: 'email-otp' },
        )
        const session = await ctx.context.internalAdapter.createSession(user.id)
        await setSessionCookie(ctx, { session, user })
        return { user }
      },
    ),
  },
}

export async function deriveLearnSecret(authSecret: string) {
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

type Site = { id: string; name: string }
type Enrollment = { siteId: string; consentAt: Date; consentText: string; consentPolicyUrl: string }
const enrollmentFor = (
  siteId: string,
  policyUrl: string,
  consentText = learnConsentText,
): Enrollment => ({
  siteId,
  consentAt: new Date(),
  consentText,
  consentPolicyUrl: policyUrl,
})

// Формат идентификатора sign-in в плагине emailOTP (toOTPIdentifier).
const otpIdentifier = (email: string) => hashVerificationIdentifier(`sign-in-otp-${email}`)
const registrationIdentifier = (siteId: string, email: string) =>
  hashVerificationIdentifier(`learn-register:${siteId}:${email}`)

export type LearnAuthOptions = {
  origin: string
  loginUrl: string
  secure: boolean
  secret: string
  /** Ключ MAIL_ENCRYPTION_KEY: код входа лежит в очереди писем зашифрованным. Нет — открытым */
  secretBox?: SecretBox | undefined
}

export function createLearnAuth(
  db: Db,
  { origin, loginUrl, secure, secret, secretBox }: LearnAuthOptions,
) {
  const cookieName = secure ? secureCookie : localCookie
  function authFor(connection: DbOrTx, registration?: Enrollment) {
    return betterAuth({
      baseURL: origin,
      basePath: '/api/learn/app/auth',
      trustedOrigins: [origin],
      secret,
      database: drizzleAdapter(connection, {
        provider: 'pg',
        schema: {
          learn_students: learnStudents,
          learn_sessions: learnSessions,
          learn_verifications: learnVerifications,
          learn_accounts: learnAccounts,
        },
        transaction: true,
      }),
      user: {
        modelName: 'learn_students',
        additionalFields: {
          siteId: { type: 'string', input: false, required: false },
          consentAt: { type: 'date', input: false, returned: false, required: false },
          consentText: { type: 'string', input: false, returned: false, required: false },
          consentPolicyUrl: { type: 'string', input: false, returned: false, required: false },
        },
      },
      session: {
        modelName: 'learn_sessions',
        expiresIn: 7 * secondsPerDay,
        disableSessionRefresh: true,
      },
      account: { modelName: 'learn_accounts' },
      verification: {
        modelName: 'learn_verifications',
        storeIdentifier: { hash: hashVerificationIdentifier },
      },
      databaseHooks: {
        user: {
          create: {
            before: async (user) => {
              if (!registration)
                throw APIError.from('BAD_REQUEST', {
                  code: 'LEARN_CONSENT_REQUIRED',
                  message: 'Для регистрации нужно согласие на обработку персональных данных',
                })
              return { data: { ...user, ...registration } }
            },
          },
        },
        // IP ученика в learn_sessions не пишем (152-ФЗ): Better Auth кладёт его туда сам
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
              // без входа ученика, а на сервере путь и так «/» (этого требует имя __Host-)
              path: '/',
            },
          },
        },
        cookiePrefix: 'averra-learn',
        database: { generateId: 'uuid' },
      },
      telemetry: { enabled: false },
      logger: { disabled: true },
      plugins: [
        registrationPlugin,
        emailOTP({
          expiresIn: learnOtpMinutes * 60,
          allowedAttempts: 5,
          storeOTP: 'encrypted',
          // По HTTP плагин закрыт: письмо ставит requestCode вместе с записью кода.
          sendVerificationOTP: async () => {
            throw new Error('Для кода входа используется очередь писем')
          },
        }),
      ],
    })
  }

  const auth = authFor(db)
  function studentHeaders(request: Request) {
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

  const confirmationDigest = (
    confirmation: string,
    intent: LearnRegistration['intent'],
    policyUrl: string,
  ) =>
    hashVerificationIdentifier(
      `learn-confirmation:${JSON.stringify([secret, intent, policyUrl, confirmation])}`,
    )

  async function finishSignIn(
    tx: Tx,
    siteId: string,
    profile: LearnStudentProfile,
    headers: Headers,
    invitation: Awaited<ReturnType<typeof findInvitation>>,
  ) {
    const [student] = await tx
      .select({ siteId: learnStudents.siteId })
      .from(learnStudents)
      .where(eq(learnStudents.id, profile.id))
    if (student?.siteId !== siteId) throw new StudentFromAnotherSite()
    const cookie = sessionCookie(headers)
    if (!cookie) throw new Error('Не удалось создать сессию ученика')
    const now = new Date()
    await tx.update(learnStudents).set({ lastSeenAt: now }).where(eq(learnStudents.id, profile.id))
    if (invitation) await acceptInvitation(tx, invitation, profile.id, now)
    const { id, email, name } = profile
    return { status: 'ok', profile: { id, email, name }, cookie } as const
  }

  return {
    origin,
    loginUrl,
    async requestCode(site: Site, email: string) {
      const identifiers = await Promise.all([
        otpIdentifier(email),
        registrationIdentifier(site.id, email),
      ])
      await db.transaction(async (tx) => {
        await lockLearnEmail(tx, email)
        await tx
          .delete(learnVerifications)
          .where(inArray(learnVerifications.identifier, identifiers))
        // Прежний неотправленный код больше не нужен, но письмо не удаляем, а гасим: по строкам
        // очереди считаются суточные пределы кодов (mail/daily-limits.ts), и удаление обнуляло бы
        // счёт — каждый новый код давал бы ещё пять попыток угадать
        await tx
          .update(mailOutbox)
          .set({
            status: 'failed',
            data: null,
            claimId: null,
            lockedUntil: null,
            lastError: 'Запрошен новый код: это письмо не отправлено',
          })
          .where(
            and(
              eq(mailOutbox.siteId, site.id),
              eq(mailOutbox.recipient, email),
              eq(mailOutbox.template, 'learn-login'),
              eq(mailOutbox.status, 'pending'),
            ),
          )
        const code = await authFor(tx).api.createVerificationOTP({
          body: { email, type: 'sign-in' },
        })
        await enqueueMail(tx, {
          template: 'learn-login',
          to: email,
          siteId: site.id,
          data: { code, siteName: toMailLine(site.name, 80, 'Кабинет ученика') },
          secretBox,
        })
      })
    },

    async verifyCode(
      site: Site,
      policyUrl: string | null,
      input: LearnVerifyRequest,
      request: Request,
    ) {
      const { email, code } = input
      const intent = 'intent' in input ? input.intent : undefined
      const name = 'name' in input ? input.name : undefined
      const enrollment =
        'consent' in input && input.consent && policyUrl
          ? enrollmentFor(site.id, policyUrl)
          : undefined
      try {
        return await db.transaction(async (tx) => {
          await lockLearnEmail(tx, email)
          const invitation = await findInvitation(tx, site.id, email)
          try {
            const { response, headers } = await authFor(tx, enrollment).api.signInEmailOTP({
              body: { email, otp: code, name: name || invitation?.name },
              headers: studentHeaders(request),
              returnHeaders: true,
            })
            return await finishSignIn(tx, site.id, response.user, headers, invitation)
          } catch (error) {
            // Ошибочная проверка уменьшает число оставшихся попыток, даже если HTTP-ответ 400.
            if (error instanceof APIError && otpErrors.has(String(error.body?.code)))
              return { status: 'invalid' } as const
            if (!intent || !policyUrl || !consentRequired(error)) throw error

            // Хук создания ученика срабатывает после проверки OTP. Меняем код на подтверждение,
            // чтобы из одного письма нельзя было получить несколько подтверждений.
            await tx
              .delete(learnVerifications)
              .where(eq(learnVerifications.identifier, await otpIdentifier(email)))
            const confirmation = toHex(crypto.getRandomValues(new Uint8Array(32)))
            const verification = {
              identifier: await registrationIdentifier(site.id, email),
              value: await confirmationDigest(confirmation, intent, policyUrl),
              expiresAt: new Date(Date.now() + registrationMinutes * 60_000),
            }
            await tx
              .insert(learnVerifications)
              .values(verification)
              .onConflictDoUpdate({ target: learnVerifications.identifier, set: verification })
            return {
              status: 'registration_required',
              confirmation,
              policyUrl,
              name: invitation?.name || undefined,
            } as const
          }
        })
      } catch (error) {
        // Откат оставляет правильный код для повторной отправки из старого кабинета.
        if (consentRequired(error)) return { status: 'consent' } as const
        if (error instanceof StudentFromAnotherSite) return { status: 'invalid' } as const
        throw error
      }
    },

    async register(site: Site, policyUrl: string, input: LearnRegistration, request: Request) {
      const { email, intent, confirmation, name } = input
      const identifier = await registrationIdentifier(site.id, email)
      const digest = await confirmationDigest(confirmation, intent, policyUrl)
      return db.transaction(async (tx) => {
        await lockLearnEmail(tx, email)
        const [verified] = await tx
          .delete(learnVerifications)
          .where(
            and(
              eq(learnVerifications.identifier, identifier),
              eq(learnVerifications.value, digest),
              gt(learnVerifications.expiresAt, new Date()),
            ),
          )
          .returning({ id: learnVerifications.id })
        if (!verified) return { status: 'invalid' } as const
        const [existing] = await tx
          .select({ id: learnStudents.id })
          .from(learnStudents)
          .where(eq(learnStudents.email, email))
        if (existing) return { status: 'invalid' } as const
        const invitation = await findInvitation(tx, site.id, email)
        const enrollment = enrollmentFor(site.id, policyUrl, learnRegistrationConsent.join(''))
        const { response, headers } = await authFor(tx, enrollment).api.enrollStudent({
          body: { email, name: name ?? invitation?.name },
          headers: studentHeaders(request),
          returnHeaders: true,
        })
        return finishSignIn(tx, site.id, response.user, headers, invitation)
      })
    },

    /** Есть ли в запросе cookie кабинета (одна, по точному имени). Действует ли — решает student */
    hasSession(request: Request) {
      return studentHeaders(request).has('cookie')
    },
    async student(request: Request, siteId: string) {
      const headers = studentHeaders(request)
      if (!headers.has('cookie')) return undefined
      const session = await auth.api.getSession({ headers })
      if (!session || session.user.siteId !== siteId) return undefined
      const { id, email, name } = session.user
      const now = new Date()
      await db
        .update(learnStudents)
        .set({ lastSeenAt: now })
        .where(
          and(
            eq(learnStudents.id, id),
            eq(learnStudents.siteId, siteId),
            or(
              isNull(learnStudents.lastSeenAt),
              lt(learnStudents.lastSeenAt, new Date(now.getTime() - 15 * 60_000)),
            ),
          ),
        )
      return { id, email, name }
    },

    async signOut(request: Request) {
      const { headers } = await auth.api.signOut({
        headers: studentHeaders(request),
        returnHeaders: true,
      })
      return sessionCookie(headers)
    },
  }
}

export type LearnAuth = ReturnType<typeof createLearnAuth>

export async function deleteLearnStudent(db: Db, siteId: string, studentId: string) {
  return db.transaction(async (tx) => {
    const [student] = await tx
      .select({ email: learnStudents.email })
      .from(learnStudents)
      .where(and(eq(learnStudents.id, studentId), eq(learnStudents.siteId, siteId)))
    if (!student) return false
    await lockLearnEmail(tx, student.email)
    const [account] = await tx
      .select({ id: learnStudents.id })
      .from(learnStudents)
      .where(and(eq(learnStudents.id, studentId), eq(learnStudents.siteId, siteId)))
      .for('update')
    if (!account) return false
    // Ссылка на чек может раскрывать данные ученика даже после отвязки платежа от аккаунта.
    await tx
      .update(learnPayments)
      .set({ receiptUrl: null })
      .where(
        and(
          eq(learnPayments.studentId, studentId),
          eq(learnPayments.siteId, siteId),
          isNotNull(learnPayments.receiptUrl),
        ),
      )
    const [removed] = await tx
      .delete(learnStudents)
      .where(eq(learnStudents.id, studentId))
      .returning({ id: learnStudents.id })
    if (!removed) return false
    await tx
      .delete(learnInvitations)
      .where(and(eq(learnInvitations.siteId, siteId), eq(learnInvitations.email, student.email)))
    await tx
      .delete(learnVerifications)
      .where(
        inArray(learnVerifications.identifier, [
          await otpIdentifier(student.email),
          await registrationIdentifier(siteId, student.email),
        ]),
      )
    await tx
      .delete(mailOutbox)
      .where(
        and(
          eq(mailOutbox.siteId, siteId),
          eq(mailOutbox.recipient, student.email),
          inArray(mailOutbox.template, [
            'learn-login',
            'learn-invitation',
            'learn-access-paid',
            'learn-refund',
          ]),
        ),
      )
    return true
  })
}
