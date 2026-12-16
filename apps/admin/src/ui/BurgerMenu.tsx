import {
  type FocusEvent,
  Fragment,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
} from 'react'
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
 * полоски становятся крестиком, список ложится под строкой шапки. Скрипт только помогает: выбор
 * пункта, Esc и уход фокуса из меню закрывают его, фокус из меню возвращается на кнопку. Та же
 * разметка и CSS (миксин burger-menu в @averra/ui) — для шапки сайта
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

  // Переход внутри приложения не перезагружает страницу: без этого меню осталось бы открытым.
  // Ссылка скрывается вместе с меню, поэтому фокус — на кнопку меню, а не на body. Если адрес
  // сменился, дальше фокус уведёт на заголовок нового экрана focusOnRouteChange
  const closeOnChoice = (event: MouseEvent<HTMLElement>) => {
    const menu = details.current
    if (!(event.target instanceof Element && event.target.closest('a') && menu)) return
    menu.open = false
    menu.querySelector('summary')?.focus()
  }

  // Панель лежит поверх страницы: Tab из последнего пункта ушёл бы на ссылку под ней. Меню
  // закрывается, когда фокус ушёл наружу
  const closeOnFocusOut = (event: FocusEvent<HTMLDetailsElement>) => {
    const menu = details.current
    const next = event.relatedTarget
    if (menu?.open && next instanceof Node && !menu.contains(next)) menu.open = false
  }

  // Esc закрывает открытое меню, где бы ни был фокус. Если фокус был в меню, он возвращается на
  // кнопку; если снаружи — остаётся на месте и становится виден
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      const menu = details.current
      if (event.key !== 'Escape' || !menu?.open) return
      menu.open = false
      const active = document.activeElement
      if (!active || active === document.body || menu.contains(active)) {
        menu.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [])

  return (
    <div className={cx(styles.root, className)}>
      {logo}
      <details ref={details} open={defaultOpen || undefined} onBlur={closeOnFocusOut}>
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
