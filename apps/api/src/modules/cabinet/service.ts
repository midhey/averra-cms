import { and, desc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { hashVerificationIdentifier } from '../../auth/password-reset'
import type { SecretBox } from '../../crypto/secret-box'
import type { Db } from '../../db/client'
import { leads, mailOutbox, siteSessions, siteUsers } from '../../db/schema'
import { enqueueMail, type Tx } from '../../mail/outbox'
import { accountCodeMinutes } from '../../mail/templates/account-login'
import { toMailLine } from '../../mail/templates/line'
import { toHex } from '../../secrets'
import { createAccountAuth, type PasskeyResponse } from '../accounts/auth'
import {
  type AccountAddon,
  deleteAccount,
  dropCode,
  dropConfirmation,
  failQueuedCodes,
  findAccount,
  listPasskeys,
  lockAccountEmail,
  passkeyOwner,
  removePasskey,
  saveConfirmation,
  takeConfirmation,
} from '../accounts/repo'

// Личный кабинет сайта: вход на общем механизме (modules/accounts), согласие, профиль и заявки
// человека. HTTP и страницы — в routes.ts и pages.ts

const registrationMinutes = 15
/** Последних заявок в кабинете: листать их человеку незачем, а страница не растёт без предела */
const REQUESTS_SHOWN = 50
/** Ключей у одного человека: устройств больше не бывает, а таблица не растёт без предела */
export const PASSKEYS_MAX = 10

export const cabinetConsent = [
  'Даю согласие на обработку персональных данных по ',
  'политике',
  ' этого сайта',
] as const

type Site = { id: string; name: string }
const registration = (siteId: string, email: string) => ({
  purpose: 'cabinet-register',
  siteId,
  email,
})

export type CabinetOptions = {
  /** Адрес сайта (SITE_URL): кабинет живёт на нём же, /account */
  origin: string
  secret: string
  secretBox?: SecretBox | undefined
  addons?: readonly AccountAddon[]
}

export function createCabinet(db: Db, { origin, secret, secretBox, addons = [] }: CabinetOptions) {
  const accounts = createAccountAuth(db, {
    origin,
    cookieName: 'averra_account',
    secure: origin.startsWith('https:'),
    secret,
    codeMinutes: accountCodeMinutes,
  })
  const digest = (confirmation: string, policyUrl: string) =>
    hashVerificationIdentifier(
      `cabinet-confirmation:${JSON.stringify([secret, policyUrl, confirmation])}`,
    )
  async function enter(tx: Tx, siteId: string, email: string, request: Request, name?: string) {
    const { user, cookie } = await accounts.signIn(tx, { siteId, email, name }, request)
    return { status: 'ok', id: user.id, cookie } as const
  }

  return {
    origin,

    /** Человек кабинета. Аккаунт из аддона без согласия сайта — для кабинета гость */
    async person(request: Request, siteId: string) {
      const user = await accounts.session(request, siteId)
      if (!user) return undefined
      const [row] = await db
        .select({ id: siteUsers.id })
        .from(siteUsers)
        .where(and(eq(siteUsers.id, user.id), isNotNull(siteUsers.consentAt)))
      return row && user
    },

    async known(siteId: string, email: string) {
      const [row] = await db
        .select({ id: siteUsers.id })
        .from(siteUsers)
        .where(and(eq(siteUsers.siteId, siteId), eq(siteUsers.email, email)))
      return Boolean(row)
    },

    async requestCode(site: Site, email: string) {
      await db.transaction(async (tx) => {
        await lockAccountEmail(tx, email)
        await dropConfirmation(tx, registration(site.id, email))
        await failQueuedCodes(tx, { siteId: site.id, email, template: 'account-login' })
        const code = await accounts.issueCode(tx, email)
        await enqueueMail(tx, {
          template: 'account-login',
          to: email,
          siteId: site.id,
          data: { code, siteName: toMailLine(site.name, 80, 'сайт') },
          secretBox,
        })
      })
    },

    async verifyCode(
      site: Site,
      policyUrl: string,
      { email, code }: { email: string; code: string },
      request: Request,
    ) {
      return db.transaction(async (tx) => {
        await lockAccountEmail(tx, email)
        // Неверный код тратит попытку, поэтому выходим без отката
        if (!(await accounts.checkCode(tx, email, code))) return { status: 'invalid' } as const
        const account = await findAccount(tx, email)
        if (account && account.siteId !== site.id) return { status: 'invalid' } as const
        await dropCode(tx, email)
        if (account?.consentAt) return enter(tx, site.id, email, request)
        const confirmation = toHex(crypto.getRandomValues(new Uint8Array(32)))
        await saveConfirmation(
          tx,
          registration(site.id, email),
          await digest(confirmation, policyUrl),
          new Date(Date.now() + registrationMinutes * 60_000),
        )
        return { status: 'register', confirmation, name: account?.name ?? '' } as const
      })
    },

    async register(
      site: Site,
      policyUrl: string,
      { email, confirmation, name }: { email: string; confirmation: string; name: string },
      request: Request,
    ) {
      const value = await digest(confirmation, policyUrl)
      return db.transaction(async (tx) => {
        await lockAccountEmail(tx, email)
        if (!(await takeConfirmation(tx, registration(site.id, email), value)))
          return { status: 'invalid' } as const
        const account = await findAccount(tx, email)
        if (account && account.siteId !== site.id) return { status: 'invalid' } as const
        const entered = await enter(tx, site.id, email, request, name)
        await tx
          .update(siteUsers)
          .set({
            name,
            consentAt: new Date(),
            consentText: cabinetConsent.join(''),
            consentPolicyUrl: policyUrl,
            updatedAt: new Date(),
          })
          .where(eq(siteUsers.id, entered.id))
        return entered
      })
    },

    /**
     * Заявки человека: отправленные после входа, а из остальных — те, где он сам указал эту почту.
     * Почта подтверждена входом: чужая заявка попадёт сюда, только если её автор вписал этот адрес
     */
    requests(siteId: string, person: { id: string; email: string }) {
      return db
        .select({
          id: leads.id,
          source: leads.source,
          formTitle: leads.formTitle,
          data: leads.data,
          status: leads.status,
          createdAt: leads.createdAt,
        })
        .from(leads)
        .where(
          and(
            eq(leads.siteId, siteId),
            or(
              eq(leads.accountId, person.id),
              and(
                isNull(leads.accountId),
                sql`exists (select 1 from jsonb_array_elements(${leads.data}) as field
                  where field->>'type' = 'email' and lower(field->>'value') = ${person.email.toLowerCase()})`,
              ),
            ),
          ),
        )
        .orderBy(desc(leads.createdAt), desc(leads.id))
        .limit(REQUESTS_SHOWN)
    },

    async rename(id: string, name: string) {
      await db.update(siteUsers).set({ name, updatedAt: new Date() }).where(eq(siteUsers.id, id))
    },

    passkeys: (id: string) => listPasskeys(db, id),
    passkeyAddOptions: accounts.passkeyAddOptions,
    passkeyAdd: accounts.passkeyAdd,
    passkeyRemove: (userId: string, id: string) => removePasskey(db, userId, id),
    passkeyLoginOptions: accounts.passkeyLoginOptions,
    /** Cookie новой сессии. undefined — ключ удалён, чужой или устройство ответило не то */
    async passkeyLogin(siteId: string, request: Request, response: PasskeyResponse) {
      const owner = await passkeyOwner(db, response.id)
      if (owner?.siteId !== siteId || !owner.consentAt) return undefined
      return accounts.passkeyLogin(request, response)
    },

    signOut: accounts.signOut,
    async signOutEverywhere(id: string) {
      await db.delete(siteSessions).where(eq(siteSessions.userId, id))
    },

    /** Что ещё удалится вместе с аккаунтом: по строке от каждого аддона, где человек есть */
    async losses(id: string) {
      const found = await Promise.all(
        addons.map(async (addon) => ((await addon.has(db, id)) ? [addon.loses] : [])),
      )
      return found.flat()
    },

    async remove(siteId: string, person: { id: string; email: string }) {
      await db.transaction(async (tx) => {
        await lockAccountEmail(tx, person.email)
        for (const addon of addons) await addon.erase(tx, person.id)
        await deleteAccount(tx, person.id)
        await dropCode(tx, person.email)
        await dropConfirmation(tx, registration(siteId, person.email))
        await tx
          .delete(mailOutbox)
          .where(
            and(
              eq(mailOutbox.siteId, siteId),
              eq(mailOutbox.recipient, person.email),
              eq(mailOutbox.template, 'account-login'),
            ),
          )
      })
    },
  }
}

export type Cabinet = ReturnType<typeof createCabinet>
