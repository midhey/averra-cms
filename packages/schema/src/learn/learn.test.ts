import { describe, expect, it } from 'vitest'
import { checkLearnAnswer, learnSpeechScore } from './answers'
import { learnLessonAccess } from './common'
import {
  LearnCourse,
  LearnCourseContent,
  LearnLessonContent,
  LearnTutorFormPath,
  LearnUnit,
} from './course'
import { LearnExercise } from './exercises'
import { LearnPlacementBank } from './placement'

it('принимает путь к форме своего сайта, включая якорь', () => {
  expect(LearnTutorFormPath.parse(' /zapis/#forma ')).toBe('/zapis/#forma')
  for (const href of [
    'https://outside.example/zapis',
    '//outside.example',
    '/\\outside.example',
    'javascript:alert(1)',
  ]) {
    expect(LearnTutorFormPath.safeParse(href).success).toBe(false)
  }
})

describe('проверка ответов Learn', () => {
  const choices = {
    id: 'check',
    prompt: 'What did Amber say?',
    options: ['I am ready', 'Be quiet'],
    answer: 0,
  }
  const cases = [
    { exercise: { ...choices, type: 'choice' }, correct: 0, incorrect: 1 },
    {
      exercise: { id: 'gap', type: 'gap', prompt: 'I ___ ready', answers: ['am'] },
      correct: ' Am! ',
      incorrect: 'is',
    },
    {
      exercise: {
        id: 'order',
        type: 'order',
        prompt: 'Соберите фразу',
        answer: 'If it rains, we will stay home.',
      },
      correct: 'We’ll stay home if it rains.',
      incorrect: 'We’ll stay home when it rains.',
    },
    {
      exercise: {
        id: 'pairs',
        type: 'match',
        prompt: 'Найдите пары',
        pairs: [
          ['sun', 'солнце'],
          ['moon', 'луна'],
          ['star', 'звезда'],
        ],
      },
      correct: [0, 1, 2],
      incorrect: [1, 0, 2],
    },
    { exercise: { ...choices, type: 'listen', audio: 'I am ready' }, correct: 0, incorrect: '0' },
    {
      exercise: {
        id: 'write',
        type: 'dictation',
        audio: 'She has arrived.',
        alternatives: ['She came.'],
      },
      correct: 'She’s arrived!',
      incorrect: 'She is late.',
    },
    {
      exercise: { id: 'say', type: 'speak', phrase: 'We are ready' },
      correct: 'We’re ready.',
      incorrect: 'We are',
    },
    {
      exercise: {
        id: 'read',
        type: 'reading',
        passage:
          'Amber and Maia waited for the next bus under a small shelter at the end of the street.',
        questions: [choices, { ...choices, answer: 1 }],
      },
      correct: [0, 1],
      incorrect: [0],
    },
  ]

  it.each(cases)(
    'проверяет $exercise.type одним способом для браузера и сервера',
    ({ exercise, correct, incorrect }) => {
      const parsed = LearnExercise.parse(exercise)
      expect(checkLearnAnswer(parsed, correct)).toBe(true)
      expect(checkLearnAnswer(parsed, incorrect)).toBe(false)
      expect(checkLearnAnswer(parsed, null)).toBe(false)
    },
  )

  it('учитывает альтернативы диктанта и повторы при распознавании', () => {
    const dictation = LearnExercise.parse({
      id: 'colour',
      type: 'dictation',
      audio: 'Green is my favorite color.',
      alternatives: ['Green is my favourite colour.'],
    })
    expect(checkLearnAnswer(dictation, 'Green is my favourite colour')).toBe(true)
    expect(learnSpeechScore('Bye, bye, love', 'bye love')).toBeCloseTo(2 / 3)
    expect(learnSpeechScore('She’s arrived.', 'She has arrived.')).toBe(1)
  })
})

describe('схемы Learn', () => {
  it('обрезает пробелы категории курса, пропускает пустую и проверяет длину', () => {
    const course = { title: 'Английский', description: '' }
    expect(LearnCourseContent.parse(course)).not.toHaveProperty('category')
    expect(LearnCourseContent.parse({ ...course, category: '  Для работы  ' }).category).toBe(
      'Для работы',
    )
    expect(LearnCourseContent.parse({ ...course, category: '  ' }).category).toBeUndefined()
    const category = 'а'.repeat(40)
    expect(LearnCourseContent.parse({ ...course, category }).category).toBe(category)
    expect(LearnCourseContent.safeParse({ ...course, category: `${category}а` }).success).toBe(
      false,
    )
  })

  it('проверяет ключи блоков и вложенных упражнений', () => {
    const block = {
      id: 'first',
      type: 'exercise',
      props: { id: 'gap', type: 'gap', prompt: 'I ___ ready', answers: ['am'] },
    }
    const result = LearnLessonContent.safeParse({ title: 'Урок', blocks: [block, block] })
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([
      ['blocks', 1, 'id'],
      ['blocks', 1, 'props', 'id'],
    ])
    expect(LearnExercise.safeParse({ ...block.props, prompt: 'No gap' }).success).toBe(false)
    expect(
      LearnExercise.safeParse({
        id: 'choices',
        type: 'choice',
        prompt: 'Pick',
        options: ['A', 'B'],
        answer: 2,
      }).success,
    ).toBe(false)
  })

  it('разрешает несколько блоков одного типа и наследует режим доступа', () => {
    const lesson = {
      id: 'sample',
      content: {
        title: 'Урок',
        blocks: [
          { id: 'first', type: 'theory', props: { text: '**Правило**' } },
          { id: 'second', type: 'theory', props: { text: '*Пример*' } },
        ],
      },
    }
    const unit = LearnUnit.parse({
      id: 'unit',
      content: { title: 'Юнит', description: '' },
      lessons: [lesson],
    })
    expect(unit.access).toBe('locked')
    expect(learnLessonAccess('free', unit.lessons[0]?.access)).toBe('free')
    expect(learnLessonAccess('free', 'locked')).toBe('locked')
    expect(
      LearnCourse.safeParse({
        slug: 'course',
        content: { title: 'Курс', description: '' },
        units: [unit, { ...unit, id: 'another' }],
      }).success,
    ).toBe(false)
  })

  it('проверяет уровень, варианты, аудио и ключи вопросов placement', () => {
    const question = {
      id: 'part-1',
      level: 'A1',
      skill: 'listening',
      prompt: 'Choose one.',
      audio: 'I am here.',
      options: ['here', 'there', 'now'],
      answer: 0,
    }
    expect(LearnPlacementBank.safeParse([question]).success).toBe(true)
    expect(LearnPlacementBank.parse([{ ...question, topic: ' Еда и покупки ' }])).toEqual([
      { ...question, topic: 'Еда и покупки' },
    ])
    for (const changed of [
      { id: 'part-2', level: 'D1' },
      { id: 'part-2', options: ['here', 'there', 'there'] },
      { id: 'part-2', audio: undefined },
      { id: 'part-2', skill: 'reading', audio: undefined },
      { id: 'part-2', topic: 'А'.repeat(61) },
      {},
    ]) {
      expect(LearnPlacementBank.safeParse([question, { ...question, ...changed }]).success).toBe(
        false,
      )
    }
  })
})
