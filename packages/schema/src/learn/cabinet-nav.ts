import { tabTitle } from '../tab-title'
import { learnReferencePath } from './reference'

/**
 * Шапка кабинета ученика — одно описание для React-кабинета и серверного справочника. Ученик
 * переходит между ними по меню, и пункты, их порядок, подписи и заголовок вкладки не должны
 * меняться: раньше справочник держал свою копию, и в ней не было «Словаря» и «Прогресса»
 */
export const learnCabinetNavLabel = 'Кабинет ученика'

/** Ссылка на сайт школы: в меню телефона и в подвале, в строке разделов её нет */
export const learnSiteLinkLabel = 'На сайт'

/** Пути разделов от корня кабинета; справочник живёт на том же домене по своему пути */
const learnCabinetSections = [
  { section: 'home', label: 'Главная', path: '/' },
  { section: 'courses', label: 'Курсы', path: '/courses' },
  { section: 'vocab', label: 'Словарь', path: '/vocab' },
  { section: 'progress', label: 'Прогресс', path: '/progress' },
  { section: 'reference', label: 'Справочник', path: learnReferencePath },
] as const

export type LearnCabinetNavItem = (typeof learnCabinetSections)[number]
export type LearnCabinetSection = LearnCabinetNavItem['section']

/**
 * Разделы шапки по порядку. «Словарь» — только если в опубликованных уроках есть словарь,
 * «Справочник» — только если в нём есть опубликованные статьи: пустой раздел не показываем
 */
export function learnCabinetNav({
  vocabulary,
  reference,
}: {
  vocabulary: boolean
  reference: boolean
}): LearnCabinetNavItem[] {
  return learnCabinetSections.filter(
    ({ section }) => (section !== 'vocab' || vocabulary) && (section !== 'reference' || reference),
  )
}

/** Заголовок вкладки страницы кабинета и справочника: «Курсы — Языковая школа» (как в админке) */
export function learnPageTitle(title: string, siteName?: string | undefined) {
  return tabTitle(title, siteName)
}
