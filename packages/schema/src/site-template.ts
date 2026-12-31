import { z } from 'zod'
import { CustomBlockDraft } from './custom-blocks'
import { Footer } from './footer'
import { Header } from './header'
import { Uuid } from './id'
import { LearnCabinetSettings } from './learn/cabinet-settings'
import { MailTemplateText } from './mail-templates'
import {
  ExistingPageSlug,
  MAIN_PAGE_SLUG,
  PageContent,
  PageSegment,
  PageSlug,
  PageTitle,
} from './page'
import {
  joinPageSlug,
  missingSection,
  missingSectionMessage,
  recordSectionIssue,
} from './page-tree'
import {
  RECORD_LIMITS,
  RecordContent,
  RecordFields,
  RecordTypeAccusative,
  RecordTypeKey,
  RecordTypeTitle,
} from './records'
import { LearnReferenceSeo, LocalBusinessDetails, RobotsRules, SearchMarkup } from './search-markup'
import { SiteName } from './site'
import { SiteScript } from './site-script'
import { SiteSettings } from './site-settings'
import { Theme } from './theme'

export const TEMPLATE_FORMAT_VERSION = 1
export const TEMPLATE_MAX_BYTES = 256 * 1024 * 1024
export const TEMPLATE_JSON_MAX_BYTES = 16 * 1024 * 1024

// Список разрешённых полей защищает шаблон и при добавлении новых настроек установки.
export const TemplateSettings = SiteSettings.pick({
  titleTemplate: true,
  description: true,
  language: true,
  ogImage: true,
  icon: true,
  hideFromSearch: true,
  redirects: true,
  cookies: true,
}).extend({
  ...LearnCabinetSettings.partial().shape,
  // Старый архив не должен сбросить эти поля, если на новой установке их уже заполнили.
  searchMarkup: SearchMarkup.optional(),
  localBusiness: LocalBusinessDetails.optional(),
  robotsRules: RobotsRules.optional(),
  learnReferenceSeo: LearnReferenceSeo.optional(),
})

/**
 * Тип записей в шаблоне сайта: настройки, шаблон страницы записи и записи. id записей — прежней
 * установки: по ним связаны записи и блоки, при загрузке их заменяют новыми
 */
const TemplateRecordType = z.strictObject({
  key: RecordTypeKey,
  title: RecordTypeTitle,
  accusative: RecordTypeAccusative,
  section: ExistingPageSlug.nullable(),
  ownPages: z.boolean(),
  fields: RecordFields,
  template: z.strictObject({ title: PageTitle, content: PageContent, published: z.boolean() }),
  records: z
    .array(
      z.strictObject({
        id: Uuid(),
        slug: PageSegment,
        title: PageTitle,
        content: RecordContent,
        published: z.boolean(),
      }),
    )
    .max(RECORD_LIMITS.records),
})

export const SiteTemplate = z
  .strictObject({
    format: z.literal('averra-site-template'),
    formatVersion: z.literal(
      TEMPLATE_FORMAT_VERSION,
      'Неизвестная версия формата шаблона: обновите Averra',
    ),
    averraVersion: z.string().min(1).max(100),
    site: z.strictObject({
      name: SiteName,
      theme: Theme,
      header: Header.nullable(),
      footer: Footer.nullable(),
      script: SiteScript,
      settings: TemplateSettings,
    }),
    pages: z
      .array(
        z.strictObject({
          slug: ExistingPageSlug,
          title: PageTitle,
          content: PageContent,
          published: z.boolean(),
        }),
      )
      .min(1)
      .max(1000),
    customBlocks: z
      .array(
        z.strictObject({
          definition: CustomBlockDraft,
          published: z.boolean(),
        }),
      )
      .max(500),
    mailTemplates: z
      .array(
        z.strictObject({
          template: z.string().min(1).max(100),
          text: MailTemplateText,
          published: z.boolean(),
        }),
      )
      .max(100),
    media: z
      .array(
        z.strictObject({
          id: Uuid(),
          originalName: z.string().min(1).max(200),
          file: z
            .string()
            .regex(/^media\/[0-9a-f-]{36}\/(?:original\.(?:jpg|png|webp|avif)|image\.svg)$/),
        }),
      )
      .max(2000),
    // Нет типов — нет и поля: такой файл примет и прежняя версия, а её файл без поля читает эта
    recordTypes: z.array(TemplateRecordType).max(RECORD_LIMITS.types).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.pages.some((page) => page.slug === MAIN_PAGE_SLUG)) {
      ctx.addIssue({ code: 'custom', path: ['pages'], message: 'В шаблоне нет главной страницы' })
    }
    // Проверка по всему набору: порядок страниц в архиве ничего не значит
    const slugs = new Set(value.pages.map((page) => page.slug))
    value.pages.forEach(({ slug }, index) => {
      if (missingSection(slug, slugs) === undefined) return
      ctx.addIssue({
        code: 'custom',
        path: ['pages', index, 'slug'],
        message: missingSectionMessage(slug),
      })
    })
    const recordTypes = value.recordTypes ?? []
    recordTypes.forEach(({ section, records }, index) => {
      if (section === null) return
      const message = slugs.has(section)
        ? recordSectionIssue(section)
        : `Страницы раздела /${section}/ в шаблоне нет`
      if (message) {
        ctx.addIssue({ code: 'custom', path: ['recordTypes', index, 'section'], message })
        return
      }
      records.forEach(({ slug }, position) => {
        const parsed = PageSlug.safeParse(joinPageSlug(section, slug))
        if (!parsed.success)
          ctx.addIssue({
            code: 'custom',
            path: ['recordTypes', index, 'records', position, 'slug'],
            message: parsed.error.issues[0]?.message ?? 'Неверный адрес записи',
          })
      })
    })
    // Записи и страницы — одно пространство адресов: занятый дважды адрес не собрать
    const addresses = [
      ...value.pages.map((page) => page.slug),
      ...recordTypes.flatMap(({ section, records }) =>
        section === null ? [] : records.map((record) => joinPageSlug(section, record.slug)),
      ),
    ]
    for (const [field, keys] of [
      ['pages', value.pages.map((page) => page.slug)],
      ['recordTypes', recordTypes.map((type) => type.key)],
      ['recordTypes', recordTypes.flatMap(({ records }) => records.map((record) => record.id))],
      ...recordTypes.map(
        ({ records }) => ['recordTypes', records.map((record) => record.slug)] as const,
      ),
      ['recordTypes', addresses],
      ['customBlocks', value.customBlocks.map((block) => block.definition.key)],
      ['mailTemplates', value.mailTemplates.map((mail) => mail.template)],
      ['media', value.media.map((item) => item.id)],
      ['media', value.media.map((item) => item.file)],
    ] as const) {
      if (new Set(keys).size !== keys.length) {
        ctx.addIssue({ code: 'custom', path: [field], message: 'Повторяющиеся записи в шаблоне' })
      }
    }
  })
export type SiteTemplate = z.infer<typeof SiteTemplate>
