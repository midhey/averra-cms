import { PageSegment } from '@averra/schema'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useId, useRef, useState } from 'react'
import { api } from '../api'
import { isDraftChanged } from '../editor/use-draft-save'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { queryKeys } from '../queries'
import { Button } from '../ui/Button'
import { TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { Section } from '../ui/Screen'
import styles from './RecordAddress.module.scss'
import { type RecordTypeView, type RecordView, recordAddressPrefix } from './record-format'

type RecordAddressProps = {
  siteId: string
  type: RecordTypeView
  record: RecordView
  slug: string
  onSlugChange: (slug: string) => void
  canMove: boolean
  /** Идёт сохранение или публикация: версия записи вот-вот сменится */
  busy: boolean
  onMoving: (moving: boolean) => void
  /** Версия черновика на экране */
  version: () => string
  onMoved: (record: RecordView) => void
  onConflict: (error: ApiRequestError) => void
}

/** Адрес записи. Меняется сразу, без публикации: прежний на сайте ведёт на новый */
export function RecordAddress({
  siteId,
  type,
  record,
  slug,
  onSlugChange,
  canMove,
  busy,
  onMoving,
  version,
  onMoved,
  onConflict,
}: RecordAddressProps) {
  const queryClient = useQueryClient()
  const formId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string>()
  const [failure, setFailure] = useState<string>()
  const [done, setDone] = useState(false)
  const changed = slug !== record.slug

  const move = useMutation({
    mutationFn: async (next: string) => {
      const res = await api.sites[':siteId'].records[':id'].move.$post({
        param: { siteId, id: record.id },
        json: { slug: next, from: record.slug, updatedAt: version() },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!changed || move.isPending || busy) return
    setFailure(undefined)
    const parsed = PageSegment.safeParse(slug)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message)
      return input.current?.focus()
    }
    onMoving(true)
    try {
      const { record: moved } = await move.mutateAsync(parsed.data)
      onMoved(moved)
      setDone(true)
      // Кнопка уходит вместе с правкой: фокус остаётся в карточке
      if (formRef.current?.contains(document.activeElement)) input.current?.focus()
      // Ссылки на запись в страницах, меню и документах API поправил сам
      await queryClient.invalidateQueries({ queryKey: queryKeys.site(siteId) })
    } catch (reason) {
      if (isDraftChanged(reason)) return onConflict(reason)
      const issue =
        reason instanceof ApiRequestError
          ? reason.issues.find(({ path }) => path === 'slug')
          : undefined
      if (issue) setError(issue.message)
      else setFailure(`Не удалось сменить адрес: ${messageOf(reason)}`)
      if (formRef.current?.contains(document.activeElement)) input.current?.focus()
    } finally {
      onMoving(false)
    }
  }

  return (
    <Section title="Адрес" panel>
      <form
        ref={formRef}
        id={formId}
        className={styles.form}
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <TextInput
          ref={input}
          label="Адрес записи"
          name="slug"
          mono
          prefix={recordAddressPrefix(type.section)}
          value={slug}
          // Набранное во время запроса заменил бы ответ: адрес в нём уже окончательный
          readOnly={!canMove || move.isPending}
          error={error}
          onChange={(event) => {
            onSlugChange(event.target.value)
            setError(undefined)
            setFailure(undefined)
            setDone(false)
          }}
        />
        <p className={styles.note}>
          {!canMove
            ? 'Вашей роли адрес менять нельзя.'
            : record.publishedAt === null
              ? 'Записи ещё нет на сайте: адрес просто сменится.'
              : 'Сменится адрес, и со старого посетители попадут на новый.'}
        </p>
        {changed && canMove && (
          <Button
            type="submit"
            size="small"
            className={styles.apply}
            loading={move.isPending}
            aria-disabled={busy || undefined}
          >
            Сменить адрес
          </Button>
        )}
      </form>
      {failure && <InlineAlert tone="danger">{failure}</InlineAlert>}
      {done && !changed && (
        <InlineAlert tone="success" live>
          Адрес сменился
        </InlineAlert>
      )}
    </Section>
  )
}
