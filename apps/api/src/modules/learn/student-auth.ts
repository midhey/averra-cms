import {
  type LearnRegistration,
  type LearnVerifyRequest,
  learnConsentText,
  learnRegistrationConsent,
} from '@averra/schema'
import { and, eq, gte, inArray, isNull, lt, or } from 'drizzle-orm'
import { hashVerificationIdentifier } from '../../auth/password-reset'
import type { SecretBox } from '../../crypto/secret-box'
import type { Db } from '../../db/client'
import {
  learnInvitations,
  learnPayments,
  learnStudents,
  mailOutbox,
  siteSessions,
  siteUsers,
} from '../../db/schema'
import { type DbOrTx, enqueueMail, type Tx } from '../../mail/outbox'
import { learnOtpMinutes } from '../../mail/templates/learn-login'
import { toMailLine } from '../../mail/templates/line'
import { toHex } from '../../secrets'
import { createAccountAuth } from '../accounts/auth'
import {
  type AccountAddon,
  deleteAccount,
  dropCode,
  dropConfirmation,
  failQueuedCodes,
  findAccount,
  lockAccountEmail,
  saveConfirmation,
  takeConfirmation,
} from '../accounts/repo'
import { acceptInvitation, findInvitation } from './student-invitations'

// Вход в кабинет ученика. Код, сессия и cookie — общий механизм (modules/accounts), здесь только
// своё: письмо Learn, согласие ученика, приглашения и запись learn_students

const registrationMinutes = 5

type Site = { id: string; name: string }
type Consent = { consentAt: Date; consentText: string; consentPolicyUrl: string }
const consentTo = (policyUrl: string, consentText = learnConsentText): Consent => ({
  consentAt: new Date(),
  consentText,
  consentPolicyUrl: policyUrl,
})
const registration = (siteId: string, email: string) => ({
  purpose: 'learn-register',
  siteId,
  email,
})

async function findStudent(tx: Tx, userId: string) {
  const [student] = await tx
    .select({ id: learnStudents.id })
    .from(learnStudents)
    .where(eq(learnStudents.userId, userId))
  return student
}

/**
 * Учёба, записанная версией до общих аккаунтов: на неё возвращались руками, а потом обновились
 * снова. Аккаунта у записи нет, почта — в прежней колонке. Звать только после подтверждения почты
 */
async function findUnlinkedStudent(tx: Tx, siteId: string, email: string) {
  const [student] = await tx
    .select({ id: learnStudents.id, name: learnStudents.legacyName })
    .from(learnStudents)
    .where(
      and(
        eq(learnStudents.siteId, siteId),
        eq(learnStudents.legacyEmail, email),
        isNull(learnStudents.userId),
      ),
    )
    .for('update')
  return student
}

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
  const accounts = createAccountAuth(db, {
    origin,
    cookieName: 'averra_learn_session',
    secure,
    secret,
    codeMinutes: learnOtpMinutes,
  })

  const confirmationDigest = (
    confirmation: string,
    intent: LearnRegistration['intent'],
    policyUrl: string,
  ) =>
    hashVerificationIdentifier(
      `learn-confirmation:${JSON.stringify([secret, intent, policyUrl, confirmation])}`,
    )

  /** Сессия, запись ученика (у нового — с согласием) и доступы из приглашения */
  async function enter(
    tx: Tx,
    siteId: string,
    person: {
      email: string
      name?: string | undefined
      consent?: Consent | undefined
      unlinked?: Awaited<ReturnType<typeof findUnlinkedStudent>>
    },
    request: Request,
    invitation: Awaited<ReturnType<typeof findInvitation>>,
  ) {
    const { user, cookie, sessionId } = await accounts.signIn(
      tx,
      {
        siteId,
        email: person.email,
        name: person.name || person.unlinked?.name || invitation?.name,
      },
      request,
    )
    if (person.unlinked)
      await tx
        .update(learnStudents)
        .set({ userId: user.id })
        .where(eq(learnStudents.id, person.unlinked.id))
    const now = new Date()
    const [student] = person.consent
      ? await tx
          .insert(learnStudents)
          .values({ siteId, userId: user.id, ...person.consent, lastSeenAt: now })
          .returning({ id: learnStudents.id })
      : await tx
          .update(learnStudents)
          .set({ lastSeenAt: now })
          .where(eq(learnStudents.userId, user.id))
          .returning({ id: learnStudents.id })
    if (!student) throw new Error('Нет записи ученика')
    await tx
      .update(siteSessions)
      .set({ registrationId: student.id })
      .where(eq(siteSessions.id, sessionId))
    if (invitation) await acceptInvitation(tx, invitation, student.id, now)
    const profile = { id: student.id, email: user.email, name: user.name }
    return { status: 'ok', profile, cookie } as const
  }

  return {
    origin,
    loginUrl,
    async requestCode(site: Site, email: string) {
      await db.transaction(async (tx) => {
        await lockAccountEmail(tx, email)
        await dropConfirmation(tx, registration(site.id, email))
        await failQueuedCodes(tx, { siteId: site.id, email })
        const code = await accounts.issueCode(tx, email)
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
      return db.transaction(async (tx) => {
        await lockAccountEmail(tx, email)
        // Ошибочная проверка уменьшает число оставшихся попыток, даже если HTTP-ответ 400.
        if (!(await accounts.checkCode(tx, email, code))) return { status: 'invalid' } as const
        const account = await findAccount(tx, email)
        if (account && account.siteId !== site.id) return { status: 'invalid' } as const
        const invitation = await findInvitation(tx, site.id, email)
        if (account && (await findStudent(tx, account.id))) {
          await dropCode(tx, email)
          return enter(tx, site.id, { email }, request, invitation)
        }
        const unlinked = await findUnlinkedStudent(tx, site.id, email)
        if (unlinked) {
          await dropCode(tx, email)
          return enter(tx, site.id, { email, unlinked }, request, invitation)
        }
        // Ученика ещё нет — даже если аккаунт на сайте есть: у Learn своё согласие
        if ('consent' in input && input.consent && policyUrl) {
          await dropCode(tx, email)
          const consent = consentTo(policyUrl)
          return enter(tx, site.id, { email, name, consent }, request, invitation)
        }
        // Код остаётся действующим для повторной отправки из старого кабинета.
        if (!intent || !policyUrl) return { status: 'consent' } as const

        // Меняем код на подтверждение, чтобы из одного письма нельзя было получить несколько.
        await dropCode(tx, email)
        const confirmation = toHex(crypto.getRandomValues(new Uint8Array(32)))
        await saveConfirmation(
          tx,
          registration(site.id, email),
          await confirmationDigest(confirmation, intent, policyUrl),
          new Date(Date.now() + registrationMinutes * 60_000),
        )
        return {
          status: 'registration_required',
          confirmation,
          policyUrl,
          name: invitation?.name || undefined,
        } as const
      })
    },

    async register(site: Site, policyUrl: string, input: LearnRegistration, request: Request) {
      const { email, intent, confirmation, name } = input
      const digest = await confirmationDigest(confirmation, intent, policyUrl)
      return db.transaction(async (tx) => {
        await lockAccountEmail(tx, email)
        if (!(await takeConfirmation(tx, registration(site.id, email), digest)))
          return { status: 'invalid' } as const
        const account = await findAccount(tx, email)
        if (account && (account.siteId !== site.id || (await findStudent(tx, account.id))))
          return { status: 'invalid' } as const
        const invitation = await findInvitation(tx, site.id, email)
        const consent = consentTo(policyUrl, learnRegistrationConsent.join(''))
        return enter(tx, site.id, { email, name, consent }, request, invitation)
      })
    },

    /** Есть ли в запросе cookie кабинета (одна, по точному имени). Действует ли — решает student */
    hasSession: accounts.hasSession,
    async student(request: Request, siteId: string) {
      const session = await accounts.sessionWithId(request, siteId)
      if (!session) return undefined
      const { user, sessionId } = session
      // Аккаунт сайта без записи ученика для Learn — гость: согласия Learn он не давал
      const [student] = await db
        .select({ id: learnStudents.id })
        .from(learnStudents)
        .innerJoin(siteSessions, eq(siteSessions.userId, learnStudents.userId))
        .where(
          and(
            eq(learnStudents.userId, user.id),
            eq(siteSessions.id, sessionId),
            or(
              eq(siteSessions.registrationId, learnStudents.id),
              // Прежние сессии общих аккаунтов не помечены. Они годятся лишь для прежней регистрации.
              and(
                isNull(siteSessions.registrationId),
                gte(siteSessions.createdAt, learnStudents.createdAt),
              ),
            ),
          ),
        )
      if (!student) return undefined
      const now = new Date()
      await db
        .update(learnStudents)
        .set({ lastSeenAt: now })
        .where(
          and(
            eq(learnStudents.id, student.id),
            or(
              isNull(learnStudents.lastSeenAt),
              lt(learnStudents.lastSeenAt, new Date(now.getTime() - 15 * 60_000)),
            ),
          ),
        )
      return { id: student.id, email: user.email, name: user.name }
    },

    signOut: accounts.signOut,
  }
}

export type LearnAuth = ReturnType<typeof createLearnAuth>

/**
 * Удалить ученика: его прогресс, доступы, приглашение и письма Learn. Аккаунт удаляем вместе с ним,
 * только если человек не пользуется кабинетом сайта (там он давал своё согласие)
 */
export function deleteLearnStudent(db: Db, siteId: string, studentId: string) {
  return db.transaction(async (tx) => {
    const [student] = await tx
      .select({ email: siteUsers.email })
      .from(learnStudents)
      .innerJoin(siteUsers, eq(siteUsers.id, learnStudents.userId))
      .where(and(eq(learnStudents.id, studentId), eq(learnStudents.siteId, siteId)))
    if (!student) return false
    await lockAccountEmail(tx, student.email)
    if (!(await eraseStudent(tx, { siteId, studentId, email: student.email }))) return false
    // Согласие читаем только под замком: пока его ждали, человек мог зарегистрироваться в кабинете
    const account = await findAccount(tx, student.email)
    if (account && !account.consentAt) {
      await deleteAccount(tx, account.id)
      await dropCode(tx, student.email)
    }
    return true
  })
}

async function eraseStudent(
  tx: Tx,
  { siteId, studentId, email }: { siteId: string; studentId: string; email: string },
) {
  const [account] = await tx
    .select({ id: learnStudents.id })
    .from(learnStudents)
    .where(and(eq(learnStudents.id, studentId), eq(learnStudents.siteId, siteId)))
    .for('update')
  if (!account) return false
  await tx.delete(siteSessions).where(eq(siteSessions.registrationId, studentId))
  // Ссылка на чек может раскрывать данные ученика даже после отвязки платежа от аккаунта.
  // Блокируем и платежи без ссылки до отвязки: чек могут отметить прямо сейчас.
  await tx
    .update(learnPayments)
    .set({ receiptUrl: null })
    .where(and(eq(learnPayments.studentId, studentId), eq(learnPayments.siteId, siteId)))
  await tx.delete(learnStudents).where(eq(learnStudents.id, studentId))
  await tx
    .delete(learnInvitations)
    .where(and(eq(learnInvitations.siteId, siteId), eq(learnInvitations.email, email)))
  await dropConfirmation(tx, registration(siteId, email))
  await tx
    .delete(mailOutbox)
    .where(
      and(
        eq(mailOutbox.siteId, siteId),
        eq(mailOutbox.recipient, email),
        inArray(mailOutbox.template, [
          'learn-login',
          'learn-invitation',
          'learn-access-paid',
          'learn-refund',
        ]),
      ),
    )
  return true
}

const studentOf = async (tx: DbOrTx, userId: string) => {
  const [student] = await tx
    .select({ studentId: learnStudents.id, siteId: learnStudents.siteId, email: siteUsers.email })
    .from(learnStudents)
    .innerJoin(siteUsers, eq(siteUsers.id, learnStudents.userId))
    .where(eq(learnStudents.userId, userId))
  return student
}

/** Learn для кабинета сайта: удаляя аккаунт, человек удаляет и свою учёбу */
export const learnAccountAddon: AccountAddon = {
  loses: 'обучение: прогресс в курсах, словарь и доступы, в том числе купленные',
  has: async (tx, userId) => Boolean(await studentOf(tx, userId)),
  erase: async (tx, userId) => {
    const student = await studentOf(tx, userId)
    if (student) await eraseStudent(tx, student)
  },
}
