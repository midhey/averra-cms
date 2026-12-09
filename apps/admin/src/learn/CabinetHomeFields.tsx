import {
  defaultTheme,
  type LearnCabinetHome,
  type LearnCabinetSample,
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
import styles from './CabinetHomeFields.module.scss'

type CabinetSampleDraft = Omit<LearnCabinetSample, 'options'> & { options: string[] | string }
export type CabinetHomeDraft = Omit<LearnCabinetHome, 'sample'> & {
  sample?: CabinetSampleDraft | undefined
}

export function CabinetHomeFields({
  value,
  onChange,
  theme = defaultTheme,
  course,
  siteName,
  disabled,
  errorAt,
}: {
  value: CabinetHomeDraft
  onChange: (home: CabinetHomeDraft) => void
  theme?: Theme | undefined
  course?: LearnCourseContent | undefined
  siteName?: string | undefined
  disabled?: boolean | undefined
  errorAt?: (field: string) => string | undefined
}) {
  const style = value.style ?? 'notebook'
  const { sample: storedSample, ...headingCopy } = value
  const sample: CabinetSampleDraft = storedSample ?? { sentence: '', options: '' }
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
          error={errorAt?.('note')}
          onChange={(event) => onChange({ ...value, note: event.target.value })}
        />
        <TextInput
          label="Заголовок"
          hint="В «Тетради» фрагменты в *звёздочках* выделяются маркером."
          value={value.title ?? ''}
          maxChars={learnCabinetHomeLimits.title}
          disabled={disabled}
          error={errorAt?.('title')}
          onChange={(event) => onChange({ ...value, title: event.target.value })}
        />
        <LongTextField
          label="Подзаголовок"
          value={value.subtitle ?? ''}
          maxChars={learnCabinetHomeLimits.subtitle}
          disabled={disabled}
          error={errorAt?.('subtitle')}
          onChange={(subtitle) => onChange({ ...value, subtitle })}
        />
        <h3>Пример задания</h3>
        <TextInput
          label="Подпись листа"
          value={sample.label ?? ''}
          maxChars={40}
          disabled={disabled}
          error={errorAt?.('sample.label')}
          onChange={(event) =>
            onChange({ ...value, sample: { ...sample, label: event.target.value } })
          }
        />
        <TextInput
          label="Фраза (ответ — в *звёздочках*)"
          hint="Пустая фраза возвращает пример по умолчанию."
          value={sample.sentence}
          maxChars={80}
          disabled={disabled}
          error={errorAt?.('sample.sentence')}
          onChange={(event) =>
            onChange({ ...value, sample: { ...sample, sentence: event.target.value } })
          }
        />
        <TextInput
          label="Варианты через запятую"
          hint="От двух до четырёх вариантов, до 24 символов каждый."
          value={typeof sample.options === 'string' ? sample.options : sample.options.join(', ')}
          disabled={disabled}
          error={errorAt?.('sample.options')}
          onChange={(event) =>
            onChange({ ...value, sample: { ...sample, options: event.target.value } })
          }
        />
        <TextInput
          label="Записка на розовом стикере"
          value={sample.mood ?? ''}
          maxChars={60}
          disabled={disabled}
          error={errorAt?.('sample.mood')}
          onChange={(event) =>
            onChange({ ...value, sample: { ...sample, mood: event.target.value } })
          }
        />
        <TextInput
          label="Записка на жёлтом стикере"
          value={sample.note ?? ''}
          maxChars={60}
          disabled={disabled}
          error={errorAt?.('sample.note')}
          onChange={(event) =>
            onChange({ ...value, sample: { ...sample, note: event.target.value } })
          }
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
          <HomeHeading home={headingCopy} course={course} siteName={siteName} heading="h3" />
        </div>
      </div>
    </div>
  )
}
