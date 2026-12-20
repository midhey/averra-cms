import type { MouseEvent, ReactNode } from 'react'
import { IconButton } from './Button'
import { cx } from './cx'
import { focusAfterRemoval, neighbourTargets } from './focus-after-removal'
import styles from './ItemActions.module.scss'
import { useMoveButtons } from './use-move-buttons'

/** Куда перевести фокус, когда удалённый пункт ушёл со страницы */
export type ItemFocus = {
  /**
   * Пункт, внутри которого стоят кнопки: от него ищется сосед. По умолчанию ближайший `li`;
   * вложенным спискам нужен свой селектор, иначе сосед найдётся во внутреннем списке
   */
  item?: string | undefined
  /**
   * Что сфокусировать у соседа. По умолчанию его «Удалить» (того же списка — по `scope`); у блоков
   * страницы корзина есть только у выбранного, поэтому там — кнопка выбора блока
   */
  neighbour?: string | undefined
  /** Соседей нет (удалили последний): «Добавить…» под списком или заголовок раздела */
  fallback?: (() => HTMLElement | null | undefined) | undefined
}

type ItemActionsProps = {
  /** Чей это пункт, для подписей: «поле», «пункт», «блок». Без него — только имя */
  noun?: string | undefined
  /** Имя пункта: подписи кнопок для диктора различают пункты («Удалить поле «Заголовок»») */
  name: string
  index: number
  count: number
  onMove: (from: number, to: number) => void
  /**
   * Удалить пункт. Вернул false — человек передумал (отказ в окне подтверждения), фокус остаётся.
   * Без обработчика корзины нет (пункт удалять нельзя совсем)
   */
  onRemove?: (() => boolean | undefined | Promise<boolean | undefined>) | undefined
  /**
   * Почему удалить нельзя сейчас («меньше пунктов быть не может»): корзина остаётся в фокусе
   * (aria-disabled), причина — в подсказке. На эту кнопку переходит фокус после удаления соседа,
   * и выключенная (disabled) его бы потеряла
   */
  removeUnavailable?: string | undefined
  /**
   * Кнопки списка: у вложенных списков свой, чтобы фокус после удаления не ушёл во внутренний
   * список. Пишется в data-item-remove корзины
   */
  scope?: string | undefined
  focus?: ItemFocus | undefined
  /**
   * row — в строку (в шапке карточки), column — столбиком сбоку пункта, на телефоне — строкой под
   * полями (меню шапки)
   */
  layout?: 'row' | 'column' | undefined
  /** Перед стрелками: ручка перетаскивания, когда она стоит в одной группе с кнопками */
  leading?: ReactNode
  /** Место в раскладке пункта (колонка сетки, позиция над заголовком) */
  className?: string | undefined
}

/**
 * Действия пункта списка: «Поднять», «Опустить», «Удалить». Один на поля своего блока, пункты
 * формы, меню шапки, пункты статьи справочника и блоки страницы — раньше эти три кнопки собирали
 * пять раз, и подписи для диктора, aria-disabled и фокус после удаления различались.
 *
 * Стрелки при единственном пункте не показываются: двигать некуда. На краю списка стрелка
 * выключена, фокус переходит на соседнюю (useMoveButtons). После удаления фокус — на тот же
 * элемент соседнего пункта, иначе на `focus.fallback`
 */
export function ItemActions({
  noun,
  name,
  index,
  count,
  onMove,
  onRemove,
  removeUnavailable,
  scope = '',
  focus,
  layout = 'row',
  leading,
  className,
}: ItemActionsProps) {
  const arrows = useMoveButtons(index, count, onMove)
  const label = (verb: string) => `${verb} ${noun ? `${noun} ` : ''}«${name}»`

  async function remove(event: MouseEvent<HTMLButtonElement>) {
    if (!onRemove) return
    // Кнопка уйдёт вместе с пунктом, и окну подтверждения вернуть фокус будет некуда. Цели
    // собираем до await: после него React обнуляет currentTarget
    const item = event.currentTarget.closest(focus?.item ?? 'li')
    const targets = [
      ...neighbourTargets(item, focus?.neighbour ?? `[data-item-remove="${scope}"]`),
      () => focus?.fallback?.(),
    ]
    const removed = await onRemove()
    if (removed === false) return
    focusAfterRemoval(targets)
  }

  return (
    <div className={cx(styles.actions, layout === 'column' && styles.column, className)}>
      {leading}
      {count > 1 && (
        <>
          <IconButton label={label('Поднять')} icon="arrow-up" size="small" {...arrows.up} />
          <IconButton label={label('Опустить')} icon="arrow-down" size="small" {...arrows.down} />
        </>
      )}
      {onRemove && (
        <IconButton
          label={label('Удалить')}
          icon="trash"
          size="small"
          data-item-remove={scope}
          aria-disabled={removeUnavailable ? true : undefined}
          title={removeUnavailable ? `${label('Удалить')} · ${removeUnavailable}` : undefined}
          onClick={(event) => void remove(event)}
        />
      )}
    </div>
  )
}
