import type { EnumSketch } from '@averra/schema'
import { type ReactNode, useId } from 'react'
import { cx } from './cx'
import styles from './SegmentedControl.module.scss'

export type SegmentedOption<T extends string> = {
  value: T
  label: string
  /** Схема блока над подписью или значок варианта */
  thumbnail?: ReactNode
  /** Пояснение под подписью (вид «список»): чем вариант отличается от соседних */
  description?: ReactNode
  /** Вариант виден, но выбрать его нельзя: причина — в description */
  disabled?: boolean
}

type SegmentedControlProps<T extends string> = {
  legend: string
  /** Подпись группы только для диктора: рядом и так понятно, что выбирают */
  hideLegend?: boolean
  options: ReadonlyArray<SegmentedOption<T>>
  value: T | undefined
  onChange: (value: T) => void
  /**
   * segments — плотная дорожка (ширина предпросмотра), cards — карточки с миниатюрами,
   * list — карточки в столбик с пояснением (режим cookie-уведомления), chips — пилюли
   * с переносом строк, icons — сетка значков с подписями для диктора, radios — карточки в ряд
   * с видимой радиокнопкой и пояснением, заголовок группы — как у раздела (где готовить голос)
   */
  appearance?: 'segments' | 'cards' | 'list' | 'chips' | 'icons' | 'radios'
  disabled?: boolean
  /**
   * Выбор сохраняется: группа остаётся доступной и в фокусе (disabled его бы сбросил), но новый
   * выбор не принимается, а диктор слышит «занято»
   */
  busy?: boolean
  /**
   * Варианты на всю ширину поровну: карточки, когда их мало, а подписи длинные (вид cookie), или
   * дорожка в столбце полей («Список записей»)
   */
  fill?: boolean
  /**
   * Дорожка в узкой колонке переносится сеткой 2×2, а не режет подписи многоточием: варианты
   * с длинными подписями («Средние», «Большие») на телефоне иначе не прочитать
   */
  wrap?: boolean
  /**
   * Карточки ровно в две колонки: четыре варианта встают сеткой 2×2, а не 3 + 1 (раскладки шапки,
   * как в концепте). Без пропа число колонок решает ширина
   */
  columns?: 2
  /** Имя радиокнопок в форме: по нему focusField ставит фокус на группу с ошибкой */
  name?: string
  /** Описания группы (ошибка, подсказка рядом): диктор прочитает их, войдя в группу */
  'aria-describedby'?: string | undefined
}

/** С такой длины подписи дорожке с переносом нужна сетка 2×2 уже в колонке средней ширины */
const longLabel = 12

/**
 * Выбор одного из нескольких: нативные радиокнопки в fieldset. Tab заходит в группу один раз,
 * стрелки меняют выбор — как у браузера, без своих обработчиков
 */
export function SegmentedControl<T extends string>({
  legend,
  hideLegend,
  options,
  value,
  onChange,
  appearance = 'segments',
  disabled,
  busy,
  fill,
  wrap,
  columns,
  name: formName,
  'aria-describedby': describedBy,
}: SegmentedControlProps<T>) {
  const ownName = useId()
  const name = formName ?? ownName
  const iconsOnly = appearance === 'icons'
  return (
    <fieldset
      className={cx(
        styles.group,
        styles[appearance],
        fill && styles.fill,
        wrap && styles.wrap,
        wrap && options.some(({ label }) => label.length > longLabel) && styles.wrapLong,
        columns === 2 && styles.columns2,
      )}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-describedby={describedBy}
    >
      <legend className={cx(styles.legend, hideLegend && 'visually-hidden')}>{legend}</legend>
      <div className={styles.options}>
        {options.map((option) => (
          <label
            key={option.value}
            className={styles.option}
            title={iconsOnly ? option.label : undefined}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              disabled={option.disabled}
              onChange={() => {
                if (!busy) onChange(option.value)
              }}
              className={styles.input}
            />
            {option.thumbnail && (
              <span className={styles.thumbnail} aria-hidden="true">
                {option.thumbnail}
              </span>
            )}
            <span className={iconsOnly ? 'visually-hidden' : styles.label}>{option.label}</span>
            {option.description && <span className={styles.description}>{option.description}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * Схематичная миниатюра варианта блока для вида «карточки»: строки текста по центру или слева
 * и, у варианта с картинкой, картинка справа или фоном. Имена рисунков — из пометки
 * x-enum-sketches схемы
 */
export function LayoutThumbnail({ sketch = 'left' }: { sketch?: EnumSketch }) {
  // Картинка рядом с текстом: справа у первого экрана «С картинкой» и у «Текста с картинкой»
  // справа, слева — у «Текста с картинкой» слева. «На фото» — картинка фоном, строки поверх
  const media = sketch === 'split' || sketch === 'image-right' || sketch === 'image-left'
  const cover = sketch === 'cover'
  return (
    <span
      className={cx(
        styles.sketch,
        sketch === 'image-left' && styles.sketchMediaFirst,
        cover && styles.sketchCover,
      )}
    >
      <span
        className={cx(
          styles.sketchLines,
          (sketch === 'centered' || cover) && styles.sketchCentered,
        )}
      >
        <span className={styles.sketchLine} />
        <span className={cx(styles.sketchLine, styles.sketchLineShort)} />
      </span>
      {media && <span className={styles.sketchMedia} />}
    </span>
  )
}
