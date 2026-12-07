import {
  type LearnAchievementCondition,
  type LearnAchievementConditionType,
  type LearnCourseContent,
  learnAchievementConditionLabels,
  learnAchievementLimits,
} from '@averra/schema'
import { Select, TextInput } from '../ui/Field'
import styles from './AchievementsScreen.module.scss'

export type AchievementCourse = Pick<LearnCourseContent, 'title' | 'modules'> & { slug: string }

const conditions = Object.entries(learnAchievementConditionLabels) as [
  LearnAchievementConditionType,
  string,
][]

function newCondition(type: LearnAchievementConditionType): LearnAchievementCondition {
  switch (type) {
    case 'placement':
      return { type }
    case 'course':
      return { type, slug: '' }
    case 'level':
      return { type, slug: '', key: '' }
    default:
      return { type, threshold: 1 }
  }
}

export function AchievementConditionFields({
  value,
  courses,
  onChange,
}: {
  value: LearnAchievementCondition
  courses: readonly AchievementCourse[]
  onChange: (condition: LearnAchievementCondition) => void
}) {
  const course = 'slug' in value ? courses.find(({ slug }) => slug === value.slug) : undefined
  const modules = course?.modules ?? []
  return (
    <div className={styles.condition}>
      <Select
        label="Условие"
        value={value.type}
        onChange={(event) => {
          const entry = conditions.find(([type]) => type === event.target.value)
          if (entry) onChange(newCondition(entry[0]))
        }}
      >
        {conditions.map(([type, label]) => (
          <option key={type} value={type}>
            {label}
          </option>
        ))}
      </Select>
      {'threshold' in value && (
        <TextInput
          label="Порог"
          type="number"
          required
          min={1}
          max={learnAchievementLimits.threshold}
          value={value.threshold || ''}
          onChange={(event) => onChange({ ...value, threshold: event.target.valueAsNumber || 0 })}
        />
      )}
      {'slug' in value && (
        <Select
          label="Курс"
          required
          value={value.slug}
          onChange={(event) => {
            const slug = event.target.value
            onChange(value.type === 'level' ? { ...value, slug, key: '' } : { ...value, slug })
          }}
        >
          <option value="">Выберите курс</option>
          {value.slug && !course && <option value={value.slug}>{value.slug} · нет в списке</option>}
          {courses.map(({ slug, title }) => (
            <option key={slug} value={slug}>
              {title}
            </option>
          ))}
        </Select>
      )}
      {value.type === 'level' && (
        <Select
          label="Уровень"
          required
          value={value.key}
          onChange={(event) => onChange({ ...value, key: event.target.value })}
        >
          <option value="">Выберите уровень</option>
          {value.key && !modules.some(({ id }) => id === value.key) && (
            <option value={value.key}>{value.key} · нет в списке</option>
          )}
          {modules.map(({ id, title }) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </Select>
      )}
    </div>
  )
}
