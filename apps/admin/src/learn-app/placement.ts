import {
  LearnLevel,
  type LearnPlacementBank,
  LearnPlacementSkill,
  learnPlacementPartLength as testLength,
} from '@averra/schema'
import type { PlacementResult } from './state-schema'

type Question = LearnPlacementBank[number]
type Level = Question['level']
type Skill = Question['skill']

export type TestAnswer = { question: Question; chosen: number | null }
export type PlacementPart = { skill: Skill; questions: readonly Question[] }

export function placementParts(bank: LearnPlacementBank): PlacementPart[] {
  return LearnPlacementSkill.options.flatMap((skill) => {
    const questions = bank.filter((question) => question.skill === skill)
    return questions.length ? [{ skill, questions }] : []
  })
}

export function partLength({ questions }: PlacementPart) {
  return {
    min: Math.min(questions.length, testLength.min),
    max: Math.min(questions.length, testLength.max),
  }
}

// Модель IRT из EnglishBook. Оценка на сетке позволяет сравнить даже короткие тесты.
const grid = Array.from({ length: 181 }, (_, i) => -1.5 + i * 0.05)
export const levelIndex = (level: Level) => LearnLevel.options.indexOf(level)
const difficulty = (level: Level) => levelIndex(level) + 0.5
const correct = ({ question, chosen }: TestAnswer) => question.answer === chosen

// Сдвиг к A2 даёт лёгкий старт; при наличии только A1 и B1 первым будет A1.
const prior = { mean: 1.25, sd: 1.6 }

function estimate(answers: readonly TestAnswer[]) {
  const likelihood = grid.map((theta) => {
    let log = -((theta - prior.mean) ** 2) / (2 * prior.sd ** 2)
    for (const answer of answers) {
      const p = 0.2 + 0.8 / (1 + Math.exp(-1.7 * (theta - difficulty(answer.question.level))))
      log += Math.log(correct(answer) ? p : 1 - p)
    }
    return log
  })
  const max = Math.max(...likelihood)
  const weights = likelihood.map((log) => Math.exp(log - max))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const theta = grid.reduce((sum, point, i) => sum + point * (weights[i] ?? 0), 0) / total
  const variance = grid.reduce((sum, point, i) => sum + (point - theta) ** 2 * (weights[i] ?? 0), 0)
  return { theta, se: Math.sqrt(variance / total) }
}

function levelAt(theta: number): Level {
  const index = Math.min(LearnLevel.options.length - 1, Math.max(0, Math.floor(theta - 0.5)))
  return LearnLevel.options[index] ?? 'A1'
}

export function nextQuestion(
  { skill, questions }: PlacementPart,
  answers: readonly TestAnswer[],
  random = Math.random,
) {
  const own = answers.filter(({ question }) => question.skill === skill)
  if (own.length >= testLength.max) return undefined
  const { theta, se } = estimate(own)
  if (own.length >= testLength.min && se < 0.45) return undefined

  const used = new Set(own.map(({ question }) => question.id))
  const available = questions.filter((question) => !used.has(question.id))
  if (available.length === 0) return undefined

  const distance = (question: Question) => Math.abs(difficulty(question.level) - theta)
  const best = Math.min(...available.map(distance))
  const tied = available.filter((question) => distance(question) - best < 1e-9)
  return tied[Math.floor(random() * tied.length)]
}

export function placementResult(answers: readonly TestAnswer[], takenAt: string): PlacementResult {
  const skills: PlacementResult['skills'] = {}
  let lowest = LearnLevel.options.length
  for (const skill of LearnPlacementSkill.options) {
    const own = answers.filter(({ question }) => question.skill === skill)
    if (own.length === 0) continue
    const level = levelAt(estimate(own).theta)
    skills[skill] = level
    lowest = Math.min(lowest, levelIndex(level))
  }
  return {
    level: LearnLevel.options[lowest] ?? 'A1',
    skills,
    correct: answers.filter(correct).length,
    total: answers.length,
    takenAt,
  }
}

export function partTopics(answers: readonly TestAnswer[]) {
  const topics = new Map<string, { total: number; correct: number }>()
  for (const answer of answers) {
    const topic = answer.question.topic
    if (!topic) continue
    const score = topics.get(topic) ?? { total: 0, correct: 0 }
    score.total++
    if (correct(answer)) score.correct++
    topics.set(topic, score)
  }
  const confident: string[] = []
  const mixed: string[] = []
  for (const [topic, { total, correct }] of topics) {
    if (total >= 2) (correct === total ? confident : mixed).push(topic)
  }
  // Если есть обе категории, оставляем место хотя бы для одной уверенной темы.
  const gaps = mixed.slice(0, confident.length ? 2 : 3)
  return { confident: confident.slice(0, 3 - gaps.length), mixed: gaps }
}
