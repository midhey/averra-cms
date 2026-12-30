import type { LearnPublishSeen } from '@averra/schema'
import { stableJson } from '../editor/draft-state'
import type { CourseDetail, LessonRow, UnitRow } from './learn-api'

export const lessonChanged = (lesson: LessonRow) =>
  lesson.hasChanges || lesson.draftPosition !== null || lesson.draftAccess !== null

export const unitChanged = (unit: UnitRow) =>
  stableJson(unit.draft) !== stableJson(unit.published) ||
  unit.draftPosition !== null ||
  unit.draftAccess !== null

/**
 * Что видел человек перед «Опубликовать правки»: версии из оглавления на экране. API опубликует
 * только их, а изменённое после (или новый урок) отклонит со списком (LearnPublishSeen)
 */
export function publishSeen(course: CourseDetail): LearnPublishSeen {
  return {
    course: course.draftVersion,
    placement: course.placementVersion,
    order: course.units.map(({ key }) => key),
    units: Object.fromEntries(course.units.map(({ key, version }) => [key, version])),
    lessons: Object.fromEntries(
      course.units.flatMap(({ lessons }) => lessons.map(({ id, version }) => [id, version])),
    ),
  }
}

/** Сколько изменённых материалов перечислить в окне подтверждения — остальные «и ещё N» */
export const LISTED_CHANGES = 5

/** Изменённые юниты и уроки в окне подтверждения публикации: названия по порядку оглавления */
export function changedTitles(units: readonly UnitRow[]) {
  return units.flatMap((unit) => [
    ...(unitChanged(unit) ? [`Юнит «${unit.draft.title}»`] : []),
    ...unit.lessons.filter(lessonChanged).map(({ title }) => `Урок «${title}»`),
  ])
}

export function unitNumber(units: readonly UnitRow[], unit: UnitRow) {
  return (
    units
      .filter((item) => item.draft.moduleId === unit.draft.moduleId)
      .findIndex(({ key }) => key === unit.key) + 1
  )
}

const plurals = new Intl.PluralRules('ru')
export function counted(count: number, [one, few, many]: readonly [string, string, string]) {
  const form = plurals.select(count)
  return `${count} ${form === 'one' ? one : form === 'few' ? few : many}`
}

export const lessonsCount = (count: number) => counted(count, ['урок', 'урока', 'уроков'])
export const exercisesCount = (count: number) =>
  counted(count, ['упражнение', 'упражнения', 'упражнений'])
