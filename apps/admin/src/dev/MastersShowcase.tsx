import { useRef, useState } from 'react'
import { AddItemButton } from '../ui/AddItemButton'
import { Avatar } from '../ui/Avatar'
import { CopyButton } from '../ui/CopyButton'
import { ExternalLink } from '../ui/ExternalLink'
import { ItemActions } from '../ui/ItemActions'
import { Note } from '../ui/Note'
import { Pagination } from '../ui/Pagination'
import { ProgressBar } from '../ui/ProgressBar'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { Steps } from '../ui/Steps'
import { moveItem } from '../ui/sortable'
import { NavTabs } from '../ui/Tabs'
import styles from './UiShowcase.module.scss'

const MENU_MAX = 4

/**
 * Составные мастера админки: пункт списка с действиями, «Добавить» с пределом, «Скопировать»,
 * постраничная навигация, ссылка в новой вкладке, пояснение, вкладки-ссылки, путь в строку,
 * размеры аватара и полоса готовности. Каждый — в состояниях, которые встречаются на экранах
 */
export function MastersShowcase() {
  return (
    <>
      <p className={styles.note}>
        Пункт списка: ручка, «Поднять», «Опустить», «Удалить» (ItemActions) — подписи называют
        пункт, после удаления фокус уходит на соседа, у последнего — на «Добавить». На пределе
        «Добавить» недоступна, причина — под ней.
      </p>
      <ItemsDemo />

      <div className={styles.stack}>
        <Note>Пояснение (Note) — подпись под разделом, кегль caption.</Note>
        <Note size="small">Мелкое пояснение внутри плотного списка — кегль small.</Note>
      </div>

      <div className={styles.row}>
        <CopyDemo />
      </div>

      <PaginationDemo />

      <div className={styles.row}>
        <ExternalLink href="https://example.ru/robots.txt">robots.txt</ExternalLink>
        <ExternalLink href="https://example.ru/offer" variant="action">
          Условия оферты
        </ExternalLink>
        <ExternalLink href="https://t.me" button={{ variant: 'primary', size: 'small' }}>
          Открыть чат с ботом
        </ExternalLink>
        <ExternalLink href="https://example.ru" button={{ variant: 'quiet' }}>
          Открыть на сайте
        </ExternalLink>
      </div>

      <NavTabs
        label="Разделы (пример)"
        items={[
          {
            label: 'Поиск и соцсети',
            link: (props) => <a href="#masters" aria-current="page" {...props} />,
          },
          { label: 'Разметка для поиска', link: (props) => <a href="#masters" {...props} /> },
          { label: 'Cookie и согласие', link: (props) => <a href="#masters" {...props} /> },
        ]}
      />

      <Steps
        layout="inline"
        label="Путь правки (пример)"
        items={[
          { id: 'edit', label: 'Правки', state: 'done' },
          { id: 'draft', label: 'Черновик сохранён', state: 'current' },
          { id: 'live', label: 'На сайте', state: 'pending' },
        ]}
      />

      <div className={styles.row}>
        <Avatar name="Мария Иванова" size="large" />
        <Avatar name="Мария Иванова" />
        <span className={styles.muted}>Аватар: large (карточка ученика) и small (строки)</span>
      </div>

      <div className={styles.row}>
        <span>Готово 3 из 8</span>
        <ProgressBar tone="success" size="thin" value={3} max={8} aria-hidden="true" />
      </div>
    </>
  )
}

function ItemsDemo() {
  const [items, setItems] = useState(['Цены', 'Отзывы', 'Контакты'])
  const add = useRef<HTMLButtonElement>(null)
  // Номер нового пункта растёт и после удалений: подписи — они же ключи — не повторяются
  const added = useRef(items.length)
  const move = (from: number, to: number) => setItems((list) => [...moveItem(list, from, to)])
  const entries = items.map((label) => ({ id: label, label }))
  return (
    <div className={styles.stack}>
      <SortableList entries={entries} noun="пункт" onMove={move}>
        <ol className={styles.sortableDemo}>
          {items.map((label, index) => (
            <ItemsDemoRow
              key={label}
              label={label}
              index={index}
              count={items.length}
              onMove={move}
              onRemove={() => setItems((list) => list.filter((item) => item !== label))}
              fallback={() => add.current}
            />
          ))}
        </ol>
      </SortableList>
      <div className={styles.row}>
        <AddItemButton
          ref={add}
          size="small"
          limit={
            items.length >= MENU_MAX
              ? `В меню уже ${MENU_MAX} пункта — больше не поместится.`
              : undefined
          }
          onAdd={() => {
            added.current += 1
            setItems((list) => [...list, `Пункт ${added.current}`])
          }}
        >
          Добавить пункт
        </AddItemButton>
      </div>
    </div>
  )
}

function ItemsDemoRow({
  label,
  index,
  count,
  onMove,
  onRemove,
  fallback,
}: {
  label: string
  index: number
  count: number
  onMove: (from: number, to: number) => void
  onRemove: () => void
  fallback: () => HTMLElement | null
}) {
  const sortable = useSortableItem(label)
  return (
    <li ref={sortable.ref} style={sortable.style} className={styles.sortableItem}>
      <DragHandle handle={sortable.handle} label={`Перетащить пункт «${label}»`} />
      <span className={styles.sortableLabel}>{label}</span>
      <ItemActions
        noun="пункт"
        name={label}
        index={index}
        count={count}
        onMove={onMove}
        scope="showcase"
        focus={{ fallback }}
        // Последний пункт не удалить — так выглядит недоступная корзина
        removeUnavailable={count > 1 ? undefined : 'меньше пунктов быть не может'}
        onRemove={() => {
          onRemove()
          return true
        }}
      />
    </li>
  )
}

function CopyDemo() {
  const field = useRef<HTMLElement>(null)
  return (
    <>
      <code ref={field} className={styles.mono}>
        https://school.ru/api/learn/payments/notify
      </code>
      <CopyButton
        size="small"
        text="https://school.ru/api/learn/payments/notify"
        copied="Адрес скопирован"
        source={field}
      >
        Скопировать
      </CopyButton>
    </>
  )
}

function PaginationDemo() {
  const [offset, setOffset] = useState(0)
  return (
    <Pagination
      label="Страницы (пример)"
      offset={offset}
      pageSize={20}
      total={45}
      onChange={setOffset}
    />
  )
}
