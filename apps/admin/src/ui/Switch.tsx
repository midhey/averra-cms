import { type ComponentPropsWithRef, type ReactNode, useId } from 'react'
import { SWITCH_STYLE, type SwitchStyle } from './control-style'
import { cx } from './cx'
import { Icon } from './Icon'
import styles from './Switch.module.scss'

type SwitchProps = Omit<ComponentPropsWithRef<'input'>, 'id' | 'type' | 'role'> & {
  label: ReactNode
  hint?: ReactNode
  error?: string | undefined
  variant?: SwitchStyle
  /**
   * Идёт запрос после переключения: переключатель остаётся в фокусе (не disabled — иначе фокус
   * упал бы на body), но второе нажатие не срабатывает, диктор слышит «занято» (`aria-busy`)
   */
  busy?: boolean | undefined
}

/** Нативный input сохраняет поведение формы и клавиатуры при любой внешности. */
export function Switch({
  label,
  hint,
  error,
  variant = SWITCH_STYLE,
  busy = false,
  className,
  onClick,
  onChange,
  'aria-describedby': ownDescribedBy,
  ...rest
}: SwitchProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [ownDescribedBy, hint && hintId, error && errorId].filter(Boolean).join(' ')
  return (
    <div className={cx(styles.control, styles[variant], className)}>
      <label className={styles.row} htmlFor={id}>
        <input
          {...rest}
          id={id}
          type="checkbox"
          // biome-ignore lint/a11y/useAriaPropsForRole: Нативный input передаёт checked роли switch без дублирования состояния в aria-checked.
          role="switch"
          className={styles.input}
          aria-describedby={describedBy || undefined}
          aria-invalid={error ? true : rest['aria-invalid']}
          aria-busy={busy || rest['aria-busy'] || undefined}
          aria-disabled={busy || rest['aria-disabled'] || undefined}
          onClick={(event) => {
            // preventDefault у флажка возвращает его положение. onChange React шлёт из того же
            // клика независимо от этого, поэтому его тоже гасим ниже
            if (busy) {
              event.preventDefault()
              return
            }
            onClick?.(event)
          }}
          onChange={(event) => {
            if (!busy) onChange?.(event)
          }}
        />
        <span className={styles.track} aria-hidden="true">
          <span className={styles.thumb}>
            {variant === 'icon' && (
              <>
                <Icon name="check" size={12} className={styles.onIcon} />
                <Icon name="close" size={12} className={styles.offIcon} />
              </>
            )}
          </span>
        </span>
        <span>{label}</span>
      </label>
      {hint && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  )
}
