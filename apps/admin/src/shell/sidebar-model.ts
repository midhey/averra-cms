import { roleLabels } from '@averra/schema'
import {
  canDefineBlocks,
  canDefineRecordTypes,
  canEditHeader,
  canEditLessons,
  canEditSeo,
  canEditTheme,
  canManageCourses,
  canManageSales,
  canManageStudents,
  canSeeLeads,
  canSeeNotifications,
  type SiteAccess,
} from '../permissions'
import type { IconName } from '../ui/Icon'

// Что боковая панель показывает роли. Решает всё равно API (apps/api/src/auth/access.ts):
// скрытый пункт — удобство, а не защита

export type StaticSectionId =
  | 'overview'
  | 'pages'
  | 'theme'
  | 'header'
  | 'media'
  | 'leads'
  | 'cabinet'
  | 'learn-overview'
  | 'courses'
  | 'learn-achievements'
  | 'learn-audio'
  | 'students'
  | 'products'
  | 'sales'
  | 'notifications'
  | 'seo'
  | 'settings'

/** Пункт типа записей: «Услуги», «Портфолио» — сколько типов, столько и пунктов */
export type RecordSectionId = `records:${string}`
export type SiteSectionId = StaticSectionId | RecordSectionId

const recordSectionId = (key: string): RecordSectionId => `records:${key}`

export type SiteSection = {
  id: SiteSectionId
  label: string
  icon: IconName
  /** Счётчик новых заявок */
  badge?: number
  /** Ключ типа записей: из него — адрес списка */
  recordType?: string
}

/**
 * Разделы сайта для работы с ним: сначала содержимое (страницы, записи, медиатека, заявки), потом вид и
 * настройки. «Заявки» — только тем, кому API отдаёт их число: владелец и администратор сайта (у
 * редактора и токена newLeads — null), «Уведомления», «Шапка и подвал» и «SEO и аналитика» — им же,
 * «Тема» — только владельцу. Редактору — страницы, медиатека и настройки сайта. Инструменты
 * разработчика сайта — отдельной группой, см. devSections
 */
type SiteNavigation = {
  access: SiteAccess
  newLeads: number | null
  learnEnabled?: boolean
  studentCount?: number
  /** Типы записей в порядке меню. Ещё не загрузились — пунктов нет */
  recordTypes?: readonly { key: string; title: string }[]
}

export function siteSections(site: SiteNavigation): SiteSection[] {
  const sections: SiteSection[] = [
    { id: 'overview', label: 'Обзор', icon: 'overview' },
    { id: 'pages', label: 'Страницы', icon: 'pages' },
    ...(site.recordTypes ?? []).map(
      ({ key, title }): SiteSection => ({
        id: recordSectionId(key),
        label: title,
        icon: 'records',
        recordType: key,
      }),
    ),
    { id: 'media', label: 'Медиатека', icon: 'media' },
  ]
  if (canSeeLeads(site.access) && site.newLeads !== null) {
    sections.push({ id: 'leads', label: 'Заявки', icon: 'leads', badge: site.newLeads })
    sections.push({ id: 'cabinet', label: 'Личный кабинет', icon: 'user' })
  }
  if (site.learnEnabled && canManageStudents(site.access)) {
    sections.push({ id: 'learn-overview', label: 'Статистика', icon: 'overview' })
  }
  if (site.learnEnabled && canEditLessons(site.access)) {
    sections.push({ id: 'courses', label: 'Курсы', icon: 'book' })
  }
  if (site.learnEnabled && canManageCourses(site.access)) {
    sections.push(
      { id: 'learn-audio', label: 'Озвучка', icon: 'media' },
      { id: 'learn-achievements', label: 'Настройки кабинета', icon: 'settings' },
    )
  }
  if (canManageStudents(site.access) && site.studentCount !== undefined) {
    sections.push({ id: 'students', label: 'Ученики', icon: 'user' })
  }
  if (site.learnEnabled && canManageSales(site.access)) {
    sections.push(
      { id: 'products', label: 'Товары', icon: 'book' },
      { id: 'sales', label: 'Продажи', icon: 'status' },
    )
  }
  if (canEditTheme(site.access)) sections.push({ id: 'theme', label: 'Тема', icon: 'palette' })
  if (canEditHeader(site.access)) {
    sections.push({ id: 'header', label: 'Шапка и подвал', icon: 'header' })
  }
  if (canEditSeo(site.access))
    sections.push({ id: 'seo', label: 'SEO и аналитика', icon: 'search' })
  if (canSeeNotifications(site.access)) {
    sections.push({ id: 'notifications', label: 'Уведомления', icon: 'bell' })
  }
  sections.push({ id: 'settings', label: 'Настройки сайта', icon: 'settings' })
  return sections
}

const groupOf: Record<StaticSectionId, string> = {
  overview: 'Контент',
  pages: 'Контент',
  media: 'Контент',
  leads: 'Контент',
  cabinet: 'Контент',
  'learn-overview': 'Обучение',
  courses: 'Обучение',
  'learn-achievements': 'Обучение',
  'learn-audio': 'Обучение',
  students: 'Обучение',
  products: 'Обучение',
  sales: 'Обучение',
  theme: 'Оформление',
  header: 'Оформление',
  seo: 'Настройки',
  notifications: 'Настройки',
  settings: 'Настройки',
}

/** Адреса пунктов вместе с типами записей — для sectionAt */
export function sectionLinks<Links extends Record<StaticSectionId, SectionLink>>(
  links: Links,
  sections: readonly SiteSection[],
): Record<SiteSectionId, SectionLink> {
  return {
    ...links,
    ...Object.fromEntries(
      sections.flatMap(({ id, recordType }) =>
        recordType === undefined ? [] : [[id, { to: `/records/${recordType}`, exact: false }]],
      ),
    ),
  }
}

export type SectionLink = { to: string; exact: boolean }

const isRecordSection = (id: SiteSectionId): id is RecordSectionId => id.startsWith('records:')

/**
 * Разделы сайта группами под подписями — в порядке siteSections. Группа без доступных роли пунктов
 * не показывается: у редактора «Оформления» нет вовсе
 */
export function siteSectionGroups(
  site: SiteNavigation,
): { title: string; sections: SiteSection[] }[] {
  const groups: { title: string; sections: SiteSection[] }[] = []
  for (const section of siteSections(site)) {
    const title = isRecordSection(section.id) ? 'Контент' : groupOf[section.id]
    const last = groups.at(-1)
    if (last?.title === title) last.sections.push(section)
    else groups.push({ title, sections: [section] })
  }
  return groups
}

/**
 * Какой из разделов открыт по этому адресу — так же, как роутер отмечает ссылку: exact — только
 * сам адрес, иначе и всё внутри него («/courses/1» — «Курсы»)
 */
export function sectionAt<Id extends string>(
  pathname: string,
  sections: readonly { id: Id }[],
  links: Record<NoInfer<Id>, { to: string; exact: boolean }>,
): Id | undefined {
  const path = pathname.replace(/\/+$/, '') || '/'
  return sections.find(({ id }) => {
    const { to, exact } = links[id]
    return path === to || (!exact && path.startsWith(`${to}/`))
  })?.id
}

export type DevSectionId = 'record-types' | 'blocks' | 'script' | 'tokens'

/**
 * «Разработка» — то, чем пользуется разработчик сайта (студия, интегратор), а не тот, кто ведёт
 * сайт: типы записей, свои блоки и скрипт сайта (владелец сайта) и доступ для ИИ (владелец установки: токены
 * MCP выпускаются на всю установку). Пусто — группы в панели нет
 */
export function devSections(
  site: { access: SiteAccess } | undefined,
  role: 'owner' | 'member',
): { id: DevSectionId; label: string; icon: IconName }[] {
  const sections: { id: DevSectionId; label: string; icon: IconName }[] = []
  if (site && canDefineRecordTypes(site.access)) {
    sections.push({ id: 'record-types', label: 'Типы записей', icon: 'records' })
  }
  if (site && canDefineBlocks(site.access)) {
    sections.push({ id: 'blocks', label: 'Свои блоки', icon: 'blocks' })
    sections.push({ id: 'script', label: 'Скрипт сайта', icon: 'script' })
  }
  if (seesInstallation(role)) sections.push({ id: 'tokens', label: 'Доступ для ИИ', icon: 'key' })
  return sections
}

/** Почта и состояние установки — только у владельца установки */
export const seesInstallation = (role: 'owner' | 'member') => role === 'owner'

/** Подпись роли под именем: владелец — всегда владелец, участник — его роль на сайте установки */
export function roleName(role: 'owner' | 'member', siteAccess?: SiteAccess) {
  if (role === 'owner') return 'Владелец'
  return siteAccess ? roleLabels[siteAccess] : 'Участник'
}
