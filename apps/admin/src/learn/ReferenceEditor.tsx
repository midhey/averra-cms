import { LearnCreateReferenceArticle, LearnReferenceContent } from '@averra/schema'
import { type ReactNode, useRef, useState } from 'react'
import { stableJson } from '../editor/draft-state'
import { Button, buttonClassName } from '../ui/Button'
import { Select, TextInput } from '../ui/Field'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { LongTextField } from '../ui/LongTextField'
import { StatusPill } from '../ui/StatusPill'
import { LearnStatus, LearnWriteError, useLearnUnsaved } from './authoring-ui'
import lessonStyles from './LessonEditor.module.scss'
import { type ReferenceArticleRow, referenceApi, useLearnWrite } from './learn-api'
import {
  blankReferenceContent,
  ReferenceArticleFields,
  type ReferenceDraft,
} from './ReferenceArticleFields'
import { ReferenceItems } from './ReferenceItems'
import styles from './ReferenceScreen.module.scss'

export function PublicArticleLink({ row }: { row: ReferenceArticleRow }) {
  return row.publicUrl ? (
    <a
      href={row.publicUrl}
      target="_blank"
      rel="noreferrer"
      className={buttonClassName({ size: 'small' })}
      aria-label={`Открыть статью «${row.title}»`}
    >
      Открыть статью <Icon name="external" />
    </a>
  ) : null
}

export function ReferenceEditor({
  siteId,
  slug,
  articleKey,
  draft,
  version,
  articles,
  canPublish,
  path,
  onCreated,
}: {
  siteId: string
  slug: string
  articleKey: string | null
  draft: LearnReferenceContent | undefined
  /** Версия черновика с сервера (draft-version.ts) */
  version?: string | undefined
  articles: ReferenceArticleRow[]
  canPublish: boolean
  path: ReactNode
  onCreated: (key: string) => void
}) {
  const [key, setKey] = useState(articleKey ?? '')
  const [edits, setEdits] = useState<ReferenceDraft>()
  // Версия черновика, от которого пошли правки. Черновик в кеше могут обновить (фокус окна), а
  // правки — нет: сохранение сверяет ту версию, которую видел человек, и чужое не затрёт (409)
  const [editVersion, setEditVersion] = useState<string>()
  const edit = (next: ReferenceDraft) => {
    if (edits === undefined) setEditVersion(version)
    setEdits(next)
  }
  const [showErrors, setShowErrors] = useState(false)
  const write = useLearnWrite(siteId)
  // Какую кнопку нажали: она показывает загрузку и не выключается, остальные — aria-disabled
  const [pressed, setPressed] = useState<'save' | 'publish' | 'unpublish'>()
  const publishButton = useRef<HTMLButtonElement>(null)
  const row = articles.find((article) => article.key === articleKey)
  const baseline = draft ?? blankReferenceContent()
  const content = edits ?? baseline
  const dirty = key !== (articleKey ?? '') || stableJson(content) !== stableJson(baseline)
  const parsed = LearnCreateReferenceArticle.safeParse({ key, content })
  const invalid = showErrors && !parsed.success
  const errors = invalid
    ? Object.fromEntries(
        parsed.error.issues.map(({ path, message }) => [
          path[0] === 'content' ? path.slice(1).join('.') : path.join('.'),
          message,
        ]),
      )
    : {}
  useLearnUnsaved(dirty)

  function save() {
    if (write.isPending || !dirty) return
    if (!parsed.success) {
      setShowErrors(true)
      return
    }
    const param = { siteId, slug }
    setPressed('save')
    write.mutate(
      () =>
        articleKey
          ? referenceApi[':key'].$put({
              param: { ...param, key: articleKey },
              query: { version: editVersion ?? version },
              json: { content: parsed.data.content },
            })
          : referenceApi.$post({ param, json: parsed.data }),
      {
        onSuccess: () => {
          setEdits(undefined)
          setEditVersion(undefined)
          setShowErrors(false)
          if (!articleKey) onCreated(parsed.data.key)
        },
        onSettled: () => setPressed(undefined),
      },
    )
  }

  function setPublished(published: boolean) {
    if (!articleKey || write.isPending) return
    const endpoint = referenceApi[':key']
    const param = { siteId, slug, key: articleKey }
    setPressed(published ? 'publish' : 'unpublish')
    // Публикуется черновик той версии, что на экране: правок нет, кнопка без них недоступна
    write.mutate(
      () =>
        published
          ? endpoint.publish.$post({ param, query: { version } })
          : endpoint.unpublish.$post({ param }),
      {
        // «Снять с публикации» уходит вместе с публикацией: фокус — на «Опубликовать»
        onSuccess: () => {
          if (!published) focusAfterRemoval([publishButton.current])
        },
        onSettled: () => setPressed(undefined),
      },
    )
  }
  const publishBlocked = write.isPending || dirty || Boolean(row?.published && !row.changed)

  return (
    <form
      className={styles.editor}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <header className={lessonStyles.top}>
        <div className={lessonStyles.path}>{path}</div>
        <h1 className="visually-hidden">
          {articleKey === null ? 'Новая статья' : 'Редактор статьи'}
        </h1>
        <TextInput
          label="Название статьи"
          placeholder="Название статьи"
          hideLabel
          className={lessonStyles.title}
          value={content.title}
          maxChars={LearnReferenceContent.shape.title.maxLength ?? undefined}
          error={errors.title}
          disabled={write.isPending}
          onChange={(event) => edit({ ...content, title: event.target.value })}
        />
        <LearnStatus published={row?.published ?? false} changed={row?.changed ?? false} />
      </header>
      <fieldset className={styles.content} disabled={write.isPending}>
        <legend className="visually-hidden">Содержание статьи</legend>
        <ReferenceArticleFields value={content} errors={errors} onChange={edit} />
      </fieldset>
      <aside className={styles.inspector} aria-label="Параметры статьи">
        <div className={styles.actionBar}>
          <output>
            <StatusPill tone={write.isPending ? 'info' : dirty ? 'warning' : 'neutral'}>
              {write.isPending
                ? 'Сохраняем…'
                : dirty
                  ? 'Есть несохранённые изменения'
                  : 'Нет несохранённых изменений'}
            </StatusPill>
          </output>
          <div className={styles.saveActions}>
            {/* aria-disabled, а не disabled: нажатая кнопка остаётся в фокусе во время запроса и
                после него, когда правок уже нет. Повтор останавливают проверки в save и onClick */}
            <Button
              type="submit"
              variant="primary"
              block
              loading={pressed === 'save'}
              aria-disabled={write.isPending || !dirty || undefined}
            >
              Сохранить черновик
            </Button>
            {row && canPublish && (
              <Button
                ref={publishButton}
                block
                loading={pressed === 'publish'}
                aria-disabled={publishBlocked || undefined}
                onClick={() => {
                  if (!publishBlocked) setPublished(true)
                }}
              >
                Опубликовать
              </Button>
            )}
          </div>
          {invalid && (
            <InlineAlert tone="danger" live>
              Проверьте поля статьи.
            </InlineAlert>
          )}
          <LearnWriteError error={write.error} />
        </div>
        {/* Поля выключаются на время запроса, но не во время «Снять с публикации»: fieldset
            выключил бы и нажатую кнопку, и фокус упал бы на body */}
        <fieldset
          className={styles.metadata}
          disabled={write.isPending && pressed !== 'unpublish'}
          aria-busy={pressed === 'unpublish' || undefined}
        >
          <legend className="visually-hidden">Настройки статьи</legend>
          {row && (row.publicUrl || (canPublish && row.published)) && (
            <div className={styles.publicActions}>
              {canPublish && row.published && (
                <Button
                  variant="quiet"
                  size="small"
                  loading={pressed === 'unpublish'}
                  onClick={() => setPublished(false)}
                >
                  Снять с публикации
                </Button>
              )}
              <PublicArticleLink row={row} />
            </div>
          )}
          <TextInput
            label="Ключ статьи"
            value={key}
            readOnly={articleKey !== null}
            error={errors.key}
            hint="Ключ входит в адрес статьи и связывает её с уроком."
            mono
            onChange={(event) => setKey(event.target.value)}
          />
          <TextInput
            label="Уровень"
            value={content.level}
            maxChars={LearnReferenceContent.shape.level.maxLength ?? undefined}
            error={errors.level}
            hint={LearnReferenceContent.shape.level.meta()?.description}
            onChange={(event) => edit({ ...content, level: event.target.value })}
          />
          <LongTextField
            label="Описание для поиска"
            value={content.description}
            expandable={false}
            maxChars={LearnReferenceContent.shape.description.maxLength ?? undefined}
            error={errors.description}
            onChange={(description) => edit({ ...content, description })}
          />
          <RelatedTopics
            current={key}
            articles={articles}
            selected={content.related}
            error={errors.related}
            onChange={(related) => edit({ ...content, related })}
          />
        </fieldset>
      </aside>
    </form>
  )
}

export function RelatedTopics({
  current,
  articles,
  selected,
  error,
  onChange,
}: {
  current: string
  articles: Pick<ReferenceArticleRow, 'key' | 'title' | 'level'>[]
  selected: string[]
  error?: string | undefined
  onChange: (keys: string[]) => void
}) {
  const candidates = articles.filter(({ key }) => key !== current && !selected.includes(key))
  const titles = new Map(articles.map(({ key, title }) => [key, title]))
  const title = (key: string) => titles.get(key) ?? key
  return (
    <ReferenceItems
      label="Связанные темы"
      items={selected}
      name={title}
      error={error}
      onChange={onChange}
      renderItem={(key, _, _change, controls) => (
        <div className={styles.relatedRow}>
          <span>{title(key)}</span>
          {controls}
        </div>
      )}
      footer={
        <Select
          label="Добавить связанную тему"
          hideLabel
          value=""
          disabled={candidates.length === 0}
          onChange={(event) => {
            const key = event.target.value
            if (key) onChange([...selected, key])
          }}
        >
          <option value="">{candidates.length ? 'Выбрать статью' : 'Нет доступных статей'}</option>
          {candidates.map(({ key, title, level }) => (
            <option key={key} value={key}>
              {level} · {title}
            </option>
          ))}
        </Select>
      }
    />
  )
}
