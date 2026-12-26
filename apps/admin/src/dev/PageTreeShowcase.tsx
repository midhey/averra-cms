import { useState } from 'react'
import { PageRemoveDialog } from '../pages/PageRemoveDialog'
import { pageTreeRows, usePageTree } from '../pages/page-tree'
import { pagePath } from '../pages-format'
import { Button, IconButton } from '../ui/Button'
import { DataTable } from '../ui/DataTable'
import { TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { StatusPill } from '../ui/StatusPill'

const pages = [
  { slug: 'o-studii', title: 'О студии' },
  { slug: 'o-studii/vakansii', title: 'Вакансии для мастеров отделочных работ' },
  { slug: 'o-studii/vakansii/plitka', title: 'Мастер по плитке' },
  { slug: 'kontakty', title: 'Контакты' },
]

/** Страницы только верхнего уровня: места под кнопку сворачивания нет (`flat`) */
const flatPages = pages.filter((page) => !page.slug.includes('/'))

/**
 * Дерево в таблице (`tree`, `card` у колонок), красная иконка в строке, окно `size="form"`,
 * длинное начало адреса в поле и пояснение без значка — всё, из чего собран экран «Страницы»
 */
export function PageTreeShowcase() {
  const tree = usePageTree()
  const [removing, setRemoving] = useState(false)
  return (
    <>
      <DataTable
        caption="Дерево страниц"
        showCaption
        columns={[
          {
            key: 'title',
            header: 'Страница',
            cell: ({ page }) => <a href="#cards">{page.title}</a>,
          },
          {
            key: 'slug',
            header: 'Адрес',
            mono: true,
            muted: true,
            card: 'line',
            cell: ({ page }) => pagePath(page.slug),
          },
          {
            key: 'state',
            header: 'Состояние',
            card: 'plain',
            cell: () => <StatusPill tone="success">На сайте</StatusPill>,
          },
          {
            key: 'actions',
            header: <span className="visually-hidden">Действия</span>,
            align: 'end',
            wrap: 'nowrap',
            pinned: true,
            cell: ({ page }) => (
              <IconButton
                label={`Убрать «${page.title}»`}
                icon="trash"
                variant="danger"
                size="small"
              />
            ),
          },
        ]}
        rows={pageTreeRows(pages, tree.collapsed)}
        rowKey={({ page }) => page.slug}
        tree={{
          depth: ({ depth }) => depth,
          toggle: ({ page, hasNested }) => {
            if (!hasNested) return undefined
            const expanded = !tree.collapsed.has(page.slug)
            return {
              expanded,
              label: `${expanded ? 'Свернуть' : 'Развернуть'} раздел «${page.title}»`,
              onToggle: () => tree.toggle(page.slug),
            }
          },
        }}
      />
      <DataTable
        caption="Страницы без разделов"
        showCaption
        columns={[
          {
            key: 'title',
            header: 'Страница',
            cell: (page) => <a href="#cards">{page.title}</a>,
          },
          {
            key: 'slug',
            header: 'Адрес',
            mono: true,
            muted: true,
            card: 'line',
            cell: (page) => pagePath(page.slug),
          },
        ]}
        rows={flatPages}
        rowKey={(page) => page.slug}
        tree={{ depth: () => 0, flat: true }}
      />
      <TextInput
        label="Путь внутри раздела"
        prefix="/o-studii/vakansii-dlya-masterov-otdelochnyh-rabot/"
        mono
        defaultValue="plitka"
        hint="Длинное начало обрезается слева, полю остаётся половина"
      />
      <InlineAlert tone="info" icon={false}>
        Пояснение без значка: плотнее, для окна с формой.
      </InlineAlert>
      <div>
        <Button onClick={() => setRemoving(true)}>Окно с одним решением…</Button>
      </div>
      {removing && (
        <PageRemoveDialog
          page={{ slug: 'o-studii/vakansii', title: 'Вакансии для мастеров отделочных работ' }}
          pages={pages}
          onClose={() => setRemoving(false)}
          onRemove={() => setRemoving(false)}
        />
      )}
    </>
  )
}
