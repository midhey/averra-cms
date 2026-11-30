import { type LearnCourseOutline, LearnGrantAccess } from '@averra/schema'
import { Select, TextInput } from '../ui/Field'
import { SegmentedControl } from '../ui/SegmentedControl'
import styles from './Students.module.scss'

type Scope = LearnGrantAccess['target']
type Duration = 'month' | 'quarter' | 'unlimited' | 'date'
export type Term = { duration: Duration; date: string }
export type AccessChoice = { course: string; scope: Scope; key: string; term: Term }

export const defaultTerm: Term = { duration: 'month', date: '' }
export const emptyAccessChoice: AccessChoice = {
  course: '',
  scope: 'course',
  key: '',
  term: defaultTerm,
}
const terms = [
  { value: 'month', label: '1 месяц' },
  { value: 'quarter', label: '3 месяца' },
  { value: 'unlimited', label: 'Бессрочно' },
  { value: 'date', label: 'До даты' },
] as const

const minDate = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export function expiry({ duration, date }: Term, from = new Date()): string | null | undefined {
  if (duration === 'unlimited') return null
  if (duration === 'date') {
    if (!date) return undefined
    const end = new Date(`${date}T23:59:59.999`)
    return Number.isFinite(end.getTime()) && end > from ? end.toISOString() : undefined
  }
  const next = new Date(from)
  const day = next.getDate()
  next.setDate(1)
  next.setMonth(next.getMonth() + (duration === 'month' ? 1 : 3))
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
  next.setDate(Math.min(day, lastDay))
  return next.toISOString()
}

export function chosenGrant(choice: AccessChoice): LearnGrantAccess | undefined {
  const { course, scope: target, key, term } = choice
  const result = LearnGrantAccess.safeParse({
    course,
    target,
    expiresAt: expiry(term),
    ...(target !== 'course' && { [target]: key }),
  })
  return result.success ? result.data : undefined
}

export function TermFields({
  term,
  onChange,
  from,
}: {
  term: Term
  onChange: (term: Term) => void
  from?: Date | undefined
}) {
  return (
    <>
      <SegmentedControl
        legend="На сколько"
        appearance="chips"
        options={terms}
        value={term.duration}
        onChange={(duration) => onChange({ ...term, duration })}
      />
      {term.duration === 'date' && (
        <TextInput
          label="До даты включительно"
          hint="Срок заканчивается в конце дня по часовому поясу браузера."
          type="date"
          required
          min={minDate.format(from ?? new Date())}
          value={term.date}
          onChange={(event) => onChange({ ...term, date: event.target.value })}
        />
      )}
    </>
  )
}

export function StudentAccessFields({
  catalog,
  choice,
  onChange,
  optional,
}: {
  catalog: readonly LearnCourseOutline[]
  choice: AccessChoice
  onChange: (choice: AccessChoice) => void
  optional?: boolean
}) {
  const course = catalog.find(({ slug }) => slug === choice.course)
  const unitLabel = ({ title, moduleId }: LearnCourseOutline['units'][number]) => {
    const module = course?.modules.find(({ id }) => id === moduleId)
    return module ? `${module.title} · ${title}` : title
  }
  const scopes: { id: Scope; label: string }[] = [
    { id: 'course', label: 'Курс целиком' },
    ...(course?.modules.length ? [{ id: 'module', label: 'Уровень или модуль' } as const] : []),
    ...(course?.units.length ? [{ id: 'unit', label: 'Юнит' } as const] : []),
    ...(course?.units.some(({ lessons }) => lessons.length)
      ? [{ id: 'lesson', label: 'Урок' } as const]
      : []),
  ]
  return (
    <div className={styles.formFields}>
      <Select
        label="Курс"
        value={choice.course}
        required={!optional}
        onChange={(event) =>
          onChange({ ...choice, course: event.target.value, scope: 'course', key: '' })
        }
      >
        <option value="">{optional ? 'Только бесплатные уроки' : 'Выберите курс'}</option>
        {catalog.map(({ slug, title }) => (
          <option key={slug} value={slug}>
            {title}
          </option>
        ))}
      </Select>
      {course && (
        <>
          <Select
            label="Что открыть"
            value={choice.scope}
            onChange={(event) => {
              const scope = scopes.find(({ id }) => id === event.target.value)
              if (scope) onChange({ ...choice, scope: scope.id, key: '' })
            }}
          >
            {scopes.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
          {choice.scope !== 'course' && (
            <Select
              label={scopes.find(({ id }) => id === choice.scope)?.label ?? 'Материал'}
              value={choice.key}
              required
              onChange={(event) => onChange({ ...choice, key: event.target.value })}
            >
              <option value="">Выберите материал</option>
              {choice.scope === 'module' &&
                course.modules.map(({ id, title }) => (
                  <option key={id} value={id}>
                    {title}
                  </option>
                ))}
              {choice.scope === 'unit' &&
                course.units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unitLabel(unit)}
                  </option>
                ))}
              {choice.scope === 'lesson' &&
                course.units
                  .filter(({ lessons }) => lessons.length > 0)
                  .map((unit) => (
                    <optgroup key={unit.id} label={unitLabel(unit)}>
                      {unit.lessons.map(({ id: lessonId, title: name }) => (
                        <option key={lessonId} value={lessonId}>
                          {name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
            </Select>
          )}
          <TermFields term={choice.term} onChange={(term) => onChange({ ...choice, term })} />
        </>
      )}
    </div>
  )
}
