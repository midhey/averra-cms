import {
  FOOTER_CONSENT_TEXT,
  FOOTER_FORM_ID,
  type FormField,
  footerFormFields,
  form,
  type LeadAttribution,
  type LeadSource,
  type LeadValue,
  leadFormLabel,
  MAIN_PAGE_SLUG,
  type MailAddress,
  visibleBlocks,
} from '@averra/schema'
import { and, desc, eq, gt, isNotNull, max, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { Db } from '../../db/client'
import { mailOutbox, pageRevisions, pages, type StoredLeadField, sites } from '../../db/schema'
import { checkDailyMail, dailyMailLimits } from '../../mail/daily-limits'
import { mailboxKey } from '../../mail/mailbox-key'
import { type DbOrTx, enqueueMail } from '../../mail/outbox'
import { leadFormLine } from '../../mail/templates/lead-new'
import { toMailLine } from '../../mail/templates/line'
import { type NotifyDeps, notify } from '../../notifications/notify'
import { movedPageSlug } from '../shared/page-moves'
import { policyOf } from '../shared/policy-page'
import { publishedFooter } from '../shared/stored-footer'
import { leadsRepo } from './repo'

// Приём заявки: поиск формы в опубликованной версии страницы и запись заявки вместе
// с уведомлениями о ней (модуль уведомлений) и подтверждением посетителю. HTTP и антиспам —
// в public-routes.ts

/** Подтверждение посетителю — не чаще раза в сутки в один ящик с одного сайта */
const CONFIRMATION_PERIOD_MS = 24 * 60 * 60 * 1000

/** Адрес страницы на сайте: главная открывается по корню */
export const pagePath = (slug: string) => (slug === MAIN_PAGE_SLUG ? '/' : `/${slug}`)

type FormProps = z.output<typeof form.props>

/**
 * Форма на сайте — блок «Форма» опубликованной страницы или форма подвала — и всё, что нужно,
 * чтобы принять по ней заявку
 */
export type PublishedForm = {
  site: { id: string; name: string; confirmation: boolean }
  page: { id: string; slug: string; version: number | null }
  blockId: string
  /** Блок «Форма» на странице или форма «Перезвоните мне» в подвале */
  source: LeadSource
  props: Pick<FormProps, 'title' | 'fields' | 'successText' | 'consentText' | 'policyUrl'>
}

/** Последняя версия опубликованной страницы — её номер пишется в согласие заявки */
async function publishedVersion(db: Db, pageId: string) {
  const [revision] = await db
    .select({ version: max(pageRevisions.version) })
    .from(pageRevisions)
    .where(eq(pageRevisions.pageId, pageId))
  return revision?.version ?? null
}

/** Время публикации из адреса формы (?v=, его ставит сборка сайта). Не время — undefined */
function seenDate(seenAt: string | undefined) {
  const at = seenAt ? new Date(seenAt) : undefined
  return at && !Number.isNaN(at.getTime()) ? at : undefined
}

/**
 * Нынешний адрес страницы, которую видел посетитель, если по адресу формы теперь другая. Прежний
 * адрес перенесённой страницы могла занять её копия, а у копии те же id блоков: по адресу и блоку их
 * не различить, а версия с этим временем публикации есть только у той, что была открыта.
 * undefined — по адресу всё та же страница или версию не узнать
 */
async function seenPageSlug(
  db: Db,
  siteId: string,
  slug: string,
  blockId: string,
  seenAt: string | undefined,
) {
  const at = seenDate(seenAt)
  if (!at) return undefined
  const block = JSON.stringify({ blocks: [{ id: blockId, type: 'form' }] })
  const seen = await db
    .selectDistinct({ slug: pages.slug })
    .from(pageRevisions)
    .innerJoin(pages, eq(pages.id, pageRevisions.pageId))
    .where(
      and(
        eq(pageRevisions.siteId, siteId),
        eq(pageRevisions.publishedAt, at),
        sql`${pageRevisions.content} @> ${block}::jsonb`,
      ),
    )
  // Две страницы опубликовали в одну миллисекунду — не гадаем
  const [only, another] = seen
  return only && !another && only.slug !== slug ? only.slug : undefined
}

/**
 * Согласие из той версии страницы, которую видел посетитель: seenAt — время её публикации из
 * адреса формы (?v=). Вкладку могли открыть до новой публикации, и
 * в заявку должен лечь текст согласия и ссылка на политику, под которыми человек поставил
 * флажок. undefined — такой версии нет (адрес подделан, страницу пересоздали) или в ней нет
 * этой формы: тогда остаётся согласие нынешней версии, как раньше
 */
async function seenConsent(db: Db, pageId: string, blockId: string, seenAt: string | undefined) {
  const at = seenDate(seenAt)
  if (!at) return undefined
  const [revision] = await db
    .select({ version: pageRevisions.version, content: pageRevisions.content })
    .from(pageRevisions)
    .where(and(eq(pageRevisions.pageId, pageId), eq(pageRevisions.publishedAt, at)))
    .orderBy(desc(pageRevisions.version))
    .limit(1)
  const block = revision?.content.blocks?.find(
    (candidate) => candidate.id === blockId && candidate.type === 'form',
  )
  if (!revision || !block) return undefined
  const props = form.props.safeParse(block.props)
  if (!props.success) return undefined
  const { consentText, policyUrl } = props.data
  return { version: revision.version, consentText, policyUrl }
}

/**
 * Блок «Форма» с этим id в ОПУБЛИКОВАННОЙ версии страницы — не в черновике: принимаем то, что
 * видит посетитель. Данные из базы снова идут в работу, поэтому блок проверяется нынешней схемой.
 * Поля проверяются по нынешней версии, а согласие — по той, что видел посетитель (seenAt,
 * seenConsent). undefined — страница не опубликована, блока нет, это не форма, он скрыт на сайте
 * или не проходит схему
 */
export async function findPublishedForm(
  db: Db,
  siteId: string,
  slug: string,
  blockId: string,
  log?: (message: string) => void,
  seenAt?: string,
): Promise<PublishedForm | undefined> {
  const seen = await seenPageSlug(db, siteId, slug, blockId, seenAt)
  if (seen !== undefined) return formAt(db, siteId, seen, blockId, log, seenAt)
  const found = await formAt(db, siteId, slug, blockId, log, seenAt)
  if (found) return found
  // Страницу перенесли, а посетитель открыл её раньше или сайт ещё не пересобран: форма шлёт
  // прежний адрес. Заявка не теряется — она ложится к странице по нынешнему
  const moved = await movedPageSlug(db, siteId, slug)
  return moved === undefined ? undefined : formAt(db, siteId, moved, blockId, log, seenAt)
}

async function formAt(
  db: Db,
  siteId: string,
  slug: string,
  blockId: string,
  log: ((message: string) => void) | undefined,
  seenAt: string | undefined,
): Promise<PublishedForm | undefined> {
  if (blockId === FOOTER_FORM_ID) return findFooterForm(db, siteId, slug)
  const [row] = await db
    .select({
      siteName: sites.name,
      confirmation: sites.leadConfirmation,
      pageId: pages.id,
      published: pages.published,
    })
    .from(pages)
    .innerJoin(sites, eq(sites.id, pages.siteId))
    .where(and(eq(pages.siteId, siteId), eq(pages.slug, slug), isNotNull(pages.published)))
  // Скрытый блок публикация оставляет в pages.published (его видно в истории), но на сайте его
  // нет — и заявок он не принимает, как удалённый: форму часто прячут, чтобы остановить спам
  const block =
    row?.published &&
    visibleBlocks(row.published.blocks).find(
      (candidate) => candidate.id === blockId && candidate.type === 'form',
    )
  if (!row || !block) return undefined
  const props = form.props.safeParse(block.props)
  if (!props.success) {
    // Опубликовали до того, как схема стала строже (например, вариант выбора с табуляцией из
    // Excel): заявки этой формы не принимаются целиком, пока страницу не переопубликуют.
    // Строка в лог — чтобы студия заметила; данных посетителя в ней нет
    log?.(
      `Форма ${siteId}/${slug}/${blockId}: опубликованный блок не проходит схему, заявки не принимаются — переопубликуйте страницу`,
    )
    return undefined
  }
  const seen = await seenConsent(db, row.pageId, blockId, seenAt)
  return {
    site: {
      id: siteId,
      name: row.siteName,
      confirmation: row.confirmation,
    },
    page: {
      id: row.pageId,
      slug,
      version: seen ? seen.version : await publishedVersion(db, row.pageId),
    },
    blockId,
    source: 'block',
    props: seen
      ? { ...props.data, consentText: seen.consentText, policyUrl: seen.policyUrl }
      : props.data,
  }
}

/**
 * Форма «Перезвоните мне» подвала — такая, какой её видит посетитель этой страницы: подвал
 * опубликован и большой, страница опубликована и подвал на ней не скрыт, политика
 * конфиденциальности опубликована (без неё форма на сайт не выводится). undefined — формы нет
 */
async function findFooterForm(
  db: Db,
  siteId: string,
  slug: string,
): Promise<PublishedForm | undefined> {
  const [row] = await db
    .select({
      siteName: sites.name,
      confirmation: sites.leadConfirmation,
      footerPublished: sites.footerPublished,
      pageId: pages.id,
      published: pages.published,
    })
    .from(pages)
    .innerJoin(sites, eq(sites.id, pages.siteId))
    .where(and(eq(pages.siteId, siteId), eq(pages.slug, slug), isNotNull(pages.published)))
  const footer = row && publishedFooter(row)
  if (!row || footer?.layout !== 'big' || row.published?.hideFooter === true) return undefined
  const policy = await policyOf(db, siteId)
  if (!policy?.published) return undefined
  return {
    site: { id: siteId, name: row.siteName, confirmation: row.confirmation },
    page: { id: row.pageId, slug, version: await publishedVersion(db, row.pageId) },
    blockId: FOOTER_FORM_ID,
    source: 'footer',
    props: {
      title: footer.callback.title,
      fields: [...footerFormFields],
      successText: footer.callback.successText,
      consentText: FOOTER_CONSENT_TEXT,
      policyUrl: pagePath(policy.slug),
    },
  }
}

/** Значение поля так, как его читает человек: в письме, карточке и CSV */
export function displayValue(field: Pick<StoredLeadField, 'type' | 'value'>) {
  if (typeof field.value === 'boolean') return field.value ? 'да' : 'нет'
  return field.value
}

/** Снимок заявки: ключ, подпись и тип поля рядом со значением — форму потом переименуют */
export function leadSnapshot(fields: readonly FormField[], values: Record<string, LeadValue>) {
  return fields.map(
    (field): StoredLeadField => ({
      name: field.name,
      label: field.label,
      type: field.type,
      // Только своё свойство: ключ поля «constructor» иначе нашёлся бы у Object.prototype
      value:
        (Object.hasOwn(values, field.name) ? values[field.name] : undefined) ??
        (field.type === 'checkbox' ? false : ''),
    }),
  )
}

/** Почта посетителя — первое заполненное поле «Почта». Она уже прошла MailAddress в схеме формы */
function visitorEmail(data: readonly StoredLeadField[]): MailAddress | undefined {
  const email = data.find((field) => field.type === 'email' && field.value !== '')
  return typeof email?.value === 'string' ? email.value : undefined
}

/**
 * Ставили ли подтверждение с этого сайта за последние сутки в этот же ящик. Сравниваем ящики
 * (mailboxKey), а не адреса: иначе vasya+1@…, vasya+2@… и V.asya@gmail.com получали бы каждый
 * своё письмо, и форму можно было бы превратить в рассылку в один ящик
 */
async function confirmedRecently(tx: DbOrTx, siteId: string, email: string, now: Date) {
  const [row] = await tx
    .select({ id: mailOutbox.id })
    .from(mailOutbox)
    .where(
      and(
        eq(mailOutbox.siteId, siteId),
        eq(mailOutbox.template, 'lead-received'),
        eq(mailOutbox.recipientKey, mailboxKey(email)),
        gt(mailOutbox.createdAt, new Date(now.getTime() - CONFIRMATION_PERIOD_MS)),
      ),
    )
    .limit(1)
  return row !== undefined
}

type AcceptInput = {
  attribution?: LeadAttribution
  form: PublishedForm
  /** Проверенные значения по leadValuesSchema: только поля формы и согласие */
  values: Record<string, LeadValue>
  /** Каналы уведомлений и состояние почты: что не готово, туда не ставим */
  notifications: NotifyDeps
  /** Адрес админки: ссылка на заявку в уведомлении */
  adminUrl: string
  /** Ключ отправки от скрипта сайта (SUBMISSION_KEY_FIELD): повтор с ним не сохраняется */
  submissionKey?: string
  /** Человек вошёл в кабинет сайта: заявка появится у него там */
  accountId?: string | undefined
  now?: Date
}

/**
 * Заявка и уведомления о ней — одной транзакцией: упадёт запись уведомления — не будет и заявки,
 * а посетитель увидит ошибку, а не «отправлено», о котором никто не узнает. Уведомление «Новая
 * заявка» — получателям сайта по готовым каналам (никого — владельцам письмом, notify).
 * Подтверждение посетителю с фиксированным текстом — письмом, если почта работает, он указал
 * почту, подтверждение на сайте включено, сутки ему его не ставили и суточный потолок сайта
 * (dailyMailLimits.leadConfirmations) не выбран. confirmationLimited — не поставили из-за потолка:
 * вызывающий пишет это в журнал
 */
export async function acceptLead(db: Db, input: AcceptInput) {
  const { form: published, values, notifications, adminUrl, now = new Date() } = input
  const { site, page, props } = published
  const data = leadSnapshot(props.fields, values)
  const email = visitorEmail(data)

  return db.transaction(async (tx) => {
    const { submissionKey } = input
    if (submissionKey) {
      // Повтор той же отправки (двойной клик, повтор после обрыва связи) — успех без второй
      // заявки и без вторых писем. Замок по ключу: два одновременных запроса не разминутся,
      // второй дождётся первого и увидит его заявку
      const lock = `lead-submission:${submissionKey}`
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`)
      const repeat = await leadsRepo(db).findRepeat(tx, site.id, submissionKey, data)
      if (repeat) {
        return {
          id: repeat.id,
          notified: false,
          confirmed: false,
          confirmationLimited: false,
          repeat: true,
        }
      }
    }
    const lead = await leadsRepo(db).insert(tx, {
      siteId: site.id,
      pageId: page.id,
      pageSlug: page.slug,
      blockId: published.blockId,
      ...(input.attribution ? { attribution: input.attribution } : {}),
      source: published.source,
      formTitle: props.title,
      data,
      consentText: props.consentText,
      consentPolicyUrl: props.policyUrl,
      pageVersion: page.version,
      ...(submissionKey ? { submissionKey } : {}),
      ...(input.accountId ? { accountId: input.accountId } : {}),
      now,
    })
    const siteName = toMailLine(site.name, 80, 'сайт')
    const { queued } = await notify(tx, notifications, {
      event: 'lead.new',
      data: {
        siteName,
        formTitle: leadFormLine(
          leadFormLabel({ source: published.source, formTitle: props.title }),
        ),
        pagePath: pagePath(page.slug),
        fields: data.map((field) => ({
          label: toMailLine(field.label, 80, field.name),
          value: displayValue(field),
        })),
        createdAt: now.toISOString(),
        // Админка без id сайта в адресе: в установке один сайт
        url: `${adminUrl}/leads/${lead.id}`,
        ...(email === undefined ? {} : { replyTo: email }),
      },
      siteId: site.id,
      leadId: lead.id,
      now,
    })

    let confirmed = false
    let confirmationLimited = false
    const wantsConfirmation =
      notifications.readiness.mailEnabled &&
      email !== undefined &&
      site.confirmation &&
      !(await confirmedRecently(tx, site.id, email, now))
    if (email !== undefined && wantsConfirmation) {
      // Подтверждение уходит на адрес, который ввёл аноним: без потолка форма — рассылка с ящика
      // клиента на чужие адреса. Потолок выбран — заявка и уведомление о ней остаются, нет только
      // письма посетителю
      const daily = await checkDailyMail(tx, dailyMailLimits.leadConfirmations, {
        now,
        siteId: site.id,
      })
      if (daily.allowed) {
        await enqueueMail(
          tx,
          {
            template: 'lead-received',
            data: { siteName },
            to: email,
            siteId: site.id,
            leadId: lead.id,
          },
          now,
        )
        confirmed = true
      } else {
        confirmationLimited = true
      }
    }
    return { id: lead.id, notified: queued, confirmed, confirmationLimited, repeat: false }
  })
}
