import { and, eq, inArray, sql } from 'drizzle-orm'
import { mailOutbox, notificationChannels, notificationOutbox } from '../db/schema'
import type { Tx } from '../mail/outbox'
import type { ReadinessContext } from './channel'
import { emailChannel } from './channels/email'
import { notificationEvents } from './events'
import { ownerTargets } from './notify'
import { channelConfigOf } from './settings'

/**
 * Оба обработчика проверяют доставку после записи окончательного отказа в той же транзакции.
 * Кто последним возьмёт замок заявки, увидит и отказ другого обработчика.
 */
export async function fallbackToOwners(
  tx: Tx,
  { leadId, siteId, data }: { leadId: string | null; siteId: string | null; data: unknown },
  now: Date,
  readiness: ReadinessContext = { mailEnabled: true, mailReason: null },
) {
  if (!leadId || !siteId || !readiness.mailEnabled) return false
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`lead-fallback:${leadId}`}, 0))`,
  )
  const [other] = await tx
    .select({ id: notificationOutbox.id })
    .from(notificationOutbox)
    .where(
      and(
        eq(notificationOutbox.leadId, leadId),
        inArray(notificationOutbox.status, ['pending', 'sending', 'sent']),
      ),
    )
    .limit(1)
  if (other) return false
  const letters = await tx
    .select({ recipient: mailOutbox.recipient, status: mailOutbox.status })
    .from(mailOutbox)
    .where(and(eq(mailOutbox.leadId, leadId), eq(mailOutbox.template, 'lead-new')))
  if (letters.some((letter) => letter.status !== 'failed')) return false
  // Один адрес получает одно письмо по заявке, даже если запасное само не дошло
  // или владелец уже был среди обычных получателей.
  const tried = new Set(letters.map((letter) => letter.recipient.toLowerCase()))
  const targets = (await ownerTargets(tx)).filter(
    (owner) => !tried.has(owner.address.toLowerCase()),
  )
  if (!targets.length) return false
  const [row] = await tx
    .select()
    .from(notificationChannels)
    .where(eq(notificationChannels.kind, 'email'))
  const config = channelConfigOf('email', row, undefined, emailChannel.defaultEnabled)
  if (!emailChannel.ready(config, readiness).ok) return false
  const parsed = notificationEvents['lead.new'].schema.safeParse(data)
  if (!parsed.success) return false
  await emailChannel.enqueue(
    { tx, now, siteId, leadId },
    { event: 'lead.new', data: parsed.data },
    targets,
  )
  return true
}
