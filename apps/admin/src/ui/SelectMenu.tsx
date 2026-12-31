import {
  type ComponentPropsWithRef,
  type KeyboardEvent,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { cx } from './cx'
import styles from './SelectMenu.module.scss'
import { useMediaQuery } from './use-media-query'

/** Свой список — только при точном указателе и ширине от 40rem; на телефоне — нативный */
export const FANCY_SELECT = '(pointer: fine) and (min-width: 40rem)'

type Choice = { value: string; label: string; disabled: boolean }

const readChoices = (select: HTMLSelectElement): Choice[] =>
  Array.from(select.options, ({ value, label, text, disabled }) => ({
    value,
    label: label || text,
    disabled,
  }))

// Значение ставится как от пользователя: React и формы получают обычное событие change
function choose(select: HTMLSelectElement, value: string) {
  if (select.value === value) return
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') ref(value)
  else if (ref) ref.current = value
}

/**
 * Выбор из списка: настоящий <select> остаётся источником значения, фокуса, клавиатуры и голоса
 * для диктора. На компьютере поверх него — наш список в стиле интерфейса, на телефоне — нативный
 */
export function SelectMenu({
  wrapperClassName,
  triggerClassName,
  ref,
  ...rest
}: ComponentPropsWithRef<'select'> & {
  /** Обёртка: место для стрелки нативного вида */
  wrapperClassName?: string | undefined
  /** Вид подписи на компьютере — тот же, что у поля */
  triggerClassName?: string | undefined
}) {
  const fancy = useMediaQuery(FANCY_SELECT) && !rest.multiple && (rest.size ?? 1) <= 1
  const select = useRef<HTMLSelectElement | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const [choices, setChoices] = useState<Choice[]>([])
  const [value, setValue] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [pointer, setPointer] = useState(false)

  const sync = useCallback(() => {
    const element = select.current
    if (!element) return
    // Новое состояние — только если варианты правда изменились: иначе отрисовка шла бы по кругу
    const next = readChoices(element)
    setChoices((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
    setValue(element.value)
  }, [])

  // Варианты и значение читаются из самого select после каждой отрисовки: так их можно задавать
  // и детьми <option>, и value/defaultValue, как у обычного select
  useLayoutEffect(() => {
    if (fancy) sync()
  })

  useEffect(() => {
    const element = select.current
    if (!fancy || !element) return
    element.addEventListener('change', sync)
    const observer = new MutationObserver(sync)
    observer.observe(element, { childList: true, subtree: true, attributes: true })
    return () => {
      element.removeEventListener('change', sync)
      observer.disconnect()
    }
  }, [fancy, sync])

  useEffect(() => {
    if (!open) return
    list.current?.focus({ preventScroll: true })
    const close = (event: PointerEvent) => {
      if (!select.current?.parentElement?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  useEffect(() => {
    if (open) list.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  function show() {
    if (select.current?.disabled) return
    setActive(
      Math.max(
        0,
        choices.findIndex((choice) => choice.value === value),
      ),
    )
    setOpen(true)
  }

  function hide(refocus = true) {
    setOpen(false)
    if (refocus) select.current?.focus()
  }

  function pick(index: number) {
    const choice = choices[index]
    if (!choice || choice.disabled || !select.current) return
    choose(select.current, choice.value)
    hide()
  }

  function step(from: number, delta: number) {
    for (let index = from + delta; index >= 0 && index < choices.length; index += delta)
      if (!choices[index]?.disabled) return index
    return from
  }

  function onListKey(event: KeyboardEvent) {
    setPointer(false)
    const keys: Record<string, () => void> = {
      ArrowDown: () => setActive(step(active, 1)),
      ArrowUp: () => setActive(step(active, -1)),
      Home: () => setActive(step(-1, 1)),
      End: () => setActive(step(choices.length, -1)),
      Enter: () => pick(active),
      ' ': () => pick(active),
      Escape: () => hide(),
      Tab: () => hide(false),
    }
    const action = keys[event.key]
    if (!action) return
    if (event.key !== 'Tab') event.preventDefault()
    action()
  }

  const label = choices.find((choice) => choice.value === value)?.label ?? ''
  return (
    <div
      className={cx(styles.root, wrapperClassName)}
      data-enhanced={fancy || undefined}
      data-pointer={pointer || undefined}
    >
      <select
        {...rest}
        ref={(element) => {
          select.current = element
          assignRef(ref, element)
        }}
        onKeyDown={(event) => {
          rest.onKeyDown?.(event)
          setPointer(false)
          if (!fancy || event.defaultPrevented) return
          if (
            event.key === 'Enter' ||
            event.key === ' ' ||
            event.key === 'F4' ||
            (event.altKey && event.key === 'ArrowDown')
          ) {
            event.preventDefault()
            show()
          }
        }}
        onMouseDown={(event) => {
          rest.onMouseDown?.(event)
          if (fancy) event.preventDefault()
        }}
      />
      {fancy && (
        <span
          className={triggerClassName}
          data-part="trigger"
          aria-hidden="true"
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.preventDefault()
            setPointer(true)
            if (open) hide()
            else {
              select.current?.focus({ preventScroll: true })
              show()
            }
          }}
        >
          {label}
        </span>
      )}
      {fancy && open && (
        // Фокус у списка, активный вариант — через aria-activedescendant
        <div
          ref={list}
          id={listId}
          role="listbox"
          data-part="list"
          tabIndex={-1}
          aria-label={select.current?.labels?.[0]?.textContent ?? rest['aria-label']}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          onKeyDown={onListKey}
        >
          {choices.map((choice, index) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: клавиатура обрабатывается на списке
            <div
              key={`${choice.value}-${index}`}
              tabIndex={-1}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={choice.value === value}
              aria-disabled={choice.disabled || undefined}
              data-active={index === active || undefined}
              onPointerEnter={() => !choice.disabled && setActive(index)}
              onClick={() => pick(index)}
            >
              {choice.label}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
