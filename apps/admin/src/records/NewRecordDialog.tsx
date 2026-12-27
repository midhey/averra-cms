import { NewRecord } from '@averra/schema'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { type FormEvent, useId, useRef, useState } from 'react'
import { api } from '../api'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { firstInvalidField, issueFieldErrors, zodFieldErrors } from '../forms/field-errors'
import { focusField, useFormErrors } from '../forms/use-form-errors'
import { queryKeys } from '../queries'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import styles from './NewRecordDialog.module.scss'
import { type RecordTypeView, recordAddressPrefix, suggestRecordSlug } from './record-format'

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Запись только что создана: её экран ставит фокус на заголовок — кнопки, открывшей окно, уже нет */
    created?: boolean
  }
}

type NewRecordDialogProps = {
  siteId: string
  type: RecordTypeView
  /** Занятые части адреса: предложенный адрес их обходит */
  taken: readonly string[]
  onClose: () => void
}

const fieldOrder = ['title', 'slug']

/** «Добавить услугу»: название и адрес. Остальное — на экране записи, она начинается черновиком */
export function NewRecordDialog({ siteId, type, taken, onClose }: NewRecordDialogProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const formId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState('')
  // Пока адрес не правили, он идёт за названием
  const [ownSlug, setOwnSlug] = useState<string>()
  const [formError, setFormError] = useState<string>()
  const slug = ownSlug ?? suggestRecordSlug(title, taken)
  const parsed = NewRecord.safeParse({ title, slug })
  const schemaErrors = zodFieldErrors(parsed.error)
  const form = useFormErrors(schemaErrors)

  const create = useMutation({
    mutationFn: async (body: NewRecord) => {
      const res = await api.sites[':siteId']['record-types'][':key'].records.$post({
        param: { siteId, key: type.key },
        json: body,
      })
      if (res.status !== 201) throw await apiRequestError(res)
      return res.json()
    },
    onSuccess: async ({ id }) => {
      await navigate({
        to: '/records/$type/$id',
        params: { type: type.key, id },
        state: { created: true },
      })
      // Список и счётчики записей: сбрасываем после перехода, чтобы таблица под окном не прыгала
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.recordList(siteId, type.key) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.recordTypes(siteId) }),
      ])
    },
    onError: (error) => {
      const issues = error instanceof ApiRequestError ? issueFieldErrors(error.issues) : {}
      const field = firstInvalidField(fieldOrder, issues)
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
      title={`Добавить ${type.accusative}`}
      size="form"
      initialFocus={titleRef}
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
        <TextInput
          ref={titleRef}
          label="Название"
          name="title"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value)
            form.clearServerError('title')
            if (ownSlug === undefined) form.clearServerError('slug')
          }}
          error={form.errors.title}
        />
        <TextInput
          label="Адрес записи"
          name="slug"
          mono
          prefix={recordAddressPrefix(type.section)}
          value={slug}
          onChange={(event) => {
            setOwnSlug(event.target.value)
            form.clearServerError('slug')
          }}
          error={form.errors.slug}
          hint={
            type.section && type.ownPages
              ? 'Латиница, цифры и дефис'
              : 'Латиница, цифры и дефис. Понадобится, когда у записей будут свои страницы'
          }
        />
      </form>
      {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}
    </Dialog>
  )
}
