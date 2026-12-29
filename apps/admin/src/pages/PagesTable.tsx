import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { relativeTime } from '../format/time'
import { filterPages, formatDateTime, pageNote, pagePath, pageState } from '../pages-format'
import { recordsCount } from '../records/record-format'
import { cx } from '../ui/cx'
import { type Column, DataTable } from '../ui/DataTable'
import { StatusPill } from '../ui/StatusPill'
import { textLinkClassName } from '../ui/TextLink'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import styles from './PagesTable.module.scss'
import { type PageTreeRow, type PageTreeState, pageTreeRows } from './page-tree'

export type PageRow = {
  id: string
  slug: string
  title: string
  updatedAt: string
  publishedAt: string | null
  hasUnpublishedChanges: boolean
}

/** Чей раздел страница и сколько в нём записей */
type PageRecords = { key: string; section: { slug: string } | null; records: number }

type PagesTableProps = {
  /** Все страницы сайта: поиск и порядок дерева — дело таблицы */
  pages: readonly PageRow[]
  /** Что ищут. Пока идёт поиск, разделы раскрыты: найденное не прячется в свёрнутом */
  search: string
  tree: PageTreeState
  /** Типы записей сайта: у страницы-раздела под адресом стоит «5 записей» */
  recordTypes?: readonly PageRecords[] | undefined
  /** Колонка действий: только тем, кто управляет страницами */
  actions?: ((page: PageRow) => ReactNode) | undefined
  /** Что показать, когда поиск ничего не нашёл */
  empty?: ReactNode
}

/** Время «15 минут назад», а точное — в подсказке и в dateTime для диктора и машин */
export function RelativeTime({ iso }: { iso: string }) {
  const exact = formatDateTime(iso)
  return (
    <time dateTime={iso} title={exact}>
      {relativeTime(iso)}
    </time>
  )
}

type Row = PageTreeRow<PageRow>

/**
 * Страницы сайта деревом: страница (ссылка в редактор), адрес, состояние и когда менялась. Раздел
 * сворачивается; на телефоне строка — карточка со сдвигом, разделы там всегда раскрыты. Подпись
 * «Страницы» — по ней таблицу находит диктор (и e2e)
 */
export function PagesTable({ pages, search, tree, recordTypes, actions, empty }: PagesTableProps) {
  const phone = useMediaQuery(PHONE_SCREEN)
  const collapsible = !phone && search.trim() === ''
  const rows = pageTreeRows(filterPages(pages, search), collapsible ? tree.collapsed : undefined)
  const columns: Column<Row>[] = [
    {
      key: 'title',
      header: 'Страница',
      wrap: 'anywhere',
      width: '37%',
      cell: ({ page }) => (
        <Link to="/pages/$slug" params={{ slug: page.slug }}>
          {page.title}
        </Link>
      ),
    },
    {
      key: 'slug',
      header: 'Адрес',
      mono: true,
      muted: true,
      wrap: 'anywhere',
      width: '25%',
      minWidth: '5.5rem',
      card: 'line',
      cell: ({ page }) => {
        const note = pageNote(page.slug)
        const address = note ? `${pagePath(page.slug)} · ${note}` : pagePath(page.slug)
        const type = recordTypes?.find(({ section }) => section?.slug === page.slug)
        if (!type) return address
        return (
          <span className={styles.section}>
            <span>{address}</span>
            <span aria-hidden="true" className={styles.dot}>
              {' '}
              ·{' '}
            </span>
            <Link
              to="/records/$type"
              params={{ type: type.key }}
              className={cx(textLinkClassName(), styles.records)}
            >
              {recordsCount(type.records)}
            </Link>
          </span>
        )
      },
    },
    {
      key: 'state',
      header: 'Состояние',
      wrap: 'nowrap',
      card: 'plain',
      cell: ({ page }) => {
        const state = pageState(page)
        if (page.publishedAt === null)
          return <StatusPill tone={state.tone}>{state.label}</StatusPill>
        // Когда страница вышла на сайт: в подсказке плашки и скрытым текстом для диктора.
        // Колонку «Опубликована» концепт заменил на «Изменена», а дата публикации нужна
        const when = formatDateTime(page.publishedAt)
        return (
          <span title={`Опубликована ${when}`}>
            <StatusPill tone={state.tone}>{state.label}</StatusPill>
            <span className="visually-hidden">
              , опубликована <time dateTime={page.publishedAt}>{when}</time>
            </span>
          </span>
        )
      },
    },
    {
      key: 'updated',
      header: 'Изменена',
      muted: true,
      wrap: 'nowrap',
      card: 'hidden',
      cell: ({ page }) => <RelativeTime iso={page.updatedAt} />,
    },
  ]
  if (actions) {
    columns.push({
      key: 'actions',
      header: <span className="visually-hidden">Действия</span>,
      align: 'end',
      wrap: 'nowrap',
      pinned: true,
      cell: ({ page }) => actions(page),
    })
  }
  return (
    <DataTable
      caption="Страницы"
      columns={columns}
      rows={rows}
      rowKey={({ page }) => page.slug}
      empty={empty}
      tree={{
        depth: ({ depth }) => depth,
        // Считаем по всем страницам, а не по найденным: при поиске названия не прыгают вбок
        flat: !pageTreeRows(pages).some(({ hasNested }) => hasNested),
        toggle: collapsible
          ? ({ page, hasNested }) => {
              if (!hasNested) return undefined
              const expanded = !tree.collapsed.has(page.slug)
              return {
                expanded,
                label: `${expanded ? 'Свернуть' : 'Развернуть'} раздел «${page.title}»`,
                onToggle: () => tree.toggle(page.slug),
              }
            }
          : undefined,
      }}
    />
  )
}
