import { isLearnedWord } from './srs'
import type { SrsCard } from './state-schema'
import styles from './VocabPage.module.scss'

export const stages = [
  { id: 'new', label: 'Новые', word: 'Новое', dots: 1 },
  { id: 'learning', label: 'Учу', word: 'Учу', dots: 2 },
  { id: 'learned', label: 'Выучено', word: 'Выучено', dots: 3 },
] as const

export type Stage = (typeof stages)[number]['id']
export const stageOf = (card: SrsCard) => stages[card.reps === 0 ? 0 : isLearnedWord(card) ? 2 : 1]

export function VocabStage({ card }: { card: SrsCard }) {
  const { id, dots, word } = stageOf(card)
  return (
    <span className={styles.stage} data-stage={id}>
      <span className={styles.dots} aria-hidden="true">
        {[1, 2, 3].map((dot) => (
          <span key={dot} data-filled={dot <= dots || undefined} />
        ))}
      </span>
      {word}
    </span>
  )
}
