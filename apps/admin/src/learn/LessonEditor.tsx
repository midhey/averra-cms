import {
  type LearnExerciseSet,
  type LearnLessonContent,
  LearnLessonDraft,
  learnExerciseSetIssues,
  type Theme,
} from '@averra/schema'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { AddBlockDialog } from '../editor/AddBlockDialog'
import { BlockList } from '../editor/BlockList'
import { blockHint } from '../editor/block-hint'
import { catalogEntry, entryTitle } from '../editor/catalog'
import { DraftActionBar } from '../editor/DraftActionBar'
import { type EditorBlock, insertBlock, removeBlock, updateBlockProps } from '../editor/draft'
import { stableJson } from '../editor/draft-state'
import { useDraftActions } from '../editor/use-draft-save'
import { type ApiIssue, ApiRequestError, messageOf } from '../errors'
import { SchemaForm } from '../forms/SchemaForm'
import { canPublishLessons } from '../permissions'
import { siteQuery } from '../queries'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, Screen } from '../ui/Screen'
import { moveItem } from '../ui/sortable'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import styles from './Authoring.module.scss'
import { LearnAccessLabel, useLearnUnsaved } from './authoring-ui'
import { LearnHistoryDialog } from './LearnHistoryDialog'
import { LessonPreview } from './LessonPreview'
import { courseQuery, learnWrite, lessonApi, lessonQuery, useLearnRefresh } from './learn-api'
import {
  availableLessonBlocks,
  errorsUnder,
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

const blockTitle = (type: string) => entryTitle(type, lessonCatalog)
function lessonHint(block: EditorBlock) {
  const text = [block.props.prompt, block.props.phrase, block.props.text].find(
    (value) => typeof value === 'string' && value.trim(),
  )
  return typeof text === 'string'
    ? (text.trim().split('\n')[0]?.slice(0, 90) ?? '')
    : blockHint(block)
}

type EditorProps = {
  lessonId: string
  initial: LearnLessonContent
  sets: readonly LearnExerciseSet[]
  theme?: Theme
  unpublished: boolean
  canPublish: boolean
  publishMessage?: string
  save: (content: LearnLessonContent) => Promise<void>
  publish: (content: LearnLessonContent) => Promise<void>
  refresh: () => Promise<void>
  history?: (onRestored: () => void) => ReactNode
}

export function LessonEditor(props: EditorProps) {
  const { initial, lessonId, sets, theme, unpublished, canPublish } = props
  const [edits, setEdits] = useState<Draft>()
  const [selected, setSelected] = useState<string>()
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [serverIssues, setServerIssues] = useState<readonly ApiIssue[]>([])
  const baseline = editorDraft(initial)
  const current = edits ?? baseline
  const { fields, blocks } = current
  const position = blocks.findIndex(({ id }) => id === selected)
  const block = blocks[position]
  const parsed = LearnLessonDraft.safeParse({
    content: { ...fields, blocks: lessonBlocksForSave(blocks) },
  })
  const localIssues = parsed.success
    ? learnExerciseSetIssues(parsed.data.content, sets)
    : parsed.error.issues.map(({ path, message }) => ({ path: path.join('.'), message }))
  const issues = [...localIssues, ...serverIssues]
  const invalid = new Set(
    blocks
      .filter((_, index) => issues.some(({ path }) => path.startsWith(`content.blocks.${index}.`)))
      .map(({ id }) => id),
  )
  const unsaved = edits !== undefined && stableJson(edits) !== stableJson(baseline)
  useLearnUnsaved(unsaved)

  const draft = useDraftActions({
    unsaved,
    unpublished,
    prepare: () =>
      parsed.success && !localIssues.length
        ? { ok: true, body: parsed.data.content }
        : { ok: false, notice: { tone: 'danger', text: 'Исправьте поля урока и блоков.' } },
    saveRequest: async (content) => {
      await props.save(content)
      return content
    },
    savedBody: (saved) => saved,
    publishRequest: props.publish,
    onSaved: async () => {
      await props.refresh()
      setEdits(undefined)
    },
    onPublished: props.refresh,
    savedNotice: { tone: 'success', text: 'Черновик урока сохранён.' },
    publishedNotice: () => ({ tone: 'success', text: props.publishMessage ?? 'Урок опубликован.' }),
    onFailure: (error) => {
      if (!(error instanceof ApiRequestError)) return
      setServerIssues(error.issues)
      return { conflict: error.status === 409, notice: { tone: 'danger', text: messageOf(error) } }
    },
  })

  function change(next: Draft) {
    setEdits(next)
    setServerIssues([])
    draft.clear()
  }

  function add(type: string) {
    const added = newLessonBlock(catalogEntry(type, lessonCatalog))
    change({ fields, blocks: insertBlock(blocks, added, selected) })
    setSelected(added.id)
    setCatalogOpen(false)
  }

  const metadataErrors = errorsUnder(
    issues.filter(({ path }) => !path.startsWith('content.blocks.')),
    'content.',
  )
  return (
    <>
      <FormActions>
        <Button icon="eye" disabled={!parsed.success} onClick={() => setPreviewOpen(true)}>
          Предпросмотр
        </Button>
        {props.history?.(() => {
          setEdits(undefined)
          setSelected(undefined)
          setServerIssues([])
          draft.notify({ tone: 'success', text: 'Версия возвращена в черновик.' })
        })}
      </FormActions>
      <fieldset disabled={draft.pending} className={styles.editor}>
        <legend className="visually-hidden">Редактор урока</legend>
        <BlockList
          lesson
          blocks={blocks}
          selectedId={block?.id ?? null}
          invalidIds={invalid}
          titleOf={blockTitle}
          hintOf={lessonHint}
          actionsOnEvery
          onSelect={setSelected}
          onMove={(from, to) => change({ fields, blocks: moveItem(blocks, from, to) })}
          onRemove={(id) => {
            change({ fields, blocks: removeBlock(blocks, id) })
            if (selected === id) setSelected(undefined)
          }}
          onAdd={() => setCatalogOpen(true)}
          footer={
            <Button aria-pressed={!block} onClick={() => setSelected(undefined)}>
              Поля урока
            </Button>
          }
        />
        <section className={styles.inspector} aria-label={block ? 'Поля блока' : 'Поля урока'}>
          <h2>{block ? blockTitle(block.type) : 'Поля урока'}</h2>
          {block ? (
            <SchemaForm
              key={block.id}
              schema={catalogEntry(block.type, lessonCatalog).schema}
              value={block.props}
              errors={errorsUnder(issues, `content.blocks.${position}.props.`)}
              onChange={(value) =>
                change({ fields, blocks: updateBlockProps(blocks, block.id, value) })
              }
            />
          ) : (
            <SchemaForm
              schema={lessonFields}
              value={fields}
              errors={metadataErrors}
              onChange={(value) => change({ fields: value, blocks })}
            />
          )}
        </section>
      </fieldset>
      <DraftActionBar
        draft={draft}
        showPublish={canPublish}
        saveLabel="Сохранить черновик"
        publishLabel="Опубликовать урок"
        status={
          unsaved
            ? { tone: 'warning', text: 'Есть несохранённые правки' }
            : unpublished
              ? { tone: 'warning', text: 'Черновик' }
              : { tone: 'success', text: 'Опубликовано' }
        }
      />
      <AddBlockDialog
        open={catalogOpen}
        onClose={() => setCatalogOpen(false)}
        onPick={add}
        after={block ? blockTitle(block.type) : null}
        entries={availableLessonBlocks(sets)}
        lesson
      />
      {previewOpen && parsed.success && (
        <Dialog open onClose={() => setPreviewOpen(false)} title="Предпросмотр урока" size="large">
          <LessonPreview theme={theme} lesson={{ ...parsed.data.content, id: lessonId }} />
        </Dialog>
      )}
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
  const param = { siteId, slug, id }
  const unit = course.units.find(({ key }) => key === lesson.unitKey)
  const outline = unit?.lessons.find((item) => item.id === id)
  usePageTitle(lesson.draft.title)
  return (
    <Screen>
      <Link to="/courses/$slug" params={{ slug }}>
        К оглавлению курса
      </Link>
      <PageHeader
        title={lesson.draft.title}
        eyebrow={unit?.draft.title ?? course.draft.title}
        meta={<LearnAccessLabel access={outline?.effectiveDraftAccess ?? lesson.effectiveAccess} />}
      />
      <LessonEditor
        key={`${slug}/${id}`}
        lessonId={id}
        initial={lesson.draft}
        sets={course.draft.exerciseSets}
        theme={site.theme}
        unpublished={
          stableJson(lesson.draft) !== stableJson(lesson.published) || lesson.draftAccess !== null
        }
        canPublish={canPublishLessons(site.access)}
        publishMessage={
          course.published && unit?.published
            ? undefined
            : 'Урок опубликован. Он появится в кабинете после публикации курса и юнита.'
        }
        save={(content) => learnWrite(lessonApi.$put({ param, json: { content } }))}
        publish={() => learnWrite(lessonApi.publish.$post({ param }))}
        refresh={refresh}
        history={(onRestored) => (
          <>
            <Button icon="history" onClick={() => setHistory(true)}>
              История урока
            </Button>
            {history && (
              <LearnHistoryDialog
                siteId={siteId}
                slug={slug}
                target={{ type: 'lesson', id }}
                theme={site.theme}
                canRestore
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
