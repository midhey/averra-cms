import { type ComponentPropsWithRef, type ReactNode, useId, useState } from 'react'
import { cx } from './cx'
import styles from './Field.module.scss'
import { Icon, type IconName } from './Icon'
import { SelectMenu } from './SelectMenu'

/** Что поле передаёт своему элементу ввода: id для подписи, связи с подсказкой и ошибкой */
export type FieldControlProps = {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: true
}

type FieldOwnProps = {
  label: ReactNode
  /** Подсказка под полем: диктор прочитает её вместе с подписью */
  hint?: ReactNode
  /** Ошибка поля: красная рамка, текст под полем, aria-invalid */
  error?: string | undefined
  /** Подпись только для диктора (поле поиска с иконкой и плейсхолдером) */
  hideLabel?: boolean
  /** Свои описания экрана (id через пробел): поле добавит к ним подсказку, счётчик и ошибку */
  'aria-describedby'?: string | undefined
}

type FieldProps = FieldOwnProps & {
  /** Счётчик символов «49 из 120 символов» */
  counter?: { length: number; max: number; short?: boolean | undefined } | undefined
  className?: string
  floating?: boolean
  announceError?: boolean
  children: (control: FieldControlProps) => ReactNode
}

/** «символа» или «символов» после «из N» */
function charactersAfter(max: number) {
  return max % 10 === 1 && max % 100 !== 11 ? 'символа' : 'символов'
}

export function counterText(length: number, max: number) {
  return `${length} из ${max} ${charactersAfter(max)}`
}

/**
 * Подпись, подсказка, счётчик и ошибка вокруг любого элемента ввода. Счётчик не ставит
 * maxLength: вставленный длинный текст не обрезается молча, превышение видно, а ловит его схема
 */
export function Field({
  label,
  hint,
  error,
  hideLabel,
  counter,
  className,
  floating,
  announceError,
  children,
  'aria-describedby': ownDescribedBy,
}: FieldProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const counterId = `${id}-counter`
  const errorId = `${id}-error`
  const over = counter !== undefined && counter.length > counter.max
  const describedBy = [ownDescribedBy, hint && hintId, counter && counterId, error && errorId]
    .filter(Boolean)
    .join(' ')
  const caption = (
    <label htmlFor={id} className={cx(styles.label, hideLabel && 'visually-hidden')}>
      {label}
    </label>
  )
  const control = children({
    id,
    ...(describedBy && { 'aria-describedby': describedBy }),
    ...((error || over) && { 'aria-invalid': true }),
  })

  return (
    <div className={cx(styles.field, className)}>
      {floating ? (
        <div className={styles.floating}>
          {caption}
          {control}
        </div>
      ) : (
        <>
          {caption}
          {control}
        </>
      )}
      {(hint || counter) && (
        <div className={styles.meta}>
          {hint && (
            <p id={hintId} className={styles.hint}>
              {hint}
            </p>
          )}
          {counter && (
            <p id={counterId} className={cx(styles.counter, over && styles.counterOver)}>
              {counter.short ? (
                <>
                  {counter.length} из {counter.max}
                  <span className="visually-hidden"> {charactersAfter(counter.max)}</span>
                </>
              ) : (
                counterText(counter.length, counter.max)
              )}
            </p>
          )}
        </div>
      )}
      {error && (
        <p id={errorId} className={styles.error} role={announceError ? 'alert' : undefined}>
          {error}
        </p>
      )}
    </div>
  )
}

type FloatingInputProps = Omit<ComponentPropsWithRef<'input'>, 'id' | 'placeholder'> &
  Pick<FieldOwnProps, 'label' | 'hint' | 'error'> & {
    /**
     * Одноразовый код из письма: моноширинные крупные цифры с разрядкой. Вид поля, а не правило
     * страницы по тегу input
     */
    code?: boolean
  }

export function FloatingInput({
  label,
  hint,
  error,
  code,
  className,
  'aria-describedby': describedBy,
  ...input
}: FloatingInputProps) {
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      className={className}
      aria-describedby={describedBy}
      floating
      announceError
    >
      {(control) => (
        <input
          {...input}
          {...control}
          placeholder=" "
          className={cx(styles.floatingInput, code && styles.code)}
        />
      )}
    </Field>
  )
}

type CounterProps = {
  /** Предел для счётчика символов; без него счётчика нет */
  maxChars?: number
  /** «54 из 200» без слова «символов» (его услышит диктор): узкое место рядом с подсказкой */
  shortCounter?: boolean | undefined
}

function counterOf(value: unknown, maxChars: number | undefined, short: boolean | undefined) {
  if (maxChars === undefined) return undefined
  return { length: typeof value === 'string' ? value.length : 0, max: maxChars, short }
}

type TextInputProps = Omit<ComponentPropsWithRef<'input'>, 'id' | 'prefix' | 'size'> &
  FieldOwnProps &
  CounterProps & {
    /** Моноширинный шрифт: адреса, ссылки, id */
    mono?: boolean
    /** Неизменяемое начало значения, например «/» перед адресом страницы */
    prefix?: string
    /** Иконка внутри поля слева (лупа у поиска). Только рисунок: смысл несёт подпись поля */
    icon?: IconName
    /**
     * Размер поля: large — высота 50 px (поиск в каталоге кабинета по макету), title — кегль и вес
     * заголовка (название урока в шапке редактора). Страница не меняет их снаружи по тегу input
     */
    size?: TextInputSize
  }

export type TextInputSize = 'medium' | 'large' | 'title'

export function TextInput({
  label,
  hint,
  error,
  hideLabel,
  maxChars,
  shortCounter,
  mono,
  prefix,
  icon,
  size = 'medium',
  className,
  autoComplete = 'off',
  'aria-describedby': ownDescribedBy,
  ...rest
}: TextInputProps) {
  // Пароль можно показать: набрать длинный пароль вслепую на телефоне — гадание
  const [revealed, setRevealed] = useState(false)
  const isPassword = rest.type === 'password'
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      aria-describedby={ownDescribedBy}
      counter={counterOf(rest.value, maxChars, shortCounter)}
      className={className}
    >
      {(control) => (
        <div
          className={cx(
            styles.control,
            icon && styles.withIcon,
            isPassword && styles.withRevealBox,
          )}
        >
          {icon && <Icon name={icon} size={16} className={styles.icon} />}
          {prefix && (
            <span className={styles.prefix} aria-hidden="true">
              {/* Длинное начало обрезается слева: ближний к полю конец важнее. bdi держит порядок
                  знаков — иначе косые черты ушли бы на другой край */}
              <span className={styles.prefixText}>
                <bdi>{prefix}</bdi>
              </span>
            </span>
          )}
          <input
            {...rest}
            {...control}
            type={isPassword && revealed ? 'text' : rest.type}
            autoComplete={autoComplete}
            className={cx(
              styles.input,
              mono && styles.mono,
              size === 'large' && styles.inputLarge,
              size === 'title' && styles.inputTitle,
              prefix && styles.withPrefix,
              isPassword && styles.withReveal,
            )}
          />
          {isPassword && (
            <button
              type="button"
              className={styles.reveal}
              aria-label={revealed ? 'Скрыть символы' : 'Показать символы'}
              title={revealed ? 'Скрыть символы' : 'Показать символы'}
              aria-pressed={revealed}
              onClick={() => setRevealed((current) => !current)}
            >
              <Icon name={revealed ? 'eye-off' : 'eye'} size={16} />
            </button>
          )}
        </div>
      )}
    </Field>
  )
}

type TextAreaProps = Omit<ComponentPropsWithRef<'textarea'>, 'id'> &
  FieldOwnProps &
  CounterProps & { mono?: boolean }

export function TextArea({
  label,
  hint,
  error,
  hideLabel,
  maxChars,
  shortCounter,
  mono,
  className,
  rows = 3,
  'aria-describedby': ownDescribedBy,
  ...rest
}: TextAreaProps) {
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      aria-describedby={ownDescribedBy}
      counter={counterOf(rest.value, maxChars, shortCounter)}
      className={className}
    >
      {(control) => (
        <textarea
          {...rest}
          {...control}
          rows={rows}
          className={cx(styles.input, styles.textarea, mono && styles.mono)}
        />
      )}
    </Field>
  )
}

type SelectProps = Omit<ComponentPropsWithRef<'select'>, 'id'> & FieldOwnProps

export function Select({
  label,
  hint,
  error,
  hideLabel,
  className,
  children,
  'aria-describedby': ownDescribedBy,
  ...rest
}: SelectProps) {
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      aria-describedby={ownDescribedBy}
      className={className}
    >
      {(control) => (
        <SelectMenu
          {...rest}
          {...control}
          wrapperClassName={styles.selectBox}
          className={cx(styles.input, styles.select)}
          triggerClassName={cx(styles.input, styles.select)}
        >
          {children}
        </SelectMenu>
      )}
    </Field>
  )
}

export { Checkbox } from './Checkbox'
