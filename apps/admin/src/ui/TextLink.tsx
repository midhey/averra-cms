import type { ComponentPropsWithRef } from 'react'
import { blockWhenUnavailable, isAriaDisabled, Spinner } from './Button'
import { cx } from './cx'
import styles from './TextLink.module.scss'

/**
 * plain — обычная ссылка в тексте: цвет текста темы, тонкая линия, под курсором акцент.
 * action — ссылка-действие («Все курсы →»): жирная, линия цвета темы со смещением
 */
export type TextLinkVariant = 'plain' | 'action'

/**
 * Кегль: без размера — как текст вокруг (ссылка внутри абзаца), body — кегль основного текста,
 * caption — кегль подписи («Справочник курса», «Все курсы →» на телефоне). Страница кегль ссылки
 * снаружи не меняет
 */
export type TextLinkSize = 'body' | 'caption'

type LinkLook = { variant?: TextLinkVariant | undefined; size?: TextLinkSize | undefined }

/** Вид ссылки для Link роутера: `<LearnLink className={textLinkClassName({ variant: 'action' })}>` */
export function textLinkClassName({ variant = 'plain', size }: LinkLook = {}) {
  return cx(styles.link, variant === 'action' && styles.action, size && styles[size])
}

type TextLinkProps = ComponentPropsWithRef<'a'> & LinkLook

/** Текстовая ссылка. Кнопкой не выглядит: для действия-кнопки — buttonClassName */
export function TextLink({ variant, size, className, ...rest }: TextLinkProps) {
  return <a {...rest} className={cx(textLinkClassName({ variant, size }), className)} />
}

type TextLinkButtonProps = ComponentPropsWithRef<'button'> &
  LinkLook & {
    /** Необратимое действие («Удалить аккаунт…»): текст цвета ошибки */
    danger?: boolean | undefined
    /**
     * Идёт действие этой ссылки-кнопки («Отправить код ещё раз»): как у Button — остаётся в фокусе,
     * нажатие не срабатывает, `aria-busy`, перед подписью спиннер
     */
    loading?: boolean | undefined
  }

/**
 * Действие на странице, которое выглядит ссылкой («Изменить почту», «Отправить код ещё раз»).
 * Настоящая кнопка: переход не происходит, Enter и пробел работают. Высота не меньше 44 px —
 * цель для пальца. По умолчанию `type="button"`, чтобы не отправлять форму.
 *
 * Недоступна — `aria-disabled` (остаётся в фокусе) или `disabled`: обе выглядят недоступными, и
 * нажатие при `aria-disabled` гасит сам компонент, как мастер Button
 */
export function TextLinkButton({
  variant,
  size,
  danger,
  loading = false,
  type = 'button',
  disabled,
  className,
  onClick,
  children,
  ...rest
}: TextLinkButtonProps) {
  const unavailable = disabled || isAriaDisabled(rest['aria-disabled'])
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      aria-busy={loading || rest['aria-busy'] || undefined}
      aria-disabled={loading || unavailable || undefined}
      className={cx(
        textLinkClassName({ variant, size }),
        styles.button,
        danger && styles.danger,
        className,
      )}
      onClick={blockWhenUnavailable(loading || unavailable, onClick)}
    >
      {loading && <Spinner className={styles.spinner} />}
      {children}
    </button>
  )
}
