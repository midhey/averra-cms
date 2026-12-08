import { LearnLevel } from '@averra/schema'
import { useQueries, useQuery } from '@tanstack/react-query'
import { levelAt } from '../ui/notebook'
import { learnQueries } from './api'
import { courseProgress, courseStudy, isLevel, type moduleResults } from './progress'
import type { StudentState } from './state-schema'

export function useCabinetCourses(state: StudentState, studentId?: string) {
  const courses = useQuery({ ...learnQueries.courses, refetchOnReconnect: true })
  const catalog = courses.error ? [] : (courses.data ?? [])
  const personal = useQueries({
    queries: catalog.map(({ slug }) => learnQueries.studentCourse(slug, studentId)),
  })
  // В старом офлайн-кеше списка есть только названия. Оглавление могло сохраниться отдельно.
  const publicOutlines = useQueries({
    queries: catalog.map(({ slug, units }) => ({
      ...learnQueries.course(slug),
      enabled: !Array.isArray(units),
      refetchOnReconnect: true,
    })),
  })
  const view = catalog.map((course, index) => {
    const publicOutline = course.units
      ? { ...course, units: course.units }
      : publicOutlines[index]?.data
    const ownOutline = personal[index]
    const outline = ownOutline?.isSuccess ? ownOutline.data : publicOutline
    const progress = courseProgress(state, course.slug)
    return {
      course,
      publicOutline,
      outline,
      progress,
      study: outline && courseStudy(outline, progress),
    }
  })
  return {
    courses,
    catalog,
    view,
    loadingOutlines: publicOutlines.some(({ isLoading }) => isLoading),
  }
}

export type CabinetCourse = ReturnType<typeof useCabinetCourses>['view'][number]

export function courseSegments(results: ReturnType<typeof moduleResults>) {
  return results
    .filter(({ total }) => total > 0)
    .map(({ module, title, done, total }, index) => ({
      label: module && isLevel(module) ? module.level : title,
      value: Math.floor((done / total) * 100),
      level: levelAt(module && isLevel(module) ? LearnLevel.options.indexOf(module.level) : index),
    }))
}
