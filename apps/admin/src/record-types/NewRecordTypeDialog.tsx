import {
  NewRecordType,
  type NewRecordTypeInput,
  PORTFOLIO_TYPE_KEY,
  type RecordPresetId,
  recordPresetDescription,
  recordPresets,
  SERVICES_TYPE_KEY,
} from '@averra/schema'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { type FormEvent, useId, useRef, useState } from 'react'
import { api } from '../api'
import { suggestKey } from '../custom-blocks/custom-block-format'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { firstInvalidField, issueFieldErrors, zodFieldErrors } from '../forms/field-errors'
import { focusField, useFormErrors } from '../forms/use-form-errors'
import { pagePath } from '../pages-format'
import { queryKeys } from '../queries'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { ChoiceOption } from '../ui/ChoiceOption'
import { Dialog } from '../ui/Dialog'
import { TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import styles from './NewRecordTypeDialog.module.scss'

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Тип только что создан: new — раздел тоже создан, existing — разделом стала прежняя страница */
    createdType?: { section: 'new' | 'existing' | 'none' }
  }
}

type NewRecordTypeDialogProps = {
  siteId: string
  /** Ключи типов, которые на сайте уже есть */
  existing: ReadonlySet<string>
  pages: readonly { slug: string; title: string }[]
  onClose: () => void
}

const presetIds = Object.keys(recordPresets) as RecordPresetId[]
const fieldOrder = ['title', 'accusative', 'key']

/** «Новый тип записей»: готовый набор полей или свой тип, и сразу — страница раздела */
export function NewRecordTypeDialog({
  siteId,
  existing,
  pages,
  onClose,
}: NewRecordTypeDialogProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const formId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const taken = (id: RecordPresetId) => {
    const { key } = recordPresets[id]
    return key !== undefined && existing.has(key)
  }
  const [preset, setPreset] = useState<RecordPresetId>(
    () => presetIds.find((id) => !taken(id)) ?? 'custom',
  )
  const [createSection, setCreateSection] = useState(true)
  const [title, setTitle] = useState('')
  const [accusative, setAccusative] = useState('')
  // Пока ключ не правили, он идёт за названием
  const [ownKey, setOwnKey] = useState<string>()
  const [formError, setFormError] = useState<string>()
  const key = ownKey ?? (title.trim() === '' ? '' : suggestKey(title, 'zapisi'))

  const input: NewRecordTypeInput =
    preset === 'custom'
      ? { preset, title, accusative, key, createSection }
      : { preset, createSection }
  const parsed = NewRecordType.safeParse(input)
  const schemaErrors = zodFieldErrors(parsed.error)
  const form = useFormErrors(schemaErrors)

  const create = useMutation({
    mutationFn: async (json: NewRecordType) => {
      const res = await api.sites[':siteId']['record-types'].$post({ param: { siteId }, json })
      if (res.status !== 201) throw await apiRequestError(res)
      return res.json()
    },
    onSuccess: async ({ type, section }) => {
      await navigate({
        to: '/record-types/$key',
        params: { key: type.key },
        state: {
          createdType: {
            section: section === null ? 'none' : section.created ? 'new' : 'existing',
          },
        },
      })
      // Меню, страницы и связи других типов — всё про сайт могло поменяться
      await queryClient.invalidateQueries({ queryKey: queryKeys.site(siteId) })
    },
    onError: (error) => {
      const issues = error instanceof ApiRequestError ? issueFieldErrors(error.issues) : {}
      const field = preset === 'custom' ? firstInvalidField(fieldOrder, issues) : undefined
      if (field === undefined) return setFormError(messageOf(error))
      form.showServerErrors(issues)
      focusField(formRef.current, field)
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (create.isPending) return
    form.attempt()
    setFormError(undefined)
    if (!parsed.success) {
      return focusField(formRef.current, firstInvalidField(fieldOrder, schemaErrors))
    }
    create.mutate(parsed.data)
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Новый тип записей"
      size="form"
      footer={
        <>
          <Button type="submit" form={formId} variant="primary" loading={create.isPending}>
            Создать
          </Button>
          <Button onClick={onClose}>Отмена</Button>
        </>
      }
    >
      <form id={formId} ref={formRef} className={styles.form} onSubmit={submit} noValidate>
        <div role="radiogroup" aria-label="С чего начать" className={styles.presets}>
          {presetIds.map((id) => (
            <ChoiceOption key={id} appearance="described">
              <input
                type="radio"
                name="preset"
                value={id}
                checked={preset === id}
                disabled={taken(id)}
                onChange={() => {
                  setPreset(id)
                  setFormError(undefined)
                }}
              />
              <span data-part="option-text">
                {recordPresets[id].title}
                <span data-part="option-hint">
                  {taken(id)
                    ? 'Такой тип на сайте уже есть'
                    : recordPresetDescription(id, existing)}
                </span>
              </span>
            </ChoiceOption>
          ))}
        </div>
        {preset === 'custom' && (
          <>
            <TextInput
              label="Название раздела"
              name="title"
              hint="Так он называется в меню: «Команда», «Отзывы»"
              value={title}
              error={form.errors.title}
              onChange={(event) => {
                setTitle(event.target.value)
                form.clearServerError('title')
                if (ownKey === undefined) form.clearServerError('key')
              }}
            />
            <TextInput
              label="Добавить…"
              name="accusative"
              hint={addButtonHint(accusative)}
              value={accusative}
              error={form.errors.accusative}
              onChange={(event) => {
                setAccusative(event.target.value)
                form.clearServerError('accusative')
              }}
            />
            <TextInput
              label="Ключ"
              name="key"
              mono
              hint="Латиница, цифры и дефис. После создания не меняется"
              value={key}
              error={form.errors.key}
              onChange={(event) => {
                setOwnKey(event.target.value)
                form.clearServerError('key')
              }}
            />
          </>
        )}
        <Checkbox
          label="Создать и страницу раздела"
          hint={sectionHint(preset, title, key, pages)}
          checked={createSection}
          onChange={(event) => setCreateSection(event.target.checked)}
        />
      </form>
      {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}
    </Dialog>
  )
}

/** Подсказка под «Добавить…»: какой получится кнопка */
export const addButtonHint = (accusative: string) =>
  accusative.trim() === ''
    ? 'Подпись кнопки: «Добавить сотрудника», «Добавить отзыв»'
    : `Подпись кнопки: «Добавить ${accusative.trim()}»`

/** Что создастся вместе с типом. Адрес занят — разделом станет страница, которая там уже есть */
export function sectionHint(
  preset: RecordPresetId,
  title: string,
  key: string,
  pages: readonly { slug: string; title: string }[],
) {
  const slug = { services: SERVICES_TYPE_KEY, portfolio: PORTFOLIO_TYPE_KEY, custom: key }[preset]
  const name = preset === 'custom' ? title.trim() : recordPresets[preset].title
  if (slug === '') return 'Со списком записей, адрес — как ключ'
  const page = pages.find((item) => item.slug === slug)
  return page
    ? `Страница ${pagePath(slug)} уже есть: разделом станет «${page.title}», сама она не изменится`
    : `«${name}» по адресу ${pagePath(slug)} со списком записей`
}
