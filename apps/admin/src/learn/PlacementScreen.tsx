import {
  draftVersion,
  LearnLevel,
  LearnPlacementDraft,
  LearnPlacementSkill,
  learnPlacementSkillLabels,
} from '@averra/schema'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { ConflictActions } from '../editor/ConflictActions'
import { stableJson } from '../editor/draft-state'
import { isDraftChanged, useLostSaveRetry } from '../editor/use-draft-save'
import { ApiRequestError, messageOf } from '../errors'
import { countRu } from '../format/plural'
import { removeAt, replaceAt } from '../forms/list'
import { canManageCourses } from '../permissions'
import { siteQuery } from '../queries'
import { Breadcrumbs } from '../ui/Breadcrumbs'
import { Button } from '../ui/Button'
import { Select, TextInput } from '../ui/Field'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, Screen } from '../ui/Screen'
import { StatusPill } from '../ui/StatusPill'
import { NARROW_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { useSiteId, useSitePageTitle } from '../use-site'
import styles from './Authoring.module.scss'
import { LearnStatus, LearnWriteError, learnConflictNote, useLearnUnsaved } from './authoring-ui'
import {
  courseApi,
  courseQuery,
  keepPlacementDraft,
  learnWrite,
  placementQuery,
  useLearnRefresh,
  useLearnWrite,
} from './learn-api'
import { errorsUnder } from './lesson-catalog'
import { PlacementBankSummary } from './PlacementBankSummary'
import { PlacementQuestionEditor } from './PlacementQuestionEditor'

type Question = Record<string, unknown> & { id: string }
const noFilters = { query: '', skill: '', level: '', topic: '' }
type Filters = typeof noFilters

const topicOf = (question: Question) =>
  typeof question.topic === 'string' ? question.topic.trim() : ''
const searchText = (text: string) => text.trim().toLocaleLowerCase('ru')

function matches(question: Question, { query, skill, level, topic }: Filters) {
  const prompt = typeof question.prompt === 'string' ? question.prompt : ''
  return (
    searchText(prompt).includes(searchText(query)) &&
    (!skill || question.skill === skill) &&
    (!level || question.level === level) &&
    (!topic || topicOf(question) === topic)
  )
}

export function PlacementScreen({ slug }: { slug: string }) {
  useSitePageTitle('Тест уровня')
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: course } = useSuspenseQuery(courseQuery(siteId, slug))
  const { data: bank } = useSuspenseQuery(placementQuery(siteId, slug))
  const [edits, setEdits] = useState<Question[]>()
  // Версия банка, от которого пошли правки (draft-version.ts): сохранение не затрёт банк, который
  // за это время сохранил агент или коллега (409). Банка ещё нет — версия «пусто»: банк, который
  // появится за это время, тоже даст 409
  const [editVersion, setEditVersion] = useState<string>()
  // Пока идёт запись или выход из конфликта, правки не принимаются: ответ стёр бы набранное.
  // Редактор не выключаем (fieldset disabled выключил бы поле с фокусом, и фокус упал бы на body) —
  // гасим здесь и в add/update/removeQuestion
  const edit = (next: Question[]) => {
    if (busy) return
    if (edits === undefined) setEditVersion(bank?.version)
    setEdits(next)
  }
  const [selected, setSelected] = useState<string>()
  const [filters, setFilters] = useState(noFilters)
  const [showErrors, setShowErrors] = useState(false)
  const narrow = useMediaQuery(NARROW_SCREEN)
  const editorHeading = useRef<HTMLHeadingElement>(null)
  const listHeading = useRef<HTMLHeadingElement>(null)
  const write = useLearnWrite(siteId)
  const refresh = useLearnRefresh(siteId)
  const queryClient = useQueryClient()
  const retry = useLostSaveRetry()
  const saveButton = useRef<HTMLButtonElement>(null)
  // Выход из конфликта версий: какая кнопка идёт сейчас
  const [resolving, setResolving] = useState<'fresh' | 'overwrite'>()
  const busy = write.isPending || resolving !== undefined
  const [resolveProblem, setResolveProblem] = useState<string>()
  const conflict = isDraftChanged(write.error)
  const original = bank?.draft ?? []
  const questions = edits ?? original
  const visible = questions.flatMap((question, index) =>
    matches(question, filters) ? [{ question, index }] : [],
  )
  const selectedIndex = questions.findIndex(({ id }) => id === selected)
  const position = selectedIndex >= 0 ? selectedIndex : (visible[0]?.index ?? -1)
  const question = questions[position]
  const filtering = Object.values(filters).some(Boolean)
  const parts = LearnPlacementSkill.options.filter((skill) =>
    questions.some((question) => question.skill === skill),
  )
  const skills = LearnPlacementSkill.options.filter(
    (skill) => filters.skill === skill || parts.includes(skill),
  )
  const levels = LearnLevel.options.filter(
    (level) => filters.level === level || questions.some((question) => question.level === level),
  )
  const topics = [...new Set([...questions.map(topicOf), filters.topic].filter(Boolean))].sort(
    (a, b) => a.localeCompare(b, 'ru'),
  )
  const dirty = stableJson(questions) !== stableJson(original)
  const parsed = LearnPlacementDraft.safeParse({ questions })
  const issues = [
    ...(showErrors && !parsed.success
      ? parsed.error.issues.map(({ path, message }) => ({ path: path.join('.'), message }))
      : []),
    ...(write.error instanceof ApiRequestError ? write.error.issues : []),
  ]
  useLearnUnsaved(dirty)

  function applyFilters(next: Filters) {
    setFilters(next)
    setSelected(question && matches(question, next) ? question.id : undefined)
  }

  function openQuestion(id: string) {
    setSelected(id)
    if (narrow) requestAnimationFrame(() => editorHeading.current?.focus())
  }

  function add() {
    if (busy) return
    const id = `question-${crypto.randomUUID()}`
    const next = { id, level: 'A1', skill: 'grammar', prompt: '', options: ['', '', ''], answer: 0 }
    edit([...questions, next])
    openQuestion(id)
    setFilters(noFilters)
    setShowErrors(false)
    write.reset()
  }

  function update(value: Record<string, unknown>) {
    if (!question || busy) return
    const next: Question = { ...value, id: question.id }
    if (value.skill !== 'listening') delete next.audio
    // Правка темы или текста не должна переключать редактор, если вопрос вышел из фильтра.
    setSelected(question.id)
    edit(replaceAt(questions, position, next))
    write.reset()
  }

  /**
   * «Удалить вопрос» уходит вместе с редактором: фокус — на соседний вопрос в списке (следующий,
   * иначе предыдущий), а в пустом списке — на заголовок «Вопросы». Сколько осталось, диктор
   * прочитает из строки «Найдено N из M»
   */
  function removeQuestion() {
    if (!question || busy) return
    const at = visible.findIndex((entry) => entry.question.id === question.id)
    const neighbour = visible[at + 1] ?? visible[at - 1]
    // id вопроса — любая строка из банка: ищем сравнением, а не селектором с подстановкой
    const row = (id: string | undefined) => () =>
      id === undefined
        ? null
        : Array.from(document.querySelectorAll<HTMLElement>('[data-question-id]')).find(
            (element) => element.dataset.questionId === id,
          )
    focusAfterRemoval([row(neighbour?.question.id), listHeading.current])
    edit(removeAt(questions, position))
    // Открытым остаётся вопрос, на который ушёл фокус: строка в фокусе и редактор совпадают
    setSelected(neighbour?.question.id)
    write.reset()
  }

  /** base — версия, поверх которой сохранить: «Сохранить мои правки поверх» берёт свежую */
  function save(base?: string) {
    if (!parsed.success) {
      setShowErrors(true)
      const firstIndex = parsed.error.issues[0]?.path[1]
      const invalid = typeof firstIndex === 'number' ? questions[firstIndex] : undefined
      if (invalid) openQuestion(invalid.id)
      return
    }
    const seen = base ?? editVersion ?? bank?.version ?? draftVersion(null)
    const json = parsed.data
    write.mutate(
      // Ответ на прошлое сохранение мог потеряться: тогда повтор с версией отправленного банка
      () =>
        retry(json.questions, (lost) =>
          learnWrite(
            courseApi.placement.$put({
              param: { siteId, slug },
              query: { version: lost ?? seen },
              json,
            }),
          ),
        ).then(() => {
          keepPlacementDraft(queryClient, { siteId, slug }, json.questions)
          return undefined
        }),
      {
        onSuccess: () => {
          setEdits(undefined)
          setEditVersion(undefined)
          setShowErrors(false)
        },
      },
    )
  }

  /** Банк с сервера для выхода из конфликта. Не загрузился — ошибка на экране, правки на месте */
  async function fetchFresh() {
    setResolveProblem(undefined)
    try {
      const query = { ...placementQuery(siteId, slug), staleTime: 0 }
      return { bank: await queryClient.fetchQuery(query) }
    } catch (error) {
      setResolveProblem(`Не удалось загрузить: ${messageOf(error)}`)
    }
  }

  /** Банк сохранили в другом месте: свежий банк с сервера вместо правок экрана */
  async function loadFresh() {
    if (resolving) return
    setResolving('fresh')
    try {
      if (!(await fetchFresh())) return
      setEdits(undefined)
      setEditVersion(undefined)
      setShowErrors(false)
      write.reset()
      // Плашка конфликта ушла вместе с кнопкой: фокус — на список вопросов
      focusAfterRemoval([listHeading.current])
      // Остальные данные — в фоне: свежий банк уже на экране, и правки снова принимаются
      void refresh()
    } finally {
      setResolving(undefined)
    }
  }

  /**
   * Свои правки поверх банка, сохранённого в другом месте: берём его свежую версию и сохраняем с
   * ней. Если банк успеют поменять ещё раз — снова 409
   */
  async function overwrite() {
    if (resolving) return
    setResolving('overwrite')
    try {
      const fresh = await fetchFresh()
      if (!fresh) return
      const version = fresh.bank?.version ?? draftVersion(null)
      setEditVersion(version)
      // Плашка конфликта уйдёт, как только начнётся запрос: фокус — на «Сохранить черновик», он
      // показывает загрузку и итог
      saveButton.current?.focus()
      save(version)
    } finally {
      setResolving(undefined)
    }
  }

  const manage = canManageCourses(site.access)
  return (
    <Screen layout="wide">
      <Breadcrumbs
        label="Путь"
        items={[
          { label: 'Курсы', link: (props) => <Link to="/courses" {...props} /> },
          {
            label: course.draft.title,
            link: (props) => <Link to="/courses/$slug" params={{ slug }} {...props} />,
          },
          { label: 'Тест уровня' },
        ]}
      />
      <PageHeader
        title="Тест уровня"
        meta={
          <div className={styles.toolbar}>
            <span>{countRu(questions.length, ['вопрос', 'вопроса', 'вопросов'])}</span>
            <span>{countRu(parts.length, ['часть', 'части', 'частей'])}</span>
            <LearnStatus
              published={Boolean(bank?.published)}
              changed={stableJson(original) !== stableJson(bank?.published ?? [])}
            />
          </div>
        }
        actions={
          manage && (
            <Button icon="plus" aria-disabled={busy || undefined} onClick={add}>
              Вопрос
            </Button>
          )
        }
      />
      {manage ? (
        <>
          <p>
            Чтобы обновить тест для учеников, сохраните банк и опубликуйте курс. Пустой банк
            скрывает тест.
          </p>
          {showErrors && !parsed.success && (
            <InlineAlert tone="danger" live>
              Исправьте поля вопросов.
            </InlineAlert>
          )}
          {/* Банк из десятков вопросов руками не перенести: выход — свежая версия или поверх */}
          <LearnWriteError
            error={write.error}
            note={conflict ? learnConflictNote(true) : undefined}
            actions={
              conflict && (
                <ConflictActions
                  stale="changed"
                  busy={busy}
                  loadingFresh={resolving === 'fresh'}
                  onLoadFresh={loadFresh}
                  onOverwrite={overwrite}
                  overwriting={resolving === 'overwrite'}
                />
              )
            }
          />
          {conflict && resolveProblem && (
            <InlineAlert tone="danger" live>
              {resolveProblem}
            </InlineAlert>
          )}
          {write.isSuccess && (
            <InlineAlert tone="success" live>
              Черновик банка сохранён.
            </InlineAlert>
          )}
          <fieldset aria-busy={busy || undefined} className={styles.editor}>
            <legend className="visually-hidden">Редактор вопросов</legend>
            <section className={styles.inspector} aria-label="Вопросы">
              <div className={styles.questionHeading}>
                <h2 ref={listHeading} tabIndex={-1}>
                  Вопросы
                </h2>
                <p role="status">
                  Найдено {visible.length} из {questions.length}
                </p>
              </div>
              <TextInput
                label="Поиск по тексту вопроса"
                type="search"
                icon="search"
                value={filters.query}
                onChange={(event) => applyFilters({ ...filters, query: event.target.value })}
              />
              <div className={styles.questionFilters}>
                <Select
                  label="Часть"
                  value={filters.skill}
                  onChange={(event) => applyFilters({ ...filters, skill: event.target.value })}
                >
                  <option value="">Все части</option>
                  {skills.map((skill) => (
                    <option key={skill} value={skill}>
                      {learnPlacementSkillLabels[skill]}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Уровень"
                  value={filters.level}
                  onChange={(event) => applyFilters({ ...filters, level: event.target.value })}
                >
                  <option value="">Все уровни</option>
                  {levels.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Тема"
                  value={filters.topic}
                  onChange={(event) => applyFilters({ ...filters, topic: event.target.value })}
                >
                  <option value="">Все темы</option>
                  {topics.map((topic) => (
                    <option key={topic} value={topic}>
                      {topic}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="quiet"
                  disabled={!filtering}
                  onClick={() => applyFilters(noFilters)}
                >
                  Сбросить
                </Button>
              </div>
              {visible.length > 0 ? (
                <ol className={styles.questionList} aria-label="Вопросы теста уровня">
                  {visible.map(({ question: item, index }) => {
                    const prompt =
                      typeof item.prompt === 'string' && item.prompt.trim()
                        ? item.prompt
                        : `Вопрос ${index + 1}`
                    const skill = LearnPlacementSkill.safeParse(item.skill).data
                    const meta = [skill && learnPlacementSkillLabels[skill], topicOf(item)]
                      .filter(Boolean)
                      .join(' · ')
                    return (
                      <li key={item.id}>
                        <Button
                          className={styles.questionRow}
                          variant="quiet"
                          aria-pressed={question?.id === item.id}
                          data-question-id={item.id}
                          onClick={() => openQuestion(item.id)}
                        >
                          {typeof item.level === 'string' && (
                            <StatusPill tone="neutral">{item.level}</StatusPill>
                          )}
                          <span className={styles.questionText}>
                            <span className={styles.questionClip} title={prompt}>
                              {prompt}
                            </span>
                            {meta && <span className={styles.questionMeta}>{meta}</span>}
                          </span>
                        </Button>
                      </li>
                    )
                  })}
                </ol>
              ) : (
                <p className={styles.questionMeta}>
                  {filtering ? 'По этим фильтрам вопросов нет.' : 'Вопросов пока нет.'}
                </p>
              )}
            </section>
            {question ? (
              <div className={styles.inspector}>
                <h2 ref={editorHeading} tabIndex={-1} className={styles.editorHeading}>
                  Вопрос {position + 1}
                </h2>
                <PlacementQuestionEditor
                  key={question.id}
                  question={question}
                  errors={errorsUnder(issues, `questions.${position}.`)}
                  onChange={update}
                />
                <FormActions>
                  <Button icon="trash" onClick={removeQuestion}>
                    Удалить вопрос
                  </Button>
                </FormActions>
              </div>
            ) : null}
          </fieldset>
          <FormActions>
            {/* После сохранения правок нет: aria-disabled, а не disabled — нажатая кнопка остаётся
                в фокусе, диктор читает итог */}
            <Button
              ref={saveButton}
              variant="primary"
              aria-disabled={dirty && !resolving ? undefined : true}
              loading={write.isPending}
              onClick={() => {
                if (dirty && !resolving) save()
              }}
            >
              Сохранить черновик
            </Button>
          </FormActions>
          <PlacementBankSummary questions={questions} />
        </>
      ) : (
        <InlineAlert tone="info">
          Банк вопросов редактируют владелец и администратор сайта.
        </InlineAlert>
      )}
    </Screen>
  )
}
