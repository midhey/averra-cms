import type { ComponentPropsWithRef } from 'react'
import styles from './ChoiceOption.module.scss'
import { cx } from './cx'

/**
 * pill — таблетка в строку (вопрос урока), card — карточка 58 px с буквой (тест уровня), described —
 * строка с пояснением под названием: внутри текста — `span[data-part=option-hint]`
 */
export type ChoiceAppearance = 'pill' | 'card' | 'described'

export type ChoiceOptionProps = ComponentPropsWithRef<'label'> & {
  appearance?: ChoiceAppearance | undefined
  /** Итог проверки выбранного варианта: неверный — пунктир и зачёркнутый текст, не только цвет */
  result?: 'correct' | 'incorrect' | undefined
}

/**
 * Вариант ответа — подпись вокруг радио. Внутри: `input type="radio"`, необязательная буква
 * `span[data-part=option-key]`, текст `span[data-part=option-text]` и отметка
 * `span[data-part=option-result]`. Разметку внутри задаёт плеер (ExerciseChoices), вид — мастер
 */
export function ChoiceOption({
  appearance = 'pill',
  result,
  className,
  ...rest
}: ChoiceOptionProps) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: радио передаёт плеер в children
    <label
      {...rest}
      className={cx(styles.option, className)}
      data-part="option"
      data-appearance={appearance}
      data-result={result}
    />
  )
}
