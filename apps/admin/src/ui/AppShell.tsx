import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import styles from './AppShell.module.scss'
import { Avatar } from './Avatar'
import { IconButton } from './Button'
import { cx } from './cx'
import { Icon, type IconName } from './Icon'
import { setNavGroupOpen, useNavGroupOpen } from './nav-groups'
import { StatusPill } from './StatusPill'

/**
 * С этой ширины панель стоит сбоку, а верхней полосы с кнопкой меню нет:
 * ui.breakpoint(medium) = 64rem
 */
const WIDE_LAYOUT = '(min-width: 64rem)'

type AppShellProps = {
  /** Знак и название — в боковой панели и в верхней полосе телефона */
  brand?: ReactNode
  /** Содержимое боковой панели: сайт, разделы, установка, кто вошёл */
  sidebar: ReactNode
  /**
   * Экран. Он рисует свой <main> (документация: Разработчику → Соглашения, «Админка»),
   * оболочка — только место под него
   */
  children: ReactNode
}

/**
 * Раскладка админки из концепта: боковая панель и содержимое. На узком экране панель уходит
 * в меню под верхней полосой: кнопка «Меню» (aria-expanded), Esc закрывает и возвращает фокус
 * на кнопку, переход по ссылке в меню закрывает его и переводит фокус на содержимое.
 * Не знает ни роутера, ни данных
 */
export function AppShell({ brand = <ShellBrand />, sidebar, children }: AppShellProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const sidebarId = useId()

  useEffect(() => {
    if (!menuOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      menuButton.current?.focus()
    }
    // Окно расширили до десктопа: меню и кнопки больше нет на экране — закрываем меню, иначе
    // Esc перевёл бы фокус на скрытую кнопку и фокус потерялся бы
    const wide = window.matchMedia?.(WIDE_LAYOUT)
    const onWide = (event: MediaQueryListEvent) => {
      if (event.matches) setMenuOpen(false)
    }
    if (wide?.matches) setMenuOpen(false)
    wide?.addEventListener('change', onWide)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      wide?.removeEventListener('change', onWide)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  return (
    <div className={styles.shell}>
      {/* Ссылка «Перейти к содержимому» видна только в фокусе (.skip-link из foundation).
          Фокус переводим сами: переход по #якорю роутер принял бы за смену адреса */}
      {/* biome-ignore lint/a11y/useValidAnchor: это ссылка внутри страницы (href есть), обработчик только переводит фокус */}
      <a
        className="skip-link"
        href="#content"
        onClick={(event) => {
          event.preventDefault()
          content.current?.focus()
        }}
      >
        Перейти к содержимому
      </a>
      <div className={styles.topbar}>
        {brand}
        <IconButton
          ref={menuButton}
          label={menuOpen ? 'Закрыть меню' : 'Меню'}
          icon={menuOpen ? 'close' : 'menu'}
          variant="secondary"
          aria-expanded={menuOpen}
          aria-controls={sidebarId}
          onClick={() => setMenuOpen((open) => !open)}
        />
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: клик ловится всплытием от ссылок внутри, сам блок не нажимается */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: ссылки внутри нажимаются и с клавиатуры, Enter тоже даёт click */}
      <div
        id={sidebarId}
        className={cx(styles.sidebar, menuOpen && styles.sidebarOpen)}
        onClick={(event) => {
          if (!(event.target instanceof Element && event.target.closest('a'))) return
          // Ссылка уходит вместе с меню: без этого фокус упал бы на body, и человек
          // с клавиатуры начинал бы с начала страницы. Блок содержимого не пересоздаётся
          // при смене экрана, поэтому фокус на нём переживает переход
          if (menuOpen) content.current?.focus()
          setMenuOpen(false)
        }}
      >
        <div className={styles.sidebarBrand}>{brand}</div>
        {sidebar}
      </div>
      <div id="content" ref={content} tabIndex={-1} className={styles.content}>
        {children}
      </div>
    </div>
  )
}

/**
 * Знак Averra — тот же рисунок, что в favicon.svg (тест сверяет путь). Цвета у знака свои, а не из
 * темы: в виде «В цветах сайта» админка красится в акцент клиента, а фирменный знак остаётся
 * фирменным. Рядом название текстом, поэтому знак скрыт от диктора
 */
export const brandMarkPath = 'M13.6 7h4.8l6.6 18h-4.3l-1.3-3.9h-6.8L11.3 25H7zm-.1 10.6h5l-2.5-7.4z'

/** Знак и название */
export function ShellBrand({ name = 'Averra' }: { name?: string }) {
  return (
    <span className={styles.brand}>
      <svg
        className={styles.brandMark}
        viewBox="0 0 32 32"
        aria-hidden="true"
        focusable="false"
        data-brand-mark=""
      >
        <rect width="32" height="32" rx="7" fill="#1c1c1c" />
        <path fill="#fff" d={brandMarkPath} />
      </svg>
      <span className={styles.brandName}>{name}</span>
    </span>
  )
}

type SidebarSectionProps = {
  /** Прижать к низу панели (установка и кто вошёл) */
  bottom?: boolean
  children: ReactNode
}

export function SidebarSection({ bottom, children }: SidebarSectionProps) {
  return <div className={cx(styles.section, bottom && styles.sectionBottom)}>{children}</div>
}

/** Список ссылок панели под своим ориентиром nav. Пункты — <li> со ссылкой navLinkClassName */
export function NavList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label}>
      <ul className={styles.navList}>{children}</ul>
    </nav>
  )
}

/** Несколько NavGroups подряд: для диктора навигации разные, на вид — один ряд групп */
export function NavStack({ children }: { children: ReactNode }) {
  return <div className={styles.navGroups}>{children}</div>
}

/**
 * Один ориентир nav с группами ссылок: разделы сайта делятся на «Контент», «Оформление»,
 * «Настройки», а диктору это по-прежнему одна навигация
 */
export function NavGroups({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className={styles.navGroups}>
      {children}
    </nav>
  )
}

type NavGroupProps = {
  /** Заголовок; по нему же браузер помнит, свёрнута ли группа */
  title: string
  /** Текущий раздел, если он в этой группе: свёрнутая группа тогда отмечена сама */
  current?: string | undefined
  /** Что важно видеть и в свёрнутой группе: счётчик новых заявок */
  badge?: NavBadge | undefined
  /** В свёрнутой группе что-то требует внимания */
  attention?: boolean
  children: ReactNode
}

/**
 * Сворачиваемая группа внутри NavGroups: заголовок — кнопка, список связан с ним подписью, пункты —
 * <li> со ссылкой navLinkClassName. Группы независимы: открыли одну — остальные как были.
 * Перешли в другой раздел группы — она раскрывается; свернуть её на текущем разделе можно
 */
export function NavGroup({ title, current, badge, attention = false, children }: NavGroupProps) {
  const id = useId()
  const open = useNavGroupOpen(title)
  const lastCurrent = useRef(current)
  useEffect(() => {
    // Первая отрисовка — не переход: свёрнутое до перезагрузки остаётся свёрнутым
    if (lastCurrent.current === current) return
    lastCurrent.current = current
    if (current !== undefined) setNavGroupOpen(title, true)
  }, [current, title])
  return (
    <div className={styles.section}>
      <button
        type="button"
        className={cx(styles.navLink, styles.groupToggle)}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-current={!open && current !== undefined ? 'true' : undefined}
        onClick={() => setNavGroupOpen(title, !open)}
      >
        <span id={`${id}-title`} className={styles.navLabel}>
          {title}
        </span>
        {!open && <NavCount badge={badge} />}
        {!open && attention && (
          <StatusPill tone="warning" appearance="dot">
            <span className="visually-hidden">, требует внимания</span>
          </StatusPill>
        )}
        <Icon name="chevron-down" className={styles.groupChevron} />
      </button>
      <ul
        id={`${id}-list`}
        aria-labelledby={`${id}-title`}
        className={cx(styles.navList, styles.groupList)}
        hidden={!open}
      >
        {children}
      </ul>
    </div>
  )
}

/** Вид пункта панели для ссылки роутера; выбранный — по aria-current="page" */
export const navLinkClassName = styles.navLink

type NavBadge = { value: number; label: string }

function NavCount({ badge }: { badge: NavBadge | undefined }) {
  if (!badge || badge.value <= 0) return null
  return (
    <span className={styles.badge}>
      <span aria-hidden="true">{badge.value}</span>
      <span className="visually-hidden">, {badge.label}</span>
    </span>
  )
}

type NavLinkContentProps = {
  icon?: IconName
  label: string
  /** Счётчик справа: число видно всем, а диктор слышит его с подписью («новых: 3») */
  badge?: NavBadge | undefined
  /** Что-то справа вместо счётчика: состояние почты, версия */
  aside?: ReactNode
}

export function NavLinkContent({ icon, label, badge, aside }: NavLinkContentProps) {
  return (
    <>
      {icon && <Icon name={icon} />}
      <span className={styles.navLabel}>{label}</span>
      <NavCount badge={badge} />
      {aside && <span className={styles.navAside}>{aside}</span>}
    </>
  )
}

type SidebarUserProps = { name: string; roleName: string; action?: ReactNode }

/** Кто вошёл: инициалы, имя, роль и действие («Выйти») */
export function SidebarUser({ name, roleName, action }: SidebarUserProps) {
  return (
    <div className={styles.user}>
      <Avatar name={name} />
      <span className={styles.userText}>
        <span className={styles.userName}>{name}</span>
        <span className={styles.userRole}>{roleName}</span>
      </span>
      {action}
    </div>
  )
}
