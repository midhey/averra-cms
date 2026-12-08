import {
  defaultTheme,
  type LearnCabinetHome,
  type LearnCourseContent,
  learnCabinetHomeLimits,
  type Theme,
} from '@averra/schema'
import { HomeHeading } from '../learn-app/HomeHeading'
import heading from '../learn-app/HomeHeading.module.scss'
import { learnThemeCss } from '../theme/learn-theme'
import { cx } from '../ui/cx'
import { TextInput } from '../ui/Field'
import { LongTextField } from '../ui/LongTextField'
import { SegmentedControl } from '../ui/SegmentedControl'
import { issueAt } from './authoring-ui'
import styles from './CabinetHomeFields.module.scss'

export function CabinetHomeFields({
  value,
  onChange,
  theme = defaultTheme,
  course,
  siteName,
  disabled,
  error,
}: {
  value: LearnCabinetHome
  onChange: (home: LearnCabinetHome) => void
  theme?: Theme | undefined
  course?: LearnCourseContent | undefined
  siteName?: string | undefined
  disabled?: boolean | undefined
  error?: unknown
}) {
  const style = value.style ?? 'notebook'
  return (
    <div className={styles.editor}>
      <div className={styles.fields}>
        <SegmentedControl
          legend="Вид главной"
          value={style}
          options={[
            { value: 'notebook', label: 'Тетрадь' },
            { value: 'plain', label: 'Строгий' },
          ]}
          disabled={disabled}
          onChange={(style) => onChange({ ...value, style })}
        />
        <TextInput
          label="Рукописная строка"
          value={value.note ?? ''}
          maxChars={learnCabinetHomeLimits.note}
          disabled={disabled}
          error={issueAt(error, 'home.note')}
          onChange={(event) => onChange({ ...value, note: event.target.value })}
        />
        <TextInput
          label="Заголовок"
          hint="В «Тетради» фрагменты в *звёздочках* выделяются маркером."
          value={value.title ?? ''}
          maxChars={learnCabinetHomeLimits.title}
          disabled={disabled}
          error={issueAt(error, 'home.title')}
          onChange={(event) => onChange({ ...value, title: event.target.value })}
        />
        <LongTextField
          label="Подзаголовок"
          value={value.subtitle ?? ''}
          maxChars={learnCabinetHomeLimits.subtitle}
          disabled={disabled}
          error={issueAt(error, 'home.subtitle')}
          onChange={(subtitle) => onChange({ ...value, subtitle })}
        />
      </div>
      <div className={styles.previewPane}>
        <p className={styles.previewLabel}>Предпросмотр первого экрана</p>
        <div
          className={cx(heading.paper, styles.preview)}
          data-home-style={style}
          data-learn-theme=""
        >
          <style>{learnThemeCss(theme, `.${styles.preview}`)}</style>
          <HomeHeading home={value} course={course} siteName={siteName} heading="h3" />
        </div>
      </div>
    </div>
  )
}
