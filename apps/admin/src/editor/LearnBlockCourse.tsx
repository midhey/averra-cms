import type { LearnLanding } from '@averra/schema'
import { Select } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'

export function LearnBlockCourse({
  courseSlug,
  needsTest,
  learn,
  pending,
  failed,
  error,
  onChange,
}: {
  courseSlug: string
  needsTest: boolean
  learn: LearnLanding | null | undefined
  pending?: boolean | undefined
  failed?: boolean | undefined
  error?: string | undefined
  onChange: (slug: string) => void
}) {
  const courses = learn?.courses.filter(({ hasPlacement }) => !needsTest || hasPlacement) ?? []
  const selected = courses.some(({ slug }) => slug === courseSlug)
  let warning: string | undefined
  if (failed) warning = 'Не удалось загрузить опубликованные курсы. Обновите страницу редактора.'
  else if (pending) warning = undefined
  else if (!learn) warning = 'Кабинет недоступен. Блок скрыт на сайте.'
  else if (courseSlug && !selected) {
    warning = learn.courses.some(({ slug }) => slug === courseSlug)
      ? 'У выбранного курса ещё нет опубликованного теста уровня.'
      : 'Выбранный курс снят с публикации или ещё не опубликован.'
  } else if (courses.length === 0) {
    warning = needsTest ? 'Опубликуйте курс и тест уровня.' : 'Опубликуйте курс в разделе «Курсы».'
  } else if (!courseSlug) warning = 'Выберите курс, чтобы блок появился на сайте.'

  return (
    <>
      <Select
        label="Курс"
        value={courseSlug}
        error={error}
        disabled={!courses.length && !courseSlug}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{pending ? 'Загрузка курсов…' : 'Выберите курс'}</option>
        {courseSlug && !selected && <option value={courseSlug}>{courseSlug}</option>}
        {courses.map(({ title, slug }) => (
          <option key={slug} value={slug}>
            {title}
          </option>
        ))}
      </Select>
      {warning && <InlineAlert tone="warning">{warning}</InlineAlert>}
    </>
  )
}
