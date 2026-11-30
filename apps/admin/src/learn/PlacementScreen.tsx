import { LearnPlacementDraft } from '@averra/schema'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { stableJson } from '../editor/draft-state'
import { ApiRequestError } from '../errors'
import { SchemaForm } from '../forms/SchemaForm'
import { canManageCourses } from '../permissions'
import { siteQuery } from '../queries'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, Screen } from '../ui/Screen'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import styles from './Authoring.module.scss'
import { LearnStatus, LearnWriteError, useLearnUnsaved } from './authoring-ui'
import { courseApi, courseQuery, placementQuery, useLearnWrite } from './learn-api'
import { errorsUnder, placementQuestionFields } from './lesson-catalog'
import { PlacementBankSummary } from './PlacementBankSummary'

type Question = Record<string, unknown> & { id: string }

export function PlacementScreen({ slug }: { slug: string }) {
  usePageTitle('Банк вопросов теста уровня')
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: course } = useSuspenseQuery(courseQuery(siteId, slug))
  const { data: bank } = useSuspenseQuery(placementQuery(siteId, slug))
  const [edits, setEdits] = useState<Question[]>()
  const [selected, setSelected] = useState<string>()
  const [showErrors, setShowErrors] = useState(false)
  const write = useLearnWrite(siteId)
  const original = bank?.draft ?? []
  const questions = edits ?? original
  const position = questions.findIndex(({ id }) => id === selected)
  const question = questions[position]
  const dirty = stableJson(questions) !== stableJson(original)
  const parsed = LearnPlacementDraft.safeParse({ questions })
  const issues = [
    ...(showErrors && !parsed.success
      ? parsed.error.issues.map(({ path, message }) => ({ path: path.join('.'), message }))
      : []),
    ...(write.error instanceof ApiRequestError ? write.error.issues : []),
  ]
  const fields = { ...placementQuestionFields.properties }
  if (question?.skill !== 'listening') delete fields.audio
  useLearnUnsaved(dirty)

  function add() {
    const id = `question-${crypto.randomUUID()}`
    const next = { id, level: 'A1', skill: 'grammar', prompt: '', options: ['', '', ''], answer: 0 }
    setEdits([...questions, next])
    setSelected(id)
    setShowErrors(false)
    write.reset()
  }

  function update(value: Record<string, unknown>) {
    if (!question) return
    const next: Question = { ...value, id: question.id }
    if (value.skill !== 'listening') delete next.audio
    setEdits(questions.toSpliced(position, 1, next))
    write.reset()
  }

  function save() {
    if (!parsed.success) {
      setShowErrors(true)
      const firstIndex = parsed.error.issues[0]?.path[1]
      if (typeof firstIndex === 'number') setSelected(questions[firstIndex]?.id)
      return
    }
    write.mutate(() => courseApi.placement.$put({ param: { siteId, slug }, json: parsed.data }), {
      onSuccess: () => {
        setEdits(undefined)
        setShowErrors(false)
      },
    })
  }

  const manage = canManageCourses(site.access)
  return (
    <Screen>
      <Link to="/courses/$slug" params={{ slug }}>
        К оглавлению курса
      </Link>
      <PageHeader
        title="Банк вопросов теста уровня"
        eyebrow={course.draft.title}
        meta={
          <LearnStatus
            published={Boolean(bank?.published)}
            changed={stableJson(original) !== stableJson(bank?.published ?? [])}
          />
        }
      />
      {manage ? (
        <>
          <p>
            Чтобы обновить тест для учеников, сохраните банк и опубликуйте курс. Пустой банк
            скрывает тест.
          </p>
          <PlacementBankSummary questions={questions} />
          {showErrors && !parsed.success && (
            <InlineAlert tone="danger" live>
              Исправьте поля вопросов.
            </InlineAlert>
          )}
          <LearnWriteError error={write.error} />
          {write.isSuccess && (
            <InlineAlert tone="success" live>
              Черновик банка сохранён.
            </InlineAlert>
          )}
          <fieldset disabled={write.isPending} className={styles.editor}>
            <legend className="visually-hidden">Редактор вопросов</legend>
            <div className={styles.inspector}>
              <ol className={styles.questionList} aria-label="Вопросы теста уровня">
                {questions.map(({ id, prompt, level }, index) => (
                  <li key={id}>
                    <Button
                      size="small"
                      aria-pressed={selected === id}
                      onClick={() => setSelected(id)}
                    >
                      {typeof level === 'string' ? `${level} · ` : ''}
                      {typeof prompt === 'string' && prompt ? prompt : `Вопрос ${index + 1}`}
                    </Button>
                  </li>
                ))}
              </ol>
              <FormActions>
                <Button icon="plus" onClick={add}>
                  Добавить вопрос
                </Button>
              </FormActions>
            </div>
            {question ? (
              <div className={styles.inspector}>
                <h2>Вопрос {position + 1}</h2>
                <SchemaForm
                  key={question.id}
                  schema={{ ...placementQuestionFields, properties: fields }}
                  value={question}
                  errors={errorsUnder(issues, `questions.${position}.`)}
                  onChange={update}
                />
                <FormActions>
                  <Button
                    icon="trash"
                    onClick={() => {
                      setEdits(questions.toSpliced(position, 1))
                      setSelected((questions[position + 1] ?? questions[position - 1])?.id)
                      write.reset()
                    }}
                  >
                    Удалить вопрос
                  </Button>
                </FormActions>
              </div>
            ) : (
              <EmptyState
                title={questions.length ? 'Выберите вопрос' : 'Вопросов пока нет'}
                icon="book"
              />
            )}
          </fieldset>
          <FormActions>
            <Button variant="primary" disabled={!dirty} loading={write.isPending} onClick={save}>
              Сохранить черновик
            </Button>
          </FormActions>
        </>
      ) : (
        <InlineAlert tone="info">
          Банк вопросов редактируют владелец и администратор сайта.
        </InlineAlert>
      )}
    </Screen>
  )
}
