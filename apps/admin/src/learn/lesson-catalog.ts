import {
  type LearnBlock,
  type LearnExercise,
  type LearnExerciseSet,
  LearnLessonContent,
  LearnPlacementQuestion,
  learnBlockCatalog,
  learnBlockTypes,
  learnExerciseCatalog,
  learnExerciseTypes,
} from '@averra/schema'
import { z } from 'zod'
import type { Sketch } from '../editor/BlockSketch'
import type { CatalogEntry } from '../editor/catalog'
import type { EditorBlock } from '../editor/draft'
import type { ApiIssue } from '../errors'
import type { JsonSchema } from '../forms/json-schema'

const labels: Record<string, string> = {
  title: 'Название',
  topic: 'Тема',
  grammarRef: 'Ключ статьи справочника',
  text: 'Текст',
  items: 'Список',
  lines: 'Реплики',
  word: 'Слово',
  ipa: 'Транскрипция IPA',
  translation: 'Перевод',
  example: 'Пример употребления',
  context: 'Ситуация',
  speaker: 'Имя говорящего',
  url: 'Ссылка HTTPS',
  license: 'Лицензия',
  prompt: 'Задание',
  options: 'Варианты',
  answer: 'Индекс правильного ответа',
  answers: 'Допустимые ответы',
  hint: 'Подсказка',
  explanation: 'Объяснение ответа',
  alternatives: 'Другие допустимые ответы',
  distractors: 'Лишние слова',
  pairs: 'Пары',
  audio: 'Текст для озвучки',
  phrase: 'Фраза для чтения вслух',
  passage: 'Текст для чтения',
  questions: 'Вопросы',
  skill: 'Навык',
  level: 'Уровень',
}

const multiline = new Set(['text', 'context', 'explanation', 'audio', 'passage'])
const skillLabels = {
  grammar: 'Грамматика',
  vocabulary: 'Лексика',
  reading: 'Чтение',
  listening: 'Аудирование',
}

function labelSchema(schema: JsonSchema, key: string): JsonSchema {
  return {
    ...schema,
    ...(labels[key] && { title: labels[key] }),
    ...(multiline.has(key) && { 'x-multiline': true }),
    ...(key === 'skill' && { 'x-enum-titles': skillLabels }),
    ...(key === 'answer' &&
      schema.type === 'integer' && { description: 'Первый вариант имеет индекс 0.' }),
    ...(key === 'answer' && schema.type === 'string' && { title: 'Правильное предложение' }),
    ...(schema.properties && {
      properties: Object.fromEntries(
        Object.entries(schema.properties).map(([name, child]) => [name, labelSchema(child, name)]),
      ),
    }),
    ...(schema.items && { items: labelSchema(schema.items, '') }),
    ...(schema.prefixItems && {
      prefixItems: schema.prefixItems.map((item, index) => ({
        ...item,
        title: index === 0 ? 'Исходный текст' : 'Перевод или соответствие',
      })),
    }),
  }
}

function formFor(schema: z.ZodType, omitted: readonly string[] = []) {
  const form = labelSchema(z.toJSONSchema(schema, { io: 'input' }) as JsonSchema, '')
  return {
    ...form,
    properties: Object.fromEntries(
      Object.entries(form.properties ?? {}).filter(([key]) => !omitted.includes(key)),
    ),
    required: form.required?.filter((key) => !omitted.includes(key)),
  } satisfies JsonSchema
}

export const lessonFields = formFor(LearnLessonContent.omit({ blocks: true, title: true }))
export const placementQuestionFields = formFor(LearnPlacementQuestion, ['id'])

const bar = (width: string, tone: 'light' | 'dark' | 'accent' = 'light') => ({
  kind: 'bar' as const,
  width,
  height: 7,
  tone,
})
const box = (width: string, tone: 'light' | 'dark' | 'accent' = 'light') => ({
  kind: 'box' as const,
  width,
  height: 15,
  tone,
})
const column = (...parts: Sketch['parts']): Sketch => ({ direction: 'column', parts })
const row = (...parts: Sketch['parts']): Sketch => ({ direction: 'row', parts })

type LessonBlockType = keyof typeof learnBlockCatalog
type ExerciseType = keyof typeof learnExerciseCatalog

const material = {
  theory: {
    sketch: column(bar('48%', 'dark'), bar('90%'), bar('90%'), bar('72%')),
    example: { text: 'Используй **am** после I, когда говоришь о себе.' },
  },
  examples: {
    sketch: column(bar('76%', 'dark'), bar('54%'), bar('82%', 'dark'), bar('62%')),
    example: { items: [['I am ready.', 'Я готов.']] },
  },
  vocabulary: {
    sketch: column(bar('34%', 'accent'), bar('65%', 'dark'), bar('76%')),
    example: {
      items: [{ word: 'ready', ipa: '/ˈredi/', translation: 'готовый', example: 'I am ready.' }],
    },
  },
  dialogue: {
    sketch: column(box('65%', 'accent'), box('84%'), box('53%', 'accent')),
    example: {
      title: 'Ready to go?',
      lines: [
        { speaker: 'Nora', text: 'Are you ready?', translation: 'Ты готов?' },
        { speaker: 'Mia', text: 'Yes, I am.', translation: 'Да, готова.' },
      ],
    },
  },
  summary: {
    sketch: column(bar('42%', 'dark'), box('66%'), box('82%')),
    example: { items: ['После I ставим am.', 'В вопросе глагол ставим перед подлежащим.'] },
  },
  phrases: {
    sketch: column(box('65%', 'dark'), bar('50%'), box('85%')),
    example: { items: [['I am on my way.', 'Я уже в пути.']] },
  },
  sources: {
    sketch: column(bar('47%', 'dark'), bar('75%', 'accent'), bar('45%')),
    example: { items: [{ title: 'Укажите источник', url: 'https://example.com' }] },
  },
} satisfies {
  [T in LessonBlockType]: { sketch: Sketch; example: Extract<LearnBlock, { type: T }>['props'] }
}

const exercises = {
  choice: {
    sketch: column(bar('68%', 'dark'), box('72%'), box('72%', 'accent')),
    example: { prompt: 'I ___ ready.', options: ['am', 'is'], answer: 0 },
  },
  gap: {
    sketch: row(bar('26%', 'dark'), bar('35%', 'accent'), bar('30%')),
    example: { prompt: 'I ___ ready.', answers: ['am'] },
  },
  order: {
    sketch: row(box('26%'), box('37%', 'accent'), box('24%')),
    example: { prompt: 'Собери предложение.', answer: 'I am ready.' },
  },
  match: {
    sketch: row(box('29%'), bar('20%', 'accent'), box('29%', 'dark')),
    example: {
      prompt: 'Соедини слова и перевод.',
      pairs: [
        ['ready', 'готовый'],
        ['here', 'здесь'],
        ['late', 'поздно'],
      ],
    },
  },
  reading: {
    sketch: column(bar('90%'), bar('82%'), bar('63%'), box('72%', 'dark')),
    example: {
      passage:
        'Nora is ready to go. Mia is still looking for her keys. They both want to get there early.',
      questions: [{ prompt: 'Кто ищет ключи?', options: ['Mia', 'Nora'], answer: 0 }],
    },
  },
  listen: {
    sketch: column(box('32%', 'accent'), bar('63%', 'dark'), box('74%')),
    example: {
      audio: 'Mia is looking for her keys.',
      prompt: 'Что ищет Миа?',
      options: ['Ключи', 'Кошелёк'],
      answer: 0,
    },
  },
  dictation: {
    sketch: column(box('40%', 'accent'), bar('85%', 'dark')),
    example: { audio: 'I am ready to go.' },
  },
  speak: {
    sketch: column(bar('72%', 'dark'), box('25%', 'accent'), bar('56%')),
    example: { phrase: 'I am ready to go.', translation: 'Я готов идти.' },
  },
} satisfies {
  [T in ExerciseType]: {
    sketch: Sketch
    example: Omit<Extract<LearnExercise, { type: T }>, 'id' | 'type'>
  }
}

export const lessonCatalog: readonly CatalogEntry[] = [
  ...(Object.keys(material) as LessonBlockType[]).map((type) => ({
    type,
    ...learnBlockCatalog[type],
    ...material[type],
    schema: formFor(learnBlockTypes[type].shape.props),
    category: 'lesson-content' as const,
    isNew: false,
    custom: false,
  })),
  ...(Object.keys(exercises) as ExerciseType[]).map((type) => ({
    type,
    ...learnExerciseCatalog[type],
    ...exercises[type],
    schema: formFor(learnExerciseTypes[type], ['id', 'type']),
    category: 'lesson-exercises' as const,
    isNew: false,
    custom: false,
  })),
]

export const isLessonExercise = (type: string): type is ExerciseType =>
  Object.hasOwn(learnExerciseCatalog, type)

export const availableLessonBlocks = (sets: readonly LearnExerciseSet[]) =>
  lessonCatalog.filter(
    ({ type }) => !isLessonExercise(type) || sets.includes(learnExerciseCatalog[type].set),
  )

export function lessonEditorBlocks(blocks: LearnBlock[]): EditorBlock[] {
  return blocks.map(({ type, id, props }) => ({
    id,
    type: type === 'exercise' && 'type' in props ? props.type : type,
    props,
  }))
}

export function lessonBlockForSave({ id, type, props }: EditorBlock) {
  return isLessonExercise(type)
    ? { id, type: 'exercise', props: { ...props, type } }
    : { id, type, props }
}

export const lessonBlocksForSave = (blocks: readonly EditorBlock[]) =>
  blocks.map(lessonBlockForSave)

export function newLessonBlock(entry: CatalogEntry): EditorBlock {
  // Удалённый ключ упражнения нельзя назначать заново: по нему хранятся ответы учеников.
  const id = `${entry.type}-${crypto.randomUUID()}`
  const props = structuredClone(entry.example) as Record<string, unknown>
  return {
    id,
    type: entry.type,
    props: isLessonExercise(entry.type) ? { ...props, id, type: entry.type } : props,
  }
}

export function errorsUnder(issues: readonly ApiIssue[], prefix: string) {
  return Object.fromEntries(
    issues
      .filter(({ path }) => path.startsWith(prefix))
      .map(({ path, message }) => [path.slice(prefix.length), message]),
  )
}
