import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react'
import styles from './Button.module.css'

type ButtonLook = {
  /**
   * filled — заливка акцентом (главное действие), outline — рамка акцентом и надпись цветом
   * текста: надпись акцентом на фоне тема проверяет только как крупный текст (3:1)
   */
  appearance?: 'filled' | 'outline'
  /**
   * normal — 3rem, кнопки блоков и форм; compact — 2,75rem (44 px, порог касания), кнопки шапки и
   * cookie-уведомления, где кнопка стоит рядом с текстом
   */
  size?: 'normal' | 'compact'
  /** Кнопка на всю ширину родителя (карточки тарифов) */
  wide?: boolean
  className?: string
  children: ReactNode
}

type LinkProps = ButtonLook &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'className' | 'children'> & { href: string }

type NativeButtonProps = ButtonLook &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'children' | 'type'> & {
    href?: undefined
    /** Тип обязателен: кнопка без него внутри формы отправляла бы её */
    type: 'button' | 'submit'
  }

export type ButtonProps = LinkProps | NativeButtonProps

/**
 * Кнопка сайта — одна на все блоки: ссылка (`href`) или настоящая `<button>`. Цвета — переменные
 * темы; блок на своём фоне (подвал) подменяет их переменными `--button-*` на своём классе, форму —
 * `--button-radius` (настройка шапки «Форма кнопки»). Работает без JavaScript
 */
export function Button(props: ButtonProps) {
  if (props.href !== undefined) {
    const { appearance, size, wide, className, children, href, ...rest } = props
    return (
      <a href={href} {...lookAttributes({ appearance, size, wide, className })} {...rest}>
        {children}
      </a>
    )
  }
  const { appearance, size, wide, className, children, type, href: _href, ...rest } = props
  return (
    // Тип — первым атрибутом: так разметку проще сверять в тестах и в исходнике страницы
    <button type={type} {...lookAttributes({ appearance, size, wide, className })} {...rest}>
      {children}
    </button>
  )
}

function lookAttributes({
  appearance = 'filled',
  size = 'normal',
  wide,
  className,
}: Omit<ButtonLook, 'children'>) {
  return {
    className: [styles.button, className].filter(Boolean).join(' '),
    'data-appearance': appearance,
    'data-size': size === 'normal' ? undefined : size,
    'data-wide': wide ? 'true' : undefined,
  }
}
