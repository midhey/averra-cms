import type { ComponentPropsWithRef, ReactNode } from 'react'
import styles from './Button.module.scss'
import { cx } from './cx'
import { Icon, type IconName } from './Icon'

/**
 * Вид кнопки. primary — главное действие (заливка), secondary — обводка, quiet — без рамки в покое
 * (рамка появляется при наведении), inverse — светлая кнопка на тёмной или акцентной подложке
 * (подвал, тёмная карточка «С чего начать»), outline — прозрачная с рамкой цвета текста подложки:
 * вторичная рядом с inverse на тёмной карточке («Тест уровня» в программе курса), highlight —
 * яркая заливка темы на тёмной карточке («Следующий урок», «Начать с уровня…»; цвет —
 * --button-highlight), brand — вторичная с рамкой цвета темы («К оглавлению курса» в итоге урока),
 * danger — удаление
 */
export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'quiet'
  | 'inverse'
  | 'outline'
  | 'highlight'
  | 'brand'
  | 'danger'
/**
 * Высота: compact — 28 px, на сенсорном экране 44 (озвучка в строке списка слов: строка остаётся
 * строкой, а пальцу — полная цель), small — 36 px, medium — 44 px, large — 52 px (главная кнопка
 * формы), xl — 54 px и 17 px текста (кнопки первого экрана кабинета и «Повторить слова» по макетам)
 */
export type ButtonSize = 'compact' | 'small' | 'medium' | 'large' | 'xl'

/** Форма кнопки-иконки: square — скругление органа управления, round — круг (озвучка слова) */
export type IconButtonShape = 'square' | 'round'

type Look = {
  variant?: ButtonVariant | undefined
  size?: ButtonSize | undefined
  /** Во всю ширину колонки, подпись по центру и переносится: кнопка формы входа, CTA на телефоне */
  block?: boolean | undefined
  /**
   * Длинная подпись переносится, кнопка не шире колонки: CTA в узкой карточке курса, пункт меню,
   * слово в упражнении. Без него подпись в одну строку
   */
  wrap?: boolean | undefined
  /** Подпись у начальной стороны, а не по центру: пункты выпадающего меню действий */
  align?: 'center' | 'start' | undefined
}

/** Вид кнопки для ссылки (Link роутера, mailto): «Новая страница», «Ответить письмом» */
export function buttonClassName({
  variant = 'secondary',
  size = 'medium',
  block,
  wrap,
  align = 'center',
}: Look = {}) {
  return cx(
    styles.button,
    styles[variant],
    size !== 'medium' && styles[size],
    block && styles.block,
    wrap && styles.wrap,
    align === 'start' && styles.alignStart,
  )
}

type ButtonProps = ComponentPropsWithRef<'button'> &
  Look & {
    /**
     * Идёт действие этой кнопки: она остаётся в фокусе и в порядке Tab, но нажатие не
     * срабатывает (`aria-disabled`), диктор слышит «занято» (`aria-busy`), вместо иконки — спиннер
     */
    loading?: boolean
    /** Иконка перед подписью */
    icon?: IconName
  }

/** Кнопка. По умолчанию `type="button"`: отправку формы объявляют явно (`type="submit"`) */
export function Button({
  variant,
  size,
  block,
  wrap,
  align,
  loading = false,
  icon,
  type = 'button',
  disabled,
  title,
  className,
  onClick,
  children,
  ...rest
}: ButtonProps) {
  const unavailable = disabled || isAriaDisabled(rest['aria-disabled'])
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      title={title ?? (unavailable && !loading ? 'Действие недоступно' : undefined)}
      className={cx(buttonClassName({ variant, size, block, wrap, align }), className)}
      aria-busy={loading || rest['aria-busy'] || undefined}
      aria-disabled={loading || unavailable || undefined}
      onClick={blockWhenUnavailable(loading || unavailable, onClick)}
    >
      {loading ? <Spinner /> : icon && <Icon name={icon} />}
      {children}
    </button>
  )
}

export function isAriaDisabled(value: ComponentPropsWithRef<'button'>['aria-disabled']) {
  return value === true || value === 'true'
}

/**
 * Недоступная кнопка остаётся в фокусе (`aria-disabled`, а не `disabled`), поэтому браузер сам
 * нажатие не гасит: гасит мастер. preventDefault снимает и отправку формы — в том числе по Enter
 * из поля, когда кнопка отправки формы недоступна. Так экрану не нужна своя проверка
 * `if (!pending)` в каждом обработчике
 */
export function blockWhenUnavailable(
  blocked: boolean,
  onClick: ComponentPropsWithRef<'button'>['onClick'],
): ComponentPropsWithRef<'button'>['onClick'] {
  return (event) => {
    if (blocked) {
      event.preventDefault()
      return
    }
    onClick?.(event)
  }
}

/** Крутилка «идёт действие». Без движения при prefers-reduced-motion */
export function Spinner({ className }: { className?: string | undefined } = {}) {
  return <span className={cx(styles.spinner, className)} aria-hidden="true" />
}

/**
 * Вид кнопки-иконки: quiet — без рамки в покое, secondary — с рамкой, primary — заливка главного
 * действия («Слушать» в тесте уровня), danger — удаление в строке списка: красная иконка без рамки
 */
export type IconButtonVariant = 'secondary' | 'quiet' | 'primary' | 'danger'

/** Вид кнопки-иконки для ссылки (Link роутера): «Назад к сайту». Подпись — aria-label у ссылки */
export function iconButtonClassName({
  variant = 'quiet',
  size = 'medium',
  shape = 'square',
}: {
  variant?: IconButtonVariant | undefined
  size?: ButtonSize | undefined
  shape?: IconButtonShape | undefined
} = {}) {
  return cx(buttonClassName({ variant, size }), styles.iconOnly, shape === 'round' && styles.round)
}

type IconButtonProps = Omit<ComponentPropsWithRef<'button'>, 'children' | 'aria-label'> & {
  /** Что делает кнопка: становится aria-label и подсказкой при наведении. Без неё кнопки нет */
  label: string
  icon: IconName
  variant?: IconButtonVariant | undefined
  size?: ButtonSize | undefined
  shape?: IconButtonShape | undefined
  /**
   * Значок в углу кнопки (CountBadge): «3 совета» у «SEO». Число должно быть и в label — значок
   * для диктора скрыт
   */
  badge?: ReactNode
  /**
   * Идёт действие этой кнопки («Выйти»): как у Button — остаётся в фокусе, нажатие не срабатывает,
   * `aria-busy`, вместо иконки — спиннер
   */
  loading?: boolean
}

/** Кнопка-иконка без видимой подписи: «Закрыть», «Меню», «Назад к сайту» */
export function IconButton({
  label,
  icon,
  variant = 'quiet',
  size,
  shape,
  type = 'button',
  disabled,
  title,
  className,
  badge,
  loading = false,
  onClick,
  ...rest
}: IconButtonProps) {
  const unavailable = disabled || isAriaDisabled(rest['aria-disabled'])
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      aria-label={label}
      title={title ?? (unavailable && !loading ? `${label} · действие недоступно` : label)}
      className={cx(
        iconButtonClassName({ variant, size, shape }),
        badge ? styles.withBadge : undefined,
        className,
      )}
      aria-busy={loading || rest['aria-busy'] || undefined}
      aria-disabled={loading || unavailable || undefined}
      onClick={blockWhenUnavailable(loading || unavailable, onClick)}
    >
      {loading ? <Spinner /> : <Icon name={icon} />}
      {badge && <span className={styles.badge}>{badge}</span>}
    </button>
  )
}
