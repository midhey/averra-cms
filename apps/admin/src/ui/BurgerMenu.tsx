import { Fragment, type KeyboardEvent, type MouseEvent, type ReactNode, useRef } from 'react'
import styles from './BurgerMenu.module.scss'
import { cx } from './cx'

/** Что получает ссылка пункта: подпись и отметка текущего раздела */
export type BurgerLinkProps = {
  children: ReactNode
  'aria-current': 'page' | 'location' | undefined
}

export type BurgerItem = {
  label: string
  /** Ссылка — Link роутера или <a>. Без неё — обычная <a href> */
  link?: ((props: BurgerLinkProps) => ReactNode) | undefined
  href?: string | undefined
  /** Текущий раздел: жирнее, подложка и рукописное «вы здесь» */
  current?: boolean | 'page' | 'location' | undefined
}

type BurgerMenuProps = {
  /** Логотип слева в строке шапки — обычно LogoText ссылкой на главную */
  logo: ReactNode
  items: readonly BurgerItem[]
  /**
   * Кнопки внизу меню, во всю ширину: вторичная «Войти в кабинет» с иконкой и главная кнопка
   * сайта (`buttonClassName` у ссылок)
   */
  actions?: ReactNode
  /** Название навигации для диктора */
  label?: string | undefined
  /** Подпись кнопки меню */
  toggleLabel?: string | undefined
  /** Рукописная пометка у текущего раздела */
  hereNote?: string | undefined
  /** Открыто при первом показе (витрина); дальше меню открывает и закрывает сам ученик */
  defaultOpen?: boolean | undefined
  className?: string | undefined
}

/**
 * Шапка телефона одной строкой: логотип и «Меню ☰». Меню — <details>: открывается без JS,
 * полоски становятся крестиком, список ложится под строкой шапки. Скрипт только помогает:
 * выбор пункта и Esc закрывают меню, фокус возвращается на кнопку. Та же разметка и CSS (миксин
 * burger-menu в @averra/ui) — для шапки сайта
 */
export function BurgerMenu({
  logo,
  items,
  actions,
  label = 'Разделы',
  toggleLabel = 'Меню',
  hereNote = 'вы здесь',
  defaultOpen = false,
  className,
}: BurgerMenuProps) {
  const details = useRef<HTMLDetailsElement>(null)

  // Переход внутри приложения не перезагружает страницу: без этого меню осталось бы открытым
  const closeOnChoice = (event: MouseEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest('a') && details.current) {
      details.current.open = false
    }
  }

  const closeOnEscape = (event: KeyboardEvent<HTMLDetailsElement>) => {
    const menu = details.current
    if (event.key !== 'Escape' || !menu?.open) return
    menu.open = false
    menu.querySelector('summary')?.focus()
  }

  return (
    <div className={cx(styles.root, className)}>
      {logo}
      <details ref={details} open={defaultOpen || undefined} onKeyDown={closeOnEscape}>
        <summary>
          {toggleLabel}
          <span aria-hidden="true" data-part="burger-icon">
            <span />
            <span />
            <span />
          </span>
        </summary>
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: щелчок ловится у ссылок внутри, Enter по ссылке — тот же щелчок */}
        <nav aria-label={label} onClick={closeOnChoice}>
          {items.map((item) => {
            const current = item.current === true ? 'page' : item.current || undefined
            const children = (
              <>
                {item.label}
                {current && <span data-part="here">{hereNote}</span>}
              </>
            )
            return item.link ? (
              <Fragment key={item.label}>
                {item.link({ children, 'aria-current': current })}
              </Fragment>
            ) : (
              <a key={item.label} href={item.href} aria-current={current}>
                {children}
              </a>
            )
          })}
          {actions && <div data-part="actions">{actions}</div>}
        </nav>
      </details>
    </div>
  )
}
