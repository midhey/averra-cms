import {
  type PageMove,
  PageSegment,
  pageSegment,
  parentPageSlug,
  planPageMove,
} from '@averra/schema'
import { useMutation, useQuery } from '@tanstack/react-query'
import { type FormEvent, useId, useRef, useState } from 'react'
import { ApiRequestError, messageOf } from '../errors'
import { firstInvalidField, issueFieldErrors } from '../forms/field-errors'
import { focusField, useFormErrors } from '../forms/use-form-errors'
import { pagePath } from '../pages-format'
import { queryKeys } from '../queries'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Select, TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { mutedClassName } from '../ui/Screen'
import { useDebouncedValue } from '../ui/use-debounced-value'
import { AddressMoves } from './AddressMoves'
import styles from './PageAddressDialog.module.scss'
import { checkPageMove, movesTitle, rebuildNote, requestPageMove } from './page-moves'
import { sectionOptions } from './page-tree'

type PageAddressDialogProps = {
  siteId: string
  page: { slug: string; title: string }
  /** Все страницы сайта: из них — разделы и новые адреса вложенных */
  pages: readonly { slug: string; title: string; publishedAt: string | null }[]
  onClose: () => void
  /**
   * Адреса сменились. Закрыть окно, сбросить кеш (refreshAfterMove) и перевести фокус — дело экрана:
   * редактору сначала нужно уйти со старого адреса, иначе он запросит страницу, которой уже нет
   */
  onMoved: (moves: readonly PageMove[]) => void | Promise<void>
}

const fieldOrder = ['parent', 'segment']

/**
 * «Раздел и адрес»: перенос страницы со всеми вложенными. Что сменится, видно до нажатия — расчёт
 * тот же, что у API. На сайте всё меняется сразу, без «Опубликовать», поэтому окно об этом говорит
 */
export function PageAddressDialog({
  siteId,
  page,
  pages: listed,
  onClose,
  onMoved,
}: PageAddressDialogProps) {
  // Страницы — какими были при открытии: сразу после переноса список обновится раньше, чем окно
  // закроется, и страницы со старым адресом в нём уже не будет. Чужие изменения ловит API
  const [pages] = useState(listed)
  const formId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const sectionRef = useRef<HTMLSelectElement>(null)
  const [parent, setParent] = useState(parentPageSlug(page.slug))
  const [segment, setSegment] = useState(pageSegment(page.slug))
  const [formError, setFormError] = useState<string>()

  const target = { parent, segment }
  const checkedSegment = PageSegment.safeParse(segment)
  const segmentError = checkedSegment.error?.issues[0]?.message
  const form = useFormErrors(segmentError === undefined ? {} : { segment: segmentError })
  const plan = checkedSegment.success ? planPageMove(pages, page.slug, target) : undefined
  const moves = plan?.ok ? plan.moves : []
  // Кнопка молчит, только пока адрес прежний: при ошибке в поле нажатие её покажет
  const unchanged = plan?.ok === true && moves.length === 0

  const move = useMutation({
    mutationFn: () => requestPageMove(siteId, page.slug, target),
    onSuccess: (result) => onMoved(result.moves),
    onError: (error) => {
      const issues = error instanceof ApiRequestError ? issueFieldErrors(error.issues) : {}
      const field = firstInvalidField(fieldOrder, issues)
      if (field === undefined) return setFormError(messageOf(error))
      form.showServerErrors(issues)
      focusField(formRef.current, field)
    },
  })

  // Список страниц в браузере мог устареть, а про постоянные адреса документов он не знает вовсе:
  // спрашиваем API, пока человек выбирает, а не после «Сменить адрес»
  const targetKey = JSON.stringify(target)
  const settled = useDebouncedValue(targetKey, 300) === targetKey
  const check = useQuery({
    queryKey: [...queryKeys.page(siteId, page.slug), 'move', targetKey],
    queryFn: () => checkPageMove(siteId, page.slug, target),
    enabled: moves.length > 0 && settled && !move.isPending,
    gcTime: 0,
    retry: false,
  })
  // Обрыв связи здесь молчит: о нём скажет сам перенос
  const refusal = check.error instanceof ApiRequestError ? check.error : undefined

  const problem = plan && !plan.ok ? plan : undefined
  const refused = refusal ? issueFieldErrors(refusal.issues) : {}
  const errors = {
    ...(problem?.field && { [problem.field]: problem.message }),
    ...refused,
    ...form.errors,
  }
  const alert =
    formError ??
    (problem && !problem.field ? problem.message : undefined) ??
    (refusal && Object.keys(refused).length === 0 ? refusal.message : undefined)

  function change(apply: () => void, field: string) {
    apply()
    setFormError(undefined)
    form.clearServerError(field)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (move.isPending) return
    form.attempt()
    const field = segmentError === undefined ? firstInvalidField(fieldOrder, errors) : 'segment'
    if (field !== undefined) return focusField(formRef.current, field)
    if (moves.length === 0 || refusal) return
    setFormError(undefined)
    move.mutate()
  }

  const live = new Set(pages.flatMap((item) => (item.publishedAt === null ? [] : [item.slug])))
  const rebuild = rebuildNote(page.slug, moves, live)
  const title = movesTitle(moves.length)
  const shown = moves.length > 0 && !refusal

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Раздел и адрес: «${page.title}»`}
      size="form"
      initialFocus={sectionRef}
      footer={
        <>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={move.isPending}
            aria-disabled={unchanged || refusal !== undefined || undefined}
            title={unchanged ? 'Адрес пока прежний' : undefined}
          >
            Сменить адрес
          </Button>
          <Button onClick={onClose}>Отмена</Button>
        </>
      }
    >
      <form id={formId} ref={formRef} className={styles.form} onSubmit={submit} noValidate>
        <Select
          ref={sectionRef}
          label="Раздел"
          name="parent"
          value={parent ?? ''}
          onChange={(event) => {
            const { value } = event.target
            change(() => setParent(value === '' ? null : value), 'parent')
          }}
          error={errors.parent}
        >
          {sectionOptions(pages, page.slug).map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <TextInput
          label="Адрес"
          name="segment"
          mono
          prefix={parent === null ? '/' : `${pagePath(parent)}/`}
          value={segment}
          onChange={(event) => {
            const { value } = event.target
            change(() => setSegment(value), 'segment')
          }}
          error={errors.segment}
        />
        {/* Диктор слышит только число адресов: весь список на каждую букву он бы не дочитал */}
        <p className="visually-hidden" role="status">
          {shown ? title : ''}
        </p>
      </form>

      {shown && (
        <>
          <div className={styles.changes}>
            <p className={styles.changesTitle}>{title}</p>
            <AddressMoves moves={moves} label={title} />
          </div>
          <InlineAlert tone="info" icon={false}>
            Ссылки в меню и на страницах обновятся сами.
            {rebuild && ' Со старых адресов посетители попадут на новые.'}
          </InlineAlert>
          {rebuild && <p className={mutedClassName}>{rebuild}</p>}
        </>
      )}
      {alert && <InlineAlert tone="danger">{alert}</InlineAlert>}
    </Dialog>
  )
}
