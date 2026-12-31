import { and, desc, eq, gt, inArray, lt, sql } from 'drizzle-orm'
import { hashVerificationIdentifier } from '../../auth/password-reset'
import {
  mailOutbox,
  sitePasskeys,
  siteSessions,
  siteUsers,
  siteVerifications,
} from '../../db/schema'
import { attemptInFlight, CODE_REPLACED_ERROR, type DbOrTx, type Tx } from '../../mail/outbox'
import type { MailTemplateId } from '../../mail/templates'

/** Вход, регистрация, приглашение и удаление по одному адресу идут по очереди и видят друг друга */
export function lockAccountEmail(tx: Tx, email: string) {
  return tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`site-account:${email}`}, 0))`,
  )
}

export async function findAccount(tx: Tx, email: string) {
  const [account] = await tx
    .select({
      id: siteUsers.id,
      siteId: siteUsers.siteId,
      name: siteUsers.name,
      consentAt: siteUsers.consentAt,
    })
    .from(siteUsers)
    .where(eq(siteUsers.email, email))
  return account
}

// Формат идентификатора sign-in в плагине emailOTP (toOTPIdentifier).
const codeIdentifier = (email: string) => hashVerificationIdentifier(`sign-in-otp-${email}`)

/** Погасить код входа: им воспользовались или запрошен новый */
export async function dropCode(tx: Tx, email: string) {
  await tx
    .delete(siteVerifications)
    .where(eq(siteVerifications.identifier, await codeIdentifier(email)))
}

/** Письма с кодом входа. Код у адреса один на все места входа, поэтому и гаснут они вместе */
const CODE_MAILS = ['account-login', 'learn-login'] satisfies MailTemplateId[]

/**
 * Погасить неотправленные письма с прежним кодом: и ждущие очереди, и забранные обработчиком в
 * пачку, до которых он ещё не дошёл (без claim_id startAttempt их не начнёт). Не удаляем: по
 * строкам очереди считаются суточные пределы кодов (mail/daily-limits.ts), и удаление обнуляло бы
 * счёт — каждый новый код давал бы ещё пять попыток угадать
 */
export async function failQueuedCodes(
  tx: Tx,
  { siteId, email }: { siteId: string; email: string },
) {
  const unsent = and(
    eq(mailOutbox.siteId, siteId),
    eq(mailOutbox.recipient, email),
    inArray(mailOutbox.template, CODE_MAILS),
    inArray(mailOutbox.status, ['pending', 'sending']),
  )
  // Письмо, которое отправляется прямо сейчас, уже не отозвать. Но если отправка не удастся,
  // повторять её незачем: со сроком «сейчас» следующий проход очереди его не возьмёт
  // Одним запросом: между двумя проверками обработчик мог бы начать попытку.
  await tx
    .update(mailOutbox)
    .set({
      expiresAt: sql`case when ${attemptInFlight} then ${new Date().toISOString()}::timestamptz else ${mailOutbox.expiresAt} end`,
      status: sql`case when ${attemptInFlight} then ${mailOutbox.status} else 'failed' end`,
      data: sql`case when ${attemptInFlight} then ${mailOutbox.data} end`,
      claimId: sql`case when ${attemptInFlight} then ${mailOutbox.claimId} end`,
      lockedUntil: sql`case when ${attemptInFlight} then ${mailOutbox.lockedUntil} end`,
      lastError: sql`case when ${attemptInFlight} then ${mailOutbox.lastError} else ${CODE_REPLACED_ERROR} end`,
    })
    .where(unsent)
}

/**
 * Подтверждение почты: код уже проверен и погашен, а человеку ещё нужно, например, дать согласие.
 * purpose разделяет подтверждения разных мест, value — отпечаток условий, на которых оно выдано
 */
type Confirmation = { purpose: string; siteId: string; email: string }
const confirmationIdentifier = ({ purpose, siteId, email }: Confirmation) =>
  hashVerificationIdentifier(`${purpose}:${siteId}:${email}`)

export async function saveConfirmation(
  tx: Tx,
  confirmation: Confirmation,
  value: string,
  expiresAt: Date,
) {
  const row = { identifier: await confirmationIdentifier(confirmation), value, expiresAt }
  await tx
    .insert(siteVerifications)
    .values(row)
    .onConflictDoUpdate({ target: siteVerifications.identifier, set: row })
}

/** Погасить подтверждение. true — оно было, не истекло и выдано на тех же условиях */
export async function takeConfirmation(tx: Tx, confirmation: Confirmation, value: string) {
  const [taken] = await tx
    .delete(siteVerifications)
    .where(
      and(
        eq(siteVerifications.identifier, await confirmationIdentifier(confirmation)),
        eq(siteVerifications.value, value),
        gt(siteVerifications.expiresAt, new Date()),
      ),
    )
    .returning({ id: siteVerifications.id })
  return Boolean(taken)
}

export async function dropConfirmation(tx: Tx, confirmation: Confirmation) {
  await tx
    .delete(siteVerifications)
    .where(eq(siteVerifications.identifier, await confirmationIdentifier(confirmation)))
}

/** Ключи входа человека, новые сверху */
export function listPasskeys(db: DbOrTx, userId: string) {
  return db
    .select({ id: sitePasskeys.id, name: sitePasskeys.name, createdAt: sitePasskeys.createdAt })
    .from(sitePasskeys)
    .where(eq(sitePasskeys.userId, userId))
    .orderBy(desc(sitePasskeys.createdAt), sitePasskeys.id)
}

/** Удалить свой ключ. Чужой id ничего не удалит */
export async function removePasskey(db: DbOrTx, userId: string, id: string) {
  await db.delete(sitePasskeys).where(and(eq(sitePasskeys.id, id), eq(sitePasskeys.userId, userId)))
}

/** Чей ключ с таким номером устройства */
export async function passkeyOwner(db: DbOrTx, credentialID: string) {
  const [owner] = await db
    .select({ siteId: siteUsers.siteId, consentAt: siteUsers.consentAt })
    .from(sitePasskeys)
    .innerJoin(siteUsers, eq(siteUsers.id, sitePasskeys.userId))
    .where(eq(sitePasskeys.credentialID, credentialID))
  return owner
}

/** Удалить человека: сессии, ключи и записи аддонов о нём уходят по внешним ключам */
export async function deleteAccount(tx: Tx, id: string) {
  await tx.delete(siteUsers).where(eq(siteUsers.id, id))
}

/** Истёкшие коды, подтверждения и сессии */
export async function cleanupAccounts(tx: Tx, now: Date) {
  const codes = await tx
    .delete(siteVerifications)
    .where(lt(siteVerifications.expiresAt, now))
    .returning({ id: siteVerifications.id })
  const sessions = await tx
    .delete(siteSessions)
    .where(lt(siteSessions.expiresAt, now))
    .returning({ id: siteSessions.id })
  return codes.length + sessions.length
}

/**
 * Аддон со своими данными о человеке. Кабинет о самих аддонах не знает: при удалении аккаунта он
 * предупреждает, что ещё удалится, и даёт каждому убрать своё в той же транзакции
 */
export type AccountAddon = {
  /** Что потеряет человек, продолжением «Вместе с аккаунтом удалится…» */
  loses: string
  has: (tx: DbOrTx, userId: string) => Promise<boolean>
  erase: (tx: Tx, userId: string) => Promise<unknown>
}
