import {
  EXTERNAL_HREF_HINT,
  HEADER_LABEL_MAX,
  HEADER_MENU_MAX,
  type HeaderLayout,
  type HeaderLink,
  type HeaderTargetPage,
  type MenuItem,
  opensNewTab,
} from '@averra/schema'
import { useId, useMemo, useRef } from 'react'
import type { FieldErrors } from '../forms/field-errors'
import { useItemKeys } from '../forms/item-keys'
import { Button, IconButton } from '../ui/Button'
import { cx } from '../ui/cx'
import { Select, TextInput } from '../ui/Field'
import { focusAfterRemoval, neighbourTargets } from '../ui/focus-after-removal'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { Switch } from '../ui/Switch'
import { moveItem } from '../ui/sortable'
import { useMoveButtons } from '../ui/use-move-buttons'
import styles from './HeaderParts.module.scss'
import {
  linkOf,
  menuItemName,
  newMenuItem,
  targetGroups,
  targetValue,
  withTarget,
} from './header-format'

/**
 * Миниатюра раскладки шапки (концепт Main): полосы логотипа, меню и кнопки. Только рисунок —
 * подпись варианта рядом
 */
export function HeaderLayoutSketch({ layout }: { layout: HeaderLayout }) {
  return (
    <span className={styles.sketch} data-layout={layout}>
      {layout === 'double' && <span className={styles.sketchTopbar} />}
      <span className={styles.sketchRow}>
        <span className={cx(styles.sketchBar, styles.sketchLogo)} />
        {layout !== 'minimal' && <span className={cx(styles.sketchBar, styles.sketchMenu)} />}
        <span className={cx(styles.sketchBar, styles.sketchButton)} />
      </span>
    </span>
  )
}

type LinkTargetProps = {
  label: string
  /** Путь в форме: button, menu.2 — поля называются button.target, button.url */
  path: string
  link: HeaderLink
  pages: readonly HeaderTargetPage[]
  learnAvailable?: boolean
  /** Ошибки полей формы по путям: button.page, button.block, button.url */
  errors: Record<string, string | undefined>
  hint?: string | undefined
  disabled?: boolean | undefined
  onChange: (link: HeaderLink) => void
}

/**
 * «Куда ведёт»: страница сайта целиком, блок на ней или внешняя ссылка (https, tel:, mailto:) —
 * тогда ниже поле адреса. «Открывать в новой вкладке» — у любой цели; у внешней https по
 * умолчанию включено
 */
export function LinkTarget({
  label,
  path,
  link,
  pages,
  learnAvailable,
  errors,
  hint,
  disabled,
  onChange,
}: LinkTargetProps) {
  const groups = useMemo(
    () => targetGroups(pages, link, learnAvailable),
    [pages, link, learnAvailable],
  )
  const external = link.url !== undefined
  return (
    <>
      <Select
        label={label}
        name={`${path}.target`}
        value={targetValue(link)}
        error={errors[`${path}.page`] ?? errors[`${path}.block`] ?? errors[`${path}.learn`]}
        hint={
          link.learn && learnAvailable === false
            ? 'Пункт скрыт. Для этого сайта нужен включённый кабинет обучения с настроенным адресом.'
            : hint
        }
        disabled={disabled}
        onChange={(event) => onChange(linkOf(event.target.value, link))}
      >
        {groups.map((group) => (
          <optgroup key={group.label} label={group.label} disabled={group.disabled}>
            {group.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
      {external && (
        <TextInput
          label="Ссылка"
          name={`${path}.url`}
          mono
          inputMode="url"
          value={link.url ?? ''}
          placeholder="https://t.me/…"
          error={errors[`${path}.url`]}
          hint={EXTERNAL_HREF_HINT}
          disabled={disabled}
          onChange={(event) => onChange({ ...link, url: event.target.value })}
        />
      )}
      <Switch
        label="Открывать в новой вкладке"
        name={`${path}.newTab`}
        checked={opensNewTab({ ...link, url: link.url?.trim() })}
        disabled={disabled}
        hint={external ? 'У ссылок на другие сайты — по умолчанию' : undefined}
        onChange={(event) => onChange({ ...link, newTab: event.target.checked })}
      />
      {!external && link.learn === undefined && (
        <Switch
          label="Открывать в окне"
          name={`${path}.window`}
          checked={link.window === true}
          disabled={disabled}
          error={errors[`${path}.window`]}
          hint="Если страница — окно (SEO страницы → «Окно»): откроется поверх текущей. Без JavaScript — переход"
          onChange={(event) => {
            const { window: _window, ...rest } = link
            onChange(event.target.checked ? { ...rest, window: true } : rest)
          }}
        />
      )}
    </>
  )
}

type MenuEditorProps = {
  items: readonly MenuItem[]
  pages: readonly HeaderTargetPage[]
  learnAvailable: boolean
  /** Ошибки полей по путям формы: menu.0.label, menu.2.block */
  errors: FieldErrors
  /** Предупреждения пунктов по номеру: цель не опубликована — опубликовать шапку пока нельзя */
  warnings: ReadonlyMap<number, string>
  disabled?: boolean
  onChange: (items: readonly MenuItem[]) => void
}

/**
 * Редактор меню (концепт Main, вкладка «Меню»): пункт — подпись и куда ведёт. Порядок —
 * перетаскиванием за ручку, мышью, пальцем и с клавиатуры, и стрелками, как блоки в редакторе
 */
export function MenuEditor({
  items,
  pages,
  learnAvailable,
  errors,
  warnings,
  disabled,
  onChange,
}: MenuEditorProps) {
  const keys = useItemKeys(items.length)
  const headingId = useId()
  const limitId = useId()
  const full = items.length >= HEADER_MENU_MAX
  const addButton = useRef<HTMLButtonElement>(null)
  const entries = useMemo(
    () =>
      items.map((item, index) => ({
        id: keys.keys[index] ?? String(index),
        label: menuItemName(item, index),
      })),
    [items, keys.keys],
  )

  const move = (from: number, to: number) => {
    keys.move(from, to)
    onChange(moveItem(items, from, to))
  }
  const update = (index: number, item: MenuItem) => onChange(items.with(index, item))
  const remove = (index: number, row: Element | null) => {
    // Кнопка уходит вместе с пунктом: фокус — на «Удалить» соседнего пункта или на «Пункт меню»
    const targets = [...neighbourTargets(row, '[data-remove-item]'), addButton.current]
    keys.remove(index)
    onChange(items.toSpliced(index, 1))
    focusAfterRemoval(targets)
  }

  return (
    <div className={styles.menu}>
      <div className={styles.menuHeader}>
        <h3 id={headingId} className={styles.menuHeading}>
          Пункты меню
        </h3>
        <span className={styles.count}>
          {items.length} из {HEADER_MENU_MAX}
        </span>
      </div>
      {items.length === 0 && (
        <p className={styles.empty}>
          Меню пока пустое. Пункт может вести на страницу, к блоку, по ссылке или в обучение.
        </p>
      )}
      <SortableList entries={entries} noun="пункт" onMove={move}>
        <ol className={styles.list} aria-labelledby={headingId}>
          {items.map((item, index) => (
            <MenuRow
              key={entries[index]?.id}
              id={entries[index]?.id ?? String(index)}
              item={item}
              index={index}
              count={items.length}
              pages={pages}
              learnAvailable={learnAvailable}
              errors={errors}
              warning={warnings.get(index)}
              disabled={disabled}
              onMove={move}
              onChange={(next) => update(index, next)}
              onRemove={(row) => remove(index, row)}
            />
          ))}
        </ol>
      </SortableList>
      {!disabled && (
        // На пределе — aria-disabled: кнопка остаётся в порядке Tab, и диктор прочитает почему
        <Button
          ref={addButton}
          icon="plus"
          className={styles.add}
          aria-disabled={full ? true : undefined}
          aria-describedby={full ? limitId : undefined}
          onClick={() => {
            if (!full) onChange([...items, newMenuItem()])
          }}
        >
          Пункт меню
        </Button>
      )}
      {full && (
        <p id={limitId} className={styles.empty}>
          В меню уже {HEADER_MENU_MAX} пунктов — больше в строку шапки не встанет.
        </p>
      )}
    </div>
  )
}

type MenuRowProps = {
  id: string
  item: MenuItem
  index: number
  count: number
  pages: readonly HeaderTargetPage[]
  learnAvailable: boolean
  errors: FieldErrors
  warning: string | undefined
  disabled: boolean | undefined
  onMove: (from: number, to: number) => void
  onChange: (item: MenuItem) => void
  /** `li` пункта: от него ищется сосед, на которого перейдёт фокус */
  onRemove: (row: Element | null) => void
}

function MenuRow({
  id,
  item,
  index,
  count,
  pages,
  learnAvailable,
  errors,
  warning,
  disabled,
  onMove,
  onChange,
  onRemove,
}: MenuRowProps) {
  const sortable = useSortableItem(id)
  const arrows = useMoveButtons(index, count, onMove)
  const name = menuItemName(item, index)
  const path = `menu.${index}`
  return (
    <li
      ref={sortable.ref}
      style={sortable.style}
      className={styles.item}
      data-dragging={sortable.dragging}
      data-invalid={Object.keys(errors).some((key) => key.startsWith(`${path}.`)) ? '' : undefined}
    >
      {!disabled && <DragHandle handle={sortable.handle} label={`Перетащить пункт «${name}»`} />}
      <div className={styles.fields}>
        <TextInput
          label="Подпись"
          name={`${path}.label`}
          value={item.label}
          maxChars={HEADER_LABEL_MAX}
          error={errors[`${path}.label`]}
          disabled={disabled}
          onChange={(event) => onChange({ ...item, label: event.target.value })}
        />
        <TextInput
          label="Подпись на телефоне"
          name={`${path}.mobileLabel`}
          value={item.mobileLabel}
          maxChars={HEADER_LABEL_MAX}
          placeholder={item.label}
          hint="В меню телефона. Пусто — как основная"
          error={errors[`${path}.mobileLabel`]}
          disabled={disabled}
          onChange={(event) => onChange({ ...item, mobileLabel: event.target.value })}
        />
        <LinkTarget
          label="Куда ведёт"
          path={path}
          link={item}
          pages={pages}
          learnAvailable={learnAvailable}
          errors={errors}
          hint={warning}
          disabled={disabled}
          onChange={(link) => onChange(withTarget(item, link))}
        />
      </div>
      {!disabled && (
        <span className={styles.actions}>
          <IconButton
            label={`Поднять пункт «${name}»`}
            icon="arrow-up"
            size="small"
            {...arrows.up}
          />
          <IconButton
            label={`Опустить пункт «${name}»`}
            icon="arrow-down"
            size="small"
            {...arrows.down}
          />
          <IconButton
            label={`Удалить пункт «${name}»`}
            icon="trash"
            size="small"
            data-remove-item=""
            onClick={(event) => onRemove(event.currentTarget.closest('li'))}
          />
        </span>
      )}
    </li>
  )
}
