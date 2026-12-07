import { z } from 'zod'
import { SEO_DESCRIPTION_MAX, SEO_TITLE_MAX } from './page'
import { isInternalPath } from './url'

const SearchName = z.string().trim().max(80)

export const SearchMarkup = z.strictObject({
  siteName: SearchName.default(''),
  alternateNames: z.array(SearchName.min(1)).max(10).default([]),
  breadcrumbs: z.boolean().default(true),
  homeLabel: SearchName.default(''),
})

export const breadcrumbHomeLabel = 'Главная'

export const BusinessDay = z.enum([
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
])
export type BusinessDay = z.infer<typeof BusinessDay>

const BusinessTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Укажите время в формате ЧЧ:ММ')
const BusinessHours = z.strictObject({ opens: BusinessTime, closes: BusinessTime })

// Отдельно от реквизитов организации: эти поля можно перенести в шаблон сайта.
export const LocalBusinessDetails = z.strictObject({
  openingHours: z.partialRecord(BusinessDay, BusinessHours).default({}),
  priceRange: z.string().trim().max(99).default(''),
  areaServed: z.string().trim().max(200).default(''),
})
export type LocalBusinessDetails = z.infer<typeof LocalBusinessDetails>

export const ROBOTS_RULES_MAX = 30
const RobotsRule = z
  .string()
  .max(300)
  .regex(
    /^(?:Allow|Disallow): +\/(?!\/)[^\s\\#?*$\p{Cc}]*$/u,
    'Укажите Allow: /путь или Disallow: /путь без шаблонов и комментариев',
  )
  .refine((line) => {
    if (!line.startsWith('Allow:')) return true
    try {
      const path = decodeURIComponent(line.slice('Allow:'.length).trimStart())
      // Более точное Allow перекрыло бы обязательное Disallow: /api/.
      return (
        isInternalPath(path) &&
        !/(?:^|\/)\.\.?(?:[/?#]|$)/.test(path) &&
        !/^\/api(?:[/?#]|$)/i.test(path)
      )
    } catch {
      return false
    }
  }, 'Правило Allow должно вести на путь сайта вне /api/')

export const RobotsRules = z.array(RobotsRule).max(ROBOTS_RULES_MAX)

/** Результат должен совпадать в предпросмотре и на опубликованном сайте. */
export function siteRobotsTxt({
  hideFromSearch,
  rules,
  sitemap,
}: {
  hideFromSearch: boolean
  rules: readonly string[]
  sitemap: string | undefined
}) {
  if (hideFromSearch) return 'User-agent: *\nDisallow: /\n'
  const paths = ['Disallow: /api/', ...rules]
  const lines = ['User-agent: *', ...paths, '', 'User-agent: Yandex', ...paths, 'Clean-param: sent']
  if (sitemap) lines.push('', `Sitemap: ${sitemap}`)
  return `${lines.join('\n')}\n`
}

export const LearnReferenceSeo = z.strictObject({
  title: z.string().trim().max(SEO_TITLE_MAX).default(''),
  description: z.string().trim().max(SEO_DESCRIPTION_MAX).default(''),
})
export type LearnReferenceSeo = z.infer<typeof LearnReferenceSeo>

export const defaultLearnReferenceSeo = {
  title: 'Справочник',
  description: 'Правила, формулы, примеры, частые ошибки и задания для самостоятельной проверки.',
}
