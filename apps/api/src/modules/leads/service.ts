import {
  FOOTER_CONSENT_TEXT,
  FOOTER_FORM_ID,
  type FormField,
  findRedirect,
  footerFormFields,
  form,
  type LeadAttribution,
  type LeadSource,
  type LeadValue,
  leadFormLabel,
  MAIN_PAGE_SLUG,
  type MailAddress,
  normalizeRedirectPath,
  sentAnchor,
  Uuid,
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
import { ordinaryPage } from '../shared/pages'
import { policyOf } from '../shared/policy-page'
import { movedRecordSlug, recordAt, recordById } from '../shared/record-addresses'
import { publishedFooter } from '../shared/stored-footer'
import { readStoredSettings } from '../shared/stored-settings'
import { publishedTheme } from '../shared/stored-theme'
import { leadsRepo } from './repo'

// Приём заявки: поиск формы в опубликованной версии страницы и запись заявки вместе
// с уведомлениями о ней (модуль уведомлений) и подтверждением посетителю. HTTP и антиспам —
// в public-routes.ts

/** Подтверждение посетителю — не чаще раза в сутки в один ящик с одного сайта */
const CONFIRMATION_PERIOD_MS = 24 * 60 * 60 * 1000

/** Адрес страницы на сайте: главная открывается по корню */
export const pagePath = (slug: string) => (slug === MAIN_PAGE_SLUG ? '/' : `/${slug}`)

/** Опубликованная тема сайта для страницы ответа: посетитель остаётся в оформлении сайта */
export async function publishedSiteTheme(db: Db, siteId: string) {
  const [site] = await db
    .select({ theme: sites.theme, themePublished: sites.themePublished })
    .from(sites)
    .where(eq(sites.id, siteId))
  return site && publishedTheme(site)
}

type FormProps = z.output<typeof form.props>

/**
 * Форма на сайте — блок «Форма» опубликованной страницы или форма подвала — и всё, что нужно,
 * чтобы принять по ней заявку
 */
export type PublishedForm = {
  site: { id: string; name: string; confirmation: boolean }
  /**
   * Откуда форма: страница или, для страницы записи, её шаблон. slug — адрес, который видел
   * посетитель (нынешний), version — номер версии страницы или шаблона, под которой он согласился
   */
  page: { id: string | null; slug: string; version: number | null }
  /** Форма стоит на странице записи: заявка ложится к записи, а не к шаблону */
  recordId: string | null
  blockId: string
  anchor: string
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

/** Где искать форму: страница по её адресу или запись — тогда блоки берутся из её шаблона */
type FormPlace = {
  /** Адрес на сайте */
  slug: string
  /** Адрес строки в таблице страниц: у записи это её шаблон */
  source: string
  recordId: string | null
  pageId?: string
}
const pagePlace = (slug: string): FormPlace => ({ slug, source: slug, recordId: null })

/**
 * Опубликованная страница с формой. Шаблон подходит только записи: по своему адресу он на сайте не
 * открывается, и заявок с него не бывает
 */
const formSource = (siteId: string, { source, recordId, pageId }: FormPlace) =>
  and(
    eq(pages.siteId, siteId),
    pageId ? eq(pages.id, pageId) : eq(pages.slug, source),
    isNotNull(pages.published),
    recordId === null ? ordinaryPage : undefined,
  )

/** Запись, чья страница сейчас на сайте: по этому адресу или по прежнему */
async function recordPlace(
  db: Db,
  siteId: string,
  address: string,
  template?: string,
): Promise<FormPlace | undefined> {
  for (const slug of [address, await movedRecordSlug(db, siteId, address)]) {
    const record = slug === undefined ? undefined : await recordAt(db, siteId, slug)
    if (slug === undefined || !record?.live) continue
    if (template !== undefined && record.templateSlug !== template) continue
    return { slug, source: record.templateSlug, recordId: record.id }
  }
  return undefined
}

/**
 * Нынешний адрес страницы, которую видел посетитель, если по адресу формы теперь другая. Прежний
 * адрес перенесённой страницы могла занять её копия, а у копии те же id блоков: по адресу и блоку их
 * не различить, а версия с этим временем публикации есть только у той, что была открыта. Для
 * страницы записи это адрес её шаблона: template — true.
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
    .selectDistinct({
      slug: pages.slug,
      template: isNotNull(pages.recordTypeId).mapWith(Boolean),
    })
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
  return only && !another && only.slug !== slug ? only : undefined
}

/**
 * Форма из той версии страницы, которую видел посетитель: seenAt — время её публикации из адреса
 * формы (?v=). Вкладку могли открыть до новой публикации, и в заявку должны лечь поля, которые
 * человек заполнил, а также текст согласия и ссылка на политику, под которыми он поставил флажок:
 * по нынешним полям ответ в переименованное или убранное поле молча пропал бы. undefined — такой
 * версии нет или в ней нет этой формы
 */
async function seenForm(db: Db, pageId: string, blockId: string, seenAt: string | undefined) {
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
  return { version: revision.version, props: props.data }
}

/**
 * Блок «Форма» с этим id в ОПУБЛИКОВАННОЙ версии страницы — не в черновике: принимаем то, что
 * видит посетитель. Данные из базы снова идут в работу, поэтому блок проверяется нынешней схемой.
 * Поля и согласие — из версии, которую видел посетитель (seenAt, seenForm). undefined — страница не опубликована, блока нет, это не форма, он скрыт на сайте
 * или не проходит схему.
 * seenRecord — какую запись видел посетитель (?r= в адресе формы). Заявка идёт только к ней: адрес
 * удалённой или снятой записи могла занять другая, и человек, писавший про одну услугу, оказался бы
 * в заявках другой
 */
export async function findPublishedForm(
  db: Db,
  siteId: string,
  slug: string,
  blockId: string,
  log?: (message: string) => void,
  seenAt?: string,
  seenRecord?: string,
  seenPage?: string,
): Promise<PublishedForm | undefined> {
  const at = (place: FormPlace) => formAt(db, siteId, place, blockId, log, seenAt)
  const recordId = Uuid().safeParse(seenRecord).data
  if (recordId !== undefined) {
    const record = await recordById(db, siteId, recordId)
    if (!record?.live) return undefined
    return at({ slug: record.slug, source: record.templateSlug, recordId })
  }
  if (seenPage !== undefined) {
    const pageId = Uuid().safeParse(seenPage).data
    if (!pageId) return undefined
    const original = await at({ ...pagePlace(slug), pageId })
    if (original) return original
    // Скрытую или снятую форму нельзя принимать через страницу, занявшую адрес.
    const [existing] = await db
      .select({ id: pages.id })
      .from(pages)
      .where(and(eq(pages.siteId, siteId), eq(pages.id, pageId)))
    if (existing) return undefined
    // После пересоздания адреса принимаем только по действующей форме, без её согласия.
    const replacement = await at(pagePlace(slug))
    return replacement && unknownForm(replacement)
  }
  const seen = await seenPageSlug(db, siteId, slug, blockId, seenAt)
  if (seen && !seen.template) return at(pagePlace(seen.slug))
  if (seen) {
    // Видели страницу записи, а по её адресу теперь может быть и обычная страница
    const record = await recordPlace(db, siteId, slug, seen.slug)
    if (record) return at(record)
  }
  const found = await at(pagePlace(slug))
  if (found) return found
  // Страницу перенесли, а посетитель открыл её раньше или сайт ещё не пересобран: форма шлёт
  // прежний адрес. Заявка не теряется — она ложится к странице по нынешнему
  const moved = await movedPageSlug(db, siteId, slug)
  if (moved !== undefined) return at(pagePlace(moved))
  const record = await recordPlace(db, siteId, slug)
  return record && at(record)
}

/**
 * Адрес, на который вернуть посетителя после отправки. Пока сайт не пересобран, страница открывается
 * по прежнему адресу, а потом с него ведёт 301, поэтому возвращаем туда, откуда пришла форма — но
 * только пока этот адрес приведёт к той же странице. Его могла занять другая, а потом тоже
 * переехать: тогда он свободен, а 301 с него ведёт уже к ней. Не уверены — на нынешний
 */
export async function returnSlug(
  db: Db,
  siteId: string,
  page: PublishedForm['page'],
  requested: string,
) {
  if (page.slug === requested) return requested
  const [taken] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(formSource(siteId, pagePlace(requested)))
  if (taken || (await recordAt(db, siteId, requested))?.live) return page.slug
  return (await redirectTarget(db, siteId, requested)) === pagePath(page.slug)
    ? requested
    : page.slug
}

/** Куда ведёт 301 с освободившегося адреса — в том же порядке, что на сайте: сначала из «SEO» */
async function redirectTarget(db: Db, siteId: string, slug: string) {
  const [site] = await db
    .select({ settings: sites.settings })
    .from(sites)
    .where(eq(sites.id, siteId))
  const manual = site && findRedirect(readStoredSettings(site.settings).redirects, `/${slug}`)
  if (manual !== undefined) return normalizeRedirectPath(manual)
  const moved = (await movedPageSlug(db, siteId, slug)) ?? (await movedRecordSlug(db, siteId, slug))
  return moved === undefined ? undefined : pagePath(moved)
}

// Без исходной публикации нельзя приписать человеку ни текст согласия, ни поля другой
// формы. Подписи заменяем ключами из самой отправки после чтения тела запроса.
function unknownForm(form: PublishedForm): PublishedForm {
  return {
    ...form,
    page: { id: null, slug: form.page.slug, version: null },
    props: {
      fields: [],
      title: 'Неизвестная версия формы',
      consentText: 'Флажок отмечен, текст согласия неизвестен',
      policyUrl: '',
      successText: 'Спасибо! Заявка принята.',
    },
  }
}

async function formAt(
  db: Db,
  siteId: string,
  place: FormPlace,
  blockId: string,
  log: ((message: string) => void) | undefined,
  seenAt: string | undefined,
): Promise<PublishedForm | undefined> {
  if (blockId === FOOTER_FORM_ID) return findFooterForm(db, siteId, place)
  const { slug, recordId } = place
  const [row] = await db
    .select({
      siteName: sites.name,
      confirmation: sites.leadConfirmation,
      pageId: pages.id,
      pageSlug: pages.slug,
      published: pages.published,
      publishedAt: pages.publishedAt,
    })
    .from(pages)
    .innerJoin(sites, eq(sites.id, pages.siteId))
    .where(formSource(siteId, place))
  // Скрытый блок публикация оставляет в pages.published (его видно в истории), но на сайте его
  // нет — и заявок он не принимает, как удалённый: форму часто прячут, чтобы остановить спам
  const blocks = row?.published ? visibleBlocks(row.published.blocks) : []
  const block = blocks.find((candidate) => candidate.id === blockId && candidate.type === 'form')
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
  const seen = await seenForm(db, row.pageId, blockId, seenAt)
  // Нынешнюю публикацию посетитель видел такой, какая она сейчас в pages.published: перенос страницы
  // правит в ней ссылки на месте, а версия в истории остаётся с прежними. Возьми согласие из
  // истории — и после переноса документа каждая заявка записала бы прежний адрес политики
  const current = row.publishedAt && seenDate(seenAt)?.getTime() === row.publishedAt.getTime()
  const published: PublishedForm = {
    site: {
      id: siteId,
      name: row.siteName,
      confirmation: row.confirmation,
    },
    page: {
      id: row.pageId,
      slug: recordId ? slug : row.pageSlug,
      version: seen ? seen.version : await publishedVersion(db, row.pageId),
    },
    recordId,
    blockId,
    source: 'block',
    anchor: sentAnchor(
      blockId,
      blocks.map((block) => block.id),
    ),
    props: current || !seen ? props.data : seen.props,
  }
  return seenAt !== undefined && !current && !seen ? unknownForm(published) : published
}

/**
 * Форма «Перезвоните мне» подвала — такая, какой её видит посетитель этой страницы: подвал
 * опубликован и большой, страница опубликована и подвал на ней не скрыт, политика
 * конфиденциальности опубликована (без неё форма на сайт не выводится). undefined — формы нет
 */
async function findFooterForm(
  db: Db,
  siteId: string,
  place: FormPlace,
): Promise<PublishedForm | undefined> {
  const { slug, recordId } = place
  const [row] = await db
    .select({
      siteName: sites.name,
      confirmation: sites.leadConfirmation,
      footerPublished: sites.footerPublished,
      pageSlug: pages.slug,
      pageId: pages.id,
      published: pages.published,
    })
    .from(pages)
    .innerJoin(sites, eq(sites.id, pages.siteId))
    .where(formSource(siteId, place))
  const footer = row && publishedFooter(row)
  if (!row || footer?.layout !== 'big' || row.published?.hideFooter === true) return undefined
  const policy = await policyOf(db, siteId)
  if (!policy?.published) return undefined
  return {
    site: { id: siteId, name: row.siteName, confirmation: row.confirmation },
    page: {
      id: row.pageId,
      slug: recordId ? slug : row.pageSlug,
      version: await publishedVersion(db, row.pageId),
    },
    recordId,
    blockId: FOOTER_FORM_ID,
    source: 'footer',
    anchor: sentAnchor(FOOTER_FORM_ID),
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
  /** Запрос передал бы вход, если бы он был: без accountId это гость */
  sessionKnown: boolean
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
      // Заявка со страницы записи — не заявка шаблона: он один на все записи
      pageId: published.recordId === null ? page.id : null,
      recordId: published.recordId,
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
      guest: !input.accountId && input.sessionKnown,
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
