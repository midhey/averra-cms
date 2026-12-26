import { customBlockProblems } from '@averra/blocks/custom-engine'
import {
  applyCustomBlocks,
  collectMediaRefs,
  customPlaceIssues,
  exampleIssues,
  footerMediaIds,
  headerMediaIds,
  isCustomBlockType,
  LEGAL_NOTE_BLOCK_ID,
  LearnMenuTarget,
  legacyTheme,
  legalPages,
  MAIN_PAGE_SLUG,
  PageContent,
  readSiteScript,
  SiteTemplate,
  TEMPLATE_FORMAT_VERSION,
  TEMPLATE_JSON_MAX_BYTES,
  TEMPLATE_MAX_BYTES,
  TemplateSettings,
  themeMediaIds,
} from '@averra/schema'
import { eq, sql } from 'drizzle-orm'
import { Unzip, UnzipInflate } from 'fflate'
import type { Db } from '../../db/client'
import {
  customBlockRevisions,
  customBlocks,
  mailTemplateTexts,
  media,
  pages,
  sites,
} from '../../db/schema'
import { type EditableTemplate, validateTemplateText } from '../../mail/template-text'
import { MailTemplateId, mailTemplates } from '../../mail/templates'
import type { ImageProcessor } from '../../media/processor'
import { type MediaStorage, mediaKey } from '../../media/storage'
import { readDefinition, storedParts } from '../custom-blocks/repo'
import { cssMediaIds } from '../custom-blocks/service'
import { cabinetMediaIssues, cabinetMediaRefs, readLearnCabinetSettings } from '../learn/settings'
import { createMediaPreparer, displayName } from '../media/routes'
import { contentMediaIssues } from '../shared/media-refs'
import { draftFooter, publishedFooter } from '../shared/stored-footer'
import { draftHeader, publishedHeader } from '../shared/stored-header'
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
 * схем Averra, поэтому в данных своих блоков (isOwnData) они ничего не значат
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
/**
 * Данные своего блока, шапки и подвала: имена полей придумал человек, и «page» или «format» там —
 * обычный текст. Служебное в них — только картинка и ссылка с кнопки (href)
 */
const isOwnData = (path: Path, parent: object) =>
  /^(site\.(header|footer)\.custom\.props|customBlocks\.\d+\.definition\.example)$/.test(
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
  const clean = (item: unknown, path: Path, own = false): unknown => {
    if (typeof item === 'string') {
      if (isInternalLink(path.at(-1), item, own)) return item
      const text = cleanText(item, substitutes.get(pathKey(path)) ?? 'full')
      if (text !== item) changed.add(pathKey(path))
      return text
    }
    if (Array.isArray(item)) {
      // Подстановка в пути robots.txt сломала бы директиву и не помогла бы на новом домене.
      if (pathKey(path) === 'site.settings.robotsRules')
        return item.filter((rule) => rule === cleanText(rule, 'full'))
      return item.map((child, index) => clean(child, [...path, index], own))
    }
    if (item && typeof item === 'object') {
      const at = pathKey(path)
      return Object.fromEntries(
        Object.entries(item).map(([key, child]) => [
          key,
          (own ? key === 'mediaId' : REFERENCE_KEYS.has(key)) ||
          (/^site\.header\.menu\.\d+$/.test(at) &&
            key === 'learn' &&
            LearnMenuTarget.safeParse(child).success) ||
          at.startsWith('site.settings.localBusiness.openingHours.')
            ? child
            : clean(child, [...path, key], own || isOwnData([...path, key], item)),
        ]),
      )
    }
    return item
  }
  return { value: clean(value, []), changed }
}

type FieldIssue = { path: readonly PropertyKey[]; code?: string; message: string }

/**
 * Поля своих блоков, шапки, подвала и примеры в определениях: их пределы — в определениях, а не в
 * схеме шаблона. Импорт сверяет их так же
 */
function customFieldIssues({ pages, customBlocks, site }: SiteTemplate): FieldIssue[] {
  const definitions = customBlocks.flatMap((block) => (block.published ? [block.definition] : []))
  return [
    ...pages.flatMap((page, index) =>
      applyCustomBlocks(page.content, definitions).issues.map(({ path, message }) => ({
        path: ['pages', index, 'content', ...path],
        message,
      })),
    ),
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
}

/** Где поле, словами человека: «страница «О нас», поле blocks.0.props.title» */
function placeOf(path: readonly PropertyKey[], draft: TemplateDraft) {
  const [section, name] = path.map(String)
  const index = Number(name)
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
      ? customFieldIssues(parsed.data)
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
  const pageRows = await db.select().from(pages).where(eq(pages.siteId, siteId))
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
      pages: pageRows.map((page) => {
        const content = structuredClone(page.published ?? page.draft)
        // Canonical принадлежит прежнему домену, на новой установке его вычисляет рендерер.
        if (content.seo) delete content.seo.canonical
        for (const block of content.blocks) {
          if (block.type === 'contacts') {
            for (const key of ['phone', 'email', 'coordinates', 'mapImage'] as const)
              delete block.props[key]
            block.props.address = '[Город, улица, дом, офис]'
          }
        }
        return {
          slug: page.slug,
          title: page.publishedTitle ?? page.title,
          content,
          published: page.published !== null,
        }
      }),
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
  for (const page of template.pages) {
    const applied = applyCustomBlocks(page.content, definitions)
    if (applied.issues.length)
      throw new TemplateError(`Свои блоки страницы «${page.slug}» не прошли проверку`)
    page.content = PageContent.parse(applied.content)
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
  const replacements = new Map(prepared.map(({ item, id }) => [item.id, id]))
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
      // Политика может лежать и в разделе: тогда её адрес — в настройке
      const { policyPage } = remapped.site.settings.cookies
      const documents = new Set<string>([
        legalPages.privacy.slug,
        legalPages.consent.slug,
        ...(policyPage === MAIN_PAGE_SLUG ? [] : [policyPage]),
      ])
      for (const page of remapped.pages) {
        // Документы требуют проверки клиента даже тогда, когда шаблон уже был проверен студией.
        if (
          documents.has(page.slug) &&
          !page.content.blocks.some((block) => block.id === LEGAL_NOTE_BLOCK_ID)
        ) {
          page.content.blocks.unshift({
            id: LEGAL_NOTE_BLOCK_ID,
            type: 'text',
            props: {
              body: 'Подставьте свои реквизиты и проверьте документ. После проверки удалите этот блок.',
            },
          })
        }
        await tx.insert(pages).values({
          siteId,
          slug: page.slug,
          title: page.title,
          draft: PageContent.parse(page.content),
        })
        if (page.published) await publishPage(tx, siteId, page.slug)
      }
    })
  } catch (error) {
    await storage.remove(keys).catch(() => {})
    throw error
  }
  return { pages: template.pages.length, media: prepared.length }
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
