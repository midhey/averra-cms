import {
  type ComponentPropsWithRef,
  type ComponentType,
  createContext,
  type PropsWithChildren,
  type ReactNode,
  type Ref,
  useContext,
  useId,
} from 'react'

export type PlayerButtonProps = ComponentPropsWithRef<'button'> & {
  look?: 'primary' | 'play' | 'stop' | undefined
}

/**
 * Вариант ответа — подпись вокруг радио: внутри input, буква data-part="option-key", текст
 * data-part="option-text" и отметка data-part="option-result". appearance: pill — таблетка урока,
 * card — карточка теста уровня
 */
export type PlayerChoiceProps = PropsWithChildren<{
  appearance: 'pill' | 'card'
  result?: 'correct' | 'incorrect' | undefined
}>

type PlayerFieldBase = { label: ReactNode; 'aria-describedby'?: string | undefined }

/** Поле ответа с подписью: строка (пропуск) или многострочное (диктант) */
export type PlayerFieldProps =
  | (PlayerFieldBase & Omit<ComponentPropsWithRef<'input'>, 'id'> & { multiline?: false })
  | (PlayerFieldBase & Omit<ComponentPropsWithRef<'textarea'>, 'id'> & { multiline: true })

/** Выбор из списка с подписью (пары в «Сопоставлении») */
export type PlayerSelectProps = PlayerFieldBase & Omit<ComponentPropsWithRef<'select'>, 'id'>

export type PlayerProgressProps = { value: number; max: number; 'aria-label': string }

type PlayerUi = {
  Button: ComponentType<PlayerButtonProps>
  linkClassName: string
  Hint: ComponentType<PropsWithChildren>
  Material: ComponentType<PropsWithChildren<{ kind: 'theory' | 'summary' }>>
  Row: ComponentType<
    PropsWithChildren<{ kind: 'example' | 'dialogue'; className?: string | undefined }>
  >
  Toc: ComponentType<PropsWithChildren<{ summary: string; ref: Ref<HTMLDetailsElement> }>>
  Choice: ComponentType<PlayerChoiceProps>
  Field: ComponentType<PlayerFieldProps>
  Select: ComponentType<PlayerSelectProps>
  Progress: ComponentType<PlayerProgressProps>
}

// Кабинет подставляет мастер-компоненты, а встраиваемый плеер работает и без админки: тогда
// каждый слот рисует свой нативный элемент на стилях сайта (player.module.css)
export const LearnPlayerUi = createContext<PlayerUi | undefined>(undefined)

export function PlayerButton({ look, type = 'button', ...props }: PlayerButtonProps) {
  const ui = useContext(LearnPlayerUi)
  if (ui) return <ui.Button {...props} type={type} look={look} />
  return <button {...props} type={type} />
}

/** Поле ответа: в кабинете — мастер Field, на сайте — подпись и нативное поле */
export function PlayerField(props: PlayerFieldProps) {
  const ui = useContext(LearnPlayerUi)
  const id = useId()
  if (ui) return <ui.Field {...props} />
  if (props.multiline) {
    const { label, multiline: _multiline, ...rest } = props
    return (
      <>
        <label htmlFor={id}>{label}</label>
        <textarea {...rest} id={id} />
      </>
    )
  }
  const { label, multiline: _multiline, ...rest } = props
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <input {...rest} id={id} />
    </>
  )
}

/**
 * Выбор из списка: в кабинете — мастер Select, на сайте — подпись вокруг нативного select.
 * className — раскладка подписи на сайте; мастер раскладывает себя сам
 */
export function PlayerSelect({ className, ...props }: PlayerSelectProps) {
  const ui = useContext(LearnPlayerUi)
  if (ui) return <ui.Select {...props} />
  const { label, children, ...rest } = props
  return (
    <label className={className}>
      {label}
      <select {...rest}>{children}</select>
    </label>
  )
}

/** Полоса прогресса: в кабинете — мастер ProgressBar, на сайте — нативный progress */
export function PlayerProgress(props: PlayerProgressProps) {
  const ui = useContext(LearnPlayerUi)
  if (ui) return <ui.Progress {...props} />
  return <progress {...props} />
}
