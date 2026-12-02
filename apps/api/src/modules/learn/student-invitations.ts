import type { LearnGrantAccess, LearnInviteStudent } from '@averra/schema'
import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { learnInvitations, learnStudents, mailOutbox } from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { grantTarget, writeGrant } from './student-access'

export function lockLearnEmail(tx: Tx, email: string) {
  // Выдача приглашения, вход и удаление должны видеть операции друг друга по одному адресу.
  return tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`learn-student:${email}`}, 0))`,
  )
}

const byEmail = (siteId: string, email: string) =>
  and(eq(learnInvitations.siteId, siteId), eq(learnInvitations.email, email))
const byId = (siteId: string, id: string) =>
  and(eq(learnInvitations.siteId, siteId), eq(learnInvitations.id, id))

export async function findInvitation(tx: Tx, siteId: string, email: string) {
  const [invitation] = await tx.select().from(learnInvitations).where(byEmail(siteId, email))
  return invitation
}

export async function queueStudentInvitation(
  db: Db,
  siteId: string,
  input: LearnInviteStudent,
  actorId: string,
  queue: (tx: Tx, existingStudent: boolean) => Promise<unknown>,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    await lockLearnEmail(tx, input.email)
    const target = input.grant && (await grantTarget(tx, siteId, input.grant))
    if (input.grant && !target) return false
    const [student] = await tx
      .select({ id: learnStudents.id })
      .from(learnStudents)
      .where(and(eq(learnStudents.siteId, siteId), eq(learnStudents.email, input.email)))
      .for('update')
    if (student) {
      if (target && input.grant)
        await writeGrant(tx, student.id, target, input.grant.expiresAt, actorId, now)
    } else {
      await tx
        .insert(learnInvitations)
        .values({
          siteId,
          email: input.email,
          name: input.name ?? '',
          grant: input.grant,
          grantedBy: actorId,
        })
        .onConflictDoUpdate({
          target: [learnInvitations.siteId, learnInvitations.email],
          // Повторная отправка письма без новых параметров сохраняет прежнее приглашение.
          set: {
            email: input.email,
            ...(input.name !== undefined && { name: input.name }),
            ...(input.grant && { grant: input.grant, grantedBy: actorId }),
          },
        })
    }
    await queue(tx, Boolean(student))
    return true
  })
}

export async function acceptInvitation(
  tx: Tx,
  invitation: typeof learnInvitations.$inferSelect,
  studentId: string,
  now: Date,
) {
  const { grant, siteId, grantedBy } = invitation
  if (grant && (!grant.expiresAt || Date.parse(grant.expiresAt) > now.getTime())) {
    const target = await grantTarget(tx, siteId, grant)
    if (target) await writeGrant(tx, studentId, target, grant.expiresAt, grantedBy, now)
  }
  await tx.delete(learnInvitations).where(eq(learnInvitations.id, invitation.id))
}

async function withInvitation<T>(
  db: Db,
  siteId: string,
  id: string,
  update: (tx: Tx, invitation: typeof learnInvitations.$inferSelect) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    const [initial] = await tx
      .select({ email: learnInvitations.email })
      .from(learnInvitations)
      .where(byId(siteId, id))
    if (!initial) return undefined
    await lockLearnEmail(tx, initial.email)
    const [invitation] = await tx.select().from(learnInvitations).where(byId(siteId, id))
    return invitation ? update(tx, invitation) : undefined
  })
}

export function cancelInvitation(db: Db, siteId: string, id: string) {
  return withInvitation(db, siteId, id, async (tx, invitation) => {
    await tx.delete(learnInvitations).where(byId(siteId, id))
    await tx
      .delete(mailOutbox)
      .where(
        and(
          eq(mailOutbox.siteId, siteId),
          eq(mailOutbox.recipient, invitation.email),
          eq(mailOutbox.template, 'learn-invitation'),
          eq(mailOutbox.status, 'pending'),
        ),
      )
    return true
  })
}

export function setInvitationGrant(
  db: Db,
  siteId: string,
  id: string,
  grant: LearnGrantAccess,
  actorId: string,
) {
  return withInvitation(db, siteId, id, async (tx) => {
    if (!(await grantTarget(tx, siteId, grant))) return undefined
    await tx.update(learnInvitations).set({ grant, grantedBy: actorId }).where(byId(siteId, id))
    return { id }
  })
}

export function changeInvitationTerm(
  db: Db,
  siteId: string,
  id: string,
  expiresAt?: string | null,
) {
  return withInvitation(db, siteId, id, async (tx, { grant }) => {
    if (!grant) return false
    if (
      expiresAt !== undefined &&
      (!grant.expiresAt || (expiresAt && expiresAt <= grant.expiresAt))
    )
      return false
    await tx
      .update(learnInvitations)
      .set({ grant: expiresAt === undefined ? null : { ...grant, expiresAt } })
      .where(byId(siteId, id))
    return true
  })
}
