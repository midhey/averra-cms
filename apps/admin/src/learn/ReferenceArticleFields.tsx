import { LearnReferenceContent } from '@averra/schema'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { AddItemButton } from '../ui/AddItemButton'
import { Card } from '../ui/Card'
import { Disclosure } from '../ui/Disclosure'
import { TextInput } from '../ui/Field'
import { LongTextField } from '../ui/LongTextField'
import { ChoiceOptions } from './ChoiceOptions'
import { ReferenceItems } from './ReferenceItems'
import styles from './ReferenceScreen.module.scss'

type Section = LearnReferenceContent['sections'][number]
type Question = Omit<LearnReferenceContent['quiz'][number], 'answer'> & {
  answer?: number | undefined
}
export type ReferenceDraft = Omit<LearnReferenceContent, 'quiz'> & { quiz: Question[] }
type Errors = Readonly<Record<string, string>>

const blankSection = (): Section => ({ heading: '', text: '' })
const blankMistake = () => ({ wrong: '', right: '', note: '' })
const blankQuestion = (): Question => ({ prompt: '', options: ['', ''], explanation: '' })

export function blankReferenceContent(): ReferenceDraft {
  return {
    title: '',
    description: '',
    level: '',
    intro: '',
    sections: [blankSection()],
    mistakes: [blankMistake()],
    related: [],
    quiz: [blankQuestion()],
  }
}

/** «Добавить …» под списком статьи: мастер AddItemButton; пределов у этих списков нет */
function AddItem({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <AddItemButton className={styles.add} size="small" onAdd={onClick}>
      {children}
    </AddItemButton>
  )
}

function SectionCard({
  value,
  index,
  errors,
  change,
  controls,
}: {
  value: Section
  index: number
  errors: Errors
  change: (value: Section) => void
  controls: ReactNode
}) {
  const prefix = `sections.${index}.`
  const invalid = Object.keys(errors).some((path) => path.startsWith(prefix))
  const [initialOpen] = useState(index === 0 || !value.heading)
  const disclosure = useRef<HTMLDetailsElement>(null)
  const formula = value.formula ?? []
  const examples = value.examples ?? []

  useLayoutEffect(() => {
    if (invalid && disclosure.current) disclosure.current.open = true
  }, [invalid])

  return (
    <div className={styles.sectionCard}>
      <Disclosure
        variant="card"
        ref={disclosure}
        open={initialOpen}
        summary={
          <>
            {value.heading.trim() || `Раздел ${index + 1}`}
            {invalid && <span className={styles.sectionError}>Есть ошибки</span>}
          </>
        }
      >
        <div className={styles.sectionFields}>
          <TextInput
            label="Заголовок раздела"
            value={value.heading}
            maxChars={
              LearnReferenceContent.shape.sections.element.shape.heading.maxLength ?? undefined
            }
            error={errors[`${prefix}heading`]}
            onChange={(event) => change({ ...value, heading: event.target.value })}
          />
          <LongTextField
            label="Правило"
            value={value.text}
            expandable={false}
            error={errors[`${prefix}text`]}
            onChange={(text) => change({ ...value, text })}
          />
          <ReferenceItems
            label="Формула"
            items={formula}
            name={(line, i) => line.trim() || `Строка формулы ${i + 1}`}
            onChange={(next) => change({ ...value, formula: next })}
            renderItem={(line, i, update, actions) => (
              <div className={styles.itemRow}>
                <TextInput
                  label={`Строка формулы ${i + 1}`}
                  hideLabel
                  value={line}
                  mono
                  error={errors[`${prefix}formula.${i}`]}
                  onChange={(event) => update(event.target.value)}
                />
                {actions}
              </div>
            )}
            footer={
              <AddItem onClick={() => change({ ...value, formula: [...formula, ''] })}>
                Добавить строку
              </AddItem>
            }
          />
          <ReferenceItems
            label="Примеры"
            items={examples}
            name={([example], i) => example.trim() || `Пример ${i + 1}`}
            onChange={(next) => change({ ...value, examples: next })}
            renderItem={([example, translation], i, update, actions) => (
              <div className={styles.itemRow}>
                <div className={styles.exampleRow}>
                  <TextInput
                    label="Пример"
                    value={example}
                    error={errors[`${prefix}examples.${i}.0`]}
                    onChange={(event) => update([event.target.value, translation])}
                  />
                  <TextInput
                    label="Перевод"
                    value={translation}
                    error={errors[`${prefix}examples.${i}.1`]}
                    onChange={(event) => update([example, event.target.value])}
                  />
                </div>
                {actions}
              </div>
            )}
            footer={
              <AddItem onClick={() => change({ ...value, examples: [...examples, ['', '']] })}>
                Добавить пример
              </AddItem>
            }
          />
        </div>
      </Disclosure>
      <div className={styles.sectionActions}>{controls}</div>
    </div>
  )
}

export function ReferenceArticleFields({
  value,
  errors,
  onChange,
}: {
  value: ReferenceDraft
  errors: Errors
  onChange: (value: ReferenceDraft) => void
}) {
  return (
    <>
      <Card>
        <LongTextField
          label="Вступление"
          value={value.intro}
          expandable={false}
          error={errors.intro}
          onChange={(intro) => onChange({ ...value, intro })}
        />
      </Card>
      <ReferenceItems
        label="Разделы статьи"
        items={value.sections}
        min={1}
        error={errors.sections}
        name={({ heading }, index) => heading.trim() || `Раздел ${index + 1}`}
        onChange={(sections) => onChange({ ...value, sections })}
        renderItem={(value, index, change, controls) => (
          <SectionCard {...{ value, index, errors, change, controls }} />
        )}
        footer={
          <AddItem
            onClick={() => onChange({ ...value, sections: [...value.sections, blankSection()] })}
          >
            Добавить раздел
          </AddItem>
        }
      />
      <ReferenceItems
        label="Частые ошибки"
        items={value.mistakes}
        min={1}
        error={errors.mistakes}
        name={(_, index) => `Ошибка ${index + 1}`}
        onChange={(mistakes) => onChange({ ...value, mistakes })}
        renderItem={(mistake, index, change, controls) => (
          <Card className={styles.mistakeCard}>
            <div className={styles.mistakeRow}>
              <TextInput
                label="Ошибка"
                value={mistake.wrong}
                error={errors[`mistakes.${index}.wrong`]}
                onChange={(event) => change({ ...mistake, wrong: event.target.value })}
              />
              <TextInput
                label="Правильный вариант"
                value={mistake.right}
                error={errors[`mistakes.${index}.right`]}
                onChange={(event) => change({ ...mistake, right: event.target.value })}
              />
              <LongTextField
                label="Почему так"
                value={mistake.note}
                expandable={false}
                error={errors[`mistakes.${index}.note`]}
                onChange={(note) => change({ ...mistake, note })}
              />
            </div>
            {controls}
          </Card>
        )}
        footer={
          <AddItem
            onClick={() => onChange({ ...value, mistakes: [...value.mistakes, blankMistake()] })}
          >
            Добавить ошибку
          </AddItem>
        }
      />
      <ReferenceItems
        label="Мини-тренажёр"
        items={value.quiz}
        min={1}
        error={errors.quiz}
        name={(_, index) => `Задание ${index + 1}`}
        onChange={(quiz) => onChange({ ...value, quiz })}
        renderItem={(question, index, change, controls) => {
          const prefix = `quiz.${index}.`
          const questionErrors = Object.fromEntries(
            Object.entries(errors).flatMap(([path, message]) =>
              path.startsWith(prefix) ? [[path.slice(prefix.length), message]] : [],
            ),
          )
          return (
            <Card as="section" aria-label={`Задание ${index + 1}`} className={styles.question}>
              <header className={styles.questionHeader}>
                <h3>Задание {index + 1}</h3>
                {controls}
              </header>
              <LongTextField
                label="Вопрос"
                value={question.prompt}
                expandable={false}
                error={questionErrors.prompt}
                onChange={(prompt) => change({ ...question, prompt })}
              />
              <ChoiceOptions
                value={question}
                errors={questionErrors}
                min={2}
                max={4}
                reorderable
                onChange={(next) => change(next as Question)}
              />
              <LongTextField
                label="Пояснение к ответу"
                value={question.explanation}
                expandable={false}
                error={questionErrors.explanation}
                onChange={(explanation) => change({ ...question, explanation })}
              />
            </Card>
          )
        }}
        footer={
          <AddItem onClick={() => onChange({ ...value, quiz: [...value.quiz, blankQuestion()] })}>
            Добавить задание
          </AddItem>
        }
      />
    </>
  )
}
