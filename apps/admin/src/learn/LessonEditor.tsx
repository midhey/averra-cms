import {
  DRAFT_CHANGED_CODE,
  LearnBlock,
  type LearnExerciseSet,
  type LearnLessonAccess,
  type LearnLessonContent,
  LearnLessonDraft,
  learnExerciseSetIssues,
  type Theme,
} from '@averra/schema'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { AddBlockDialog } from '../editor/AddBlockDialog'
import { catalogEntry } from '../editor/catalog'
import { DraftActionBar } from '../editor/DraftActionBar'
import { type EditorBlock, insertBlock, removeBlock, updateBlockProps } from '../editor/draft'
import { stableJson } from '../editor/draft-state'
import { useDraftActions } from '../editor/use-draft-save'
import { type ApiIssue, ApiRequestError, apiRequestError, messageOf } from '../errors'
import { replaceAt } from '../forms/list'
import { SchemaForm } from '../forms/SchemaForm'
import { canManageCourses, canPublishLessons } from '../permissions'
import { siteQuery } from '../queries'
import { Breadcrumbs } from '../ui/Breadcrumbs'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { TextInput } from '../ui/Field'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { Screen } from '../ui/Screen'
import { SegmentedControl } from '../ui/SegmentedControl'
import { StatusPill } from '../ui/StatusPill'
import { moveItem } from '../ui/sortable'
import { TabList, Tabs } from '../ui/Tabs'
import { NARROW_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { useSiteId, useSitePageTitle } from '../use-site'
import { LearnAccessLabel, LearnWriteError, useLearnUnsaved } from './authoring-ui'
import { unitNumber } from './course-outline'
import { LearnActions } from './LearnActions'
import { LearnHistoryDialog } from './LearnHistoryDialog'
import { LessonAudioPanel } from './LessonAudioCard'
import { LessonBlockFields } from './LessonBlockFields'
import styles from './LessonEditor.module.scss'
import { LessonOutline, lessonBlockTitle } from './LessonOutline'
import { LessonPreview, type PreviewRequest } from './LessonPreview'
import {
  courseQuery,
  keepLessonDraft,
  learnWrite,
  lessonApi,
  lessonQuery,
  useLearnRefresh,
  useLearnWrite,
} from './learn-api'
import {
  availableLessonBlocks,
  errorsUnder,
  isLessonExercise,
  lessonBlockForSave,
  lessonBlocksForSave,
  lessonCatalog,
  lessonEditorBlocks,
  lessonFields,
  newLessonBlock,
} from './lesson-catalog'

type Draft = { fields: Record<string, unknown>; blocks: readonly EditorBlock[] }

function editorDraft({ blocks, ...fields }: LearnLessonContent): Draft {
  return { fields, blocks: lessonEditorBlocks(blocks) }
}

type Pane = 'outline' | 'preview' | 'fields'
const panes = [
  { id: 'outline', label: 'Состав' },
  { id: 'preview', label: 'Предпросмотр' },
  { id: 'fields', label: 'Поля' },
] as const
const saveTime = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' })
const saveText = (value: Date | undefined) =>
  value ? ` · сохранено ${saveTime.format(value)}` : ''

type EditorProps = {
  lessonId: string
  initial: LearnLessonContent
  sets: readonly LearnExerciseSet[]
  theme?: Theme | undefined
  unpublished: boolean
  neverPublished?: boolean
  orderChanged?: boolean
  canPublish: boolean
  publishMessage?: string | undefined
  path?: ReactNode
  access?: (disabled: boolean) => ReactNode
  accessPending?: boolean
  /** Озвучка урока: под полями вкладки «Урок» */
  audio?: ReactNode
  /** Ревизия черновика на сервере (draftRevision) */
  revision: number
  /** Сохранить черновик поверх ревизии revision. Ответ — новая ревизия */
  save: (content: LearnLessonContent, revision: number) => Promise<number>
  /** Опубликовать черновик ревизии revision — того, что видел человек */
  publish: (revision: number) => Promise<void>
  refresh: () => Promise<void>
  /**
   * Свежий черновик с сервера: свой запрос мог дойти, а ответ потеряться. Тогда 409 после него — не
   * чужая правка: черновик равен отправленному, и сохранение повторяется с его ревизией
   */
  fresh?: () => Promise<{ content: LearnLessonContent; revision: number }>
  /** revision — ревизия черновика, поверх которого возвращают версию из истории */
  history?: (
    onRestored: (revision?: number) => void,
    disabled: boolean,
    revision: () => number,
  ) => ReactNode
}

export function LessonEditor(props: EditorProps) {
  const { initial, lessonId, sets, theme, unpublished, canPublish, fresh: freshLesson } = props
  const [edits, setEdits] = useState<Draft>()
  const [selected, setSelected] = useState<string>()
  const emptyNote = useRef<HTMLParagraphElement>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const [loadingFresh, setLoadingFresh] = useState(false)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [serverIssues, setServerIssues] = useState<readonly ApiIssue[]>([])
  const [saved, setSaved] = useState<Date>()
  const [tab, setTab] = useState<'block' | 'lesson'>('block')
  const [pane, setPane] = useState<Pane>('outline')
  const [previewRequest, setPreviewRequest] = useState<PreviewRequest>()
  const [previewExpanded, setPreviewExpanded] = useState(false)
  const [runningAction, setRunningAction] = useState<'save' | 'publish'>()
  const busy = Boolean(runningAction || props.accessPending)
  // Свежая версия заменит правки: набранное, пока она загружается, пропало бы молча
  const locked = busy || loadingFresh
  const running = useRef(false)
  const focusFields = useRef(false)
  const tabs = useId()
  const narrow = useMediaQuery(NARROW_SCREEN)
  const confirm = useConfirm()
  const baseline = editorDraft(initial)
  const { fields, blocks } = edits ?? baseline
  const position = blocks.findIndex(({ id }) => id === selected)
  const block = blocks[position]
  const parsed = LearnLessonDraft.safeParse({
    content: { ...fields, blocks: lessonBlocksForSave(blocks) },
  })
  const localIssues = parsed.success
    ? learnExerciseSetIssues(parsed.data.content, sets)
    : parsed.error.issues.map(({ path, message }) => ({ path: path.join('.'), message }))
  const issues = [...localIssues, ...serverIssues]
  const problems = new Map<string, ApiIssue>()
  blocks.forEach(({ id }, index) => {
    const root = `content.blocks.${index}`
    const issue = issues.find(({ path }) => path === root || path.startsWith(`${root}.`))
    if (issue) problems.set(id, issue)
  })
  const unsaved = edits !== undefined && stableJson(edits) !== stableJson(baseline)
  useLearnUnsaved(unsaved)
  // Ревизия черновика, на которой стоят правки. Пока правок нет, она идёт за сервером (ревизии
  // только растут); с правками — замирает: черновик, сохранённый за это время в другом месте,
  // API не даст затереть молча. Ref: публикация после сохранения берёт ревизию из его ответа
  const revision = useRef(props.revision)
  if (edits === undefined) revision.current = Math.max(revision.current, props.revision)
  // Черновик поменяли в другом месте: предлагаем загрузить свежий
  const [stale, setStale] = useState(false)

  const draft = useDraftActions({
    unsaved,
    unpublished,
    prepare: () =>
      parsed.success && !localIssues.length
        ? { ok: true, body: parsed.data.content }
        : { ok: false, notice: { tone: 'danger', text: 'Исправьте поля урока и блоков.' } },
    saveRequest: async (content) => ({
      content,
      revision: await props.save(content, revision.current),
    }),
    savedBody: (value) => value.content,
    publishRequest: () => props.publish(revision.current),
    onSaved: async (saved) => {
      revision.current = saved.revision
      await props.refresh()
      setEdits(undefined)
      setSaved(new Date())
    },
    onPublished: props.refresh,
    fresh: freshLesson
      ? async () => {
          const next = await freshLesson()
          return {
            body: next.content,
            adoptVersion: () => {
              revision.current = next.revision
            },
          }
        }
      : undefined,
    publishedNotice: () => ({ tone: 'success', text: props.publishMessage ?? 'Урок опубликован.' }),
    onFailure: (error) => {
      const changed = error instanceof ApiRequestError && error.code === DRAFT_CHANGED_CODE
      setStale(changed)
      if (!(error instanceof ApiRequestError)) return
      setServerIssues(error.issues)
      const text = changed
        ? `${error.message}. Загрузите свежую версию — правки на этом экране пропадут, нужное скопируйте заранее`
        : messageOf(error)
      return { conflict: error.status === 409, notice: { tone: 'danger', text } }
    },
  })

  useEffect(() => {
    if (pane !== 'fields' || !focusFields.current) return
    focusFields.current = false
    document.getElementById(`${tabs}-tab-fields`)?.focus()
  }, [pane, tabs])

  async function run(kind: 'save' | 'publish', action: () => Promise<boolean>) {
    if (running.current || props.accessPending || loadingFresh) return false
    running.current = true
    setRunningAction(kind)
    try {
      return await action()
    } finally {
      running.current = false
      setRunningAction(undefined)
    }
  }

  // Свежий черновик с сервера вместо правок на экране. Кнопка живёт, пока идёт загрузка: убрать её
  // сразу — фокус упал бы на body. После неё фокус — на название урока, начало правки
  async function loadFresh() {
    if (loadingFresh) return
    setLoadingFresh(true)
    try {
      // Сначала загрузка, потом сброс правок: не загрузилось — человеку остаётся его текст
      await freshLesson?.()
      setEdits(undefined)
      setServerIssues([])
      draft.clear()
      await props.refresh()
      setStale(false)
      draft.notify({ tone: 'success', text: 'Загружена свежая версия черновика.' })
      focusAfterRemoval([titleInput.current])
    } catch (error) {
      draft.notify({ tone: 'danger', text: `Не удалось загрузить: ${messageOf(error)}` })
    } finally {
      setLoadingFresh(false)
    }
  }

  function change(next: Draft) {
    setEdits(next)
    setServerIssues([])
    draft.clear()
  }

  function select(id: string, showFields = false) {
    setSelected(id)
    setTab('block')
    if (narrow && !previewExpanded && showFields && pane !== 'fields') {
      focusFields.current = true
      setPane('fields')
    }
  }

  function add(type: string) {
    const added = newLessonBlock(catalogEntry(type, lessonCatalog))
    change({ fields, blocks: insertBlock(blocks, added, selected) })
    select(added.id, true)
    setPreviewRequest({ id: added.id })
    setCatalogOpen(false)
  }

  function move(from: number, to: number) {
    const ordered = moveItem(blocks, from, to)
    if (!locked && ordered !== blocks) change({ fields, blocks: ordered })
  }

  function duplicate(source: EditorBlock) {
    const next = newLessonBlock(catalogEntry(source.type, lessonCatalog))
    next.props = isLessonExercise(source.type)
      ? { ...source.props, id: next.props.id }
      : { ...source.props }
    change({ fields, blocks: insertBlock(blocks, next, source.id) })
    select(next.id)
  }

  // Как в редакторе страницы — с подтверждением: фокус остаётся на «Удалить», а выбран уже
  // следующий блок, и повторный Enter без вопроса молча удалил бы и его
  async function removeSelected(source: EditorBlock) {
    const name = lessonBlockTitle(source.type)
    const yes = await confirm({
      title: `Удалить блок «${name}»?`,
      description: 'В кабинете ученика блок пропадёт после публикации урока.',
      confirmLabel: 'Удалить блок',
      cancelLabel: 'Оставить',
    })
    if (!yes) return
    const index = blocks.findIndex(({ id }) => id === source.id)
    const rest = removeBlock(blocks, source.id)
    change({ fields, blocks: rest })
    setSelected(rest[Math.min(index, rest.length - 1)]?.id)
    draft.notify({ tone: 'success', text: `Блок «${name}» удалён.` })
    // Удалили последний: кнопки «Удалить» больше нет, фокус — на подсказку пустой панели
    if (rest.length === 0) focusAfterRemoval([() => emptyNote.current])
  }

  async function changeType(source: EditorBlock, type: string) {
    if (type === source.type) return
    const target = catalogEntry(type, lessonCatalog)
    const compatible = Object.fromEntries(
      Object.entries(source.props).filter(
        ([key, value]) =>
          Object.hasOwn(target.schema.properties ?? {}, key) &&
          (key !== 'answer' ||
            typeof value === target.schema.properties?.answer?.type ||
            (typeof value === 'number' && target.schema.properties?.answer?.type === 'integer')),
      ),
    )
    if (
      type === 'gap' &&
      typeof compatible.prompt === 'string' &&
      compatible.prompt.split('___').length !== 2
    )
      delete compatible.prompt
    const maxOptions = target.schema.properties?.options?.maxItems
    if (Array.isArray(compatible.options) && maxOptions && compatible.options.length > maxOptions) {
      delete compatible.options
      delete compatible.answer
    }
    const losses = Object.keys(source.props).some(
      (key) =>
        key !== 'id' &&
        key !== 'type' &&
        source.props[key] !== undefined &&
        !Object.hasOwn(compatible, key),
    )
    if (
      losses &&
      !(await confirm({
        title: `Сменить тип на «${target.title}»?`,
        description:
          'Поля прежнего типа, для которых нет соответствия, будут заменены полями нового типа.',
        confirmLabel: 'Сменить тип',
        tone: 'primary',
      }))
    )
      return
    const replacement = {
      ...source,
      type,
      props: {
        ...(target.example as Record<string, unknown>),
        ...compatible,
        id: source.props.id,
        type,
      },
    }
    change({ fields, blocks: replaceAt(blocks, position, replacement) })
  }

  const metadataErrors = errorsUnder(
    issues.filter(({ path }) => !path.startsWith('content.blocks.')),
    'content.',
  )
  const parsedBlocks = blocks.map((entry) => LearnBlock.safeParse(lessonBlockForSave(entry)))
  const previewBlocks = parsedBlocks.flatMap((entry, index) => {
    const id = blocks[index]?.id
    return entry.success && id && !problems.has(id) ? [entry.data] : []
  })
  const previewLesson = {
    id: lessonId,
    title:
      typeof fields.title === 'string' && fields.title.trim() ? fields.title : 'Урок без названия',
    topic: typeof fields.topic === 'string' ? fields.topic : undefined,
    blocks: previewBlocks,
  }
  const tabId = (value: Pane) => `${tabs}-tab-${value}`
  const panelId = (value: Pane) => `${tabs}-pane-${value}`
  const paneProps = (value: Pane) => {
    if (previewExpanded) return { hidden: value !== 'preview' }
    return narrow
      ? {
          role: 'tabpanel',
          id: panelId(value),
          'aria-labelledby': tabId(value),
          hidden: value !== pane,
        }
      : {}
  }
  const editingBlock = tab === 'block' && block
  const status =
    draft.saving || runningAction === 'save' || props.accessPending
      ? ({ tone: 'info', text: 'Сохраняю…' } as const)
      : runningAction === 'publish'
        ? ({ tone: 'info', text: 'Публикую…' } as const)
        : unsaved
          ? ({ tone: 'warning', text: 'Есть несохранённые правки' } as const)
          : props.neverPublished
            ? ({ tone: 'neutral', text: `Черновик${saveText(saved)}` } as const)
            : unpublished || props.orderChanged
              ? ({ tone: 'warning', text: `Есть правки${saveText(saved)}` } as const)
              : ({ tone: 'success', text: 'На сайте' } as const)

  return (
    <>
      <header className={styles.top}>
        <div className={styles.path}>{props.path}</div>
        <TextInput
          ref={titleInput}
          label="Название урока"
          size="title"
          hideLabel
          value={typeof fields.title === 'string' ? fields.title : ''}
          error={metadataErrors.title}
          onChange={(event) => change({ fields: { ...fields, title: event.target.value }, blocks })}
          disabled={locked}
          className={styles.title}
        />
        <output>
          <StatusPill tone={status.tone}>{status.text}</StatusPill>
        </output>
        {props.access?.(Boolean(runningAction))}
        <div className={styles.actions}>
          <DraftActionBar
            draft={{
              ...draft,
              pending: locked,
              save: () => run('save', draft.save),
              publish: () => run('publish', draft.publish),
            }}
            showPublish={canPublish}
            saveLabel="Сохранить черновик"
            publishLabel="Опубликовать урок"
            note={
              <>
                {stale && (
                  <Button
                    size="small"
                    loading={loadingFresh}
                    aria-disabled={busy || undefined}
                    onClick={() => {
                      if (!busy) void loadFresh()
                    }}
                  >
                    Загрузить свежую версию
                  </Button>
                )}
                {props.orderChanged && (
                  <p className={styles.muted}>Порядок урока вступит в силу при публикации юнита.</p>
                )}
              </>
            }
          >
            {props.history?.(
              (restored) => {
                // Правки сброшены, и черновик на сервере уже новой ревизии: следующее сохранение
                // должно идти поверх неё, не дожидаясь обновления урока
                if (restored !== undefined) revision.current = restored
                setEdits(undefined)
                setSelected(undefined)
                setServerIssues([])
                setSaved(new Date())
                draft.notify({ tone: 'success', text: 'Версия возвращена в черновик.' })
              },
              locked,
              () => revision.current,
            )}
          </DraftActionBar>
        </div>
      </header>
      {narrow && !previewExpanded && (
        <TabList
          label="Панели редактора урока"
          items={panes}
          value={pane}
          onChange={setPane}
          tabId={tabId}
          panelId={panelId}
        />
      )}
      <fieldset
        disabled={locked}
        className={styles.workbench}
        data-preview-expanded={previewExpanded || undefined}
      >
        <legend className="visually-hidden">Редактор урока</legend>
        <div className={styles.pane} {...paneProps('outline')}>
          <LessonOutline
            blocks={blocks}
            selected={selected}
            problems={problems}
            disabled={locked}
            onSelect={(id) => {
              select(id, true)
              setPreviewRequest({ id })
            }}
            onMove={move}
            onAdd={() => setCatalogOpen(true)}
          />
        </div>
        <div className={styles.pane} {...paneProps('preview')}>
          <section className={styles.previewPane} aria-label="Предпросмотр урока">
            <LessonPreview
              lesson={previewLesson}
              theme={theme}
              editing={{
                selected,
                problem: selected ? problems.get(selected)?.message : undefined,
                request: !narrow || pane === 'preview' ? previewRequest : undefined,
                onSelect: select,
                expanded: previewExpanded,
                onTogglePreview: () => {
                  setPane('preview')
                  setPreviewExpanded(!previewExpanded)
                },
              }}
            />
          </section>
        </div>
        <div className={styles.pane} {...paneProps('fields')}>
          <aside className={styles.inspector} aria-label="Поля редактора">
            <Tabs
              label="Что редактировать"
              items={[
                { id: 'block', label: block ? lessonBlockTitle(block.type) : 'Блок' },
                { id: 'lesson', label: 'Урок' },
              ]}
              value={tab}
              onChange={setTab}
              panelFocusable={!editingBlock && tab === 'block'}
            >
              <div className={styles.fields}>
                {editingBlock ? (
                  <>
                    <LessonBlockFields
                      key={`${block.id}-${block.type}`}
                      block={block}
                      sets={sets}
                      errors={errorsUnder(issues, `content.blocks.${position}.props.`)}
                      onChange={(value) =>
                        change({ fields, blocks: updateBlockProps(blocks, block.id, value) })
                      }
                      onType={(type) => void changeType(block, type)}
                    />
                    <div className={styles.blockActions}>
                      <Button
                        size="small"
                        icon="eye"
                        disabled={problems.has(block.id)}
                        onClick={() => {
                          setPane('preview')
                          setPreviewRequest({ id: block.id, focus: true })
                        }}
                      >
                        Проверить как ученик
                      </Button>
                      <LearnActions
                        label="Действия с блоком"
                        actions={[
                          {
                            label: 'Переместить выше',
                            icon: 'arrow-up',
                            disabled: position === 0,
                            run: () => move(position, position - 1),
                          },
                          {
                            label: 'Переместить ниже',
                            icon: 'arrow-down',
                            disabled: position === blocks.length - 1,
                            run: () => move(position, position + 1),
                          },
                        ]}
                      />
                      <Button size="small" onClick={() => duplicate(block)}>
                        Дублировать
                      </Button>
                      <Button
                        size="small"
                        variant="danger"
                        onClick={() => void removeSelected(block)}
                      >
                        Удалить
                      </Button>
                    </div>
                  </>
                ) : tab === 'lesson' ? (
                  <>
                    <SchemaForm
                      schema={lessonFields}
                      value={fields}
                      errors={metadataErrors}
                      onChange={(value) => change({ fields: value, blocks })}
                    />
                    <div className={styles.audio}>{props.audio}</div>
                  </>
                ) : (
                  <p ref={emptyNote} tabIndex={-1} className={styles.muted}>
                    {blocks.length === 0
                      ? 'В уроке не осталось блоков. Добавьте объяснение или упражнение.'
                      : 'Выберите блок в составе урока или предпросмотре.'}
                  </p>
                )}
              </div>
            </Tabs>
          </aside>
        </div>
      </fieldset>
      <AddBlockDialog
        open={catalogOpen}
        onClose={() => setCatalogOpen(false)}
        onPick={add}
        after={block ? lessonBlockTitle(block.type) : null}
        entries={availableLessonBlocks(sets)}
        lesson
      />
    </>
  )
}

export function LessonEditorScreen({ slug, id }: { slug: string; id: string }) {
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: course } = useSuspenseQuery(courseQuery(siteId, slug))
  const { data: lesson } = useSuspenseQuery(lessonQuery(siteId, slug, id))
  const [history, setHistory] = useState(false)
  const refresh = useLearnRefresh(siteId)
  const queryClient = useQueryClient()
  const accessWrite = useLearnWrite(siteId)
  const param = { siteId, slug, id }
  const unit = course.units.find(({ key }) => key === lesson.unitKey)
  const unitAccess = unit?.draftAccess ?? unit?.access ?? lesson.effectiveAccess
  const access = lesson.draftAccess ?? lesson.access ?? 'inherit'
  const orderChanged = unit?.lessons.find((item) => item.id === id)?.draftPosition != null
  const manage = canManageCourses(site.access)
  useSitePageTitle(lesson.draft.title)
  return (
    <Screen layout="wide">
      <LearnWriteError error={accessWrite.error} />
      <LessonEditor
        key={`${slug}/${id}`}
        lessonId={id}
        initial={lesson.draft}
        sets={course.draft.exerciseSets}
        theme={site.theme}
        unpublished={
          stableJson(lesson.draft) !== stableJson(lesson.published) || lesson.draftAccess !== null
        }
        neverPublished={!lesson.published}
        orderChanged={orderChanged}
        canPublish={canPublishLessons(site.access)}
        publishMessage={
          course.published && unit?.published
            ? undefined
            : 'Урок опубликован. Он появится в кабинете после публикации курса и юнита.'
        }
        path={
          <Breadcrumbs
            label="Путь к уроку"
            current={false}
            items={[
              {
                label: course.draft.title,
                link: (props) => <Link to="/courses/$slug" params={{ slug }} {...props} />,
              },
              ...(unit
                ? [{ label: `Юнит ${unitNumber(course.units, unit)} · ${unit.draft.title}` }]
                : []),
            ]}
          />
        }
        accessPending={accessWrite.isPending}
        access={(disabled) =>
          manage ? (
            <SegmentedControl
              legend="Доступ к уроку"
              hideLegend
              appearance="chips"
              value={access}
              disabled={disabled}
              busy={accessWrite.isPending}
              options={[
                {
                  value: 'inherit',
                  label: `Как у юнита: ${unitAccess === 'locked' ? 'закрыт' : 'открыт'}`,
                },
                { value: 'free', label: 'Открыть' },
                { value: 'locked', label: 'Закрыть' },
              ]}
              onChange={(value: LearnLessonAccess) =>
                accessWrite.mutate(() => lessonApi.access.$put({ param, json: { access: value } }))
              }
            />
          ) : (
            // Редактор доступ не меняет: ему важно, как урок открыт сейчас, а не черновик владельца
            <LearnAccessLabel access={lesson.effectiveAccess} />
          )
        }
        audio={<LessonAudioPanel siteId={siteId} lessonId={lesson.id} />}
        revision={lesson.draftRevision}
        save={async (content, revision) => {
          const response = await lessonApi.$put({ param, json: { content, revision } })
          if (response.status !== 200) throw await apiRequestError(response)
          const saved = await response.json()
          const next = 'draftRevision' in saved ? saved.draftRevision : revision + 1
          keepLessonDraft(queryClient, param, content, next)
          return next
        }}
        publish={(revision) =>
          learnWrite(lessonApi.publish.$post({ param, json: { revision, access } }))
        }
        refresh={refresh}
        fresh={async () => {
          const next = await queryClient.fetchQuery({
            ...lessonQuery(siteId, slug, id),
            staleTime: 0,
          })
          return { content: next.draft, revision: next.draftRevision }
        }}
        history={(onRestored, disabled, draftRevision) => (
          <>
            <Button icon="history" disabled={disabled} onClick={() => setHistory(true)}>
              История
            </Button>
            {history && (
              <LearnHistoryDialog
                siteId={siteId}
                slug={slug}
                target={{ type: 'lesson', id }}
                theme={site.theme}
                canRestore
                draftRevision={draftRevision}
                onClose={() => setHistory(false)}
                onRestored={onRestored}
              />
            )}
          </>
        )}
      />
    </Screen>
  )
}
