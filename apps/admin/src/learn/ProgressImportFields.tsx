import type { LearnProgressImport } from '@averra/schema'
import { Select } from '../ui/Field'
import styles from './AchievementsScreen.module.scss'

/** Курс сайта для выбора: слаг и название (опубликованное, иначе черновик) */
export type ProgressImportCourse = { slug: string; title: string }

type EnglishBookCourses = Extract<LearnProgressImport, { format: 'englishbook' }>['courses']

const courseFields: { key: keyof EnglishBookCourses; label: string; hint: string }[] = [
  { key: 'main', label: 'Основной курс', hint: 'Сюда лягут уроки основного курса EnglishBook.' },
  { key: 'it', label: 'Курс IT', hint: 'Сюда лягут треки IT (уроки с ключом it-…).' },
]

/**
 * Перенос прогресса из файла другого приложения: формат файла и курсы сайта, в которые лягут его
 * курсы. null — перенос выключен, кабинет принимает только собственную резервную копию
 */
export function ProgressImportFields({
  value,
  courses,
  disabled,
  errorAt,
  onChange,
}: {
  value: LearnProgressImport | null
  /** undefined — список курсов ещё грузится или не загрузился: сохранённый курс не помечаем пропавшим */
  courses: readonly ProgressImportCourse[] | undefined
  disabled: boolean
  errorAt: (path: string) => string | undefined
  onChange: (value: LearnProgressImport | null) => void
}) {
  const englishBook = value?.format === 'englishbook' ? value : undefined
  const selected: EnglishBookCourses = englishBook?.courses ?? {}
  // Курс из настройки могли удалить или переименовать слаг: значение показываем, а не теряем молча
  const known = (slug: string) => courses?.some((course) => course.slug === slug) ?? false
  const missing = (slug: string | undefined) =>
    slug !== undefined && courses !== undefined && !known(slug)
  // Пока список не пришёл, сохранённое значение всё равно нужно в select — иначе он сбросится
  const pending = (slug: string | undefined) => slug !== undefined && courses === undefined

  return (
    <div className={styles.fields}>
      <Select
        label="Формат файла"
        value={value?.format ?? ''}
        disabled={disabled}
        error={errorAt('progressImport.format')}
        onChange={(event) =>
          onChange(
            event.target.value === 'englishbook' ? { format: 'englishbook', courses: {} } : null,
          )
        }
      >
        <option value="">Не переносить</option>
        <option value="englishbook">EnglishBook</option>
      </Select>
      {englishBook &&
        courseFields.map(({ key, label, hint }) => {
          const slug = selected[key]
          return (
            <Select
              key={key}
              label={label}
              hint={hint}
              value={slug ?? ''}
              disabled={disabled}
              error={errorAt(`progressImport.courses.${key}`)}
              onChange={(event) => {
                const { [key]: _, ...rest } = selected
                const next = event.target.value
                onChange({ ...englishBook, courses: next ? { ...rest, [key]: next } : rest })
              }}
            >
              <option value="">Не переносить</option>
              {(courses ?? []).map((course) => (
                <option key={course.slug} value={course.slug}>
                  {course.title}
                </option>
              ))}
              {missing(slug) && <option value={slug}>{slug} — курса нет на сайте</option>}
              {pending(slug) && <option value={slug}>{slug}</option>}
            </Select>
          )
        })}
    </div>
  )
}
