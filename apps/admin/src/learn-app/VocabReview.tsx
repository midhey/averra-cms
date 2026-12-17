import { LearnPlayerUi, ListenButton } from '@averra/blocks/learn-player'
import { countRu, learnAudioLanguage } from '@averra/schema'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, buttonClassName } from '../ui/Button'
import { CardStack } from '../ui/CardStack'
import { cx } from '../ui/cx'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { PaperSheet } from '../ui/PaperSheet'
import { ProgressBar } from '../ui/ProgressBar'
import { Stamp } from '../ui/Stamp'
import { Switch } from '../ui/Switch'
import { Tape } from '../ui/Tape'
import { useCabinetAchievements } from './api'
import cabinet from './cabinet.module.scss'
import { dayKey } from './dates'
import { lessonNotebook } from './LessonNotebook'
import { LearnLink } from './navigation'
import { reviewWord } from './progress'
import { GRADES, type Grade, reviewInterval } from './srs'
import type { SrsCard } from './state-schema'
import { studentStore, useStudent } from './student-store'
import styles from './VocabPage.module.scss'
import { VocabStage } from './VocabStage'
import { audioWordId } from './vocab-audio'

export function VocabReview({
  ids,
  recordings,
}: {
  ids: string[]
  recordings: Record<string, string> | undefined
}) {
  const achievements = useCabinetAchievements()
  const { state } = useStudent()
  const [session, setSession] = useState(() => ({
    ids,
    again: [] as string[],
    cursor: 0,
    checked: 0,
    earned: 0,
  }))
  const [reverse, setReverse] = useState(false)
  const order = [...session.ids, ...session.again]
  const index = order.findIndex(
    (id, position) => position >= session.cursor && Object.hasOwn(state.vocab, id),
  )
  const id = order[index]
  const card = id ? state.vocab[id] : undefined
  if (!id || !card) return <ReviewDone checked={session.checked} earned={session.earned} />

  const canRetry = !session.again.includes(id)
  return (
    <div className={styles.review}>
      <header className={styles.reviewHeader}>
        <div className={cx(cabinet.container, styles.reviewControls)}>
          <LearnLink to="/vocab" className={buttonClassName({ variant: 'quiet' })}>
            <Icon name="chevron-left" size={16} /> К словарю
          </LearnLink>
          <div className={styles.reviewPosition}>
            <strong>
              Карточка {index + 1} из {order.length}
            </strong>
            <ProgressBar
              tone="level"
              value={index}
              max={order.length}
              aria-label="Пройдено карточек"
            />
          </div>
          <Switch
            className={styles.reverse}
            label="Сначала перевод"
            checked={reverse}
            onChange={(event) => setReverse(event.target.checked)}
          />
        </div>
      </header>
      <div className={cx(cabinet.container, styles.reviewBody)}>
        <FlashCard
          key={`${index}/${id}/${reverse}`}
          card={card}
          audioUrl={recordings?.[audioWordId(card.word)]}
          reverse={reverse}
          canRetry={canRetry}
          onGrade={(grade) => {
            let earned = 0
            studentStore.update((current) => {
              const updated = reviewWord(current, id, grade, dayKey(), achievements)
              earned = updated.xp - current.xp
              return updated
            })
            setSession((previous) => ({
              ...previous,
              again: earned && grade === 1 && canRetry ? [...previous.again, id] : previous.again,
              cursor: index + 1,
              checked: previous.checked + (earned > 0 ? 1 : 0),
              earned: previous.earned + earned,
            }))
          }}
        />
      </div>
    </div>
  )
}

function ReviewDone({ checked, earned }: { checked: number; earned: number }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <div className={cx(cabinet.container, styles.reviewBody)}>
      <PaperSheet rule="plain" className={styles.done}>
        <Stamp tone="success" size="small">
          Готово
        </Stamp>
        <div>
          <h1 ref={heading} tabIndex={-1}>
            Повторение завершено
          </h1>
          <p>
            Проверено карточек: {checked} · +{earned} XP
          </p>
        </div>
        <LearnLink to="/vocab" className={buttonClassName({ variant: 'primary' })}>
          К словарю
        </LearnLink>
      </PaperSheet>
    </div>
  )
}

function FlashCard({
  card,
  audioUrl,
  reverse,
  canRetry,
  onGrade,
}: {
  card: SrsCard
  audioUrl: string | undefined
  reverse: boolean
  canRetry: boolean
  onGrade: (grade: Grade) => void
}) {
  const [revealed, setRevealed] = useState(false)
  const submitted = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const answer = useRef<HTMLDivElement>(null)
  const flashCard = useRef<HTMLElement>(null)
  useEffect(() => heading.current?.focus(), [])
  useEffect(() => {
    if (revealed) answer.current?.focus()
  }, [revealed])

  const grade = useCallback(
    (quality: Grade) => {
      if (submitted.current) return
      submitted.current = true
      onGrade(quality)
    },
    [onGrade],
  )

  // Клавиши 1–4 слушает сама карточка, а не окно: оценка ставится, только когда фокус внутри
  // карточки. Случайная «1» в другом месте страницы (голосовой ввод, дрожь руки) не оценит слово
  useEffect(() => {
    const section = flashCard.current
    if (!revealed || !section) return
    const handleKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('input, textarea, select, [contenteditable]')
      )
        return
      const selected = /^[1-4]$/.test(event.key) ? GRADES[Number(event.key) - 1] : undefined
      if (!selected) return
      event.preventDefault()
      grade(selected.quality)
    }
    section.addEventListener('keydown', handleKey)
    return () => section.removeEventListener('keydown', handleKey)
  }, [revealed, grade])

  return (
    <section ref={flashCard} className={styles.flash} aria-label="Карточка для повторения">
      <HandNote size="small">
        {revealed ? 'честно оцените, как вспомнилось' : 'сначала вспомните сами'}
      </HandNote>
      <CardStack>
        <Tape />
        <PaperSheet
          rule="lined"
          className={styles.flashSheet}
          title={reverse ? 'Перевод' : 'Слово'}
          titleAside={<VocabStage card={card} />}
        >
          <h1 tabIndex={-1} ref={heading} lang={reverse ? undefined : learnAudioLanguage}>
            {reverse ? card.translation : card.word}
          </h1>
          {(!reverse || revealed) && card.ipa && <p className={cabinet.muted}>{card.ipa}</p>}
          {(!reverse || revealed) && (
            <LearnPlayerUi value={lessonNotebook}>
              <ListenButton
                text={card.word}
                language={learnAudioLanguage}
                audioUrl={audioUrl}
                label="Послушать"
                accessibleLabel={`Прослушать ${card.word}`}
              />
            </LearnPlayerUi>
          )}
          {revealed ? (
            <div className={styles.answer} ref={answer} tabIndex={-1}>
              <div lang={reverse ? learnAudioLanguage : undefined}>
                <HandNote size="large">{reverse ? card.word : card.translation}</HandNote>
              </div>
              {card.example && <p lang={learnAudioLanguage}>{card.example}</p>}
            </div>
          ) : (
            <Button
              variant="primary"
              size="xl"
              className={styles.revealAction}
              onClick={() => setRevealed(true)}
            >
              Показать ответ
            </Button>
          )}
        </PaperSheet>
      </CardStack>
      {revealed && (
        <fieldset className={styles.grades}>
          <legend className="visually-hidden">Как вспомнилось</legend>
          {GRADES.map(({ quality, label }, index) => (
            <Button
              className={styles.grade}
              key={quality}
              aria-keyshortcuts={String(index + 1)}
              onClick={() => grade(quality)}
            >
              <span>{label}</span>
              <small>
                {quality === 1 && canRetry
                  ? 'Снова сегодня'
                  : `Через ${countRu(reviewInterval(card, quality), ['день', 'дня', 'дней'])}`}
              </small>
            </Button>
          ))}
          <p className={cabinet.muted}>Пока фокус на карточке, оценки — клавишами 1–4.</p>
        </fieldset>
      )}
    </section>
  )
}
