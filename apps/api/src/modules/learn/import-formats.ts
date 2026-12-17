import { LearnKey, type LearnReferenceArticle } from '@averra/schema'
import {
  englishBookArticleCount,
  englishBookCourses,
  englishBookLessonCounts,
  loadEnglishBook,
  loadEnglishBookReference,
} from './english-book'
import type { LearnImportCourse } from './import'

/**
 * Формат выгрузки курсов для pnpm learn:import. Адаптер читает папку своего формата и отдаёт
 * курсы в общем виде. Под какими слагами они лягут на сайте, выбирает команда: у каждой
 * установки свои курсы, поэтому общий код импорта слагов не знает
 */
export type LearnImportFormat = {
  /** Название для сообщений команды */
  title: string
  /** Курсы выгрузки: роль → слаг на сайте, если команда не указала другой */
  courses: Readonly<Record<string, string>>
  /** Роль курса, к которому относится справочник. Нет — у формата нет справочника */
  referenceCourse?: string
  /** Контрольные числа уроков по ролям и статей: предупреждают о неполной выгрузке */
  lessonCounts?: Readonly<Record<string, number>>
  articleCount?: number
  loadCourses: (
    from: string,
    options: { allFree: boolean; slugs: Readonly<Record<string, string>> },
  ) => Promise<LearnImportCourse[]>
  loadReference?: (from: string) => Promise<LearnReferenceArticle[]>
}

const englishBook: LearnImportFormat = {
  title: 'EnglishBook',
  courses: englishBookCourses,
  referenceCourse: 'main',
  lessonCounts: englishBookLessonCounts,
  articleCount: englishBookArticleCount,
  loadCourses: (from, { allFree, slugs }) =>
    loadEnglishBook(from, allFree, {
      main: slugs.main ?? englishBookCourses.main,
      it: slugs.it ?? englishBookCourses.it,
    }),
  loadReference: (from) => loadEnglishBookReference(from),
}

export const learnImportFormats: Readonly<Record<string, LearnImportFormat>> = {
  englishbook: englishBook,
}

/**
 * Слаги курсов выгрузки: по умолчанию формата и поправки команды вида роль=слаг. Два курса
 * в один слаг не кладём: второй перезаписал бы первый
 */
export function importSlugs(format: LearnImportFormat, overrides: readonly string[] = []) {
  const slugs: Record<string, string> = { ...format.courses }
  const roles = Object.keys(format.courses)
  for (const pair of overrides) {
    const [role = '', slug = '', ...rest] = pair.split('=')
    if (rest.length > 0 || !slug) throw new Error(`Курс укажите как роль=слаг, а не «${pair}»`)
    if (!roles.includes(role))
      throw new Error(`У формата ${format.title} нет курса «${role}». Есть: ${roles.join(', ')}`)
    if (!LearnKey.safeParse(slug).success)
      throw new Error(`Слаг «${slug}»: строчные латинские буквы, цифры и дефисы`)
    slugs[role] = slug
  }
  const values = Object.values(slugs)
  if (new Set(values).size !== values.length)
    throw new Error('Курсы выгрузки должны лечь в разные курсы сайта')
  return slugs
}
