import { LearnCreateReferenceArticle, LearnReferenceContent } from '@averra/schema'
import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useRef, useState } from 'react'
import { ConflictActions } from '../editor/ConflictActions'
import { stableJson } from '../editor/draft-state'
import { isDraftChanged, useLostSaveRetry } from '../editor/use-draft-save'
import { messageOf } from '../errors'
import { Button } from '../ui/Button'
import { ExternalLink } from '../ui/ExternalLink'
import { Select, TextInput } from '../ui/Field'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { InlineAlert } from '../ui/InlineAlert'
import { LongTextField } from '../ui/LongTextField'
import { StatusPill } from '../ui/StatusPill'
import { LearnStatus, LearnWriteError, learnConflictNote, useLearnUnsaved } from './authoring-ui'
import lessonStyles from './LessonEditor.module.scss'
import {
  keepReferenceDraft,
  learnWrite,
  type ReferenceArticleRow,
  referenceApi,
  referenceArticleQuery,
  useLearnRefresh,
  useLearnWrite,
} from './learn-api'
import {
  blankReferenceContent,
  ReferenceArticleFields,
  type ReferenceDraft,
} from './ReferenceArticleFields'
import { ReferenceItems } from './ReferenceItems'
import styles from './ReferenceScreen.module.scss'

export function PublicArticleLink({ row }: { row: ReferenceArticleRow }) {
  return row.publicUrl ? (
    // Название статьи — скрытой частью подписи, а не aria-label: тот заменил бы и слова о вкладке
    <ExternalLink href={row.publicUrl} button={{ size: 'small' }}>
      Открыть статью<span className="visually-hidden"> «{row.title}»</span>
    </ExternalLink>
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
  // Пока идёт запись или загрузка свежей версии, правки не принимаются: поля не выключаем (поле с
  // фокусом выключилось бы, и фокус упал бы на body), а гасим изменение здесь — иначе ответ стёр бы
  // набранное
  const edit = (next: ReferenceDraft) => {
    if (busy) return
    if (edits === undefined) setEditVersion(version)
    setEdits(next)
    setFreshNotice(undefined)
  }
  const [showErrors, setShowErrors] = useState(false)
  const write = useLearnWrite(siteId)
  const refresh = useLearnRefresh(siteId)
  const queryClient = useQueryClient()
  const retry = useLostSaveRetry()
  // «Загрузить свежую версию» после 409: идёт загрузка и чем она кончилась
  const [loadingFresh, setLoadingFresh] = useState(false)
  const busy = write.isPending || loadingFresh
  const [freshNotice, setFreshNotice] = useState<{ error: boolean; text: string }>()
  const titleInput = useRef<HTMLInputElement>(null)
  const conflict = isDraftChanged(write.error)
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
    if (busy || !dirty) return
    if (!parsed.success) {
      setShowErrors(true)
      return
    }
    const param = { siteId, slug }
    setPressed('save')
    const { content: sent } = parsed.data
    write.mutate(
      () =>
        articleKey
          ? // Ответ на прошлое сохранение мог потеряться: тогда повтор с версией отправленного
            retry(sent, (base) =>
              learnWrite(
                referenceApi[':key'].$put({
                  param: { ...param, key: articleKey },
                  query: { version: base ?? editVersion ?? version },
                  json: { content: sent },
                }),
              ),
            ).then(() => {
              keepReferenceDraft(queryClient, { ...param, key: articleKey }, sent)
              return undefined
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
    if (!articleKey || busy) return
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
  const publishBlocked = busy || dirty || Boolean(row?.published && !row.changed)

  /**
   * Статью сохранили в другом месте: свежий черновик с сервера вместо правок экрана. Кнопка живёт,
   * пока идёт загрузка; потом плашка конфликта уходит, и фокус — на название статьи
   */
  async function loadFresh() {
    if (loadingFresh || !articleKey) return
    setLoadingFresh(true)
    setFreshNotice(undefined)
    try {
      // refresh об ошибке молчит, а fetchQuery бросает её: не загрузилось — правки остаются
      await queryClient.fetchQuery({
        ...referenceArticleQuery(siteId, slug, articleKey),
        staleTime: 0,
      })
      setEdits(undefined)
      setEditVersion(undefined)
      setShowErrors(false)
      write.reset()
      setFreshNotice({ error: false, text: 'Загружена свежая версия черновика.' })
      focusAfterRemoval([titleInput.current])
      // Остальные данные — в фоне: фокус уже в поле, и правки снова принимаются
      void refresh()
    } catch (error) {
      setFreshNotice({ error: true, text: `Не удалось загрузить: ${messageOf(error)}` })
    } finally {
      setLoadingFresh(false)
    }
  }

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
          ref={titleInput}
          label="Название статьи"
          placeholder="Название статьи"
          hideLabel
          className={lessonStyles.title}
          value={content.title}
          maxChars={LearnReferenceContent.shape.title.maxLength ?? undefined}
          error={errors.title}
          aria-busy={busy || undefined}
          onChange={(event) => edit({ ...content, title: event.target.value })}
        />
        <LearnStatus published={row?.published ?? false} changed={row?.changed ?? false} />
      </header>
      <fieldset className={styles.content} aria-busy={busy || undefined}>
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
              aria-disabled={busy || !dirty || undefined}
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
          {/* Статью сохранили в другом месте: выход — свежая версия (правки скопировать заранее) */}
          <LearnWriteError
            error={write.error}
            note={conflict ? learnConflictNote(false) : undefined}
            actions={
              conflict && (
                <ConflictActions
                  stale="changed"
                  busy={write.isPending}
                  loadingFresh={loadingFresh}
                  onLoadFresh={loadFresh}
                />
              )
            }
          />
          {freshNotice && (
            <InlineAlert tone={freshNotice.error ? 'danger' : 'success'} live>
              {freshNotice.text}
            </InlineAlert>
          )}
        </div>
        {/* На время запроса — aria-busy, а не disabled: fieldset выключил бы и поле с фокусом,
            и нажатую «Снять с публикации», и фокус упал бы на body. Правки гасит edit */}
        <fieldset className={styles.metadata} aria-busy={busy || undefined}>
          <legend className="visually-hidden">Настройки статьи</legend>
          {row && (row.publicUrl || (canPublish && row.published)) && (
            <div className={styles.publicActions}>
              {canPublish && row.published && (
                <Button
                  variant="quiet"
                  size="small"
                  loading={pressed === 'unpublish'}
                  aria-disabled={busy || undefined}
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
            onChange={(event) => {
              if (!write.isPending) setKey(event.target.value)
            }}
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
