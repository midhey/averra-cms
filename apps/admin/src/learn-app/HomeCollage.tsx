import { type LearnCabinetSample, LearnLevel } from '@averra/schema'
import { LevelTag } from '../ui/LevelTag'
import { levelAt } from '../ui/notebook'
import { PaperSheet } from '../ui/PaperSheet'
import { Stamp } from '../ui/Stamp'
import { Sticker } from '../ui/Sticker'
import { Tape } from '../ui/Tape'
import styles from './HomePage.module.scss'

// Нейтральный пример, пока владелец не задал свой в настройках главной кабинета
const fallback: LearnCabinetSample = {
  label: 'Пример задания',
  sentence: 'Каждый шаг — к *цели*.',
  options: ['цели', 'паузе', 'отдыху'],
  mood: 'Шаг за шагом к цели ♡',
  note: 'Запишите то, что получилось',
}

/** Иллюстрация учебного листа в приветствии: декор, диктору не читается */
export function HomeCollage({
  level,
  sample = fallback,
}: {
  level?: (typeof LearnLevel.options)[number] | undefined
  sample?: LearnCabinetSample | undefined
}) {
  // «I *am* a student.» → до ответа, ответ, после
  const [before = '', answer = '', after = ''] = sample.sentence.split('*')
  return (
    <figure className={styles.collage} aria-hidden="true">
      <svg
        className={styles.collageWave}
        viewBox="0 0 110 40"
        width="120"
        height="44"
        aria-hidden="true"
      >
        <path d="M4 30c10-22 22-22 30 0s22 22 30 0 22-22 30 0" />
      </svg>
      <PaperSheet
        className={styles.collageSheet}
        title={sample.label ?? fallback.label}
        titleAside={
          level && <LevelTag level={levelAt(LearnLevel.options.indexOf(level))}>{level}</LevelTag>
        }
        tilt="none"
      >
        <Tape position="top" className={styles.collageTape} />
        <p className={styles.collagePrompt}>
          {before}
          <span className={styles.collageAnswer}>{answer}</span>
          {after}
        </p>
        <div className={styles.collageOptions}>
          {sample.options.map((option) => (
            <span key={option} data-correct={option === answer || undefined}>
              {option === answer ? `${option} ✓` : option}
            </span>
          ))}
        </div>
        <Stamp size="small" ring="single" tilt="none" className={styles.collageStamp}>
          Верно
        </Stamp>
      </PaperSheet>
      {sample.mood && (
        <Sticker tone={2} torn tilt="none" className={styles.collageMood}>
          {sample.mood}
        </Sticker>
      )}
      {sample.note && (
        <Sticker tone={1} tilt="none" className={styles.collageNote}>
          <Tape position="top-left" className={styles.collageNoteTape} />
          {sample.note}
        </Sticker>
      )}
      <svg
        className={styles.collageArrow}
        viewBox="0 0 130 70"
        width="140"
        height="80"
        aria-hidden="true"
      >
        <path d="M6 60C40 62 80 50 110 18" />
        <path d="M96 16l16-2-4 16" />
      </svg>
    </figure>
  )
}
