import type { ReactNode } from 'react'
import { cx } from './cx'
import { HandNote } from './HandNote'
import styles from './LevelRoad.module.scss'
import { LevelTag } from './LevelTag'
import { type CardLink, type LevelIndex, levelAt } from './notebook'

export type LevelRoadItem = {
  /** Ключ модуля, если один код встречается несколько раз */
  id?: string | undefined
  /** Код уровня из данных курса: «A1» */
  code: string
  /** Название: «Начальный» (в карточках) */
  title?: string | undefined
  /** Темы уровня мелко: «Hello! · Вещи вокруг · Моя семья» */
  description?: ReactNode
  /** Низ карточки: «44 урока →». С link — ссылка, растянутая на всю карточку */
  meta?: ReactNode
  link?: CardLink | undefined
  /** Цвет уровня 1…6; без него — по позиции */
  level?: LevelIndex | undefined
  /** Фактическая отметка по урокам, если она известна */
  completed?: boolean | undefined
}

type LevelRoadProps = {
  /** Название списка для диктора: «Уровни курса» */
  label: string
  items: readonly LevelRoadItem[]
  /** Индекс текущего уровня (с нуля): до него — пройдены, после — впереди. -1 — ни одного */
  current: number
  /** cards — карточки с язычками, scale — шкала с кодами, compact — мини-шкала без подписей */
  variant?: 'cards' | 'scale' | 'compact' | undefined
  /** Рукописная пометка над текущим уровнем в карточках */
  hereNote?: string | undefined
  className?: string | undefined
}

const STATE_TEXT = { done: 'пройден', current: 'текущий уровень', ahead: 'впереди' } as const

/**
 * Дорога уровней: где ученик сейчас и что пройдено. Карточки с язычком уровня и пометкой
 * «вы здесь ↓» (на телефоне — лента без полосы прокрутки) или компактная шкала. Состояние у
 * диктора — текстом, на экране — не только цветом (обводка, пометка)
 */
export function LevelRoad({
  label,
  items,
  current,
  variant = 'cards',
  hereNote = 'вы здесь',
  className,
}: LevelRoadProps) {
  const listClass = cx(styles.root, className)
  return (
    // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка.
    <ol role="list" aria-label={label} className={listClass} data-variant={variant}>
      {items.map((item, index) => {
        const completed = item.completed ?? index < current
        const state = index === current ? 'current' : completed ? 'done' : 'ahead'
        const level = item.level ?? levelAt(index)
        const status = <span className="visually-hidden">, {STATE_TEXT[state]}</span>
        return (
          <li
            key={item.id ?? item.code}
            data-level={level}
            data-state={state}
            aria-current={state === 'current' ? 'step' : undefined}
          >
            {variant !== 'cards' ? (
              <>
                {variant === 'compact' ? (
                  <span className="visually-hidden">{item.code}</span>
                ) : (
                  item.code
                )}
                {status}
              </>
            ) : (
              <>
                <LevelTag level={level} shape="tab">
                  {item.code}
                </LevelTag>
                <div data-part="card">
                  {item.title && <strong>{item.title}</strong>}
                  {status}
                  {item.description && <span data-part="description">{item.description}</span>}
                  {completed && (
                    <span data-part="completed" aria-hidden={state === 'done' || undefined}>
                      ✓ Пройден
                    </span>
                  )}
                  {item.meta &&
                    (item.link ? (
                      <span data-part="meta">{item.link({ children: item.meta })}</span>
                    ) : (
                      <span data-part="meta">{item.meta}</span>
                    ))}
                </div>
                {state === 'current' && (
                  // Диктору состояние уже сказано текстом пункта — пометка только для глаз
                  <span data-part="here" aria-hidden="true">
                    <HandNote as="span" size="small" tilt="right">
                      {hereNote} ↓
                    </HandNote>
                  </span>
                )}
              </>
            )}
          </li>
        )
      })}
    </ol>
  )
}
