import { LearnLevel, type LearnPlacementBank, LearnPlacementSkill } from '@averra/schema'
import type { PlacementResult } from './state-schema'

type Question = LearnPlacementBank[number]
type Level = Question['level']
type Skill = Question['skill']

export type TestAnswer = { question: Question; chosen: number | null }
export const testLength = { min: 15, max: 25 }
export const skillLabels: Record<Skill, string> = {
  grammar: 'Грамматика',
  vocabulary: 'Лексика',
  reading: 'Чтение',
  listening: 'Аудирование',
}

// Модель IRT из EnglishBook. Оценка на сетке позволяет сравнить даже короткие тесты.
const grid = Array.from({ length: 181 }, (_, i) => -1.5 + i * 0.05)
const difficulty = (level: Level) => LearnLevel.options.indexOf(level) + 0.5
const correct = ({ question, chosen }: TestAnswer) => question.answer === chosen

function estimate(answers: readonly TestAnswer[], mean = 1.5, sd = 1.6) {
  const likelihood = grid.map((theta) => {
    let log = -((theta - mean) ** 2) / (2 * sd ** 2)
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
  bank: LearnPlacementBank,
  answers: readonly TestAnswer[],
  random = Math.random,
) {
  if (answers.length >= testLength.max) return undefined
  const { theta, se } = estimate(answers)
  if (answers.length >= testLength.min && se < 0.45) return undefined

  const used = new Set(answers.map(({ question }) => question.id))
  const available = bank.filter((question) => !used.has(question.id))
  if (available.length === 0) return undefined

  const skills = LearnPlacementSkill.options
  const last = answers.at(-1)?.question.skill
  const pivot = last === undefined ? 0 : skills.indexOf(last) + 1
  const order = [...skills.slice(pivot), ...skills.slice(0, pivot)]
  const asked = (skill: Skill) => answers.filter(({ question }) => question.skill === skill).length
  const [skill] = order
    .filter((skill) => available.some((question) => question.skill === skill))
    .sort((a, b) => asked(a) - asked(b))

  const pool = available.filter((question) => question.skill === skill)
  const distance = (question: Question) => Math.abs(difficulty(question.level) - theta)
  const best = Math.min(...pool.map(distance))
  const tied = pool.filter((question) => distance(question) - best < 1e-9)
  return tied[Math.floor(random() * tied.length)]
}

export function placementResult(answers: readonly TestAnswer[], takenAt: string): PlacementResult {
  const { theta } = estimate(answers)
  const skills: PlacementResult['skills'] = {}
  for (const skill of LearnPlacementSkill.options) {
    const own = answers.filter(({ question }) => question.skill === skill)
    if (own.length) skills[skill] = levelAt(estimate(own, theta, 1).theta)
  }
  return {
    level: levelAt(theta),
    skills,
    correct: answers.filter(correct).length,
    total: answers.length,
    takenAt,
  }
}
