import type { SiteRoleKey } from '@averra/schema'
import { and, asc, count, eq, isNotNull, isNull, or } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { apiTokens, notificationRecipients, sessions, siteMembers, users } from '../../db/schema'
import type { DbOrTx } from '../../mail/outbox'
import { dropPendingLeadMail } from '../../notifications/channels/email'
import type { NotifyDeps } from '../../notifications/notify'
import { dropPendingFor } from '../../notifications/outbox'
import { changeLeadRecipientsIn, type RecipientsActor } from '../../notifications/recipients'
import { type RevokeAlso, revokeIssuedBy } from './tails'

// Участники сайта: владельцы установки (users.role = owner) и участники сайта (site_members),
// плюс отключённые (users.disabled_at). Правила, кто кого меняет, — в routes.ts и access.ts

/** Участник в списке: роль на сайте или null, если доступ отключён */
export type MemberRow = {
  id: string
  name: string
  email: string
  role: SiteRoleKey | null
  disabledAt: Date | null
  /** Роль до отключения (у действующих — null): кто может вернуть доступ */
  disabledRole: SiteRoleKey | null
  /** С какого времени человек в админке: пользователь или его доступ к сайту */
  since: Date
  /**
   * Сколько рабочих (не отозванных) токенов API он выпустил. Токены от входа не зависят:
   * отключение и смена роли их не гасят, поэтому окна об этом предупреждают по этому числу, а не
   * по нынешней роли (токены мог выпустить владелец, которого потом понизили)
   */
  activeTokens: number
  /**
   * Получатели уведомлений, которые ведут к этому человеку: чаты, которые он привязал, и почта
   * с его адресом. Заявки — персональные данные посетителей, а получатель от входа не зависит:
   * отключение их не трогает (чат может быть рабочей группой отдела), поэтому окно «Отключить»
   * показывает их и предлагает убрать. siteId: null — служебные уведомления установки
   */
  leadRecipients: MemberRecipient[]
}

export type MemberRecipient = {
  id: string
  siteId: string | null
  channel: string
  address: string
  label: string | null
}

/** Цель изменения, прочитанная под блокировкой: роль на сайте или null, если отключён */
export type LockedMember = {
  id: string
  name: string
  email: string
  role: SiteRoleKey | null
  disabledRole: SiteRoleKey | null
}

/**
 * Отказ проверки под блокировкой: откатывает транзакцию, маршрут отвечает этим статусом. Проверки
 * повторяются внутри транзакции, потому что между чтением списка и записью роль цели мог
 * поменять другой запрос (READ COMMITTED)
 */
export class MemberRefusal extends Error {
  constructor(
    readonly status: 403 | 404 | 409,
    message: string,
  ) {
    super(message)
  }
}

/** Проверка маршрута над целью, прочитанной под блокировкой: отказ — MemberRefusal */
export type MemberCheck = (target: LockedMember) => void

const DISABLED = 'Доступ отключён: сначала верните его'

/** Последнего владельца не стало: откатывает транзакцию. Проверяем после изменения, в ней же */
export class LastOwnerError extends Error {}

/**
 * Блокирует строки владельцев до конца транзакции. Без этого при READ COMMITTED два владельца,
 * одновременно понижающие друг друга, оба видят второго владельцем — и установка остаётся без
 * владельца. С блокировкой второе изменение ждёт первое и считает владельцев уже после него
 */
async function lockOwners(tx: DbOrTx) {
  await tx.select({ id: users.id }).from(users).where(eq(users.role, 'owner')).for('update')
}

/**
 * Цель под блокировкой строки users (FOR UPDATE) — до конца транзакции её роль не поменяет никто.
 * Блокировать после lockOwners: порядок один у всех изменений, взаимной блокировки нет. Нет
 * такого человека на сайте — MemberRefusal 404
 */
async function lockMember(tx: DbOrTx, siteId: string, userId: string): Promise<LockedMember> {
  const [user] = await tx
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      disabledAt: users.disabledAt,
      disabledRole: users.disabledRole,
    })
    .from(users)
    .where(eq(users.id, userId))
    .for('update')
  if (!user) throw new MemberRefusal(404, 'Участник не найден')
  const base = { id: user.id, name: user.name, email: user.email }
  if (user.disabledAt) return { ...base, role: null, disabledRole: user.disabledRole }
  if (user.role === 'owner') return { ...base, role: 'owner', disabledRole: null }
  const [member] = await tx
    .select({ role: siteMembers.role })
    .from(siteMembers)
    .where(and(eq(siteMembers.siteId, siteId), eq(siteMembers.userId, userId)))
  if (!member) throw new MemberRefusal(404, 'Участник не найден')
  return { ...base, role: member.role, disabledRole: null }
}

/** Сколько владельцев с доступом осталось */
async function activeOwners(tx: DbOrTx) {
  const [row] = await tx
    .select({ value: count() })
    .from(users)
    .where(and(eq(users.role, 'owner'), isNull(users.disabledAt)))
  return row?.value ?? 0
}

/**
 * Ставит роль на сайте. Владелец — роль пользователя (ему открыта вся установка, строка
 * site_members не нужна и удаляется), участник — роль member и строка site_members. После —
 * проверка, что владелец остался
 */
async function applyRole(tx: DbOrTx, siteId: string, userId: string, role: SiteRoleKey) {
  // Только действующему: отключённого роль не должна вернуть в обход «Вернуть доступ»
  const active = and(eq(users.id, userId), isNull(users.disabledAt))
  if (role === 'owner') {
    const updated = await tx
      .update(users)
      .set({ role: 'owner', updatedAt: new Date() })
      .where(active)
      .returning({ id: users.id })
    if (updated.length === 0) throw new MemberRefusal(409, DISABLED)
    await tx.delete(siteMembers).where(eq(siteMembers.userId, userId))
  } else {
    const updated = await tx
      .update(users)
      .set({ role: 'member', updatedAt: new Date() })
      .where(active)
      .returning({ id: users.id })
    if (updated.length === 0) throw new MemberRefusal(409, DISABLED)
    await tx
      .insert(siteMembers)
      .values({ siteId, userId, role })
      .onConflictDoUpdate({ target: [siteMembers.siteId, siteMembers.userId], set: { role } })
  }
  if ((await activeOwners(tx)) === 0) throw new LastOwnerError()
}

/**
 * Ведёт ли получатель к человеку: почта — по адресу (кто набрал список, не важно: важно, чей
 * ящик), чат и прочие каналы — по тому, кто привязал
 */
const leadsTo = (
  recipient: { channel: string; address: string; createdBy: string | null },
  person: { id: string; email: string },
) =>
  recipient.channel === 'email'
    ? recipient.address === person.email.toLowerCase()
    : recipient.createdBy === person.id

export function membersRepo(db: Db, revokeAlso?: RevokeAlso) {
  return {
    /**
     * Все, кто работает с сайтом: владельцы, участники сайта и отключённые. Отключённые — без
     * роли: доступ им вернут с выбором роли. Сначала владельцы, потом остальные по времени
     */
    async list(siteId: string): Promise<MemberRow[]> {
      const owners = await db
        .select({ id: users.id, name: users.name, email: users.email, since: users.createdAt })
        .from(users)
        .where(and(eq(users.role, 'owner'), isNull(users.disabledAt)))
        .orderBy(asc(users.createdAt))
      const members = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: siteMembers.role,
          since: siteMembers.createdAt,
        })
        .from(siteMembers)
        .innerJoin(users, eq(users.id, siteMembers.userId))
        .where(and(eq(siteMembers.siteId, siteId), isNull(users.disabledAt)))
        .orderBy(asc(siteMembers.createdAt))
      // Отключённые — все в установке: сайт у неё один, а строки site_members у них нет
      const disabled = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          since: users.createdAt,
          disabledAt: users.disabledAt,
          disabledRole: users.disabledRole,
        })
        .from(users)
        .where(isNotNull(users.disabledAt))
        .orderBy(asc(users.createdAt))
      const tokenRows = await db
        .select({ userId: apiTokens.createdBy, value: count() })
        .from(apiTokens)
        .where(and(isNull(apiTokens.revokedAt), isNotNull(apiTokens.createdBy)))
        .groupBy(apiTokens.createdBy)
      const tokens = new Map(tokenRows.map((row) => [row.userId, row.value]))
      // Получатели сайта и служебные: сайт в установке один, список короткий — сопоставляем здесь
      const recipients = await db
        .select({
          id: notificationRecipients.id,
          siteId: notificationRecipients.siteId,
          channel: notificationRecipients.channel,
          address: notificationRecipients.address,
          label: notificationRecipients.label,
          createdBy: notificationRecipients.createdBy,
        })
        .from(notificationRecipients)
        .where(or(eq(notificationRecipients.siteId, siteId), isNull(notificationRecipients.siteId)))
        .orderBy(asc(notificationRecipients.createdAt))
      const withTails = <T extends { id: string; email: string }>(row: T) => ({
        ...row,
        activeTokens: tokens.get(row.id) ?? 0,
        leadRecipients: recipients
          .filter((recipient) => leadsTo(recipient, row))
          .map(({ createdBy: _, ...recipient }) => recipient),
      })
      return [
        ...owners.map((row) =>
          withTails({ ...row, role: 'owner' as const, disabledAt: null, disabledRole: null }),
        ),
        ...members.map((row) => withTails({ ...row, disabledAt: null, disabledRole: null })),
        ...disabled.map((row) => withTails({ ...row, role: null })),
      ]
    },

    async find(siteId: string, userId: string) {
      return (await this.list(siteId)).find((member) => member.id === userId)
    },

    /**
     * Новая роль действующего участника. Цель читается и проверяется (check) под блокировкой, в
     * той же транзакции, что и запись. Понизили — в той же транзакции гаснет то, что он больше не
     * вправе выдавать (приглашения, коды), а владельцу, ставшему редактором, не уйдут заявки из
     * очереди писем: у редактора нет leads.read. Последний владелец — LastOwnerError
     */
    setRole: (siteId: string, userId: string, role: SiteRoleKey, check: MemberCheck = () => {}) =>
      db.transaction(async (tx) => {
        await lockOwners(tx)
        const target = await lockMember(tx, siteId, userId)
        check(target)
        if (target.role === null) throw new MemberRefusal(409, DISABLED)
        if (target.role === role) return
        await applyRole(tx, siteId, userId, role)
        await revokeIssuedBy(tx, userId, role, new Date(), revokeAlso)
        if (target.role === 'owner' && role === 'editor') {
          await dropPendingLeadMail(tx, { address: target.email })
        }
      }),

    /**
     * Отключить: отметка с прежней ролью, роль member, доступ ко всем сайтам и все сессии — одной
     * транзакцией. Второй браузер человека получит 401 на следующем же запросе, войти снова не
     * даст Better Auth (auth/auth.ts). В той же транзакции отзываются его ждущие приглашения и
     * коды, а неотправленные письма о заявках, которые шли ему как владельцу, удаляются (если адрес
     * не стоит получателем заявок сайта). Роль до отключения — из чтения под блокировкой. Уже
     * отключён — ничего не меняется. Последний владелец — LastOwnerError
     */
    disable: (siteId: string, userId: string, check: MemberCheck = () => {}, now = new Date()) =>
      db.transaction(async (tx) => {
        await lockOwners(tx)
        const target = await lockMember(tx, siteId, userId)
        check(target)
        if (target.role === null) return
        await tx
          .update(users)
          .set({ disabledAt: now, disabledRole: target.role, role: 'member', updatedAt: now })
          .where(eq(users.id, userId))
        await tx.delete(siteMembers).where(eq(siteMembers.userId, userId))
        await tx.delete(sessions).where(eq(sessions.userId, userId))
        await revokeIssuedBy(tx, userId, null, now, revokeAlso)
        await dropPendingLeadMail(tx, { address: target.email })
        if ((await activeOwners(tx)) === 0) throw new LastOwnerError()
      }),

    /** Вернуть доступ с ролью. Цель проверяется под блокировкой; уже с доступом — 409 */
    restore: (siteId: string, userId: string, role: SiteRoleKey, check: MemberCheck = () => {}) =>
      db.transaction(async (tx) => {
        await lockOwners(tx)
        const target = await lockMember(tx, siteId, userId)
        check(target)
        if (target.role !== null) throw new MemberRefusal(409, 'Доступ и так есть')
        await tx
          .update(users)
          .set({ disabledAt: null, disabledRole: null })
          .where(and(eq(users.id, userId), isNotNull(users.disabledAt)))
        await applyRole(tx, siteId, userId, role)
      }),

    /**
     * Передать владение: тот становится владельцем, а прежний — администратором сайта. Одной
     * транзакцией: владелец есть всё время. Цель проверяется под блокировкой (check); прежний
     * владелец теряет право приглашать администраторов — такие его приглашения гаснут
     */
    transfer: (siteId: string, fromId: string, toId: string, check: MemberCheck = () => {}) =>
      db.transaction(async (tx) => {
        await lockOwners(tx)
        // Отдаёт владение только действующий владелец: его могли понизить, пока шёл запрос
        const from = await lockMember(tx, siteId, fromId)
        if (from.role !== 'owner') {
          throw new MemberRefusal(403, 'Передать владение может только владелец')
        }
        const target = await lockMember(tx, siteId, toId)
        check(target)
        await applyRole(tx, siteId, toId, 'owner')
        await applyRole(tx, siteId, fromId, 'client')
        await revokeIssuedBy(tx, fromId, 'client', new Date(), revokeAlso)
        return target
      }),

    /**
     * Убрать получателей уведомлений, которые ведут к человеку (MemberRow.leadRecipients): кнопка
     * в окне «Отключить» и у отключённого. Ждущие им сообщения и письма о заявках удаляются вместе
     * с ними. Смена получателей заявок сайта — через changeLeadRecipientsIn: владельцы узнают, куда
     * теперь уходят заявки. service — убирать и служебных (их ведёт только владелец). Сколько убрано
     */
    removeRecipientsOf: (
      siteId: string,
      userId: string,
      { deps, actor, service }: { deps: NotifyDeps; actor: RecipientsActor; service: boolean },
    ) =>
      db.transaction(async (tx) => {
        const [person] = await tx
          .select({ id: users.id, email: users.email })
          .from(users)
          .where(eq(users.id, userId))
        if (!person) throw new MemberRefusal(404, 'Участник не найден')
        const rows = await tx
          .select()
          .from(notificationRecipients)
          .where(
            service
              ? or(eq(notificationRecipients.siteId, siteId), isNull(notificationRecipients.siteId))
              : eq(notificationRecipients.siteId, siteId),
          )
        const mine = rows.filter((row) => leadsTo(row, person))
        const drop = async (inner: DbOrTx, row: (typeof mine)[number]) => {
          await dropPendingFor(inner, row.id)
          await inner.delete(notificationRecipients).where(eq(notificationRecipients.id, row.id))
          // Почта канала ложится сразу в очередь писем, мимо notification_outbox: чистим и её
          if (row.channel === 'email' && row.siteId !== null) {
            await dropPendingLeadMail(inner, { address: row.address, siteId: row.siteId })
          }
        }
        const ofSite = mine.filter((row) => row.siteId !== null)
        if (ofSite.length > 0) {
          // Самому ушедшему о смене не пишем: куда теперь уходят заявки, ему знать незачем
          const leaving = new Set(ofSite.map((row) => row.id))
          await changeLeadRecipientsIn(
            tx,
            deps,
            { siteId, actor, now: new Date(), unreachable: (row) => leaving.has(row.id) },
            async (inner) => {
              for (const row of ofSite) await drop(inner, row)
            },
          )
        }
        for (const row of mine.filter((item) => item.siteId === null)) await drop(tx, row)
        return mine.length
      }),
  }
}
