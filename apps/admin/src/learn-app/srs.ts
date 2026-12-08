import { learnMaxReviewInterval, type LearnSrsCard as SrsCard } from '@averra/schema'
import { addDays } from './dates'

export const GRADES = [
  { quality: 1, label: 'Не помню' },
  { quality: 3, label: 'С трудом' },
  { quality: 4, label: 'Помню' },
  { quality: 5, label: 'Легко' },
] as const
export type Grade = (typeof GRADES)[number]['quality']
type Word = Pick<SrsCard, 'word' | 'translation' | 'ipa' | 'example'>

export const isLearnedWord = (card: SrsCard) => card.reps > 0 && card.interval >= 21

export function cardKey({ word, translation }: Word) {
  const normalize = (value: string) => value.trim().normalize('NFC').toLowerCase()
  return JSON.stringify([normalize(word), normalize(translation)])
}

export function newCard(word: Word, today: string): SrsCard {
  return { ...word, ef: 2.5, interval: 0, reps: 0, lapses: 0, due: today, addedAt: today }
}

export function reviewInterval(card: SrsCard, quality: Grade) {
  if (quality < 3) return 1
  const reps = card.reps + 1
  const base = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(card.interval * card.ef)
  // Сохраняем поправку EnglishBook для уже знакомых слов.
  const interval = quality === 5 ? (reps === 1 ? 4 : Math.round(base * 1.15)) : base
  return Math.min(learnMaxReviewInterval, interval)
}

export function review(card: SrsCard, quality: Grade, today: string): SrsCard {
  const interval = reviewInterval(card, quality)
  const miss = 5 - quality
  const ef = Math.max(1.3, card.ef + 0.1 - miss * (0.08 + miss * 0.02))
  return {
    ...card,
    ef: Math.round(ef * 100) / 100,
    interval,
    reps: quality < 3 ? 0 : card.reps + 1,
    lapses: quality < 3 ? card.lapses + 1 : card.lapses,
    due: addDays(today, interval),
    firstReviewedAt: card.firstReviewedAt ?? today,
  }
}

export function dueQueue(vocab: Record<string, SrsCard>, today: string, newLimit = 15) {
  const cards = Object.entries(vocab)
  const reviewedToday = cards.filter(([, card]) => card.firstReviewedAt === today).length
  const due = cards
    .filter(([, card]) => card.due <= today && card.firstReviewedAt !== undefined)
    .sort(([, a], [, b]) => a.due.localeCompare(b.due))
  const fresh = cards
    .filter(([, card]) => card.due <= today && card.firstReviewedAt === undefined)
    .sort(([, a], [, b]) => a.addedAt.localeCompare(b.addedAt))
  return [...due, ...fresh.slice(0, Math.max(0, newLimit - reviewedToday))]
}
