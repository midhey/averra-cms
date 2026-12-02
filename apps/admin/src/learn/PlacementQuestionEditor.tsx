import { LearnLevel, LearnPlacementSkill, learnPlacementSkillLabels } from '@averra/schema'
import { SchemaForm } from '../forms/SchemaForm'
import { Select, TextInput } from '../ui/Field'
import { LongTextField } from '../ui/LongTextField'
import styles from './Authoring.module.scss'
import { ChoiceOptions } from './ChoiceOptions'
import { placementQuestionFields } from './lesson-catalog'

const {
  options: optionSchema,
  topic,
  passage,
  audio,
  explanation,
} = placementQuestionFields.properties
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const selectValue = (value: string) => value || undefined

export function PlacementQuestionEditor({
  question,
  errors,
  onChange,
}: {
  question: Record<string, unknown>
  errors: Readonly<Record<string, string>>
  onChange: (value: Record<string, unknown>) => void
}) {
  const change = (value: Record<string, unknown>) => onChange({ ...question, ...value })

  return (
    <>
      <LongTextField
        label="Текст вопроса"
        value={text(question.prompt)}
        error={errors.prompt}
        onChange={(prompt) => change({ prompt })}
      />
      <ChoiceOptions
        value={question}
        errors={errors}
        min={optionSchema?.minItems}
        max={optionSchema?.maxItems ?? Infinity}
        reorderable
        onChange={onChange}
      />
      <div className={styles.questionFields}>
        <Select
          label="Часть"
          value={text(question.skill)}
          error={errors.skill}
          onChange={(event) => change({ skill: selectValue(event.target.value) })}
        >
          <option value="" disabled>
            Выберите часть
          </option>
          {LearnPlacementSkill.options.map((skill) => (
            <option key={skill} value={skill}>
              {learnPlacementSkillLabels[skill]}
            </option>
          ))}
        </Select>
        <Select
          label="Уровень"
          value={text(question.level)}
          error={errors.level}
          onChange={(event) => change({ level: selectValue(event.target.value) })}
        >
          <option value="" disabled>
            Выберите уровень
          </option>
          {LearnLevel.options.map((level) => (
            <option key={level}>{level}</option>
          ))}
        </Select>
        <TextInput
          label="Тема"
          value={text(question.topic)}
          {...(topic?.maxLength !== undefined && { maxChars: topic.maxLength })}
          error={errors.topic}
          onChange={(event) => change({ topic: selectValue(event.target.value) })}
        />
      </div>
      <SchemaForm
        schema={{
          ...placementQuestionFields,
          properties: {
            ...(passage && { passage }),
            ...(question.skill === 'listening' && audio && { audio }),
            ...(explanation && { explanation }),
          },
        }}
        value={question}
        errors={errors}
        onChange={onChange}
      />
    </>
  )
}
