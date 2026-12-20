import { type ReactNode, type Ref, useId } from 'react'
import { Button, type ButtonSize } from './Button'
import { Note } from './Note'

type AddItemButtonProps = {
  children: ReactNode
  /**
   * Почему больше не добавить («В меню уже 8 пунктов — больше в строку шапки не встанет»). Есть —
   * кнопка недоступна (aria-disabled: остаётся в порядке Tab), пояснение стоит под ней и связано
   * с ней aria-describedby, поэтому диктор прочитает причину вместе с кнопкой
   */
  limit?: string | undefined
  onAdd: () => void
  size?: ButtonSize | undefined
  /** Во всю ширину колонки — под списком блоков и меню шапки */
  block?: boolean | undefined
  /** Кнопка — цель фокуса, когда удалили последний пункт списка */
  ref?: Ref<HTMLButtonElement> | undefined
  /** Место в раскладке (выравнивание в колонке) */
  className?: string | undefined
}

/**
 * «Добавить …» под списком с пределом: поле, пункт, блок, пункт меню. Раньше кнопку и пояснение
 * о пределе собирали на каждом экране, и где-то пояснение не было связано с кнопкой, а где-то
 * мастер-кнопку перекрашивали снаружи
 */
export function AddItemButton({
  children,
  limit,
  onAdd,
  size,
  block,
  ref,
  className,
}: AddItemButtonProps) {
  const limitId = useId()
  return (
    <>
      <Button
        ref={ref}
        icon="plus"
        size={size}
        block={block}
        className={className}
        aria-disabled={limit ? true : undefined}
        aria-describedby={limit ? limitId : undefined}
        onClick={onAdd}
      >
        {children}
      </Button>
      {limit && <Note id={limitId}>{limit}</Note>}
    </>
  )
}
