import type { MailTemplateText } from '@averra/schema'
import { useRef, useState } from 'react'
import { isDraftChanged, useLostSaveRetry } from '../editor/use-draft-save'
import { type ApiIssue, ApiRequestError, messageOf } from '../errors'
import { formatDateTime } from '../pages-format'
import type { changeMailTemplate, EditableMailTemplate } from '../queries'
import { useReportUnsaved } from '../seo/unsaved'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { Disclosure } from '../ui/Disclosure'
import { TextInput } from '../ui/Field'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { InlineAlert } from '../ui/InlineAlert'
import { LongTextField } from '../ui/LongTextField'
import styles from './MailTemplateEditor.module.scss'

type Action = Parameters<typeof changeMailTemplate>[2]
type Preview = { subject: string; html: string; text: string }

/** Текст в редакторе: черновик, а нет его — опубликованный или стандартный */
const textOf = (template: EditableMailTemplate) =>
  template.draft ?? template.published ?? template.defaultText

export function MailTemplateEditor({
  template,
  onAction,
  onReload,
}: {
  template: EditableMailTemplate
  /**
   * Действие с текстом. version — версия черновика, на котором стоит редактор (draft-version.ts).
   * Ответ — предпросмотр или новая версия черновика
   */
  onAction: (
    action: Action,
    text: MailTemplateText,
    version: string,
  ) => Promise<
    | Preview
    | ({ version: string } & Partial<
        Pick<EditableMailTemplate, 'published' | 'publishedBy' | 'publishedAt'>
      >)
    | null
  >
  /** Свежий шаблон с сервера: после 409 «черновик изменили» — «Загрузить свежую версию» */
  onReload?: () => Promise<EditableMailTemplate | undefined>
}) {
  const [state, setState] = useState(template)
  const [text, setText] = useState<MailTemplateText>(textOf(template))
  const [baseline, setBaseline] = useState(text)
  // Версия черновика, на котором стоят правки: её сверяют сохранение и публикация
  const version = useRef(template.version)
  const [preview, setPreview] = useState<Preview>()
  const [issues, setIssues] = useState<readonly ApiIssue[]>([])
  const [notice, setNotice] = useState<{ error: boolean; text: string }>()
  // Черновик изменили в другом месте: рядом с ошибкой — «Загрузить свежую версию»
  const [stale, setStale] = useState(false)
  const [pending, setPending] = useState<Action | 'reload'>()
  const body = useRef<HTMLTextAreaElement>(null)
  const subject = useRef<HTMLInputElement>(null)
  const confirm = useConfirm()
  const retry = useLostSaveRetry()
  useReportUnsaved(JSON.stringify(text) !== JSON.stringify(baseline))

  async function run(action: Action) {
    if (pending) return
    if (
      action === 'reset' &&
      (state.draft || state.published) &&
      !(await confirm({
        title: 'Вернуть стандартный текст?',
        description: 'Свой текст и черновик будут удалены.',
        confirmLabel: 'Вернуть стандартный текст',
      }))
    )
      return
    setPending(action)
    setNotice(undefined)
    setStale(false)
    setIssues([])
    try {
      // Ответ на прошлое сохранение черновика мог потеряться: повтор с версией отправленного текста
      const result =
        action === 'draft'
          ? await retry({ draft: text, published: state.published }, (lost) =>
              onAction(action, text, lost ?? version.current),
            )
          : await onAction(action, text, version.current)
      if (result && 'version' in result) version.current = result.version
      if (action === 'preview' && result && 'html' in result) setPreview(result)
      else {
        const discarded = result && 'published' in result ? result : undefined
        const live = discarded ? (discarded.published ?? null) : state.published
        const next =
          action === 'reset'
            ? state.defaultText
            : action === 'discard'
              ? (live ?? state.defaultText)
              : text
        setText(next)
        setBaseline(next)
        setPreview(undefined)
        setState({
          ...state,
          draft: action === 'draft' ? next : null,
          draftUpdatedBy: action === 'draft' ? 'вы' : null,
          draftUpdatedAt: action === 'draft' ? new Date().toISOString() : null,
          published: action === 'publish' ? next : action === 'reset' ? null : live,
          publishedBy: action === 'publish' ? 'вы' : ((discarded ?? state).publishedBy ?? null),
          publishedAt:
            action === 'publish'
              ? new Date().toISOString()
              : ((discarded ?? state).publishedAt ?? null),
        })
        setNotice({
          error: false,
          text:
            action === 'draft'
              ? 'Черновик сохранён'
              : action === 'publish'
                ? 'Текст опубликован'
                : action === 'discard'
                  ? 'Черновик отменён'
                  : 'Возвращён стандартный текст',
        })
      }
    } catch (error) {
      if (error instanceof ApiRequestError) setIssues(error.issues)
      const changed = isDraftChanged(error)
      setStale(changed && onReload !== undefined)
      setNotice({
        error: true,
        text: changed
          ? `${messageOf(error)}. Загрузите свежую версию — правки в форме пропадут, нужное скопируйте заранее`
          : messageOf(error),
      })
    } finally {
      setPending(undefined)
    }
  }

  async function reload() {
    if (!onReload || pending) return
    setPending('reload')
    try {
      const fresh = await onReload()
      if (!fresh) throw new Error('Шаблон письма не найден')
      setState(fresh)
      setText(textOf(fresh))
      setBaseline(textOf(fresh))
      version.current = fresh.version
      setPreview(undefined)
      setIssues([])
      setStale(false)
      setNotice({ error: false, text: 'Загружена свежая версия черновика' })
      // «Загрузить свежую версию» ушла вместе с конфликтом: фокус — на тему, начало правки
      focusAfterRemoval([subject.current])
    } catch (error) {
      setNotice({ error: true, text: `Не удалось загрузить: ${messageOf(error)}` })
    } finally {
      setPending(undefined)
    }
  }

  function insert(name: string, block: boolean) {
    const area = body.current
    const start = area?.selectionStart ?? text.body.length
    const end = area?.selectionEnd ?? start
    const insertion = `${block && start > 0 ? '\n\n' : ''}{${name}}${block ? '\n\n' : ''}`
    setText({ ...text, body: text.body.slice(0, start) + insertion + text.body.slice(end) })
    requestAnimationFrame(() => {
      area?.focus()
      area?.setSelectionRange(start + insertion.length, start + insertion.length)
    })
  }
  const error = (field: string) =>
    issues
      .filter((issue) => issue.path === field)
      .map((issue) => issue.message)
      .join('. ') || undefined

  return (
    <div className={styles.editor}>
      {state.draftUpdatedBy?.startsWith('токен «') ? (
        <InlineAlert tone="warning" title={`Черновик от ИИ: ${state.draftUpdatedBy}`}>
          Проверьте и опубликуйте
          {state.draftUpdatedAt ? ` · ${formatDateTime(state.draftUpdatedAt)}` : ''}.
        </InlineAlert>
      ) : (
        state.draft && (
          <p>
            Черновик: {state.draftUpdatedBy}
            {state.draftUpdatedAt && ` · ${formatDateTime(state.draftUpdatedAt)}`}
          </p>
        )
      )}
      {state.published && (
        <p>
          Опубликовано: {state.publishedBy}
          {state.publishedAt && ` · ${formatDateTime(state.publishedAt)}`}
        </p>
      )}
      <TextInput
        ref={subject}
        disabled={!!pending}
        label="Тема"
        value={text.subject}
        maxChars={200}
        error={error('subject')}
        onChange={(event) => setText({ ...text, subject: event.target.value })}
      />
      <TextInput
        disabled={!!pending}
        label="Строка в списке писем"
        value={text.preheader}
        maxChars={200}
        error={error('preheader')}
        onChange={(event) => setText({ ...text, preheader: event.target.value })}
      />
      <LongTextField
        textareaRef={body}
        disabled={!!pending}
        label="Текст письма"
        value={text.body}
        maxChars={5000}
        error={error('body')}
        hint="Пустая строка разделяет абзацы. > в начале абзаца — пояснение мелким текстом, # — заголовок. Абзац [Текст](https://…) — кнопка. Блок вставляется отдельным абзацем. HTML отображается как текст."
        onChange={(body) => setText({ ...text, body })}
      />
      <fieldset className={styles.insertions}>
        <legend>Подстановки и блоки</legend>
        {template.vars.map(({ name, label }) => (
          <Button
            key={name}
            aria-disabled={!!pending || undefined}
            size="small"
            onClick={() => insert(name, false)}
          >
            Вставить {`{${name}}`} — {label}
          </Button>
        ))}
        {template.blocks.map(({ name, label, required }) => (
          <Button
            key={name}
            aria-disabled={!!pending || undefined}
            size="small"
            onClick={() => insert(name, true)}
          >
            Вставить {`{${name}}`} — {label}
            {required ? ' (обязательный)' : ''}
          </Button>
        ))}
      </fieldset>
      {/* Нажатая — со спиннером, остальные — aria-disabled: обе остаются в фокусе, а не disabled */}
      <div className={styles.actions}>
        <Button
          loading={pending === 'preview'}
          aria-disabled={!!pending || undefined}
          onClick={() => void run('preview')}
        >
          Обновить предпросмотр
        </Button>
        <Button
          loading={pending === 'draft'}
          aria-disabled={!!pending || undefined}
          onClick={() => void run('draft')}
        >
          Сохранить черновик
        </Button>
        <Button
          variant="primary"
          loading={pending === 'publish'}
          aria-disabled={!!pending || undefined}
          onClick={() => void run('publish')}
        >
          Опубликовать
        </Button>
        {state.draft && (
          <Button
            loading={pending === 'discard'}
            aria-disabled={!!pending || undefined}
            onClick={() => void run('discard')}
          >
            Отменить черновик
          </Button>
        )}
        {(state.published || state.draft) && (
          <Button
            loading={pending === 'reset'}
            aria-disabled={!!pending || undefined}
            onClick={() => void run('reset')}
          >
            Вернуть стандартный текст
          </Button>
        )}
      </div>
      {pending && (
        <p role="status">
          {pending === 'preview'
            ? 'Собираю предпросмотр…'
            : pending === 'reload'
              ? 'Загружаю черновик…'
              : 'Сохраняю…'}
        </p>
      )}
      {notice && (
        <InlineAlert
          tone={notice.error ? 'danger' : 'success'}
          live
          action={
            stale ? (
              <Button size="small" loading={pending === 'reload'} onClick={() => void reload()}>
                Загрузить свежую версию
              </Button>
            ) : undefined
          }
        >
          {notice.text}
        </InlineAlert>
      )}
      {preview && (
        <>
          <p>Тема: {preview.subject}</p>
          <iframe
            className={styles.frame}
            title={`Предпросмотр письма «${template.title}»`}
            sandbox=""
            srcDoc={preview.html}
          />
          <Disclosure summary="Текстовая версия">
            <pre className={styles.text}>{preview.text}</pre>
          </Disclosure>
        </>
      )}
    </div>
  )
}
