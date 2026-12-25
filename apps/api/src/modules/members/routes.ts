import { MemberRoleChange, roleLabels, type SiteRoleKey, Uuid } from '@averra/schema'
import { Hono } from 'hono'
import { z } from 'zod'
import { canAssign, type SiteRole } from '../../auth/access'
import { type AuthEnv, forbidden, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { conflict } from '../../errors'
import type { NotifyDeps } from '../../notifications/notify'
import { recipientLabel } from '../../notifications/recipients'
import { validate } from '../../validate'
import {
  LastOwnerError,
  type LockedMember,
  MemberRefusal,
  type MemberRow,
  membersRepo,
} from './repo'
import type { RevokeAlso } from './tails'

const SiteParams = z.object({ siteId: Uuid() })
const MemberParams = SiteParams.extend({ userId: Uuid() })

/**
 * Участник для экрана: даты строкой, «это вы» — чтобы экран не предлагал менять себя. Получатели
 * уведомлений — словами своего канала; служебные видит только владелец: ими управляет только он
 */
const viewOf = (
  member: MemberRow,
  selfId: string,
  { actor, deps }: { actor: SiteRole; deps: NotifyDeps },
) => ({
  id: member.id,
  name: member.name,
  email: member.email,
  role: member.role,
  status: member.disabledAt ? ('disabled' as const) : ('active' as const),
  disabledAt: member.disabledAt,
  disabledRole: member.disabledRole,
  since: member.since,
  activeTokens: member.activeTokens,
  leadRecipients: member.leadRecipients
    .filter((recipient) => recipient.siteId !== null || actor === 'owner')
    .map((recipient) => ({
      id: recipient.id,
      channel: recipient.channel,
      title: recipientLabel(deps.channels, recipient),
      service: recipient.siteId === null,
    })),
  self: member.id === selfId,
})

const LAST_OWNER =
  'Это последний владелец установки: сначала сделайте владельцем кого-то ещё, иначе управлять установкой будет некому'

/** Администратор сайта меняет только редакторов — и только в редакторов */
const onlyEditors = (actor: SiteRole) =>
  actor === 'client'
    ? 'Администратор сайта управляет только редакторами. Остальных меняет владелец'
    : 'Менять участников может владелец или администратор сайта'

/**
 * Можно ли вошедшему трогать этого участника: по нынешней роли, у отключённого — по роли до
 * отключения. Иначе администратор сайта вернул бы доступ администратору или бывшему владельцу,
 * которых отключил владелец. Роль до отключения неизвестна — решает только владелец
 */
const canManage = (actor: SiteRole, target: Pick<LockedMember, 'role' | 'disabledRole'>) => {
  const role = target.role ?? target.disabledRole
  return role === null ? actor === 'owner' : canAssign(actor, role)
}

/**
 * Участники сайта (раздел «Настройки сайта → Участники»): список, смена роли, отключение,
 * возврат доступа и передача владения. Монтируется на /sites/:siteId/members. Доступ — то же
 * действие, что у приглашений (members.invite): владелец и администратор сайта; редактор и токен
 * — 403. Кого из участников трогать, решает assignableRoles в access.ts: владелец — всех, кроме
 * себя, администратор сайта — только редакторов. Свою роль не меняет никто: владелец отдаёт её
 * передачей владения, иначе можно было бы по ошибке остаться без доступа
 */
export function membersRoutes({
  db,
  notify,
  revokeAlso,
}: {
  db: Db
  notify: () => NotifyDeps
  revokeAlso: RevokeAlso
}) {
  const repo = membersRepo(db, revokeAlso)
  const manage = requireSite(db, 'members.invite')

  /** Вошедший — человек (токен сюда не пускает members.invite: у токена роль «редактор») */
  const selfId = (actor: AuthEnv['Variables']['actor']) =>
    actor.kind === 'user' ? actor.user.id : ''

  /**
   * Отказ проверки под блокировкой (MemberRefusal) или последнего владельца — ответом. Остальные
   * ошибки летят дальше
   */
  const refusalOf = (error: unknown) => {
    if (error instanceof LastOwnerError) return { status: 409 as const, body: conflict(LAST_OWNER) }
    if (!(error instanceof MemberRefusal)) throw error
    const body =
      error.status === 404
        ? notFound(error.message)
        : error.status === 403
          ? forbidden(error.message)
          : conflict(error.message)
    return { status: error.status, body }
  }

  return (
    new Hono<AuthEnv>()
      .get('/', validate('param', SiteParams), manage, async (c) => {
        const { siteId } = c.req.valid('param')
        const self = selfId(c.var.actor)
        const view = { actor: c.var.siteRole, deps: notify() }
        return c.json(
          (await repo.list(siteId)).map((member) => viewOf(member, self, view)),
          200,
        )
      })

      // Сменить роль действующему участнику, в том числе сделать вторым владельцем. Роль цели
      // читается и проверяется под блокировкой в транзакции записи (repo.setRole)
      .patch(
        '/:userId',
        validate('param', MemberParams),
        manage,
        validate('json', MemberRoleChange),
        async (c) => {
          const { siteId, userId } = c.req.valid('param')
          const { role } = c.req.valid('json')
          const actor = c.var.siteRole
          const self = selfId(c.var.actor)
          try {
            await repo.setRole(siteId, userId, role, (target) => {
              if (target.id === self) {
                throw new MemberRefusal(
                  409,
                  'Свою роль не поменять: владелец отдаёт её передачей владения другому участнику',
                )
              }
              if (target.role === null) {
                throw new MemberRefusal(409, 'Доступ отключён: сначала верните его')
              }
              if (!canManage(actor, target) || !canAssign(actor, role)) {
                throw new MemberRefusal(403, onlyEditors(actor))
              }
            })
          } catch (error) {
            const refusal = refusalOf(error)
            return c.json(refusal.body, refusal.status)
          }
          const updated = await repo.find(siteId, userId)
          if (!updated) throw new Error(`Участник ${userId} пропал после смены роли`)
          return c.json(viewOf(updated, self, { actor, deps: notify() }), 200)
        },
      )

      // Отключить доступ: сессии гаснут сразу, войти снова нельзя; приглашения и коды, которые он
      // выдал, гаснут в той же транзакции
      .post('/:userId/disable', validate('param', MemberParams), manage, async (c) => {
        const { siteId, userId } = c.req.valid('param')
        const actor = c.var.siteRole
        const self = selfId(c.var.actor)
        try {
          await repo.disable(siteId, userId, (target) => {
            if (target.id === self) {
              throw new MemberRefusal(409, 'Себя не отключить: выйдите из админки кнопкой «Выйти»')
            }
            if (!canManage(actor, target)) throw new MemberRefusal(403, onlyEditors(actor))
          })
        } catch (error) {
          const refusal = refusalOf(error)
          return c.json(refusal.body, refusal.status)
        }
        const updated = await repo.find(siteId, userId)
        if (!updated) throw new Error(`Участник ${userId} пропал после отключения`)
        return c.json(viewOf(updated, self, { actor, deps: notify() }), 200)
      })

      // Убрать получателей уведомлений, которые ведут к участнику (его чаты и его почта): кнопка
      // в окне «Отключить» и у отключённого. Служебных убирает только владелец
      .delete('/:userId/recipients', validate('param', MemberParams), manage, async (c) => {
        const { siteId, userId } = c.req.valid('param')
        const actor = c.var.siteRole
        const self = selfId(c.var.actor)
        const sessionActor = c.var.actor
        if (sessionActor.kind !== 'user') return c.json(forbidden('Войдите в админку'), 403)
        const target = await repo.find(siteId, userId)
        if (!target) return c.json(notFound('Участник не найден'), 404)
        if (!canManage(actor, target)) return c.json(forbidden(onlyEditors(actor)), 403)
        const deps = notify()
        let removed: number
        try {
          removed = await repo.removeRecipientsOf(siteId, userId, {
            deps,
            actor: { name: sessionActor.user.name, email: sessionActor.user.email },
            service: actor === 'owner',
          })
        } catch (error) {
          const refusal = refusalOf(error)
          return c.json(refusal.body, refusal.status)
        }
        const updated = await repo.find(siteId, userId)
        if (!updated) throw new Error(`Участник ${userId} пропал после отвязки получателей`)
        return c.json({ removed, member: viewOf(updated, self, { actor, deps }) }, 200)
      })

      // Вернуть доступ отключённому — с ролью, которую вошедший может выдать
      .post(
        '/:userId/restore',
        validate('param', MemberParams),
        manage,
        validate('json', MemberRoleChange),
        async (c) => {
          const { siteId, userId } = c.req.valid('param')
          const { role } = c.req.valid('json')
          const actor = c.var.siteRole
          const self = selfId(c.var.actor)
          try {
            await repo.restore(siteId, userId, role, (target) => {
              if (target.role !== null) throw new MemberRefusal(409, 'Доступ и так есть')
              if (!canManage(actor, target) || !canAssign(actor, role)) {
                throw new MemberRefusal(403, onlyEditors(actor))
              }
            })
          } catch (error) {
            const refusal = refusalOf(error)
            return c.json(refusal.body, refusal.status)
          }
          const updated = await repo.find(siteId, userId)
          if (!updated) throw new Error(`Участник ${userId} пропал после возврата доступа`)
          return c.json(viewOf(updated, self, { actor, deps: notify() }), 200)
        },
      )

      // Передать владение: он — владелец, вошедший — администратор сайта. Только владельцу
      .post('/:userId/transfer', validate('param', MemberParams), manage, async (c) => {
        const { siteId, userId } = c.req.valid('param')
        const self = selfId(c.var.actor)
        if (c.var.siteRole !== 'owner') {
          return c.json(forbidden('Передать владение может только владелец'), 403)
        }
        let target: LockedMember
        try {
          target = await repo.transfer(siteId, self, userId, (target) => {
            if (target.id === self)
              throw new MemberRefusal(409, 'Владение передают другому участнику')
            if (target.role === null) {
              throw new MemberRefusal(409, 'Доступ отключён: сначала верните его')
            }
            if (target.role === 'owner') {
              throw new MemberRefusal(
                409,
                `${target.name} уже владелец. Чтобы перестать быть владельцем, попросите его сменить вам роль`,
              )
            }
          })
        } catch (error) {
          const refusal = refusalOf(error)
          return c.json(refusal.body, refusal.status)
        }
        const owner = await repo.find(siteId, userId)
        if (!owner) throw new Error(`Участник ${userId} пропал после передачи владения`)
        const newRole: SiteRoleKey = 'client'
        return c.json(
          {
            owner: viewOf(owner, self, { actor: newRole, deps: notify() }),
            yourRole: newRole,
            message: `Владелец теперь ${target.name}. Ваша роль — «${roleLabels[newRole]}»`,
          },
          200,
        )
      })
  )
}
