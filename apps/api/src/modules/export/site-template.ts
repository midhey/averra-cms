import { customBlockProblems } from '@averra/blocks/custom-engine'
import {
  applyCustomBlocks,
  collectMediaRefs,
  customPlaceIssues,
  exampleIssues,
  footerMediaIds,
  formAnchorIssues,
  headerMediaIds,
  isCustomBlockType,
  knownRecordValues,
  LEGAL_NOTE_BLOCK_ID,
  LearnMenuTarget,
  legacyTheme,
  legalPages,
  MAIN_PAGE_SLUG,
  PAGE_MAX_BLOCKS,
  PageContent,
  readSiteScript,
  recordPlaceIssues,
  recordTemplateDraft,
  recordTemplateSlug,
  recordValueIssues,
  SiteTemplate,
  TEMPLATE_FORMAT_VERSION,
  TEMPLATE_JSON_MAX_BYTES,
  TEMPLATE_MAX_BYTES,
  TemplateSettings,
  themeMediaIds,
} from '@averra/schema'
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm'
import { Unzip, UnzipInflate } from 'fflate'
import type { Db } from '../../db/client'
import {
  customBlockRevisions,
  customBlocks,
  mailTemplateTexts,
  media,
  pages,
  records,
  recordTypes as recordTypesTable,
  sites,
} from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { type EditableTemplate, validateTemplateText } from '../../mail/template-text'
import { MailTemplateId, mailTemplates } from '../../mail/templates'
import type { ImageProcessor } from '../../media/processor'
import { type MediaStorage, mediaKey } from '../../media/storage'
import { readDefinition, storedParts } from '../custom-blocks/repo'
import { cssMediaIds } from '../custom-blocks/service'
import { cabinetMediaIssues, cabinetMediaRefs, readLearnCabinetSettings } from '../learn/settings'
import { createMediaPreparer, displayName } from '../media/routes'
import { contentMediaIssues } from '../shared/media-refs'
import { ordinaryPage } from '../shared/pages'
import { draftFooter, publishedFooter } from '../shared/stored-footer'
import { draftHeader, publishedHeader } from '../shared/stored-header'
import { recordTypesOf } from '../shared/stored-records'
import { readStoredSettings } from '../shared/stored-settings'
import { publishedTheme } from '../shared/stored-theme'
import { recordSiteRevision } from '../site-revisions/repo'
import { publishPage } from '../sites/repo'
import type { ZipEntry } from './zip'

export class TemplateError extends Error {
  override name = 'TemplateError'
}

/** Ссылки считаются по переносимому снимку, поэтому лишние оригиналы в шаблон не попадут. */
function usedMedia(template: SiteTemplate) {
  return new Set([
    ...template.pages.flatMap((page) => collectMediaRefs(page.content).map((ref) => ref.mediaId)),
    ...(template.recordTypes ?? []).flatMap((type) =>
      [type.template.content, ...type.records.map((record) => record.content)].flatMap((content) =>
        collectMediaRefs(content).map((ref) => ref.mediaId),
      ),
    ),
    ...themeMediaIds(template.site.theme),
    ...headerMediaIds(template.site.header),
    ...footerMediaIds(template.site.footer),
    ...[template.site.settings.icon, template.site.settings.ogImage].filter((id) => id !== null),
    ...cabinetMediaRefs(template.site.settings).map(({ mediaId }) => mediaId),
    ...template.customBlocks.flatMap(({ definition }) => [
      ...cssMediaIds(definition.css),
      ...collectMediaRefs(definition.example).map((ref) => ref.mediaId),
    ]),
  ])
}

const PLACEHOLDER_MAILTO = 'mailto:mail@example.invalid'
const PLACEHOLDER_TEL = 'tel:+70000000000'

/**
 * Реквизиты организации, которые ищем в текстах, длинные первыми: город внутри адреса не должен
 * порвать адрес. Прочерк вместо региона и одиночный знак — не реквизит
 */
const privateValuesOf = (organization: ReturnType<typeof readStoredSettings>['organization']) =>
  [
    organization.name,
    organization.phone,
    organization.email,
    organization.inn,
    organization.ogrn,
    ...Object.values(organization.address),
    ...organization.socials,
  ]
    .filter((text) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length > 1)
    .sort((a, b) => b.length - a.length)

/** Двухбуквенное название — только отдельным словом: «МК» есть и внутри «замка» */
const privatePattern = (values: readonly string[]) =>
  values.length > 0
    ? new RegExp(
        values
          .map((value) => {
            const text = value.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')
            return value.length < 3 ? `(?<![\\p{L}\\p{N}])${text}(?![\\p{L}\\p{N}])` : text
          })
          .join('|'),
        'gu',
      )
    : undefined

/**
 * Свои ссылки и ключи: должны совпадать с адресами страниц, id блоков и ключами курсов. Имена — из
 * схем Averra, поэтому в данных своих блоков (isOwnData) они ничего не значат. Ссылка, ключ и код —
 * строка или список строк: под тем же именем бывает и целая часть шаблона (template типа записей —
 * его страница), и её тексты чистятся как все
 */
const REFERENCE_KEYS: ReadonlySet<string> = new Set([
  'id',
  'type',
  'key',
  'mediaId',
  'slug',
  'page',
  'block',
  'courseSlug',
  'file',
  'format',
  'averraVersion',
  'script',
  'css',
  'template',
  'windowCss',
  'origins',
])
const isReference = (key: string, value: unknown) =>
  REFERENCE_KEYS.has(key) && (typeof value !== 'object' || Array.isArray(value))
/** Настройки типа записей, по которым его находят: адрес раздела, ключи полей и связанного типа */
const isTypeReference = (at: string, key: string) =>
  (/^recordTypes\.\d+$/.test(at) && key === 'section') ||
  (/^recordTypes\.\d+\.fields\./.test(at) && (key === 'name' || key === 'recordType'))
/** Id целиком: связи записей лежат списком id, без имени поля рядом */
const UUID_ONLY = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
/**
 * Данные записи, своего блока, шапки и подвала: имена полей придумал человек, и «page» или «format» там —
 * обычный текст. Служебное в них — только картинка и ссылка с кнопки (href)
 */
const isOwnData = (path: Path, parent: object) =>
  /^(site\.(header|footer)\.custom\.props|customBlocks\.\d+\.definition\.example|recordTypes\.\d+\.records\.\d+\.content\.values)$/.test(
    pathKey(path),
  ) ||
  (path.at(-1) === 'props' && 'type' in parent && isCustomBlockType(String(parent.type)))

/**
 * Ссылка внутри сайта — только в поле ссылки: «#Название» в тексте остаётся текстом. «//» и «/\» в
 * начале браузер читает как адрес другого сайта
 */
const isInternalLink = (key: string | number | undefined, text: string, own: boolean) =>
  (own ? /^href$/ : /^(href|url|policyUrl|from|to)$/).test(String(key)) &&
  /^(#|\/(?![/\\]))\S*$/.test(text)

type Path = readonly (string | number)[]
const pathKey = (path: readonly PropertyKey[]) => path.map(String).join('.')

/**
 * Чем заменять реквизит в поле. full — понятная заглушка; empty — она не поместилась: поле, где
 * был один реквизит, пустеет, внутри текста остаётся «…»; mark — «…» и там, где пусто нельзя;
 * keep — значение из готового списка («left»), совпавшее с реквизитом
 */
type Substitute = 'full' | 'empty' | 'mark' | 'keep'
const NEXT_SUBSTITUTE: Partial<Record<Substitute, Substitute>> = { full: 'empty', empty: 'mark' }

/** Известные реквизиты убираются и из копий в документах, подвале и текстах писем. */
function withoutOrganization(
  value: unknown,
  organization: ReturnType<typeof readStoredSettings>['organization'],
  siteUrl: string,
  substitutes: ReadonlyMap<string, Substitute>,
) {
  const secrets = privatePattern(privateValuesOf(organization))
  const changed = new Set<string>()
  const cleanText = (item: string, substitute: Substitute): string => {
    if (substitute === 'keep') return item
    // Заглушка того же вида, а не «#»: шапка и подвал принимают только настоящие tel: и mailto:,
    // и с «#» шаблон не собрался бы
    if (/^mailto:/i.test(item)) return PLACEHOLDER_MAILTO
    if (/^tel:/i.test(item)) return PLACEHOLDER_TEL
    if (organization.socials.includes(item)) return 'https://example.invalid'
    let text = item
    const full = substitute === 'full'
    if (siteUrl) {
      text = text.replaceAll(siteUrl, full ? 'https://example.invalid' : '…')
      text = text.replaceAll(new URL(siteUrl).hostname, full ? 'example.invalid' : '…')
    }
    // Адрес должен остаться адресом: название организации может совпасть с частью домена.
    if (/^https?:\/\//i.test(text)) return text
    if (secrets) text = text.replace(secrets, full ? '[Заполните своё]' : '…')
    return substitute === 'empty' && text === '…' ? '' : text
  }
  const clean = (item: unknown, path: Path, own = false, block?: string): unknown => {
    if (typeof item === 'string') {
      if (UUID_ONLY.test(item) || isInternalLink(path.at(-1), item, own)) return item
      const text = cleanText(item, substitutes.get(pathKey(path)) ?? 'full')
      if (text !== item) changed.add(pathKey(path))
      return text
    }
    if (Array.isArray(item)) {
      // Подстановка в пути robots.txt сломала бы директиву и не помогла бы на новом домене.
      if (pathKey(path) === 'site.settings.robotsRules')
        return item.filter((rule) => rule === cleanText(rule, 'full'))
      return item.map((child, index) => clean(child, [...path, index], own, block))
    }
    if (item && typeof item === 'object') {
      const at = pathKey(path)
      if (!own && /\.blocks\.\d+$/.test(at) && 'type' in item) block = String(item.type)
      const reference = (key: string) =>
        (block === 'record-fields' && /\.props\.items\.\d+$/.test(at) && key === 'field') ||
        (block === 'record-list' &&
          at.endsWith('.props') &&
          ['recordType', 'relation', 'hiddenFields'].includes(key))
      return Object.fromEntries(
        Object.entries(item).map(([key, child]) => [
          key,
          (own
            ? key === 'mediaId'
            : isReference(key, child) || isTypeReference(at, key) || reference(key)) ||
          (/^site\.header\.menu\.\d+$/.test(at) &&
            key === 'learn' &&
            LearnMenuTarget.safeParse(child).success) ||
          at.startsWith('site.settings.localBusiness.openingHours.')
            ? child
            : clean(child, [...path, key], own || isOwnData([...path, key], item), block),
        ]),
      )
    }
    return item
  }
  return { value: clean(value, []), changed }
}

type FieldIssue = { path: readonly PropertyKey[]; code?: string; message: string }

/** Документы, которые на новой установке клиент должен проверить сам, без напоминания в них */
function documentsWithoutNote({ pages, site }: SiteTemplate) {
  // Политика может лежать и в разделе: тогда её адрес — в настройке
  const { policyPage } = site.settings.cookies
  const documents = new Set<string>([
    legalPages.privacy.slug,
    legalPages.consent.slug,
    ...(policyPage === MAIN_PAGE_SLUG ? [] : [policyPage]),
  ])
  return pages.filter(
    ({ slug, content }) =>
      documents.has(slug) && !content.blocks.some(({ id }) => id === LEGAL_NOTE_BLOCK_ID),
  )
}

/** Документ заполнен до предела: напоминание, которое ставит импорт, в него не поместится */
const crowdedDocumentIssues = (template: SiteTemplate): FieldIssue[] =>
  documentsWithoutNote(template)
    .filter(({ content }) => content.blocks.length >= PAGE_MAX_BLOCKS)
    .map((page) => ({
      path: ['pages', template.pages.indexOf(page)],
      message:
        `в документе уже ${PAGE_MAX_BLOCKS} блоков, а на новом сайте в нём появится ещё один — ` +
        'напоминание проверить реквизиты. Объедините или уберите один блок',
    }))

/**
 * Поля своих блоков, шапки, подвала, записей и примеры в определениях: их пределы — в определениях, а
 * не в схеме шаблона. Импорт сверяет их так же
 */
function customFieldIssues({
  pages,
  customBlocks,
  site,
  recordTypes = [],
}: SiteTemplate): FieldIssue[] {
  const definitions = customBlocks.flatMap((block) => (block.published ? [block.definition] : []))
  return [
    ...pages.flatMap((page, index) =>
      applyCustomBlocks(page.content, definitions).issues.map(({ path, message }) => ({
        path: ['pages', index, 'content', ...path],
        message,
      })),
    ),
    ...recordTypes.flatMap(({ fields, template, records }, index) => [
      ...applyCustomBlocks(template.content, definitions).issues.map(({ path, message }) => ({
        path: ['recordTypes', index, 'template', 'content', ...path],
        message,
      })),
      // Мягкая проверка черновика: обязательное поле в шаблоне сайта может быть и пустым
      ...records.flatMap(({ content }, record) =>
        recordValueIssues(fields, content.values, 'draft').issues.map(({ path, message }) => ({
          path: ['recordTypes', index, 'records', record, ...path],
          message,
        })),
      ),
    ]),
    ...(['header', 'footer'] as const).flatMap((place) =>
      customPlaceIssues(site[place]?.custom ?? null, place, definitions).map((issue) => ({
        path: ['site', place, ...issue.path.split('.')],
        message: issue.message,
      })),
    ),
    ...customBlocks.flatMap(({ definition }, index) =>
      exampleIssues(definition).map((issue) => ({
        path: ['customBlocks', index, 'definition', ...issue.path.split('.')],
        message: issue.message,
      })),
    ),
  ]
}

type TemplateDraft = Record<string, unknown> & {
  pages: { title: string }[]
  customBlocks: { definition: { title: string } }[]
  mailTemplates: { template: string }[]
  recordTypes?: { title: string; records: { title: string }[] }[]
}

/** Где поле, словами человека: «страница «О нас», поле blocks.0.props.title» */
function placeOf(path: readonly PropertyKey[], draft: TemplateDraft) {
  const [section, name, part, item] = path.map(String)
  const index = Number(name)
  const type = section === 'recordTypes' ? draft.recordTypes?.[index] : undefined
  const record = part === 'records' ? type?.records[Number(item)] : undefined
  if (type) {
    const where = record
      ? `запись «${record.title}» (${type.title})`
      : `${part === 'template' ? 'шаблон страницы' : 'тип записей'} «${type.title}»`
    const rest = path.slice(record ? 4 : part === 'template' ? 3 : 2)
    return rest.length > 0 ? `${where}, поле ${pathKey(rest)}` : where
  }
  const [place, rest] =
    section === 'pages' && draft.pages[index]
      ? [`страница «${draft.pages[index].title}»`, path.slice(3)]
      : section === 'customBlocks' && draft.customBlocks[index]
        ? [`свой блок «${draft.customBlocks[index].definition.title}»`, path.slice(3)]
        : section === 'mailTemplates' && draft.mailTemplates[index]
          ? [`письмо «${draft.mailTemplates[index].template}»`, path.slice(2)]
          : section === 'site' && name === 'header'
            ? ['шапка сайта', path.slice(2)]
            : section === 'site' && name === 'footer'
              ? ['подвал сайта', path.slice(2)]
              : ['настройки сайта', path.slice(1)]
  return rest.length > 0 ? `${place}, поле ${pathKey(rest)}` : place
}

/**
 * Шаблон без реквизитов, поля которого примет и импорт. Где заглушка не подходит полю, пробуем
 * короче; не подошло ничего — называем поле: молча реквизит в шаблон не попадает. Поле, негодное и
 * без замен, называем здесь же: на новой установке исправить его уже негде
 */
function templateWithout(
  draft: TemplateDraft,
  organization: ReturnType<typeof readStoredSettings>['organization'],
  siteUrl: string,
): SiteTemplate {
  const substitutes = new Map<string, Substitute>()
  for (;;) {
    const { value, changed } = withoutOrganization(draft, organization, siteUrl, substitutes)
    const parsed = SiteTemplate.safeParse(value)
    const issues: FieldIssue[] = parsed.success
      ? [...customFieldIssues(parsed.data), ...crowdedDocumentIssues(parsed.data)]
      : parsed.error.issues
    const ours = issues.filter(({ path }) => changed.has(pathKey(path)))
    if (ours.length === 0) {
      const [issue] = issues
      if (parsed.success && !issue) return parsed.data
      throw new TemplateError(
        `Шаблон не собрать: ${placeOf(issue?.path ?? [], draft)} — ${issue?.message}. Исправьте и выгрузите ещё раз`,
      )
    }
    for (const { path, code } of ours) {
      const key = pathKey(path)
      const next =
        code === 'invalid_value' ? 'keep' : NEXT_SUBSTITUTE[substitutes.get(key) ?? 'full']
      if (!next) {
        throw new TemplateError(
          `Реквизиты организации не убрать автоматически: ${placeOf(path, draft)}. Уберите их из этого поля и выгрузите шаблон ещё раз`,
        )
      }
      substitutes.set(key, next)
    }
  }
}

/** Содержимое без того, что принадлежит прежнему сайту: canonical и контакты */
function portableContent(stored: PageContent) {
  const content = structuredClone(stored)
  // Canonical принадлежит прежнему домену, на новой установке его вычисляет рендерер.
  if (content.seo) delete content.seo.canonical
  for (const block of content.blocks) {
    if (block.type === 'contacts') {
      for (const key of ['phone', 'email', 'coordinates', 'mapImage'] as const)
        delete block.props[key]
      block.props.address = '[Город, улица, дом, офис]'
    }
  }
  return content
}

/**
 * Типы записей для шаблона сайта. Значения — только полей, которые у типа есть и под чьи правила они
 * подходят: остального нет и на сайте. Связи на удалённые записи не переносим
 */
async function portableRecordTypes(db: Db, siteId: string) {
  const types = await recordTypesOf(db, siteId)
  const rows = await db
    .select()
    .from(records)
    .where(eq(records.siteId, siteId))
    .orderBy(asc(records.position), asc(records.createdAt), asc(records.id))
  const known = new Set(rows.map((row) => row.id))
  const templates = new Map(
    (
      await db
        .select()
        .from(pages)
        .where(and(eq(pages.siteId, siteId), isNotNull(pages.recordTypeId)))
    ).map((page) => [page.id, page]),
  )
  return types.flatMap((type) => {
    const template = templates.get(type.template.id)
    if (!template) return []
    const valuesOf = (stored: Record<string, unknown>) => {
      const values = knownRecordValues(type.fields, stored)
      return Object.fromEntries(
        type.fields.flatMap((field) => {
          let value = values[field.name]
          if (field.type === 'relation' && Array.isArray(value)) {
            value = value.filter((id) => known.has(id))
          }
          const fits =
            value !== undefined &&
            recordValueIssues([field], { [field.name]: value }, 'draft').issues.length === 0
          return fits ? [[field.name, value]] : []
        }),
      )
    }
    return [
      {
        key: type.key,
        title: type.title,
        accusative: type.accusative,
        section: type.section?.slug ?? null,
        ownPages: type.ownPages,
        fields: type.fields,
        template: {
          title: template.publishedTitle ?? template.title,
          content: portableContent(template.published ?? template.draft),
          published: template.published !== null,
        },
        records: rows
          .filter((row) => row.typeId === type.id)
          .map((row) => {
            const { values, seo } = structuredClone(row.published ?? row.draft)
            if (seo) delete seo.canonical
            return {
              id: row.id,
              slug: row.slug,
              title: row.publishedTitle ?? row.title,
              content: { values: valuesOf(values), ...(seo && { seo }) },
              published: row.published !== null,
            }
          }),
      },
    ]
  })
}

export async function templateEntries({
  db,
  storage,
  siteId,
  version,
  siteUrl,
}: {
  db: Db
  storage: MediaStorage
  siteId: string
  version: string
  siteUrl?: string | undefined
}): Promise<ZipEntry[]> {
  const [site] = await db.select().from(sites).where(eq(sites.id, siteId))
  if (!site) throw new TemplateError('Сайт не найден')
  const settings = readStoredSettings(site.settings)
  const pageRows = await db
    .select()
    .from(pages)
    .where(and(eq(pages.siteId, siteId), ordinaryPage))
  const recordTypes = await portableRecordTypes(db, siteId)
  const blockRows = await db.select().from(customBlocks).where(eq(customBlocks.siteId, siteId))
  const mailRows = await db
    .select()
    .from(mailTemplateTexts)
    .where(eq(mailTemplateTexts.siteId, siteId))
  const template = templateWithout(
    {
      format: 'averra-site-template',
      formatVersion: TEMPLATE_FORMAT_VERSION,
      averraVersion: version,
      site: {
        name: site.name,
        theme: publishedTheme(site),
        header: publishedHeader(site) ?? (site.headerDraft ? draftHeader(site) : null),
        footer: publishedFooter(site) ?? (site.footerDraft ? draftFooter(site) : null),
        script: readSiteScript(site.scriptPublished ?? site.scriptDraft),
        settings: TemplateSettings.parse({
          ...Object.fromEntries(
            Object.keys(TemplateSettings.shape).map((key) => [
              key,
              settings[key as keyof typeof settings],
            ]),
          ),
          ...templateCabinetSettings(site.settings),
        }),
      },
      pages: pageRows.map((page) => ({
        slug: page.slug,
        title: page.publishedTitle ?? page.title,
        content: portableContent(page.published ?? page.draft),
        published: page.published !== null,
      })),
      ...(recordTypes.length > 0 && { recordTypes }),
      customBlocks: blockRows.map((block) => {
        const definition = readDefinition(
          block.published ?? block.draft,
          block.published ? block.scriptPublished : block.scriptDraft,
        )
        if (!definition) throw new TemplateError(`Свой блок «${block.key}» не прошёл проверку`)
        return { definition, published: block.published !== null }
      }),
      mailTemplates: mailRows.flatMap((row) => {
        const text = row.published ?? row.draft
        return text ? [{ template: row.template, text, published: row.published !== null }] : []
      }),
      media: [],
    },
    settings.organization,
    settings.url || siteUrl || '',
  )
  // Код нельзя переписывать подстановками: это может сломать JS, CSS или Liquid. При известных
  // реквизитах в нём отказываем до начала ответа, чтобы они не попали в переносимый архив.
  const code = [
    template.site.script.script,
    template.site.theme.windowCss,
    ...template.customBlocks.flatMap(({ definition }) => [
      definition.script,
      definition.css,
      definition.template,
    ]),
  ].join('\n')
  if (
    privateValuesOf(settings.organization).some(
      (value) => value.length >= 3 && code.includes(value),
    )
  ) {
    throw new TemplateError(
      'В коде сайта остались контакты или реквизиты организации. Уберите их из скрипта, CSS и шаблонов своих блоков перед выгрузкой',
    )
  }
  const refs = usedMedia(template)
  const mediaRows = await db.select().from(media).where(eq(media.siteId, siteId))
  const entries: ZipEntry[] = []
  let total = 0
  for (const id of refs) {
    const row = mediaRows.find((item) => item.id === id)
    if (!row) throw new TemplateError(`Картинки ${id} нет в медиатеке`)
    total += row.size
    if (total > TEMPLATE_MAX_BYTES) throw new TemplateError('Шаблон больше 256 МБ')
    const file = `media/${id}/${row.originalFile}`
    template.media.push({ id, originalName: 'картинка', file })
    const originalFile = row.originalFile
    async function* original() {
      const data = await storage.get(mediaKey(siteId, id, originalFile))
      if (!data) throw new TemplateError(`Не найден оригинал картинки ${id}`)
      yield data
    }
    entries.push({ name: file, compress: false, data: original() })
  }
  const json = new TextEncoder().encode(JSON.stringify(SiteTemplate.parse(template), null, 2))
  if (json.length > TEMPLATE_JSON_MAX_BYTES || total + json.length > TEMPLATE_MAX_BYTES) {
    throw new TemplateError(
      'Шаблон больше допустимого размера: JSON до 16 МБ, весь архив до 256 МБ',
    )
  }
  entries.push({ name: 'template.json', compress: true, data: json })
  return entries
}

/** Не извлекает пути на диск; предел проверяется по распакованным байтам, а не заголовку ZIP. */
export function readTemplateArchive(bytes: Uint8Array) {
  if (bytes.length > TEMPLATE_MAX_BYTES) throw new TemplateError('Архив шаблона больше 256 МБ')
  const files = new Map<string, Uint8Array>()
  let total = 0
  let count = 0
  let completed = 0
  const unzip = new Unzip((file) => {
    if (
      ++count > 2001 ||
      files.has(file.name) ||
      !/^(template\.json|media\/[0-9a-f-]{36}\/(original\.(jpg|png|webp|avif)|image\.svg))$/.test(
        file.name,
      )
    ) {
      throw new TemplateError('Недопустимые или повторяющиеся файлы в шаблоне')
    }
    files.set(file.name, new Uint8Array())
    const chunks: Uint8Array[] = []
    let size = 0
    file.ondata = (error, chunk, final) => {
      if (error) throw new TemplateError('Повреждённый ZIP шаблона')
      total += chunk.length
      size += chunk.length
      if (
        total > TEMPLATE_MAX_BYTES ||
        (file.name === 'template.json' && size > TEMPLATE_JSON_MAX_BYTES)
      ) {
        throw new TemplateError('Распакованный шаблон больше допустимого размера')
      }
      chunks.push(chunk)
      if (final) {
        const data = new Uint8Array(size)
        let offset = 0
        for (const part of chunks) {
          data.set(part, offset)
          offset += part.length
        }
        files.set(file.name, data)
        completed++
      }
    }
    const limit = file.name === 'template.json' ? TEMPLATE_JSON_MAX_BYTES : TEMPLATE_MAX_BYTES
    if (file.originalSize !== undefined && file.originalSize > limit) {
      throw new TemplateError('Распакованный файл шаблона больше допустимого размера')
    }
    file.start()
  })
  unzip.register(UnzipInflate)
  try {
    for (let offset = 0; offset < bytes.length; offset += 65536) {
      unzip.push(bytes.subarray(offset, offset + 65536), offset + 65536 >= bytes.length)
    }
    const json = files.get('template.json')
    if (!json || completed !== count) throw new TemplateError('Неполный архив шаблона')
    const parsed = SiteTemplate.safeParse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json)),
    )
    if (!parsed.success)
      throw new TemplateError(
        `Шаблон не прошёл проверку: ${parsed.error.issues.map((issue) => `${issue.path.join('.')} — ${issue.message}`).join('; ')}`,
      )
    for (const item of parsed.data.media) {
      if (!files.has(item.file) || !item.file.startsWith(`media/${item.id}/`))
        throw new TemplateError('В архиве нет оригинала картинки из template.json')
    }
    if (files.size !== parsed.data.media.length + 1)
      throw new TemplateError('В архиве есть файлы вне template.json')
    return { template: parsed.data, files }
  } catch (error) {
    if (error instanceof TemplateError) throw error
    throw new TemplateError('Архив шаблона повреждён или не содержит корректный template.json')
  }
}

/** Только нетронутая главная: даже пустая опубликованная страница уже может быть живым сайтом. */
async function assertEmpty(db: Pick<Db, 'select'>, siteId: string) {
  const rows = await db.select().from(pages).where(eq(pages.siteId, siteId))
  if (
    rows.some(
      (page) =>
        page.slug !== MAIN_PAGE_SLUG ||
        page.published !== null ||
        JSON.stringify(page.draft) !== '{"blocks":[]}',
    )
  ) {
    throw new TemplateError(
      'На сайте уже есть свои страницы или содержимое главной. Шаблон можно импортировать только в новую установку',
    )
  }
  const blocks = await db
    .select({ id: customBlocks.id })
    .from(customBlocks)
    .where(eq(customBlocks.siteId, siteId))
  if (blocks.length)
    throw new TemplateError(
      'На сайте уже есть свои блоки. Импорт разрешён только в новую установку',
    )
  const types = await db
    .select({ id: recordTypesTable.id })
    .from(recordTypesTable)
    .where(eq(recordTypesTable.siteId, siteId))
  if (types.length)
    throw new TemplateError(
      'На сайте уже есть типы записей. Импорт разрешён только в новую установку',
    )
}

export async function importTemplate({
  db,
  storage,
  images,
  siteId,
  bytes,
}: {
  db: Db
  storage: MediaStorage
  images: ImageProcessor
  siteId: string
  bytes: Uint8Array
}) {
  await assertEmpty(db, siteId)
  const { template, files } = readTemplateArchive(bytes)
  const refs = usedMedia(template)
  if ([...refs].some((id) => !template.media.some((item) => item.id === id)))
    throw new TemplateError('Шаблон ссылается на отсутствующую картинку')
  if (template.media.some((item) => !refs.has(item.id)))
    throw new TemplateError('В шаблоне есть неиспользуемые картинки')
  const definitions = template.customBlocks
    .filter((block) => block.published)
    .map((block) => block.definition)
  for (const [custom, placement] of [
    [template.site.header?.custom, 'header'],
    [template.site.footer?.custom, 'footer'],
  ] as const) {
    if (customPlaceIssues(custom ?? null, placement, definitions).length) {
      throw new TemplateError('Свой вид шапки или подвала не прошёл проверку')
    }
  }
  const [crowded] = crowdedDocumentIssues(template)
  if (crowded) throw new TemplateError(`${placeOf(crowded.path, template)}: ${crowded.message}`)
  for (const page of [
    ...template.pages,
    ...(template.recordTypes ?? []).map((type) => type.template),
  ]) {
    if (!page.published) continue
    const [anchor] = formAnchorIssues(page.content.blocks)
    if (anchor) throw new TemplateError(`«${page.title}» — ${anchor.message}`)
  }
  for (const page of template.pages) {
    const applied = applyCustomBlocks(page.content, definitions)
    if (applied.issues.length)
      throw new TemplateError(`Свои блоки страницы «${page.slug}» не прошли проверку`)
    const [misplaced] = recordPlaceIssues(page.content.blocks, 'page')
    if (misplaced) throw new TemplateError(`Страница «${page.slug}»: ${misplaced.message}`)
    page.content = PageContent.parse(applied.content)
  }
  for (const type of template.recordTypes ?? []) {
    const applied = applyCustomBlocks(type.template.content, definitions)
    if (applied.issues.length)
      throw new TemplateError(`Свои блоки в шаблоне «${type.title}» не прошли проверку`)
    type.template.content = PageContent.parse(applied.content)
    for (const record of type.records) {
      const { values, issues } = recordValueIssues(type.fields, record.content.values, 'draft')
      if (issues.length)
        throw new TemplateError(
          `Запись «${record.title}» (${type.title}): ${issues.map((issue) => issue.message).join('; ')}`,
        )
      record.content = { ...record.content, values }
    }
  }
  for (const { definition } of template.customBlocks) {
    if (
      customBlockProblems(definition, { mediaIds: refs }).some(
        (problem) => problem.level === 'error',
      )
    ) {
      throw new TemplateError(`Свой блок «${definition.key}» не прошёл проверку`)
    }
  }
  for (const mail of template.mailTemplates) {
    const id = MailTemplateId.safeParse(mail.template)
    if (!id.success || mailTemplates[id.data].scope !== 'site')
      throw new TemplateError('В шаблоне есть служебное письмо установки')
    try {
      validateTemplateText(mailTemplates[id.data] as EditableTemplate, mail.text)
    } catch {
      throw new TemplateError(`Текст письма «${mail.template}» не прошёл проверку`)
    }
  }
  const prepare = createMediaPreparer(images)
  const prepared: {
    item: SiteTemplate['media'][number]
    upload: Extract<Awaited<ReturnType<typeof prepare>>, { ok: true }>
    size: number
    id: string
  }[] = []
  // До первой записи проверяем все оригиналы тем же обработчиком, что POST медиатеки. Кроме предела
  // загрузки: он про файл человека, а оригинал в медиатеке перекодирован и бывает тяжелее него
  for (const item of template.media) {
    const data = files.get(item.file)
    if (!data) throw new TemplateError('Не найден оригинал картинки в архиве')
    const upload = await prepare(data)
    if (!upload.ok) throw new TemplateError(upload.failure.message)
    prepared.push({ item, upload, size: upload.size ?? data.length, id: crypto.randomUUID() })
  }
  const types = new Map(prepared.map(({ item, upload }) => [item.id, upload.mimeType]))
  const cabinetIssues = cabinetMediaIssues(cabinetMediaRefs(template.site.settings), types)
  if (cabinetIssues.length)
    throw new TemplateError(cabinetIssues.map(({ message }) => message).join('. '))
  for (const page of template.pages) {
    const issues = contentMediaIssues(types, page.content)
    if (issues.length)
      throw new TemplateError(
        `Картинки страницы «${page.slug}»: ${issues.map((issue) => issue.message).join('; ')}`,
      )
  }
  for (const type of template.recordTypes ?? []) {
    const issues = [type.template.content, ...type.records.map((record) => record.content)].flatMap(
      (content) => contentMediaIssues(types, content),
    )
    if (issues.length)
      throw new TemplateError(
        `Картинки в записях «${type.title}»: ${issues.map((issue) => issue.message).join('; ')}`,
      )
  }
  for (const { definition } of template.customBlocks) {
    for (const ref of collectMediaRefs(definition.example)) {
      if (types.get(ref.mediaId) === 'image/svg+xml')
        throw new TemplateError('В примере своего блока нужна растровая картинка')
    }
  }
  if (
    template.site.settings.ogImage &&
    types.get(template.site.settings.ogImage) === 'image/svg+xml'
  ) {
    throw new TemplateError('Картинка для соцсетей должна быть растровой')
  }
  // Id картинок и записей на новой установке свои: заменяем их везде сразу, и связи не рвутся
  const replacements = new Map([
    ...prepared.map(({ item, id }) => [item.id, id] as const),
    ...(template.recordTypes ?? []).flatMap((type) =>
      type.records.map(({ id }) => [id, crypto.randomUUID()] as const),
    ),
  ])
  const { achievements, ...settings } = template.site.settings
  const remapped = SiteTemplate.parse(
    JSON.parse(
      JSON.stringify({ ...template, site: { ...template.site, settings } }).replace(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
        (id) => replacements.get(id) ?? id,
      ),
    ),
  )
  if (achievements) {
    // Ключи условий и полученных наград должны совпадать после переноса на другой сайт.
    const replaceImage = <T extends { mediaId?: string | undefined }>(item: T): T => {
      const mediaId = item.mediaId && replacements.get(item.mediaId)
      return mediaId ? { ...item, mediaId } : item
    }
    remapped.site.settings.achievements = {
      builtIn: Object.fromEntries(
        Object.entries(achievements.builtIn).map(([id, item]) => [id, item && replaceImage(item)]),
      ),
      custom: achievements.custom.map(replaceImage),
    }
  }
  const keys: string[] = []
  try {
    await db.transaction(async (tx) => {
      // Сериализует два импорта и изменения страниц, включая добавление страницы (FK к sites).
      await tx.execute(sql`LOCK TABLE pages IN SHARE ROW EXCLUSIVE MODE`)
      const [site] = await tx.select().from(sites).where(eq(sites.id, siteId)).for('update')
      if (!site) throw new TemplateError('Сайт не найден')
      await assertEmpty(tx, siteId)
      for (const { item, upload, size, id } of prepared) {
        for (const file of upload.files) {
          const key = mediaKey(siteId, id, file.file)
          keys.push(key)
          await storage.put(key, file.data)
        }
        await tx.insert(media).values({
          id,
          siteId,
          originalName: displayName(item.originalName),
          mimeType: upload.mimeType,
          width: upload.width,
          height: upload.height,
          size,
          variants: upload.variants,
          originalFile: upload.originalFile,
        })
      }
      const now = new Date()
      await tx
        .update(sites)
        .set({
          name: remapped.site.name,
          theme: legacyTheme(remapped.site.theme),
          themePublished: remapped.site.theme,
          themeDraft: remapped.site.theme,
          headerPublished: remapped.site.header,
          headerDraft: remapped.site.header,
          footerPublished: remapped.site.footer,
          footerDraft: remapped.site.footer,
          scriptPublished: remapped.site.script,
          scriptDraft: remapped.site.script,
          settings: {
            // Сырые ключи вне схемы SEO (настройки кабинета, поля более новой версии) не теряем
            ...site.settings,
            ...readStoredSettings(site.settings),
            ...remapped.site.settings,
            hideFromSearch: true,
          },
        })
        .where(eq(sites.id, siteId))
      for (const block of remapped.customBlocks) {
        const { definition, script } = storedParts(block.definition)
        const [saved] = await tx
          .insert(customBlocks)
          .values({
            siteId,
            key: block.definition.key,
            draft: definition,
            scriptDraft: script,
            published: block.published ? definition : null,
            scriptPublished: block.published ? script : '',
            publishedAt: block.published ? now : null,
          })
          .returning({ id: customBlocks.id })
        if (block.published && saved) {
          await tx.insert(customBlockRevisions).values({
            siteId,
            blockId: saved.id,
            version: 1,
            publishedAt: now,
            definition: script ? { ...definition, script } : definition,
          })
        }
      }
      await recordSiteRevision(tx, siteId, 'theme', remapped.site.theme)
      if (remapped.site.header) await recordSiteRevision(tx, siteId, 'header', remapped.site.header)
      if (remapped.site.footer) await recordSiteRevision(tx, siteId, 'footer', remapped.site.footer)
      await recordSiteRevision(tx, siteId, 'script', remapped.site.script)
      for (const mail of remapped.mailTemplates) {
        await tx
          .insert(mailTemplateTexts)
          .values({
            siteId,
            template: mail.template,
            draft: mail.text,
            draftUpdatedAt: now,
            published: mail.published ? mail.text : null,
            publishedAt: mail.published ? now : null,
          })
          .onConflictDoUpdate({
            target: [mailTemplateTexts.siteId, mailTemplateTexts.template],
            set: {
              draft: mail.text,
              draftUpdatedAt: now,
              published: mail.published ? mail.text : null,
              publishedAt: mail.published ? now : null,
            },
          })
      }
      await tx.delete(pages).where(eq(pages.siteId, siteId))
      // Документы требуют проверки клиента даже тогда, когда шаблон уже был проверен студией.
      for (const { content } of documentsWithoutNote(remapped)) {
        content.blocks.unshift({
          id: LEGAL_NOTE_BLOCK_ID,
          type: 'text',
          props: {
            body: 'Подставьте свои реквизиты и проверьте документ. После проверки удалите этот блок.',
          },
        })
      }
      for (const page of remapped.pages) {
        await tx.insert(pages).values({
          siteId,
          slug: page.slug,
          title: page.title,
          draft: PageContent.parse(page.content),
        })
        if (page.published) await publishPage(tx, siteId, page.slug)
      }
      await insertRecordTypes(tx, siteId, remapped.recordTypes ?? [], now)
    })
  } catch (error) {
    await storage.remove(keys).catch(() => {})
    throw error
  }
  return {
    pages: template.pages.length,
    records: (template.recordTypes ?? []).reduce((sum, type) => sum + type.records.length, 0),
    media: prepared.length,
  }
}

/** Типы записей после страниц: раздел типа — одна из них. Порядок — как в файле */
async function insertRecordTypes(
  tx: Tx,
  siteId: string,
  types: NonNullable<SiteTemplate['recordTypes']>,
  now: Date,
) {
  const sections = new Map(
    (
      await tx
        .select({ id: pages.id, slug: pages.slug })
        .from(pages)
        .where(eq(pages.siteId, siteId))
    ).map(({ id, slug }) => [slug, id]),
  )
  for (const [position, type] of types.entries()) {
    const { key, title, accusative, ownPages, fields, template } = type
    const [saved] = await tx
      .insert(recordTypesTable)
      .values({
        siteId,
        key,
        title,
        accusative,
        ownPages,
        fields,
        position,
        sectionPageId: type.section === null ? null : (sections.get(type.section) ?? null),
      })
      .returning({ id: recordTypesTable.id })
    if (!saved) throw new TemplateError(`Тип записей «${title}» не сохранился`)
    const slug = recordTemplateSlug(key)
    await tx.insert(pages).values({
      siteId,
      slug,
      title: template.title,
      draft: recordTemplateDraft(template.content),
      recordTypeId: saved.id,
    })
    if (template.published) await publishPage(tx, siteId, slug)
    if (type.records.length === 0) continue
    await tx.insert(records).values(
      type.records.map((record, index) => ({
        id: record.id,
        siteId,
        typeId: saved.id,
        slug: record.slug,
        title: record.title,
        draft: record.content,
        position: index,
        ...(record.published && {
          published: record.content,
          publishedTitle: record.title,
          publishedAt: now,
        }),
      })),
    )
  }
}

function templateCabinetSettings(stored: Record<string, unknown>) {
  const { achievementIcons, achievements, home, logo, tutor } = readLearnCabinetSettings(stored)
  return {
    ...(Object.keys(achievementIcons).length > 0 && { achievementIcons }),
    ...(achievements && { achievements }),
    ...(home && { home }),
    ...(logo && { logo }),
    ...(tutor && { tutor }),
  }
}
