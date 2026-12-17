import {
  CUSTOM_FILTERS,
  type CustomBlockProblem,
  canCompileScripts,
  customBlockProblems,
  customBlockScriptFile,
} from '@averra/blocks/custom-engine'
import {
  BLOCK_CATEGORIES,
  type BlockCategory,
  blocks as builtinBlocks,
  CustomBlockDraft,
  type CustomBlockDraftInput,
  type CustomFieldInput,
  customBlockProps,
  customBlockType,
  demoPage,
  exampleIssues,
  PageContent,
} from '@averra/schema'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import type { InferResponseType } from 'hono/client'
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { z } from 'zod'
import { api } from '../api'
import { blockStatus, publishNotice } from '../custom-blocks/custom-block-format'
import { FieldsBuilder } from '../custom-blocks/FieldsBuilder'
import {
  CodeProblems,
  CodeProblemsNote,
  codeMarks,
  focusCodeProblems,
  selectCodeLine,
} from '../editor/CodeProblems'
import { DraftActionBar } from '../editor/DraftActionBar'
import { keepEditedDuringSave } from '../editor/draft-state'
import {
  type Device,
  DeviceSwitch,
  initialDevice,
  Preview,
  PreviewSkeleton,
} from '../editor/Preview'
import { SandboxPreview } from '../editor/SandboxPreview'
import {
  draftChangedNotice,
  freshLoadedNotice,
  isDraftChanged,
  useDraftActions,
} from '../editor/use-draft-save'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { zodFieldErrors } from '../forms/field-errors'
import type { JsonSchema } from '../forms/json-schema'
import { type FieldProps, SchemaForm, type Widgets } from '../forms/SchemaForm'
import { sampleChrome } from '../header/site-chrome'
import { ImageField } from '../media/ImageField'
import { mediaMapOf } from '../media/media-format'
import { formatDateTime } from '../pages-format'
import {
  customBlockQuery,
  customBlockRevisionsQuery,
  mediaQuery,
  queryKeys,
  siteQuery,
} from '../queries'
import { UnsavedChangesGuard, useReportUnsaved } from '../seo/unsaved'
import { Button, iconButtonClassName } from '../ui/Button'
import { CodeEditor } from '../ui/CodeEditor'
import { useConfirm } from '../ui/Confirm'
import { Disclosure } from '../ui/Disclosure'
import { Select, TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { monoClassName, Screen } from '../ui/Screen'
import { StatusPill } from '../ui/StatusPill'
import { Switch } from '../ui/Switch'
import { Tabs } from '../ui/Tabs'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import styles from './CustomBlockScreen.module.scss'

const route = getRouteApi('/_app/blocks/$key')

type Part = 'basics' | 'fields' | 'template' | 'css' | 'script' | 'example' | 'history'
type BlockGet = (typeof api.sites)[':siteId']['custom-blocks'][':key']['$get']
/** Свой блок, как его отдаёт API: черновик, опубликованное, замечания и где стоит */
type View = InferResponseType<BlockGet, 200>

/** Экран своего блока: настройки, поля, шаблон, CSS, пример и живой предпросмотр */
export function CustomBlockScreen() {
  const { key } = route.useParams()
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: view } = useSuspenseQuery(customBlockQuery(siteId, key))
  usePageTitle(view.draft?.title ?? key, site.name)
  return (
    <Screen layout="wide">
      <UnsavedChangesGuard>
        <CustomBlockEditor key={key} siteId={siteId} theme={site.theme} view={view} />
      </UnsavedChangesGuard>
    </Screen>
  )
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function CustomBlockEditor({
  siteId,
  theme,
  view,
}: {
  siteId: string
  theme: Parameters<typeof Preview>[0]['theme']
  view: View
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [form, setForm] = useState<CustomBlockDraftInput>(
    () => (view.draft ?? view.published ?? { key: view.key }) as CustomBlockDraftInput,
  )
  const [saved, setSaved] = useState<unknown>(view.draft)
  const [checked, setChecked] = useState(view.problems ?? [])
  const [published, setPublished] = useState(view.published !== null)
  const [unpublished, setUnpublished] = useState(view.unpublished)
  // Версия черновика, на котором стоят правки формы (draft-version.ts). Ref: возврат из истории и
  // сохранение берут её в момент запроса
  const version = useRef(view.version)
  const [reloading, setReloading] = useState(false)
  // Название и ключ человек уже ввёл в окне создания: следующее дело — поля, а не «Основное»
  const [part, setPart] = useState<Part>('fields')
  const templateRef = useRef<HTMLTextAreaElement>(null)
  const cssRef = useRef<HTMLTextAreaElement>(null)
  const scriptRef = useRef<HTMLTextAreaElement>(null)
  const problemsId = useId()
  const [requestedProblem, setRequestedProblem] = useState<CustomBlockProblem>()
  useEffect(() => {
    if (!requestedProblem) return
    if (requestedProblem.line !== undefined) {
      const editors = {
        template: templateRef,
        css: cssRef,
        script: scriptRef,
        fields: null,
        example: null,
      }
      selectCodeLine(editors[requestedProblem.part]?.current, requestedProblem.line, false)
    }
    focusCodeProblems(problemsId)
    setRequestedProblem(undefined)
  }, [requestedProblem, problemsId])

  // Разбор — по значению формы, а не на каждую перерисовку: иначе draft новый каждый раз, и
  // замечания с предпросмотром пересчитывались бы без правок
  const parsed = useMemo(() => CustomBlockDraft.safeParse(form), [form])
  const structureErrors = zodFieldErrors(parsed.error)
  const draft = parsed.success ? parsed.data : null
  // Замечания и предпросмотр — с отставанием от набора: разбор Liquid, пробный рендер и сборка CSS
  // не должны тормозить ввод на тяжёлом шаблоне. Сохраняется всегда свежий draft
  const deferredDraft = useDeferredValue(draft)
  const unsaved = !same(form, saved)
  // CSP админки может запретить разбор JS. Серверная ошибка относится к сохранённому коду.
  const problems = useMemo(() => {
    const local = deferredDraft ? customBlockProblems(deferredDraft) : []
    if (canCompileScripts() || unsaved) return local
    return [
      ...local,
      ...checked.filter(({ part, level }) => part === 'script' && level === 'error'),
    ]
  }, [checked, deferredDraft, unsaved])
  const errorCount = problems.filter((problem) => problem.level === 'error').length
  useReportUnsaved(unsaved)

  // Пока определение не проходит схему, предпросмотр показывает последнее целое
  const lastGood = useRef(deferredDraft)
  if (deferredDraft) lastGood.current = deferredDraft
  const shown = deferredDraft ?? lastGood.current

  const change = (next: Partial<CustomBlockDraftInput>) => {
    setForm((current) => ({ ...current, ...next }))
    actions.clear()
  }

  const blockApi = api.sites[':siteId']['custom-blocks'][':key']
  const param = { siteId, key: view.key }
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.customBlocks(siteId), exact: true }),
      queryClient.invalidateQueries({ queryKey: queryKeys.customBlockRevisions(siteId, view.key) }),
    ])

  // Форма, которую отправили: поля, набранные во время запроса, ответ не перезапишет
  const sent = useRef(form)

  const actions = useDraftActions({
    unsaved,
    unpublished,
    prepare(action) {
      sent.current = form
      if (draft) return { ok: true, body: draft }
      // Без правок черновик из сохранённого уже не проходит схему: сохранять нечего, сказать надо
      if (action === 'publish' && !unsaved) {
        return {
          ok: false,
          notice: { tone: 'danger', text: 'Черновик не подходит под схему: сохраните его заново' },
        }
      }
      return {
        ok: false,
        notice: { tone: 'danger', text: 'Не сохранить: поправьте отмеченные настройки полей' },
        focus: () => setPart(parsed.error?.issues[0]?.path[0] === 'fields' ? 'fields' : 'basics'),
      }
    },
    async saveRequest(body) {
      const res = await blockApi.$put({ param, query: { version: version.current }, json: body })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    async fresh() {
      const res = await blockApi.$get({ param })
      if (res.status !== 200) throw await apiRequestError(res)
      const next = await res.json()
      return {
        body: next.draft as CustomBlockDraft,
        adoptVersion: () => {
          version.current = next.version
        },
      }
    },
    // Тип ответа API шире схемы, но черновик тот же: его записала эта схема
    savedBody: (saved) => saved.draft as CustomBlockDraft,
    // Публикуется черновик, который человек видел: если его поменял токен MCP, API ответит 409
    async publishRequest(seen) {
      const res = await blockApi.publish.$post({ param, json: { draft: seen } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    async onSaved(result) {
      accept(result, true)
      await refresh()
    },
    async onPublished(result) {
      accept(result, true)
      await refresh()
    },
    savedNotice: {
      tone: 'success',
      text: 'Черновик сохранён. На сайт он попадёт после публикации',
    },
    publishedNotice: (seen, result) => publishNotice(seen.placement, result),
    async onFailure(error, action) {
      // При сохранении правки в форме — их свежий черновик не заменяет: человек решает сам
      if (action !== 'publish') return isDraftChanged(error) ? draftChangedNotice(error) : undefined
      if (error instanceof ApiRequestError && error.status === 409) {
        await reload()
        return { conflict: true, notice: { tone: 'warning', text: messageOf(error) } }
      }
      const issues = error instanceof ApiRequestError ? error.issues : []
      const list = issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')
      return {
        conflict: false,
        notice: { tone: 'danger', text: `Не опубликовано: ${list || messageOf(error)}` },
      }
    },
  })
  const confirm = useConfirm()
  const remove = useMutation({
    mutationFn: async () => {
      const res = await blockApi.$delete({ param })
      if (res.status !== 204) throw await apiRequestError(res)
    },
  })

  // Ответ сохранения или публикации — keepEdits: набранное за время запроса остаётся. Свежий
  // черновик (конфликт, возврат версии) заменяет форму целиком
  const accept = (next: View, keepEdits = false) => {
    const nextForm = next.draft as CustomBlockDraftInput
    setSaved(next.draft)
    setForm((current) =>
      keepEdits ? keepEditedDuringSave(sent.current, current, nextForm) : nextForm,
    )
    setPublished(next.published !== null)
    setUnpublished(next.unpublished)
    setChecked(next.problems ?? [])
    version.current = next.version
    queryClient.setQueryData(queryKeys.customBlock(siteId, view.key), next)
  }

  // Черновик поменяли со стороны (токен MCP): показываем свежий, публиковать его человек решит сам
  async function reload() {
    setReloading(true)
    try {
      const res = await blockApi.$get({ param })
      if (res.status === 200) accept(await res.json())
      await refresh()
      return res.status === 200
    } finally {
      setReloading(false)
    }
  }

  async function onDelete() {
    const yes = await confirm({
      title: `Удалить свой блок «${form.title}»?`,
      description: 'Историю его публикаций тоже. Вернуть его не получится.',
      confirmLabel: 'Удалить блок',
      cancelLabel: 'Оставить',
    })
    if (!yes) return
    try {
      await remove.mutateAsync()
      await queryClient.invalidateQueries({ queryKey: queryKeys.customBlocks(siteId) })
      await navigate({ to: '/blocks' })
    } catch (error) {
      actions.notify({ tone: 'danger', text: `Не удалось удалить: ${messageOf(error)}` })
    }
  }

  const showProblems = () => {
    const problem = problems.find((item) => item.level === 'error')
    if (!problem) return
    setPart(problem.part)
    setRequestedProblem(problem)
  }

  const byPart = (target: CustomBlockProblem['part']) =>
    problems.filter((problem) => problem.part === target)
  const count = (target: CustomBlockProblem['part']) =>
    byPart(target).filter((problem) => problem.level === 'error').length || undefined
  const structureCount = (prefix: string) =>
    Object.keys(structureErrors).filter((path) => path.startsWith(prefix)).length || undefined

  const status = blockStatus({ published, unpublished, unsaved })
  // Шапку и подвал на страницу не ставят: вместо типа на странице — место
  const placement = (view.draft ?? view.published)?.placement ?? 'block'

  return (
    <>
      <PageHeader
        eyebrow="Свой блок"
        title={form.title || view.key}
        back={
          <Link
            to="/blocks"
            className={iconButtonClassName({ variant: 'secondary' })}
            aria-label="К своим блокам"
            title="К своим блокам"
          >
            <Icon name="chevron-left" />
          </Link>
        }
        meta={
          <>
            {placement === 'block' ? (
              <span className={monoClassName}>{customBlockType(view.key)}</span>
            ) : (
              <span>
                <Link to="/header">Шапка и подвал</Link>
                {' → '}
                {placement === 'header' ? 'Вид шапки' : 'Вид подвала'}
              </span>
            )}{' '}
            <StatusPill tone={status.tone} appearance="dot">
              {status.text}
            </StatusPill>
          </>
        }
        actions={
          <Button
            icon="trash"
            variant="quiet"
            loading={remove.isPending}
            onClick={() => void onDelete()}
          >
            Удалить
          </Button>
        }
      />
      {view.usage.length > 0 && (
        <p className={styles.usage}>
          Стоит на страницах: {view.usage.map((page) => `«${page.title}»`).join(', ')}
        </p>
      )}
      <div className={styles.layout}>
        <div className={styles.settings}>
          <Tabs
            label="Части блока"
            value={part}
            onChange={setPart}
            panelFocusable={false}
            items={[
              { id: 'basics', label: 'Основное', count: structureCount('title') },
              { id: 'fields', label: 'Поля', count: structureCount('fields') },
              { id: 'template', label: 'Шаблон', count: count('template') },
              { id: 'css', label: 'CSS', count: count('css') },
              { id: 'script', label: 'Скрипт', count: count('script') },
              { id: 'example', label: 'Пример', count: count('example') },
              { id: 'history', label: 'История' },
            ]}
          >
            {part === 'basics' && <Basics form={form} errors={structureErrors} onChange={change} />}
            {part === 'fields' && (
              <div className={styles.panel}>
                <p className={styles.note}>
                  {placement === 'block'
                    ? 'Поля видит редактор страницы.'
                    : 'Поля — тексты своего вида в «Шапка и подвал»; меню, кнопка, логотип и «Организация» приходят данными site.'}{' '}
                  Ключ поля — имя переменной в шаблоне.
                </p>
                <FieldsBuilder
                  fields={(form.fields ?? []) as CustomFieldInput[]}
                  onChange={(fields) => change({ fields })}
                  errors={structureErrors}
                  path="fields"
                  place={placement !== 'block'}
                />
              </div>
            )}
            {part === 'template' && (
              <div className={styles.panel}>
                <CodeEditor
                  label="Шаблон Liquid"
                  hint="HTML блока: {{ поле }} выводит значение (оно экранировано), {% for %} и {% if %} — циклы и условия. Без script и обработчиков on…"
                  language="liquid"
                  value={form.template ?? ''}
                  onChange={(template) => change({ template })}
                  marks={codeMarks(byPart('template'))}
                  textareaRef={templateRef}
                />
                <CodeProblems
                  id={problemsId}
                  problems={byPart('template')}
                  onJump={(line) => selectCodeLine(templateRef.current, line)}
                />
                <Cheatsheet fields={draft?.fields ?? []} place={placement !== 'block'} />
              </div>
            )}
            {part === 'css' && (
              <div className={styles.panel}>
                <CodeEditor
                  label="CSS блока"
                  hint="Каждое правило — только внутри блока, :scope — сам блок. Цвета и шрифты — переменными темы: var(--color-text), var(--font-heading)"
                  language="css"
                  value={form.css ?? ''}
                  onChange={(css) => change({ css })}
                  marks={codeMarks(byPart('css'))}
                  textareaRef={cssRef}
                />
                <CodeProblems
                  id={problemsId}
                  problems={byPart('css')}
                  onJump={(line) => selectCodeLine(cssRef.current, line)}
                />
              </div>
            )}
            {part === 'script' && (
              <div className={styles.panel}>
                <CodeEditor
                  label="Скрипт блока"
                  hint="Необязательно. Улучшение поверх рабочего HTML: без скрипта блок обязан работать. blocks — корни этих блоков на странице; код выполняется один раз после загрузки страницы, без import"
                  language="js"
                  value={form.script ?? ''}
                  onChange={(script) => change({ script })}
                  marks={codeMarks(byPart('script'))}
                  textareaRef={scriptRef}
                />
                <CodeProblems
                  id={problemsId}
                  problems={byPart('script')}
                  onJump={(line) => selectCodeLine(scriptRef.current, line)}
                />
                <p className={styles.note}>
                  Скрипт подключается файлом только на страницах с этим блоком. Проверить его можно
                  в предпросмотре: «Выполнять скрипт» — страница в изолированной рамке, без доступа
                  к админке.
                </p>
              </div>
            )}
            {part === 'example' && (
              <ExamplePanel siteId={siteId} draft={draft} form={form} onChange={change} />
            )}
            {(part === 'fields' || part === 'example') && byPart(part).length > 0 && (
              <CodeProblems id={problemsId} problems={byPart(part)} />
            )}
            {part === 'history' && (
              <HistoryPanel
                siteId={siteId}
                blockKey={view.key}
                unsaved={unsaved}
                version={() => version.current}
                onRestored={(next) => {
                  accept(next)
                  actions.notify({
                    tone: 'success',
                    text: 'Версия возвращена в черновик. На сайт она попадёт после публикации',
                  })
                }}
              />
            )}
          </Tabs>

          <div className={styles.actions}>
            <DraftActionBar
              draft={actions}
              loadingFresh={reloading}
              onLoadFresh={async () => {
                try {
                  if (await reload()) {
                    actions.clear()
                    actions.notify(freshLoadedNotice)
                  }
                } catch (error) {
                  actions.notify({
                    tone: 'danger',
                    text: `Не удалось загрузить: ${messageOf(error)}`,
                  })
                }
              }}
              note={
                errorCount > 0 && (
                  <CodeProblemsNote count={errorCount} listId={problemsId} onShow={showProblems} />
                )
              }
            />
          </div>
        </div>
        <BlockPreview siteId={siteId} theme={theme} draft={shown} />
      </div>
    </>
  )
}

const categories = Object.entries(BLOCK_CATEGORIES) as [BlockCategory, string][]

/** Название и описание, для блока страницы — ещё и настройки карточки в каталоге */
function Basics({
  form,
  errors,
  onChange,
}: {
  form: CustomBlockDraftInput
  errors: Readonly<Partial<Record<string, string>>>
  onChange: (next: Partial<CustomBlockDraftInput>) => void
}) {
  const pageBlock = (form.placement ?? 'block') === 'block'
  return (
    <div className={styles.panel}>
      <TextInput
        label="Название"
        hint={
          pageBlock
            ? 'Так блок называется в каталоге редактора'
            : 'Так вид называется в списке на экране «Шапка и подвал»'
        }
        value={form.title ?? ''}
        maxChars={60}
        error={errors.title}
        onChange={(event) => onChange({ title: event.target.value })}
      />
      <TextInput
        label="Описание одной фразой"
        hint={
          pageBlock
            ? 'Чем блок полезен: его видят каталог и нейронка в MCP'
            : 'Чем этот вид отличается от других'
        }
        value={form.description ?? ''}
        maxChars={160}
        error={errors.description}
        onChange={(event) => onChange({ description: event.target.value })}
      />
      {pageBlock && (
        <>
          <Select
            label="Раздел каталога"
            hint="Где блок обычно стоит на странице. В каталоге он ещё и в разделе «Свои»"
            value={form.category ?? 'about'}
            onChange={(event) => {
              const category = categories.find(([id]) => id === event.target.value)?.[0]
              if (category) onChange({ category })
            }}
          >
            {categories.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </Select>
          <Select
            label="Набросок в каталоге"
            hint="Рисунок карточки в «Добавить блок»: как у похожего встроенного блока"
            value={form.sketch ?? ''}
            onChange={(event) => {
              const sketch = builtinBlocks.find((block) => block.type === event.target.value)?.type
              onChange({ sketch })
            }}
          >
            <option value="">Общий набросок своего блока</option>
            {builtinBlocks.map((block) => (
              <option key={block.type} value={block.type}>
                Как «{block.title}»
              </option>
            ))}
          </Select>
        </>
      )}
    </div>
  )
}

/** Пример данных — той же формой, что у редактора страницы: с ним блок встаёт на страницу */
function ExamplePanel({
  siteId,
  draft,
  form,
  onChange,
}: {
  siteId: string
  draft: CustomBlockDraft | null
  form: CustomBlockDraftInput
  onChange: (next: Partial<CustomBlockDraftInput>) => void
}) {
  const widgets = useMemo<Widgets>(
    () => ({ image: (props: FieldProps) => <ImageField {...props} siteId={siteId} /> }),
    [siteId],
  )
  const schema = useMemo(
    () =>
      draft
        ? (z.toJSONSchema(customBlockProps(draft.fields), { io: 'input' }) as JsonSchema)
        : undefined,
    [draft],
  )
  if (!draft || !schema) {
    return (
      <InlineAlert tone="warning">
        Пример заполняется по полям блока: сначала поправьте ошибки во вкладке «Поля».
      </InlineAlert>
    )
  }
  const errors = Object.fromEntries(
    exampleIssues(draft).map((issue) => [issue.path.replace(/^example\.?/, ''), issue.message]),
  )
  return (
    <div className={styles.panel}>
      <p className={styles.note}>
        С этими данными блок встаёт на страницу из каталога, их же видят предпросмотр и нейронка в
        MCP. Цифр и фактов не выдумывайте: заглушки — в квадратных скобках.
      </p>
      <SchemaForm
        schema={schema}
        value={(form.example ?? {}) as Record<string, unknown>}
        errors={errors}
        onChange={(example) => onChange({ example })}
        widgets={widgets}
      />
    </div>
  )
}

/** Шпаргалка: переменные блока и свои фильтры */
function Cheatsheet({
  fields,
  place,
}: {
  fields: readonly CustomFieldInput[]
  /** Своя шапка или подвал: в шаблоне ещё данные сайта site и page */
  place: boolean
}) {
  const lines = fields.map((field) =>
    field.type === 'repeater'
      ? `{% for item in ${field.name} %} {{ item.${'fields' in field ? (field.fields[0]?.name ?? 'поле') : 'поле'} }} {% endfor %}`
      : field.type === 'image'
        ? `{{ ${field.name} | image: '100vw' }}`
        : field.type === 'link'
          ? `<a href="{{ ${field.name} | link }}">{{ ${field.name}.label }}</a>`
          : field.type === 'textarea'
            ? `{{ ${field.name} | paragraphs }}`
            : `{{ ${field.name} }}`,
  )
  return (
    <Disclosure className={styles.cheatsheet} summary="Переменные и фильтры">
      <ul className={styles.code}>
        {lines.map((line, index) => (
          <li key={index} className={monoClassName}>
            {line}
          </li>
        ))}
        <li className={monoClassName}>{'{{ block.id }}'} — id блока на странице (якорь)</li>
        {place &&
          PLACE_LINES.map((line) => (
            <li key={line} className={monoClassName}>
              {line}
            </li>
          ))}
      </ul>
      <p className={styles.note}>
        Свои фильтры: {CUSTOM_FILTERS.join(', ')}. image — адаптивная картинка с alt из поля, link —
        безопасная ссылка, paragraphs и newline_to_br — абзацы и переносы строк, accent — слова в
        *звёздочках* в {'<em>'}. Подробнее — в документации, «Свои блоки».
      </p>
    </Disclosure>
  )
}

/** Данные сайта в шаблоне шапки и подвала: ссылки готовые, пустое — nil */
const PLACE_LINES = [
  '{% for item in site.menu %} {{ item.href }} {{ item.label }} {{ item.current }} {{ item.new_tab }} {% endfor %}',
  '{{ site.button.href }} {{ site.button.label }}',
  "{{ site.logo.image | image: '160px' }} {{ site.logo.mark }} {{ site.logo.text }}",
  '{{ site.name }} {{ site.home }} {{ site.copyright }}',
  '{{ site.organization.phone }} {{ site.organization.phone_href }} {{ site.organization.email }} {{ site.organization.address }}',
  '{{ site.legal.policy_href }} {{ site.legal.consent_href }}',
  '{% if page.short %} — служебная страница: меню и кнопки нет',
]

/** История публикаций: вернуть версию в черновик */
function HistoryPanel({
  siteId,
  blockKey,
  unsaved,
  version,
  onRestored,
}: {
  siteId: string
  blockKey: string
  unsaved: boolean
  /** Версия черновика на экране: черновик, сохранённый в другом месте, возврат не затрёт */
  version: () => string
  onRestored: (view: View) => void
}) {
  const { data, error, isPending } = useQuery(customBlockRevisionsQuery(siteId, blockKey))
  const confirm = useConfirm()
  const restore = useMutation({
    mutationFn: async (revisionId: string) => {
      const res = await api.sites[':siteId']['custom-blocks'][':key'].revisions[
        ':revisionId'
      ].restore.$post({
        param: { siteId, key: blockKey, revisionId },
        query: { version: version() },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })
  if (isPending) return <p role="status">Загружаем историю…</p>
  if (error) return <InlineAlert tone="danger">{messageOf(error)}</InlineAlert>
  if (data.length === 0) {
    return <p className={styles.note}>Блок ещё не публиковали: истории нет.</p>
  }
  return (
    <div className={styles.panel}>
      {restore.error && <InlineAlert tone="danger">{messageOf(restore.error)}</InlineAlert>}
      <ol className={styles.revisions}>
        {data.map((revision, index) => (
          <li key={revision.id} className={styles.revision}>
            <span>
              Версия {revision.version} · {formatDateTime(revision.publishedAt)}
              {revision.author && ` · ${revision.author}`}
              {index === 0 && ' · на сайте'}
            </span>
            <Button
              size="small"
              loading={restore.isPending && restore.variables === revision.id}
              onClick={async () => {
                const yes =
                  !unsaved ||
                  (await confirm({
                    title: 'Вернуть версию?',
                    description: 'Несохранённые правки пропадут.',
                    confirmLabel: 'Вернуть версию',
                    cancelLabel: 'Оставить правки',
                  }))
                if (yes) void restore.mutateAsync(revision.id).then(onRestored)
              }}
            >
              Вернуть в черновик
            </Button>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Живой предпросмотр: блок с примером данных на настоящем рендере, в теме сайта */
function BlockPreview({
  siteId,
  theme,
  draft,
}: {
  siteId: string
  theme: Parameters<typeof Preview>[0]['theme']
  draft: CustomBlockDraft | null
}) {
  // Как в редакторе, «Теме» и «Шапке»: десктоп, на узком экране — телефон
  const [device, setDevice] = useState<Device>(initialDevice)
  const library = useQuery(mediaQuery(siteId))
  const media = useMemo(() => mediaMapOf(library.data?.items ?? []), [library.data])
  const siteName = useSuspenseQuery(siteQuery(siteId)).data.name
  // Шапка и подвал рисуются на странице-примере, с образцом данных сайта; блок — один, с примером
  const place = draft !== null && draft.placement !== 'block'
  const content = useMemo(
    () =>
      PageContent.parse(
        place
          ? demoPage
          : {
              blocks: draft
                ? [{ id: 'preview', type: customBlockType(draft.key), props: draft.example }]
                : [],
            },
      ),
    [draft, place],
  )
  const definitions = useMemo(() => (draft ? { [draft.key]: draft } : {}), [draft])
  const chrome = useMemo(
    () => (draft && place ? sampleChrome(draft, content, media, siteName) : null),
    [draft, place, content, media, siteName],
  )
  // Свой скрипт выполняется только по просьбе и только в изолированной рамке (SandboxPreview)
  const [runScript, setRunScript] = useState(false)
  const scripts = useMemo(
    () =>
      draft && draft.script.trim() !== ''
        ? [{ label: draft.key, file: customBlockScriptFile(draft.key, draft.script) }]
        : [],
    [draft],
  )
  return (
    <section aria-label="Предпросмотр блока" className={styles.preview}>
      <div className={styles.previewBar}>
        <p className={styles.note}>
          {place
            ? 'Образец сайта: меню, кнопка, «Организация» и документы — в теме сайта, правки видны сразу'
            : 'Пример данных в теме сайта — правки видны сразу'}
        </p>
        <DeviceSwitch value={device} onChange={setDevice} />
      </div>
      <Switch
        label="Выполнять скрипт"
        hint="Блок в изолированной рамке: скрипту недоступны вход в админку и её данные, рамку на чужой адрес браузер не пускает. Скрипт в рамке может передать введённое в ней наружу (WebRTC, CSP это не закрывает): не вводите в предпросмотре пароли и личные данные, черновик от ИИ сначала прочитайте. Шрифты темы там могут замениться системными"
        checked={runScript}
        onChange={(event) => setRunScript(event.currentTarget.checked)}
      />
      <div className={styles.frame}>
        {library.isPending ? (
          <PreviewSkeleton device={device} />
        ) : runScript ? (
          <SandboxPreview
            title="Предпросмотр своего блока со скриптом"
            content={content}
            theme={theme}
            media={media}
            device={device}
            customBlocks={definitions}
            scripts={scripts}
            before={chrome?.before}
            extra={chrome?.extra}
            placeKeys={chrome?.placeKeys}
          />
        ) : (
          <Preview
            title="Предпросмотр своего блока"
            content={content}
            theme={theme}
            media={media}
            device={device}
            selectedId={null}
            customBlocks={definitions}
            before={chrome?.before}
            extra={chrome?.extra}
            placeKeys={chrome?.placeKeys}
            scrollToEnd={draft?.placement === 'footer' ? JSON.stringify(draft) : undefined}
          />
        )}
      </div>
    </section>
  )
}
