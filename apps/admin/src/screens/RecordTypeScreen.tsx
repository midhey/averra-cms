import {
  pageSlugParam,
  type RecordFieldInput,
  RecordTypeSave,
  type RecordTypeSaveInput,
  recordSectionIssue,
  recordTypeWords,
  stableJson,
} from '@averra/schema'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useRouterState } from '@tanstack/react-router'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { api } from '../api'
import { keepEditedDuringSave } from '../editor/draft-state'
import { isDraftChanged } from '../editor/use-draft-save'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { firstInvalidField, issueFieldErrors, zodFieldErrors } from '../forms/field-errors'
import { removeAt, replaceAt } from '../forms/list'
import { focusField, useFormErrors } from '../forms/use-form-errors'
import { AddressMoves } from '../pages/AddressMoves'
import { movesTitle } from '../pages/page-moves'
import { pageTreeRows, pageTreeTitle } from '../pages/page-tree'
import { pagePath } from '../pages-format'
import { pagesQuery, queryKeys, recordTypeQuery, recordTypesQuery } from '../queries'
import { FieldDialog, fieldsFull } from '../record-types/FieldDialog'
import { addButtonHint } from '../record-types/NewRecordTypeDialog'
import { recordFieldKindLabel } from '../record-types/record-fields'
import { type RecordTypeView, recordsCount } from '../records/record-format'
import { UnsavedChangesGuard, useReportUnsaved } from '../seo/unsaved'
import { Breadcrumbs } from '../ui/Breadcrumbs'
import { Button, buttonClassName, IconButton } from '../ui/Button'
import { cardClassName } from '../ui/Card'
import { Checkbox } from '../ui/Checkbox'
import { useConfirm } from '../ui/Confirm'
import { type Column, DataTable } from '../ui/DataTable'
import { Select, TextInput } from '../ui/Field'
import { FormLock } from '../ui/FormLock'
import { focusAfterRemoval, neighbourTargets } from '../ui/focus-after-removal'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { Screen, Section } from '../ui/Screen'
import { moveItem } from '../ui/sortable'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { useSiteId, useSitePageTitle } from '../use-site'
import styles from './RecordTypeScreen.module.scss'

const route = getRouteApi('/_app/record-types/$key')

/** Настройки типа записей: название, раздел на сайте и поля. Действуют сразу, без публикации */
export function RecordTypeScreen() {
  const { key } = route.useParams()
  const siteId = useSiteId()
  const { data: type } = useSuspenseQuery(recordTypeQuery(siteId, key))
  useSitePageTitle(type.title)
  return (
    <Screen layout="wide">
      <UnsavedChangesGuard>
        <TypeForm key={key} siteId={siteId} type={type} />
      </UnsavedChangesGuard>
    </Screen>
  )
}

type Form = Omit<RecordTypeSaveInput, 'updatedAt'>

const formOf = (type: RecordTypeView): Form => ({
  title: type.title,
  accusative: type.accusative,
  section: type.section?.slug ?? null,
  ownPages: type.ownPages,
  fields: [...type.fields],
})

type Notice = { tone: 'success' | 'danger'; text: string; conflict?: boolean }

const fieldOrder = ['title', 'accusative', 'section', 'ownPages']

/** Строка таблицы: поле типа или «Название», которое есть у каждой записи */
type FieldRow = { field: RecordFieldInput | null; index: number }
const rowName = ({ field }: FieldRow) => field?.label ?? 'Название'

function TypeForm({ siteId, type }: { siteId: string; type: RecordTypeView }) {
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const phone = useMediaQuery(PHONE_SCREEN)
  const { data: types } = useSuspenseQuery(recordTypesQuery(siteId))
  const { data: pages } = useSuspenseQuery(pagesQuery(siteId))
  const formId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const tableRef = useRef<HTMLDivElement>(null)
  const [saved, setSaved] = useState(() => formOf(type))
  const [form, setForm] = useState(saved)
  // Версия, на которой стоят правки: ответ другого человека её не подменит
  const version = useRef(type.updatedAt)
  const [editing, setEditing] = useState<number>()
  const [notice, setNotice] = useState<Notice>()
  const [reloading, setReloading] = useState(false)
  const created = useRouterState({ select: (state) => state.location.state.createdType })
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    // Кнопки, открывшей окно «Новый тип», на этом экране нет: фокус — на его заголовок
    if (created) heading.current?.focus()
  }, [created])

  const unsaved = stableJson(form) !== stableJson(saved)
  useReportUnsaved(unsaved)
  const parsed = RecordTypeSave.safeParse(form)
  const schemaErrors = zodFieldErrors(parsed.error)
  const formErrors = useFormErrors(schemaErrors)
  const { errors } = formErrors
  const words = recordTypeWords(form.accusative === type.accusative ? type : { ...type, ...form })
  const savedNames = new Set(saved.fields.map((field) => field.name))

  const sectionChanged = form.section !== saved.section
  const target = form.section
  const moves = useQuery({
    queryKey: [...queryKeys.recordType(siteId, type.key), 'move', target],
    queryFn: async () => {
      const res = await api.sites[':siteId']['record-types'][':key'].move.$get({
        param: { siteId, key: type.key },
        query: { section: target ?? '' },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return (await res.json()).moves
    },
    enabled: sectionChanged && target !== null && type.records > 0,
    // Отказ («адрес занят») — ответ, а не сбой: повторять нечего
    retry: false,
    gcTime: 0,
  })

  const change = (next: Partial<Form>) => {
    setForm((current) => ({ ...current, ...next }))
    for (const name of Object.keys(next)) formErrors.clearServerError(name)
    if (!notice?.conflict) setNotice(undefined)
  }

  function accept(next: RecordTypeView, sent?: Form) {
    const fresh = formOf(next)
    version.current = next.updatedAt
    setSaved(fresh)
    setForm((current) => (sent ? keepEditedDuringSave(sent, current, fresh) : fresh))
    queryClient.setQueryData(queryKeys.recordType(siteId, type.key), next)
  }

  const save = useMutation({
    mutationFn: async (json: RecordTypeSave) => {
      const res = await api.sites[':siteId']['record-types'][':key'].$put({
        param: { siteId, key: type.key },
        json: { ...json, updatedAt: version.current },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (save.isPending || reloading || !unsaved) return
    formErrors.attempt()
    setNotice(undefined)
    if (!parsed.success) {
      focusField(formRef.current, firstInvalidField(fieldOrder, schemaErrors))
      return setNotice({ tone: 'danger', text: invalidText(schemaErrors, form.fields) })
    }
    const sent = form
    try {
      const { type: next, moves: moved } = await save.mutateAsync(parsed.data)
      if (next) accept(next, sent)
      // Меню, списки записей, страницы с их блоками: тип задевает всё про сайт
      await queryClient.invalidateQueries({ queryKey: queryKeys.site(siteId) })
      setNotice({
        tone: 'success',
        text:
          moved.length > 0
            ? `Сохранено. ${movedText(moved.length)}`
            : type.publishedRecords > 0
              ? 'Сохранено. Сайт обновляется'
              : 'Сохранено',
      })
    } catch (error) {
      if (isDraftChanged(error)) {
        return setNotice({
          tone: 'danger',
          conflict: true,
          text: `${error.message}. Загрузите свежую версию — правки на этом экране пропадут, нужное скопируйте заранее`,
        })
      }
      const issues = error instanceof ApiRequestError ? issueFieldErrors(error.issues) : {}
      formErrors.showServerErrors(issues)
      focusField(formRef.current, firstInvalidField(fieldOrder, issues))
      setNotice({ tone: 'danger', text: `Не сохранено: ${messageOf(error)}` })
    }
  }

  async function reload() {
    setReloading(true)
    try {
      accept(await queryClient.fetchQuery({ ...recordTypeQuery(siteId, type.key), staleTime: 0 }))
      formErrors.reset()
      setNotice({ tone: 'success', text: 'Загружена свежая версия' })
      heading.current?.focus()
    } catch (error) {
      setNotice({
        tone: 'danger',
        conflict: true,
        text: `Не удалось загрузить: ${messageOf(error)}`,
      })
    } finally {
      setReloading(false)
    }
  }

  async function removeField(row: FieldRow, button: HTMLElement) {
    const { field, index } = row
    if (!field) return
    const targets = neighbourTargets(button.closest('tr'), '[data-field-remove]')
    // Поле, которого ещё нет у записей, убирается молча: терять нечего
    if (type.records > 0 && savedNames.has(field.name)) {
      const yes = await confirm({
        title: `Удалить поле «${field.label}»?`,
        description:
          'После сохранения оно пропадёт из формы записей и с сайта. Заполненное не сотрётся: если вернуть поле с тем же ключом и видом, значения появятся снова.',
        confirmLabel: 'Удалить поле',
        cancelLabel: 'Оставить',
      })
      if (!yes) return
    }
    change({ fields: removeAt(form.fields, index) })
    focusAfterRemoval([...targets, () => addButton.current])
  }

  function fieldDone(field: RecordFieldInput) {
    if (editing === undefined) return
    const isNew = editing === form.fields.length
    change({ fields: replaceAt(form.fields, editing, field) })
    setEditing(undefined)
    // Окно вернёт фокус на кнопку, открывшую его. У нового поля своя строка — встаём на неё
    if (isNew) {
      requestAnimationFrame(() =>
        tableRef.current
          ?.querySelector<HTMLElement>('tbody tr:last-child [data-field-edit]')
          ?.focus(),
      )
    }
  }

  const rows: FieldRow[] = [
    { field: null, index: -1 },
    ...form.fields.map((field, index) => ({ field, index })),
  ]
  const yesNo = (value: boolean) => (value ? 'Да' : <span className={styles.no}>Нет</span>)
  const columns: Column<FieldRow>[] = [
    { key: 'field', header: 'Поле', wrap: 'anywhere', width: '28%', cell: rowName },
    {
      key: 'kind',
      header: 'Вид',
      wrap: 'anywhere',
      width: '26%',
      cell: ({ field }) => (field ? recordFieldKindLabel(field, types) : 'Текст'),
    },
    {
      key: 'required',
      header: 'Обязательное',
      width: '14%',
      cell: ({ field }) => yesNo(field === null || field.required === true),
    },
    {
      key: 'inCard',
      header: 'В карточке',
      width: '14%',
      cell: ({ field }) => yesNo(field === null || field.inCard === true),
    },
    {
      key: 'actions',
      header: <span className="visually-hidden">Действия</span>,
      align: 'end',
      wrap: 'nowrap',
      width: '12%',
      cell: (row) =>
        row.field && (
          <span className={styles.rowActions}>
            <IconButton
              label={`Изменить «${row.field.label}»`}
              icon="edit"
              variant="quiet"
              size={phone ? 'medium' : 'small'}
              data-field-edit=""
              onClick={() => setEditing(row.index)}
            />
            <IconButton
              label={`Удалить поле «${row.field.label}»`}
              icon="trash"
              variant="danger"
              size={phone ? 'medium' : 'small'}
              data-field-remove=""
              onClick={(event) => void removeField(row, event.currentTarget)}
            />
          </span>
        ),
    },
  ]
  const full = fieldsFull(form.fields)

  // Разделом бывает страница, внутри которой помещаются записи, и только одного типа
  const otherSections = new Set(
    types.flatMap(({ key, section }) => (key !== type.key && section ? [section.slug] : [])),
  )
  const sections = pageTreeRows(pages)
    .map(({ page }) => page)
    .filter(
      ({ slug }) =>
        slug === form.section || (!otherSections.has(slug) && !recordSectionIssue(slug)),
    )

  return (
    <>
      <PageHeader
        breadcrumbs={
          <Breadcrumbs
            items={[
              {
                label: 'Типы записей',
                link: (props) => (
                  <Link to="/record-types" activeOptions={{ exact: true }} {...props} />
                ),
              },
              { label: type.title },
            ]}
          />
        }
        title={type.title}
        titleRef={heading}
        meta={type.records === 0 ? 'Записей нет' : recordsCount(type.records)}
        actions={
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={save.isPending}
            aria-disabled={!unsaved || reloading || undefined}
          >
            Сохранить
          </Button>
        }
      />
      {created && !notice && !unsaved && (
        <InlineAlert tone="success" live>
          {createdText(created.section, type)}
        </InlineAlert>
      )}
      {notice && (
        <InlineAlert
          tone={notice.tone}
          live={notice.tone === 'success'}
          action={
            notice.conflict && (
              <Button size="small" loading={reloading} onClick={() => void reload()}>
                Загрузить свежую версию
              </Button>
            )
          }
        >
          {notice.text}
        </InlineAlert>
      )}

      <FormLock locked={reloading}>
        <div className={styles.body}>
          <form
            id={formId}
            ref={formRef}
            className={styles.cards}
            onSubmit={(event) => void submit(event)}
            noValidate
          >
            <Section title="Название" panel>
              <div className={styles.pair}>
                <TextInput
                  label="Название раздела"
                  name="title"
                  hint="Так он называется в меню"
                  value={form.title}
                  error={errors.title}
                  onChange={(event) => change({ title: event.target.value })}
                />
                <TextInput
                  label="Добавить…"
                  name="accusative"
                  hint={addButtonHint(form.accusative)}
                  value={form.accusative}
                  error={errors.accusative}
                  onChange={(event) => change({ accusative: event.target.value })}
                />
              </div>
            </Section>
            <Section title="На сайте" panel>
              <Select
                label="Страница раздела"
                name="section"
                hint={
                  form.section === null
                    ? 'Без раздела у записей нет своих адресов'
                    : 'Адреса записей начинаются с адреса этой страницы'
                }
                value={form.section ?? ''}
                error={errors.section ?? (moves.error ? messageOf(moves.error) : undefined)}
                onChange={(event) => {
                  const section = event.target.value || null
                  change({
                    section,
                    sectionPage:
                      section === saved.section
                        ? undefined
                        : sections.find((page) => page.slug === section)?.id,
                  })
                }}
              >
                <option value="">Без страницы раздела</option>
                {sections.map((page) => (
                  <option key={page.slug} value={page.slug}>
                    {pageTreeTitle(page, pages)} · {pagePath(page.slug)}
                  </option>
                ))}
              </Select>
              {sectionChanged && moves.data && moves.data.length > 0 && (
                <InlineAlert tone="info" live title={movesTitle(moves.data.length)}>
                  <AddressMoves moves={moves.data} label="Адреса записей" />
                  <p className={styles.movesNote}>
                    Со старых адресов посетители попадут на новые, ссылки на сайте поправятся сами.
                  </p>
                </InlineAlert>
              )}
              {type.pagesLive && (form.section === null || !form.ownPages) && (
                <InlineAlert tone="warning" live>
                  После сохранения страницы записей закроются: по их адресам посетители увидят
                  «Страница не найдена».
                </InlineAlert>
              )}
              <Checkbox
                label="У каждой записи своя страница"
                name="ownPages"
                hint="Без неё записи видны только в блоке «Список записей»"
                checked={form.ownPages}
                error={errors.ownPages}
                onChange={(event) => change({ ownPages: event.target.checked })}
              />
            </Section>
          </form>

          <Section
            title="Поля"
            actions={
              <Button
                ref={addButton}
                icon="plus"
                aria-disabled={full || undefined}
                title={full ? 'Больше полей в тип не поместится' : undefined}
                onClick={() => setEditing(form.fields.length)}
              >
                Добавить поле
              </Button>
            }
          >
            <div ref={tableRef}>
              <DataTable
                caption="Поля"
                columns={columns}
                rows={rows}
                // title занят названием записи: своего поля с таким ключом не бывает
                rowKey={({ field }) => field?.name ?? 'title'}
                minWidth="53.75rem"
                order={{
                  noun: 'поле',
                  name: rowName,
                  handleLabel: (row) => `Переместить поле «${rowName(row)}»`,
                  width: '6%',
                  fixed: ({ field }) => field === null,
                  onMove: (from, to) =>
                    change({ fields: [...moveItem(form.fields, from - 1, to - 1)] }),
                }}
              />
            </div>
          </Section>

          {form.ownPages && form.section !== null && (
            <section className={cardClassName()} aria-labelledby={`${formId}-template`}>
              <div className={styles.template}>
                <div className={styles.templateText}>
                  <h2 id={`${formId}-template`} className={styles.templateTitle}>
                    Страница записи
                  </h2>
                  <p className={styles.templateNote}>
                    Один шаблон на все {words.many}: меняете его, и меняются все страницы.
                  </p>
                </div>
                <Link
                  to="/pages/$slug"
                  params={{ slug: pageSlugParam(type.template.slug) }}
                  className={buttonClassName()}
                >
                  <Icon name="edit" />
                  Открыть шаблон в редакторе
                </Link>
              </div>
            </section>
          )}
        </div>
      </FormLock>

      {editing !== undefined && (
        <FieldDialog
          fields={form.fields}
          index={editing}
          options={{
            types,
            kindLocked:
              type.records > 0 && savedNames.has(form.fields[editing]?.name ?? '') === true,
          }}
          onDone={fieldDone}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  )
}

const movedText = (count: number) =>
  count === 1
    ? 'Адрес записи сменился, со старого посетители попадут на новый'
    : 'Адреса записей сменились, со старых посетители попадут на новые'

/** Почему не сохранить: ошибки настроек видны у полей формы, а поля типа — в таблице, без подписи */
function invalidText(
  errors: Readonly<Record<string, string | undefined>>,
  fields: readonly RecordFieldInput[],
) {
  for (const [path, message] of Object.entries(errors)) {
    const index = /^fields\.(\d+)/.exec(path)?.[1]
    if (index !== undefined) return `Поле «${fields[Number(index)]?.label ?? ''}»: ${message}`
    if (path === 'fields') return `Поля: ${message}`
  }
  return 'Не сохранить: поправьте отмеченные поля'
}

const createdText = (section: 'new' | 'existing' | 'none', type: RecordTypeView) => {
  if (section === 'none' || type.section === null) return 'Тип создан: он уже в меню слева'
  const page = `«${type.section.title}» (${pagePath(type.section.slug)})`
  return section === 'new'
    ? `Тип создан: он уже в меню слева. Страница раздела ${page} и шаблон записи — черновики: проверьте и опубликуйте их`
    : `Тип создан: он уже в меню слева. Разделом стала страница ${page}, сама она не изменилась: добавьте на неё блок «Список записей»`
}
