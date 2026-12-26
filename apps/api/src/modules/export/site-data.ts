import { readSiteScript } from '@averra/schema'
import { and, asc, eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { media, pageRevisions, pages, records, sites } from '../../db/schema'
import { type MediaStorage, mediaKey } from '../../media/storage'
import { notificationSettingsRepo } from '../../notifications/settings'
import { customBlocksRepo } from '../custom-blocks/repo'
import { type ExportCursor, LEADS_EXPORT_BATCH, leadsRepo } from '../leads/repo'
import { readLearnCabinetSettings } from '../learn/settings'
import { ordinaryPage } from '../shared/pages'
import { draftFooter, publishedFooter } from '../shared/stored-footer'
import { draftHeader, publishedHeader } from '../shared/stored-header'
import { recordTypesOf } from '../shared/stored-records'
import { readStoredSettings } from '../shared/stored-settings'
import { draftTheme, publishedTheme } from '../shared/stored-theme'
import { publishedSiteScript } from '../site-script/repo'
import type { ZipEntry } from './zip'

// Экспорт данных сайта (принцип 8 «клиент не заложник») в открытом формате — JSON и оригиналы
// картинок. Без секретов установки (SMTP, токены, пароли): это данные сайта, а не сервера. Чего
// ещё в нём нет, перечислено в README.txt и на экране

/** Формат файла site.json. Меняется — растёт номер, а README.txt в архиве описывает поля */
const EXPORT_FORMAT_VERSION = 1

const README = `Выгрузка сайта из Averra CMS
============================

site.json — данные сайта (формат averra-site-export, версия ${EXPORT_FORMAT_VERSION}):
  site      — название; тема оформления на сайте (theme): цвета по ролям (colors:
              background — фон, surface — поверхность, text — текст, muted — приглушённый
              текст, accent — акцент, onAccent — текст на акценте, border — линии и рамки;
              #RRGGBB), шрифты заголовков и текста (fonts: heading, body — id шрифта, например
              golos-text, lora или system — шрифт устройства; accent — акцентный, mono —
              моноширинный), скругления (radius: none, small, medium, large), кольцо фокуса
              (focus, #RRGGBB), цвет строки браузера (browserColor — роль), фон-картинка страницы
              (background: id картинки mediaId, вид size — tile или cover), свой CSS окон
              (windowCss); черновик темы с экрана «Тема» (themeDraft, в том же формате; null —
              тему там не сохраняли); шапка сайта и меню (header: раскладка layout, липкая
              sticky, собирается при прокрутке condense, прозрачная на первом экране overlay,
              телефон phone, кнопка button и пункты меню menu — подпись label, подпись на
              телефоне mobileLabel, страница page и блок на ней block, внешняя ссылка url
              или цель обучения learn (home, courses, reference),
              новая вкладка newTab, открыть окном window; логотип: вид brand — image, text, imageText, картинка logo —
              id картинки, знак logoMark, подпись logoText; вид шапки look; свой вид custom —
              ключ своего блока с местом header и его поля, null — стандартная; null — шапку не
              публиковали) и её черновик (headerDraft; null — такой же, как на сайте); подвал
              (footer: вид layout — simple, columns, big, фон tone — background, surface или
              accent, линия divider, строка о компании about, разделы из меню sections, свой
              текст text и его шрифт textFont, «© и год» copyright, ссылка на согласие consent,
              логотип шапки brand, тексты формы «Перезвоните мне» callback, свой вид custom; null — подвал не
              публиковали) и его черновик (footerDraft); скрипт сайта (script: свой JS на каждой
              странице script и домены для CSP origins) и его черновик (scriptDraft; null —
              такой же, как на сайте); настройки заявок (leadSettings:
              recipients — адреса почты для заявок, notificationRecipients — все получатели
              уведомлений о заявках: канал, адрес или id чата Telegram, название, события)
              и SEO (settings:
              шаблон заголовка, описание, язык, адрес, индексация, иконка, коды проверки,
              счётчики аналитики, организация, редиректы; разметка для поиска (searchMarkup),
              сведения о местном бизнесе (localBusiness), правила robots.txt (robotsRules),
              SEO справочника (learnReferenceSeo); оформление кабинета обучения
              (achievementIcons — встроенные значки, achievements — настройки и свои достижения
              с условиями и картинками, home — вид и тексты главной, progressImport — перенос
              прогресса из файла другого приложения));
  customBlocks — свои блоки сайта: ключ (key; на странице блок с типом custom:<ключ>),
              черновик (draft) и опубликованное определение (published; null — не
              публиковали): название, описание, поля (fields), шаблон Liquid (template), CSS (css)
              и пример данных (example), место placement (header, footer — свои шапка и подвал;
              нет — блок страницы); скрипт блока — scriptDraft и scriptPublished ('' — нет). Файл для загрузки на другую установку — «Свои блоки →
              Выгрузить» в админке;
  pages     — страницы: адрес (slug), черновик (draft) и опубликованная версия (published)
              с заголовками; блоки страницы — JSON по схемам блоков Averra;
              revisions — история публикаций страницы;
  recordTypes — типы записей (услуги, портфолио и свои): ключ, название, адрес страницы раздела
              (section), поля (fields), шаблон страницы записи (template — как страница, с историей)
              и сами записи (records): черновик (draft) и опубликованное (published) — значения
              полей (values) и SEO. Адрес записи — раздел и её slug; связи — id других записей;
  media     — картинки: исходное имя, тип, размеры и путь к оригиналу в этом архиве (file);
  leads     — заявки с форм: источник (source: block — блок «Форма» на странице, footer —
              форма подвала), attribution (пять UTM-меток, адрес страницы без запроса и
              фрагмента, домен Referer), поля с подписями, согласие на обработку персональных данных
              (текст, политика, версия страницы, время), состояние; recordId — запись, с чьей
              страницы пришла заявка;
  missingFiles — картинки, файла которых не оказалось в хранилище при выгрузке.

media/<id>/original.* — оригиналы картинок в полном размере, без метаданных (EXIF удалён
при загрузке).
media/<id>/image.svg — логотипы и иконки SVG: файл, уже очищенный при загрузке (без скриптов
и ссылок наружу).

В заявках — персональные данные посетителей сайта. Храните выгрузку как сами заявки:
не пересылайте в открытом виде и удалите, когда она больше не нужна (152-ФЗ).

Чего в выгрузке нет:
  - свои тексты писем (Уведомления → Письма);
  - Averra Learn: курсы, уроки, справочник и тест уровня, записи озвучки, товары и продажи,
    ученики с доступами и прогрессом;
  - учётные записи админки и приглашения, токены, настройки почты и бота.
Для переноса этой же установки на другой сервер нужна резервная копия: в ней база целиком.

Готовый сайт статикой (HTML, CSS, картинки) выгружается отдельно: «Скачать сайт архивом».
`

const iso = (value: Date | null) => value?.toISOString() ?? null

/** Значение JSON с отступами, сдвинутое на depth уровней: так site.json читается глазами */
function pretty(value: unknown, depth: number) {
  return JSON.stringify(value, null, 2).replaceAll('\n', `\n${'  '.repeat(depth)}`)
}

/** Сколько байт займут оригиналы картинок: для предела ZIP до начала выгрузки */
export async function siteMediaBytes(db: Db, siteId: string) {
  const rows = await db.select({ size: media.size }).from(media).where(eq(media.siteId, siteId))
  return rows.reduce((sum, row) => sum + row.size, 0)
}

type ExportSource = {
  db: Db
  storage: MediaStorage
  siteId: string
  version: string
  now: Date
  /** Порция заявок (по умолчанию — как у CSV): тесты берут маленькую */
  leadsBatch?: number
}

/**
 * Файлы архива данных сайта: сначала оригиналы картинок (по одному — в памяти один файл),
 * потом site.json — в нём уже известно, каких файлов не нашлось. Порядок в ZIP не важен.
 * site.json пишется потоком: страницы по одной (с историей этой страницы), заявки порциями
 * с курсором, как CSV заявок, — в памяти API порция, а не все данные сайта
 */
export async function* siteDataEntries(source: ExportSource): AsyncGenerator<ZipEntry> {
  const { db, storage, siteId, now } = source
  const [site] = await db.select().from(sites).where(eq(sites.id, siteId))
  if (!site) throw new Error(`Сайт ${siteId} пропал во время выгрузки`)
  // Получатели — из модуля уведомлений, а не из устаревшей sites.lead_recipients: там только
  // почта, и колонку удалят. recipients оставлен ради формата версии 1
  const recipients = (await notificationSettingsRepo(db).recipients(siteId)).map((row) => ({
    channel: row.channel,
    address: row.address,
    label: row.label,
    events: row.events,
  }))
  // Строки медиатеки — описания картинок, по сотне байт: их держим, а файлы — по одному
  const mediaRows = await db
    .select()
    .from(media)
    .where(eq(media.siteId, siteId))
    .orderBy(asc(media.createdAt), asc(media.id))

  const missingFiles: string[] = []
  const mediaView = []
  for (const item of mediaRows) {
    const path = `media/${item.id}/${item.originalFile}`
    const data = await storage.get(mediaKey(siteId, item.id, item.originalFile))
    if (data) yield { name: path, compress: false, data, mtime: item.createdAt }
    else missingFiles.push(path)
    mediaView.push({
      id: item.id,
      originalName: item.originalName,
      mimeType: item.mimeType,
      width: item.width,
      height: item.height,
      size: item.size,
      createdAt: item.createdAt.toISOString(),
      file: data ? path : null,
      variants: item.variants.map(({ format, width, height, size }) => ({
        format,
        width,
        height,
        size,
      })),
    })
  }

  const header = {
    format: 'averra-site-export',
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    averraVersion: source.version,
    site: {
      id: site.id,
      name: site.name,
      theme: publishedTheme(site),
      // Черновик темы, если его ещё не опубликовали: правки с экрана «Тема» тоже данные сайта
      themeDraft: site.themeDraft ? draftTheme(site) : null,
      // Шапка и меню на сайте и черновик с экрана «Шапка и подвал»
      header: publishedHeader(site),
      headerDraft: site.headerDraft ? draftHeader(site) : null,
      // Подвал на сайте и его черновик
      footer: publishedFooter(site),
      footerDraft: site.footerDraft ? draftFooter(site) : null,
      // Свой JS на всех страницах и домены для CSP: на сайте и черновик
      script: publishedSiteScript(site),
      scriptDraft: site.scriptDraft ? readSiteScript(site.scriptDraft) : null,
      createdAt: site.createdAt.toISOString(),
      leadSettings: {
        recipients: recipients
          .filter((row) => row.channel === 'email' && row.events.includes('lead.new'))
          .map((row) => row.address),
        notificationRecipients: recipients,
        retentionDays: site.leadRetentionDays,
        confirmToVisitor: site.leadConfirmation,
      },
      // Значки достижений кабинета лежат в тех же настройках, но вне схемы SEO: без них после
      // переезда ученики увидят исходные значки
      settings: {
        ...readStoredSettings(site.settings),
        ...readLearnCabinetSettings(site.settings),
      },
    },
    // Свои блоки: определения — тоже данные сайта (без них страницы со своими блоками не собрать)
    customBlocks: (await customBlocksRepo(db).list(siteId)).map((row) => ({
      key: row.key,
      draft: row.draft,
      published: row.published,
      scriptDraft: row.scriptDraft,
      scriptPublished: row.scriptPublished,
      publishedAt: iso(row.publishedAt),
    })),
  }
  const tail = { media: mediaView, missingFiles }
  yield {
    name: 'site.json',
    compress: true,
    data: siteJson(source, header, tail),
    mtime: now,
  }
  yield { name: 'README.txt', compress: true, data: new TextEncoder().encode(README), mtime: now }
}

/**
 * site.json кусками: шапка, страницы по одной, медиатека, заявки порциями, missingFiles. Поля
 * верхнего уровня — те же, что в формате версии 1
 */
async function* siteJson(
  { db, siteId, leadsBatch = LEADS_EXPORT_BATCH }: ExportSource,
  header: Record<string, unknown>,
  tail: { media: unknown[]; missingFiles: string[] },
): AsyncGenerator<Uint8Array> {
  const text = new TextEncoder()
  const head = pretty(header, 0)
  // Шапка без закрывающей «}»: дальше идут массивы
  yield text.encode(`${head.slice(0, -2)},\n  "pages": [`)

  const withHistory = async (page: typeof pages.$inferSelect) => {
    const revisions = await db
      .select({
        version: pageRevisions.version,
        title: pageRevisions.title,
        content: pageRevisions.content,
        publishedAt: pageRevisions.publishedAt,
      })
      .from(pageRevisions)
      .where(and(eq(pageRevisions.siteId, siteId), eq(pageRevisions.pageId, page.id)))
      .orderBy(asc(pageRevisions.version))
    return {
      slug: page.slug,
      title: page.title,
      draft: page.draft,
      publishedTitle: page.publishedTitle,
      published: page.published,
      publishedAt: iso(page.publishedAt),
      updatedAt: page.updatedAt.toISOString(),
      revisions: revisions.map((revision) => ({
        version: revision.version,
        title: revision.title,
        content: revision.content,
        publishedAt: revision.publishedAt.toISOString(),
      })),
    }
  }

  // Страниц у лендинга — десятки: список берём целиком, историю — по одной странице. Шаблоны страниц
  // записей — ниже, вместе со своими типами
  const pageRows = await db
    .select()
    .from(pages)
    .where(and(eq(pages.siteId, siteId), ordinaryPage))
    .orderBy(asc(pages.slug))
  for (const [index, page] of pageRows.entries()) {
    yield text.encode(`${index === 0 ? '' : ','}\n    ${pretty(await withHistory(page), 2)}`)
  }

  const pagesEnd = pageRows.length > 0 ? '\n  ' : ''
  yield text.encode(`${pagesEnd}],\n  "recordTypes": [`)
  // По одному типу: записей у него до 500
  const types = await recordTypesOf(db, siteId)
  for (const [index, type] of types.entries()) {
    const [template] = await db.select().from(pages).where(eq(pages.id, type.template.id))
    const rows = await db
      .select()
      .from(records)
      .where(eq(records.typeId, type.id))
      .orderBy(asc(records.position), asc(records.createdAt), asc(records.id))
    const view = {
      key: type.key,
      title: type.title,
      accusative: type.accusative,
      section: type.section?.slug ?? null,
      ownPages: type.ownPages,
      fields: type.fields,
      template: template ? await withHistory(template) : null,
      records: rows.map((record) => ({
        id: record.id,
        slug: record.slug,
        title: record.title,
        draft: record.draft,
        publishedTitle: record.publishedTitle,
        published: record.published,
        publishedAt: iso(record.publishedAt),
        updatedAt: record.updatedAt.toISOString(),
      })),
    }
    yield text.encode(`${index === 0 ? '' : ','}\n    ${pretty(view, 2)}`)
  }

  const typesEnd = types.length > 0 ? '\n  ' : ''
  yield text.encode(`${typesEnd}],\n  "media": ${pretty(tail.media, 1)},\n  "leads": [`)
  // Заявки — порциями с курсором, новые сверху (как CSV): их может быть много за срок хранения
  const repo = leadsRepo(db)
  let after: ExportCursor | undefined
  let first = true
  for (;;) {
    const batch = await repo.exportBatch(siteId, after, leadsBatch)
    const last = batch.at(-1)
    if (!last) break
    const chunk = batch
      .map((lead) => {
        const view = {
          id: lead.id,
          pageSlug: lead.pageSlug,
          recordId: lead.recordId,
          blockId: lead.blockId,
          source: lead.source,
          formTitle: lead.formTitle,
          attribution: lead.attribution,
          data: lead.data,
          consentText: lead.consentText,
          consentPolicyUrl: lead.consentPolicyUrl,
          pageVersion: lead.pageVersion,
          consentedAt: lead.consentedAt.toISOString(),
          status: lead.status,
          processedAt: iso(lead.processedAt),
          createdAt: lead.createdAt.toISOString(),
        }
        const line = `${first ? '' : ','}\n    ${pretty(view, 2)}`
        first = false
        return line
      })
      .join('')
    yield text.encode(chunk)
    if (batch.length < leadsBatch) break
    after = { at: last.cursorAt, id: last.id }
  }
  const leadsEnd = first ? '' : '\n  '
  yield text.encode(`${leadsEnd}],\n  "missingFiles": ${pretty(tail.missingFiles, 1)}\n}\n`)
}
