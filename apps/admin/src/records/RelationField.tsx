import { RECORD_LIMITS, recordTypeWords } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { pathKey } from '../forms/path'
import { FieldLabel, type FieldProps } from '../forms/SchemaForm'
import { recordsQuery, recordTypesQuery } from '../queries'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { Dialog } from '../ui/Dialog'
import { TextInput } from '../ui/Field'
import { focusAfterRemoval, neighbourTargets } from '../ui/focus-after-removal'
import { InlineAlert } from '../ui/InlineAlert'
import { Note } from '../ui/Note'
import { RemovableChip } from '../ui/RemovableChip'
import { mutedClassName } from '../ui/Screen'
import styles from './RelationField.module.scss'
import { recordName } from './record-format'

type RelationFieldProps = FieldProps & {
  siteId: string
  /** Сама запись: с собой её не связывают */
  recordId?: string | undefined
}

/** Связь с записями другого типа: выбранные — фишками, выбор — окном с поиском */
export function RelationField({
  siteId,
  recordId,
  schema,
  value,
  path,
  label,
  required,
  errors,
  onChange,
}: RelationFieldProps) {
  const typeKey = schema['x-record-type'] ?? ''
  const {
    data: list,
    error: loadError,
    isFetching,
    refetch,
  } = useQuery(recordsQuery(siteId, typeKey))
  // Прежний список лучше ошибки: названия выбранных в нём есть
  const failed = loadError !== null && list === undefined
  const { data: types } = useQuery(recordTypesQuery(siteId))
  const type = types?.find(({ key }) => key === typeKey)
  const words = recordTypeWords(type ?? { key: typeKey, accusative: '' })
  const [picking, setPicking] = useState(false)
  const pickButton = useRef<HTMLButtonElement>(null)
  // «Повторить» исчезнет вместе с ошибкой: фокус — на «Выбрать»
  async function retry() {
    const { data } = await refetch()
    if (data) focusAfterRemoval([pickButton.current])
  }
  const labelId = useId()
  const hintId = useId()
  const errorId = useId()
  const ids = Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  const titles = new Map(list?.records.map((record) => [record.id, recordName(record.title)]))
  // Ошибка бывает и у места в списке: выбранную запись успели удалить
  const key = pathKey(path)
  const error = errors[key] ?? Object.entries(errors).find(([at]) => at.startsWith(`${key}.`))?.[1]
  const describedBy = [schema.description && hintId, error && errorId].filter(Boolean).join(' ')

  return (
    // Не fieldset: legend не встаёт в сетку поля
    // biome-ignore lint/a11y/useSemanticElements: см. выше
    <div
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy || undefined}
      data-invalid={error ? true : undefined}
      className={styles.field}
    >
      <span id={labelId} className={styles.label}>
        <FieldLabel label={label} required={required} />
      </span>
      {schema.description && <Note id={hintId}>{schema.description}</Note>}
      {ids.length > 0 && (
        <ul className={styles.chips}>
          {ids.map((id) => {
            const title =
              titles.get(id) ??
              (list ? 'Запись удалена' : failed ? 'Название не загрузилось' : 'Загружаю…')
            return (
              <RemovableChip
                key={id}
                removeLabel={`Убрать «${title}»`}
                onRemove={(button) => {
                  const targets = neighbourTargets(button.closest('li'), '[data-chip-remove]')
                  onChange(
                    path,
                    ids.filter((other) => other !== id),
                  )
                  focusAfterRemoval([...targets, () => pickButton.current])
                }}
              >
                {title}
              </RemovableChip>
            )
          })}
        </ul>
      )}
      {failed && (
        <InlineAlert
          tone="danger"
          action={
            <Button size="small" loading={isFetching} onClick={() => void retry()}>
              Повторить
            </Button>
          }
        >
          Не удалось загрузить список записей
        </InlineAlert>
      )}
      <Button
        ref={pickButton}
        size="small"
        icon="plus"
        className={styles.pick}
        onClick={() => setPicking(true)}
      >
        Выбрать {words.many}
      </Button>
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
      {picking && (
        <RelationDialog
          title={`Выбрать ${words.many}`}
          records={list?.records.filter(({ id }) => id !== recordId)}
          failed={failed}
          selected={ids}
          max={schema.maxItems ?? RECORD_LIMITS.relation}
          onDone={(next) => {
            onChange(path, next)
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}

type RelationDialogProps = {
  title: string
  records: readonly { id: string; title: string; publishedAt: string | null }[] | undefined
  failed: boolean
  selected: readonly string[]
  max: number
  onDone: (ids: string[]) => void
  onClose: () => void
}

function RelationDialog({
  title,
  records,
  failed,
  selected,
  max,
  onDone,
  onClose,
}: RelationDialogProps) {
  const [chosen, setChosen] = useState<readonly string[]>(selected)
  const [search, setSearch] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const query = search.toLocaleLowerCase('ru').replaceAll('ё', 'е').trim()
  const shown = records?.filter((record) =>
    record.title.toLocaleLowerCase('ru').replaceAll('ё', 'е').includes(query),
  )
  const full = chosen.length >= max

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      size="form"
      initialFocus={searchRef}
      footer={
        <>
          <Button variant="primary" onClick={() => onDone([...chosen])}>
            Готово
          </Button>
          <Button onClick={onClose}>Отмена</Button>
        </>
      }
    >
      <TextInput
        ref={searchRef}
        label="Найти запись"
        hideLabel
        icon="search"
        type="search"
        placeholder="Найти запись"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {failed && !records && (
        <InlineAlert tone="danger">
          Не удалось загрузить записи. Закройте окно и повторите
        </InlineAlert>
      )}
      {!failed && !records && <p className={mutedClassName}>Загружаю…</p>}
      {shown && shown.length > 0 && (
        <ul className={styles.options}>
          {shown.map((record) => {
            const checked = chosen.includes(record.id)
            return (
              <li key={record.id}>
                <Checkbox
                  label={recordName(record.title)}
                  hint={
                    record.publishedAt === null ? 'Черновик: на сайте пока не появится' : undefined
                  }
                  checked={checked}
                  disabled={!checked && full}
                  // Порядок выбора — порядок на сайте: новая встаёт последней
                  onChange={() =>
                    setChosen(
                      checked ? chosen.filter((id) => id !== record.id) : [...chosen, record.id],
                    )
                  }
                />
              </li>
            )
          })}
        </ul>
      )}
      {shown?.length === 0 && (
        <p className={mutedClassName}>
          {query === '' ? 'Записей пока нет: сначала добавьте их.' : 'Ничего не нашлось.'}
        </p>
      )}
      <p className={mutedClassName} aria-live="polite">
        {full ? `Выбрано ${chosen.length} — больше не поместится` : `Выбрано: ${chosen.length}`}
      </p>
    </Dialog>
  )
}
