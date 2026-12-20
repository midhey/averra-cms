import type { ReactNode } from 'react'
import { cx } from './cx'
import { Icon } from './Icon'
import styles from './Steps.module.scss'

/** Шаг: пройден, идёт сейчас, впереди, не прошёл или уже не начнётся (операция кончилась раньше) */
export type StepState = 'done' | 'current' | 'pending' | 'failed' | 'skipped'

export type StepItem = {
  id: string
  label: string
  state: StepState
  hint?: ReactNode
  /**
   * Шаг текущий, хотя уже пройден: последний шаг пути («На сайте» в редакторе) — дошли до него,
   * значит, он и пройден, и стоит сейчас. Для state="current" не нужен
   */
  current?: boolean
}

/**
 * list — столбиком, состояние словами у шага (обновление установки); inline — компактная цепочка
 * в строку со стрелками (путь правки в панели публикации): текущий шаг — заливкой номера и жирным,
 * пройденный — галочкой, слова состояния — только для диктора
 */
export type StepsLayout = 'list' | 'inline'

/** Состояние шага словами: его читает диктор, а видно оно значком, а не только цветом */
const stateWords: Record<StepState, string> = {
  done: 'пройдено',
  current: 'идёт',
  pending: 'впереди',
  failed: 'не прошло',
  skipped: 'не начиналось',
}

/**
 * Ход долгой операции по шагам (обновление установки). Нумерованный список: пройденный шаг —
 * галочка, текущий — кольцо и слово «идёт», не прошедший — значок предупреждения и слова «не
 * прошло», впереди — номер, не начавшийся — приглушённый номер и слова «не начиналось».
 * Текущий отмечен aria-current="step". В строку (layout="inline") — путь из нескольких шагов
 * без слов на экране: текущий шаг слышен по aria-current, пройденный — по скрытому «пройдено»
 */
export function Steps({
  items,
  label,
  layout = 'list',
}: {
  items: readonly StepItem[]
  label: string
  layout?: StepsLayout
}) {
  const inline = layout === 'inline'
  return (
    <ol className={cx(styles.steps, inline && styles.inline)} aria-label={label}>
      {items.map((item, index) => {
        const current = item.state === 'current' || item.current === true
        return (
          <li
            key={item.id}
            className={cx(styles.step, styles[item.state], current && styles.here)}
            aria-current={current ? 'step' : undefined}
          >
            <span className={styles.marker} aria-hidden="true">
              {item.state === 'done' ? (
                <Icon name="check" />
              ) : item.state === 'failed' ? (
                <Icon name="warning" />
              ) : item.state === 'current' && !inline ? (
                <span className={styles.ring} />
              ) : (
                index + 1
              )}
            </span>
            <span className={styles.text}>
              <span className={styles.label}>{item.label}</span>
              {inline ? (
                // В цепочке текущий шаг слышен по aria-current, «впереди» — по порядку списка
                item.state === 'done' && (
                  <span className="visually-hidden">, {stateWords[item.state]}</span>
                )
              ) : item.state === 'current' ||
                item.state === 'failed' ||
                item.state === 'skipped' ? (
                <span className={styles.state}>{stateWords[item.state]}</span>
              ) : (
                <span className="visually-hidden">, {stateWords[item.state]}</span>
              )}
              {item.hint && <span className={styles.hint}>{item.hint}</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
