import { LearnPlacementBank } from '@averra/schema'
import { expect, it } from 'vitest'
import {
  nextQuestion,
  type PlacementPart,
  partTopics,
  placementParts,
  placementResult,
  type TestAnswer,
} from './placement'

type Question = LearnPlacementBank[number]

function questions(skill: Question['skill'], levels: Question['level'][]): LearnPlacementBank {
  return LearnPlacementBank.parse(
    levels.map((level, index) => ({
      id: `${skill}-${index + 1}`,
      level,
      skill,
      prompt: 'Choose the answer.',
      options: ['One', 'Two', 'Three'],
      answer: 0,
      ...(skill === 'reading' && { passage: 'Text for reading.' }),
      ...(skill === 'listening' && { audio: 'Text for listening.' }),
    })),
  )
}

const random = () => 0

function complete(part: PlacementPart, correct: boolean, prior: TestAnswer[] = []) {
  const answers = [...prior]
  for (
    let question = nextQuestion(part, answers, random);
    question;
    question = nextQuestion(part, answers, random)
  ) {
    answers.push({ question, chosen: correct ? question.answer : null })
  }
  return answers.slice(prior.length)
}

it('выделяет только навыки из банка и ставит их в порядок шкалы', () => {
  const listening = questions('listening', ['B1'])
  const grammar = questions('grammar', ['A2'])
  const vocabulary = questions('vocabulary', ['A1'])
  const reading = questions('reading', ['A1'])
  expect(placementParts([...listening, ...grammar, ...vocabulary, ...reading])).toEqual([
    { skill: 'grammar', questions: grammar },
    { skill: 'vocabulary', questions: vocabulary },
    { skill: 'reading', questions: reading },
    { skill: 'listening', questions: listening },
  ])
  expect(placementParts([...listening, ...vocabulary]).map(({ skill }) => skill)).toEqual([
    'vocabulary',
    'listening',
  ])
})

it('начинает с A2 и берёт A1 при отсутствии A2', () => {
  const bank = questions('grammar', ['B1', 'C2', 'A1', 'A2'])
  expect(nextQuestion({ skill: 'grammar', questions: bank }, [], random)?.level).toBe('A2')
  const withoutA2 = bank.filter(({ level }) => level !== 'A2')
  expect(nextQuestion({ skill: 'grammar', questions: withoutA2 }, [], random)?.level).toBe('A1')
})

it('держит длину части в пределах 8–12 вопросов без повторов и использует короткий банк целиком', () => {
  function grammar(level: Question['level'], count: number) {
    return {
      skill: 'grammar',
      questions: questions(
        'grammar',
        Array.from({ length: count }, () => level),
      ),
    } as const
  }
  const precise = complete(grammar('A1', 16), false)
  expect(precise).toHaveLength(8)
  const capped = complete(grammar('A2', 16), true)
  expect(capped).toHaveLength(12)
  expect(new Set(capped.map(({ question }) => question.id)).size).toBe(12)
  expect(complete(grammar('A1', 3), false)).toHaveLength(3)
})

it('считает навыки независимо и берёт самый низкий уровень для курса', () => {
  const grammar = complete(
    {
      skill: 'grammar',
      questions: questions('grammar', ['A2', 'B1', 'B2', 'B2', 'C1', 'C1', 'C2', 'C2']),
    },
    true,
  )
  const vocab = {
    skill: 'vocabulary',
    questions: questions('vocabulary', ['A2', 'A1', 'B1', 'C1']),
  } as const
  const vocabulary = complete(vocab, false, grammar)
  expect(vocabulary).toEqual(complete(vocab, false))
  const day = '2026-11-29'
  expect(placementResult(grammar, day).level).toBe('C1')
  expect(placementResult(vocabulary, day).level).toBe('A1')
  expect(placementResult([...grammar, ...vocabulary], day)).toEqual({
    level: 'A1',
    skills: { grammar: 'C1', vocabulary: 'A1' },
    correct: 8,
    total: 12,
    takenAt: day,
  })
})

it('показывает до трёх повторившихся тем и учитывает пропуски', () => {
  const topics = ['Еда и покупки', 'Поездки', 'Приветствия', 'Семья', 'Числа']
  const answers = topics.flatMap((topic, index) =>
    questions('vocabulary', index === 4 ? ['A1'] : ['A1', 'A1']).map((question, position) => ({
      question: { ...question, id: `${index}-${position}`, topic },
      chosen: index < 3 && position === 1 ? null : 0,
    })),
  )
  expect(partTopics(answers)).toEqual({ confident: ['Семья'], mixed: ['Еда и покупки', 'Поездки'] })
})
