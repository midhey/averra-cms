import type { SiteRoleKey } from '@averra/schema'
import { and, eq, gt, isNotNull, isNull, notInArray } from 'drizzle-orm'
import { assignableRoles, can } from '../../auth/access'
import { notificationLinkCodes, siteMembers, userInvitations, users } from '../../db/schema'
import type { DbOrTx } from '../../mail/outbox'

/**
 * Отозвать права, которые человек выдал не через модули сайта, в той же транзакции: у Learn это код
 * сопряжения озвучки. Функцию передаёт сборка (app.ts), сам модуль Learn здесь не импортируется.
 * Параметр обязателен: забытая функция молча оставила бы человеку выданный им код
 */
export type RevokeAlso = (tx: DbOrTx, userId: string, role: SiteRoleKey | null) => Promise<void>

// «Хвосты» прав участника: то, что он выдал, пока имел роль, и что продолжило бы действовать после
// отключения или понижения, — ждущие приглашения, код сопряжения озвучки, код привязки чата
// Telegram. Права, выданные по ним, не должны переживать права автора: отзываем в той же
// транзакции, что меняет роль. Получателей заявок здесь не трогаем — их показывает окно
// «Отключить» и убирает отдельной кнопкой (рабочий чат отдела молча терять нельзя)

/**
 * Отозвать то, что автор больше не вправе выдавать. role — его новая роль на сайте, null —
 * доступ отключён (отзывается всё)
 */
export async function revokeIssuedBy(
  tx: DbOrTx,
  userId: string,
  role: SiteRoleKey | null,
  now: Date,
  revokeAlso: RevokeAlso,
) {
  // Приглашения: остаются только те, чью роль он и сейчас может выдать
  const allowed = (role === null ? [] : assignableRoles[role]).filter(
    (value): value is 'editor' | 'client' => value !== 'owner',
  )
  await tx
    .update(userInvitations)
    .set({ revokedAt: now })
    .where(
      and(
        eq(userInvitations.invitedBy, userId),
        isNull(userInvitations.acceptedAt),
        isNull(userInvitations.revokedAt),
        gt(userInvitations.expiresAt, now),
        ...(allowed.length > 0 ? [notInArray(userInvitations.role, allowed)] : []),
      ),
    )

  await revokeAlso(tx, userId, role)

  // Код привязки чата: служебные — только владелец, заявки сайта — leads.settings. Погашение
  // кода само проверяет права автора (telegram/binder.ts), здесь — чтобы код не лежал вовсе
  const keepService = role === 'owner'
  const keepSite = role !== null && can(role, 'leads.settings')
  if (!keepService || !keepSite) {
    await tx
      .delete(notificationLinkCodes)
      .where(
        and(
          eq(notificationLinkCodes.createdBy, userId),
          isNull(notificationLinkCodes.usedAt),
          keepService
            ? isNotNull(notificationLinkCodes.siteId)
            : keepSite
              ? isNull(notificationLinkCodes.siteId)
              : undefined,
        ),
      )
  }
}

/**
 * Может ли автор приглашения сейчас выдать эту роль на этом сайте: не отключён и его нынешняя
 * роль это позволяет (assignableRoles). Приглашение без автора (команда member:invite или автора
 * удалили) — может: его выдал владелец установки с сервера. Проверяется при приёме ссылки — на
 * случай, если роль автора поменяли в обход раздела «Участники» (командой на сервере)
 */
export async function inviterMayGrant(
  tx: DbOrTx,
  invitation: { invitedBy: string | null; siteId: string; role: 'editor' | 'client' },
) {
  if (invitation.invitedBy === null) return true
  const [author] = await tx
    .select({ role: users.role, disabledAt: users.disabledAt, memberRole: siteMembers.role })
    .from(users)
    .leftJoin(
      siteMembers,
      and(eq(siteMembers.userId, users.id), eq(siteMembers.siteId, invitation.siteId)),
    )
    .where(eq(users.id, invitation.invitedBy))
  if (!author || author.disabledAt !== null) return false
  const role: SiteRoleKey | null = author.role === 'owner' ? 'owner' : author.memberRole
  return role !== null && assignableRoles[role].includes(invitation.role)
}
