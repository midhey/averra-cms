import type { LearnPlacementBank } from '@averra/schema'
import { expect, it } from 'vitest'
import { nextQuestion, placementResult } from './placement'

it('чередует навыки, не повторяет вопросы и завершает тест на коротком банке', () => {
  const bank: LearnPlacementBank = [
    {
      id: 'one',
      level: 'A1',
      skill: 'grammar',
      prompt: 'I ___ a student.',
      options: ['am', 'is', 'are'],
      answer: 0,
    },
    {
      id: 'two',
      level: 'A2',
      skill: 'listening',
      audio: 'Hello!',
      prompt: 'What did you hear?',
      options: ['Hello!', 'Goodbye!', 'Good morning!'],
      answer: 0,
    },
  ]
  const [first, second] = bank as [LearnPlacementBank[number], LearnPlacementBank[number]]
  const random = () => 0
  expect(nextQuestion(bank, [], random)).toEqual(first)
  const answers = [{ question: first, chosen: 0 }]
  expect(nextQuestion(bank, answers, random)).toEqual(second)
  const finished = [...answers, { question: second, chosen: null }]
  expect(nextQuestion(bank, finished, random)).toBeUndefined()
  expect(placementResult(finished, '2026-11-29')).toMatchObject({
    correct: 1,
    total: 2,
    skills: { grammar: expect.any(String), listening: expect.any(String) },
  })
})
