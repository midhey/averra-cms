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

  const gap = (expected: string, answer: string) =>
    checkLearnAnswer(
      LearnExercise.parse({ id: 'gap', type: 'gap', prompt: '___', answers: [expected] }),
      answer,
    )

  it.each([
    ['-3', '3', false],
    ['−3', '3', false],
    ['3', '-3', false],
    ['It is -3 today.', 'it is 3 today', false],
    ['x = -3', 'x = 3', false],
    ['1, -3', '1, 3', false],
    ['-3', '-3', true],
    ['-3', '−3', true],
    ['−3', '–3', true],
    ['-3', '- 3', true],
    ['3', '− 3', false],
    ['− 3', '3', false],
    ['2,5', '- 2,5', false],
    ['-3', 'minus 3', true],
    ['x = −3', 'x = - 3', true],
    ['2 - 5 = -3', '2-5 = -3', true],
    ['2 − 5 = −3', '2 -5 = - 3', true],
    ['x - 3', 'x -3', true],
    // Знак «−» через пробел, перед знаком препинания и перед дробью без нуля — всё ещё знак
    ['Температура − 3,5 °C', 'Температура 3.5 °C', false],
    ['Температура 3,5 °C', 'Температура − 3,5 °C', false],
    ['Температура − 3,5 °C', 'Температура -3,5 °C', true],
    ['Температура − 3,5 °C', 'Температура - 3.5 °C', true],
    ['Ответ: − 3', 'Ответ: 3', false],
    ['Ответ: − 3', 'Ответ: -3', true],
    ['− 3!', '3', false],
    ['- 3!', '3', false],
    ['3', '− 3!', false],
    ['− 3!', '-3', true],
    ['−.5', '.5', false],
    ['-.5', '.5', false],
    ['.5', '−.5', false],
    ['−.5', '-,5', true],
    // Вычитание набирают и слитно: минус из ответа при этом не пропадает
    ['5 − 3', '5-3', true],
    ['x − 3', 'x-3', true],
    ['count − 1', 'count-1', true],
    ['count − 1', 'count - 1', true],
    ['count − 1', 'count 1', false],
    // Дефис и тире между словами и числами — по-прежнему не знак
    ['10–15', '10-15', true],
    ['10–15', '10 - 15', true],
    ['10-15', '10 15', true],
    ['covid-19', 'covid 19', true],
    ['(555)-1234', '555 1234', true],
    ['well-known', 'well known', true],
    ['5 apples', '— 5 apples', true],
  ])('сверяет знак числа: образец «%s», ответ «%s» — %s', (expected, answer, correct) => {
    expect(gap(expected, answer)).toBe(correct)
  })

  it.each([
    ["She's ready.", 'She is ready', true],
    ["She's ready.", 'She has ready', false],
    ["What's your name?", 'What has your name', false],
    ["There's a cat.", 'There has a cat', false],
    ["She's not ready.", 'She has not ready', false],
    ["She's already arrived.", 'She has already arrived', true],
    ["She's got a car.", 'She has got a car', true],
    ["She's got a car.", 'She is got a car', false],
    ["It's been cold.", 'It is been cold', false],
    ["Where's your brother gone?", 'Where has your brother gone', true],
    ["Who's overslept?", 'Who has overslept', true],
    ["It's all gone.", 'It has all gone', true],
    ['He has read it.', "He's read it", true],
    ["It's broken.", 'It is broken', true],
    ["I'd like tea.", 'I would like tea', true],
    ["I'd like tea.", 'I had like tea', false],
    ["I'd need help.", 'I would need help', true],
    ["I'd have gone.", 'I had have gone', false],
    ["I'd never seen it.", 'I had never seen it', true],
    ["I'd never seen it.", 'I would never seen it', false],
    ["You'd better go.", 'You had better go', true],
    ["You'd better go.", 'You would better go', false],
    ["I'd put it here.", 'I would put it here', true],
    ["I'd put it here.", 'I had put it here', true],
    ['He would agree.', "He'd agree", true],
    ['He had agreed.', "He'd agreed", true],
    ["What'd you see?", 'What would you see', true],
    ["I'd rather go.", 'I had rather go', true],
    ["I'd supply needed parts.", 'I would supply needed parts', true],
    ["I'd shed a tear.", 'I would shed a tear', true],
    ["I'd overfeed it.", 'I would overfeed it', true],
    ["She's proofread it.", 'She has proofread it', true],
    ["What's the teacher of your class done?", 'What has the teacher of your class done', true],
    // Наречие между сокращением и причастием не делает из has «is», а из had — «would»
    ["She's not yet been there.", 'She has not yet been there', true],
    ["She's not yet been there.", 'She is not yet been there', false],
    ["She's quite forgotten it.", 'She has quite forgotten it', true],
    ["She's only seen it once.", 'She has only seen it once', true],
    ["She's only a child.", 'She is only a child', true],
    ["She's only a child.", 'She has only a child', false],
    ["I'd first met him in 2010.", 'I had first met him in 2010', true],
    ["I'd first met him in 2010.", 'I would first met him in 2010', false],
    ["I'd half expected it.", 'I had half expected it', true],
    ["I'd quite like to go.", 'I would quite like to go', true],
    ["I'd quite like to go.", 'I had quite like to go', false],
  ])('раскрывает сокращение по следующему слову: «%s» и «%s» — %s', (expected, answer, correct) => {
    expect(gap(expected, answer)).toBe(correct)
    expect(gap(answer, expected)).toBe(correct)
    // Само сокращение подходит всегда
    expect(gap(expected, expected)).toBe(true)
  })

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
    expect(learnSpeechScore('It is -3 today.', 'it is minus 3 today')).toBe(1)
    expect(learnSpeechScore('Сегодня −3', 'сегодня минус 3')).toBe(1)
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
