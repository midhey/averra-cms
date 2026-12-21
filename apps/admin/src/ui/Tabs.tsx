import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { cx } from './cx'
import type { LevelIndex } from './notebook'
import styles from './Tabs.module.scss'

/**
 * Вид вкладок: line — подписи с чертой под выбранной (экраны админки), cards — карточки в две
 * строки, название и `detail` («3 из 12»), выбранная залита главным цветом; folder — закладки
 * картотеки над листом: полоска цвета уровня сверху, выбранная сливается с панелью (уровни курса
 * в кабинете)
 */
export type TabsAppearance = 'line' | 'cards' | 'folder'

export type TabItem<T extends string> = {
  id: T
  label: string
  detail?: string
  title?: string | undefined
  /** Число в подписи вкладки: «Новые · 3» */
  count?: number | undefined
  /** Цвет уровня у закладки (appearance="folder"): полоска сверху */
  level?: LevelIndex | undefined
  /** Рукописная пометка у закладки (appearance="folder"): «вы здесь» */
  note?: string | undefined
}

type TabListProps<T extends string> = {
  /** Что переключают вкладки — подпись для диктора («Фильтр заявок») */
  label: string
  items: ReadonlyArray<TabItem<T>>
  value: T
  onChange: (value: T) => void
  /** id вкладки: на него ссылается панель через aria-labelledby */
  tabId: (id: T) => string
  /** id панели, которой управляет вкладка */
  panelId: (id: T) => string
  /** Все вкладки видны сразу, при нехватке места идут в следующий ряд */
  wrap?: boolean | undefined
  appearance?: TabsAppearance | undefined
}

/**
 * Полоса вкладок по шаблону WAI-ARIA: в порядке Tab только выбранная вкладка, стрелки и
 * Home/End переходят и сразу выбирают (содержимое уже загружено, ждать нечего). Панели рисует
 * тот, кто знает, что в них: одна общая (`Tabs`) или у каждой вкладки своя (колонки редактора)
 */
export function TabList<T extends string>({
  label,
  items,
  value,
  onChange,
  tabId,
  panelId,
  wrap = false,
  appearance = 'line',
}: TabListProps<T>) {
  const refs = useRef(new Map<T, HTMLButtonElement>())
  const list = useRef<HTMLDivElement>(null)
  const [moreStart, setMoreStart] = useState(false)
  const [moreEnd, setMoreEnd] = useState(false)

  useEffect(() => {
    const strip = list.current
    if (!strip || wrap) return
    const update = () => {
      setMoreStart(strip.scrollLeft > 1)
      setMoreEnd(strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1)
    }
    update()
    strip.addEventListener('scroll', update, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
    observer?.observe(strip)
    for (const tab of Array.from(strip.children)) observer?.observe(tab)
    return () => {
      strip.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [items, wrap])

  // Выбранная вкладка не прячется за краем полосы (телефон: «Пример», «История» дальше экрана).
  // Листаем только саму полосу, страница не прыгает
  useEffect(() => {
    const strip = list.current
    const tab = refs.current.get(value)
    if (wrap || !strip || !tab || strip.scrollWidth <= strip.clientWidth) return
    const margin = 32
    const left = tab.offsetLeft - margin
    const right = tab.offsetLeft + tab.offsetWidth + margin
    if (left < strip.scrollLeft) strip.scrollTo({ left: Math.max(0, left) })
    else if (right > strip.scrollLeft + strip.clientWidth)
      strip.scrollTo({ left: right - strip.clientWidth })
  }, [value, wrap])

  const onKeyDown = (event: KeyboardEvent) => {
    const index = items.findIndex((item) => item.id === value)
    const last = items.length - 1
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key]
    const item = next === undefined ? undefined : items[next]
    if (!item) return
    event.preventDefault()
    onChange(item.id)
    refs.current.get(item.id)?.focus()
  }

  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      className={cx(
        styles.list,
        wrap && styles.wrap,
        appearance === 'cards' && styles.cards,
        appearance === 'folder' && styles.folder,
      )}
      onKeyDown={onKeyDown}
      data-more-start={(!wrap && moreStart) || undefined}
      data-more-end={(!wrap && moreEnd) || undefined}
    >
      {items.map((item) => {
        const selected = item.id === value
        return (
          <button
            key={item.id}
            ref={(node) => {
              if (node) refs.current.set(item.id, node)
              else refs.current.delete(item.id)
            }}
            type="button"
            role="tab"
            id={tabId(item.id)}
            aria-selected={selected}
            aria-controls={panelId(item.id)}
            title={item.title}
            tabIndex={selected ? 0 : -1}
            className={styles.tab}
            data-level={item.level}
            onClick={() => onChange(item.id)}
          >
            {item.detail === undefined ? (
              item.label
            ) : (
              <>
                <span>{item.label}</span>
                <span>{item.detail}</span>
                {item.note && <span className={styles.note}>{item.note}</span>}
              </>
            )}
            {item.count !== undefined && <span className={styles.count}> · {item.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

type TabsProps<T extends string> = {
  /** Что переключают вкладки — подпись для диктора («Фильтр заявок») */
  label: string
  items: ReadonlyArray<TabItem<T>>
  value: T
  onChange: (value: T) => void
  /** Содержимое выбранной вкладки */
  children: ReactNode
  /**
   * Панель сама в порядке Tab (по умолчанию да). По WAI-ARIA это нужно, только когда в панели
   * нет фокусируемого: экран с кнопками, полями или ссылками в панели передаёт false, чтобы
   * не было лишней пустой остановки между вкладкой и первым элементом
   */
  panelFocusable?: boolean
  className?: string
  wrap?: boolean
  appearance?: TabsAppearance
  /** Действия над разделом рядом с вкладками */
  actions?: ReactNode
}

/** Вкладки с одной панелью: в ней содержимое выбранной вкладки. Панель подписана вкладкой */
export function Tabs<T extends string>({
  label,
  items,
  value,
  onChange,
  children,
  panelFocusable = true,
  className,
  wrap,
  appearance,
  actions,
}: TabsProps<T>) {
  const base = useId()
  const tabId = (id: T) => `${base}-tab-${id}`
  const panelId = `${base}-panel`
  const list = (
    <TabList
      label={label}
      items={items}
      value={value}
      onChange={onChange}
      tabId={tabId}
      panelId={() => panelId}
      wrap={wrap}
      appearance={appearance}
    />
  )

  return (
    <div className={cx(styles.tabs, appearance === 'folder' && styles.folderTabs, className)}>
      {actions ? (
        <div className={styles.toolbar}>
          {list}
          {actions}
        </div>
      ) : (
        list
      )}
      <div
        role="tabpanel"
        id={panelId}
        aria-labelledby={tabId(value)}
        // Панель вкладок по WAI-ARIA доступна с Tab, если в ней нет фокусируемого
        tabIndex={panelFocusable ? 0 : undefined}
        className={styles.panel}
      >
        {children}
      </div>
    </div>
  )
}

/** Что получает ссылка вкладки: класс вида и подпись */
export type NavTabLinkProps = { className: string; children: string }

export type NavTabItem = {
  label: string
  /**
   * Ссылка вкладки — Link роутера: текущую он сам отмечает aria-current="page", по нему вкладка
   * и выглядит выбранной
   */
  link: (props: NavTabLinkProps) => ReactNode
}

/**
 * Вкладки-ссылки: подразделы, у каждого свой адрес («SEO и аналитика»). Это навигация, а не
 * role="tab": назад в браузере работает как у страниц. Вид — как у вкладок TabList (приглушённая
 * подпись, черта под текущей, контрастная тема), только при нехватке места вкладки переносятся
 */
export function NavTabs({
  label,
  items,
  className,
}: {
  /** Подпись навигации для диктора: «Разделы SEO» */
  label: string
  items: readonly NavTabItem[]
  className?: string | undefined
}) {
  return (
    <nav aria-label={label} className={cx(styles.navTabs, className)}>
      <ul className={styles.navList}>
        {items.map((item) => (
          <li key={item.label}>
            {item.link({ className: cx(styles.navTab), children: item.label })}
          </li>
        ))}
      </ul>
    </nav>
  )
}
