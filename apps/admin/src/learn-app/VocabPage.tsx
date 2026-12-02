import { ListenButton } from '@averra/blocks/learn-player'
import { useEffect, useRef, useState } from 'react'
import { FloatingInput } from '../ui/Field'
import { dayKey, displayDate } from './dates'
import { StudentDataSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { reviewWord, withWord } from './progress'
import { dueQueue, GRADES, type Grade, review } from './srs'
import type { SrsCard } from './state-schema'
import { studentStore, useStudent } from './student-store'
import { useProfileLoading } from './sync'
import { usePageTitle } from './View'

export function VocabPage() {
  usePageTitle('Мой словарь')
  const { state, hasSnapshot } = useStudent()
  const profileLoading = useProfileLoading()
  const [ids, setIds] = useState<string[]>()
  const today = dayKey()
  const cards = Object.entries(state.vocab)
  const queue = dueQueue(state.vocab, today)
  if (ids) return <ReviewSession ids={ids} close={() => setIds(undefined)} />
  if (profileLoading && !hasSnapshot) return <StudentDataSkeleton view="vocab" />
  return (
    <>
      <header className={styles.hero}>
        <h1>Мой словарь</h1>
        {cards.length === 0 ? (
          <>
            <p>Пока пусто. Слова появятся здесь после завершения уроков со словарём.</p>
            <LearnLink to="/" className={styles.primary}>
              К урокам
            </LearnLink>
          </>
        ) : (
          <>
            <p>От твоей оценки зависит, когда карточка вернётся на повторение.</p>
            <dl className={styles.stats}>
              <div>
                <dt>Слов в словаре</dt>
                <dd>{cards.length}</dd>
              </div>
              <div>
                <dt>К повторению</dt>
                <dd>{queue.length}</dd>
              </div>
              <div>
                <dt>Выучено</dt>
                <dd>{cards.filter(([, card]) => card.interval >= 21).length}</dd>
              </div>
            </dl>
            {queue.length > 0 ? (
              <button
                className={styles.primary}
                type="button"
                onClick={() => setIds(queue.map(([id]) => id))}
              >
                Повторить слова
              </button>
            ) : (
              <p>На сегодня все слова повторены.</p>
            )}
          </>
        )}
      </header>
      <AddWord />
      {cards.length > 0 && (
        <section aria-labelledby="learn-vocab-words">
          <h2 id="learn-vocab-words">Все слова</h2>
          <ul className={styles.contents}>
            {cards.map(([id, card]) => (
              <li key={id} className={styles.word}>
                <div>
                  <h3 lang="en">
                    {card.word} {card.ipa && <span className={styles.muted}>{card.ipa}</span>}
                  </h3>
                  <p>{card.translation}</p>
                  {card.example && <p lang="en">{card.example}</p>}
                  <p className={styles.muted}>
                    {card.due <= today
                      ? 'Пора повторить'
                      : `Следующий повтор — ${displayDate(card.due)}`}
                  </p>
                </div>
                <ListenButton
                  text={card.word}
                  language="en-US"
                  accessibleLabel={`Прослушать ${card.word}`}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function AddWord() {
  const [status, setStatus] = useState('')
  return (
    <form
      className={styles.panel}
      onSubmit={(event) => {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        const word = String(data.get('word') ?? '').trim()
        const translation = String(data.get('translation') ?? '').trim()
        if (!word || !translation) {
          setStatus('Введи слово и перевод.')
          return
        }
        let added = false
        studentStore.update((state) => {
          const next = withWord(state, { word, translation }, dayKey())
          added = next !== state
          return next
        })
        if (added) form.reset()
        setStatus(added ? 'Слово добавлено.' : 'Это слово с таким переводом уже есть.')
      }}
    >
      <h2>Добавить слово</h2>
      <div className={styles.fields}>
        <FloatingInput label="Слово или фраза" name="word" required />
        <FloatingInput label="Перевод" name="translation" required />
      </div>
      <button className={styles.button} type="submit">
        Добавить
      </button>
      <p role="status">{status}</p>
    </form>
  )
}

function ReviewSession({ ids, close }: { ids: string[]; close: () => void }) {
  const { state } = useStudent()
  const [index, setIndex] = useState(0)
  const [reverse, setReverse] = useState(false)
  const [again, setAgain] = useState<string[]>([])
  const order = [...ids, ...again]
  const id = order[index]
  const card = id && Object.hasOwn(state.vocab, id) ? state.vocab[id] : undefined
  if (!id || !card)
    return (
      <section className={styles.panel}>
        <h1>Повторение завершено</h1>
        <p>Проверено карточек: {index}.</p>
        <button className={styles.primary} type="button" onClick={close}>
          К словарю
        </button>
      </section>
    )
  return (
    <div className={styles.stack}>
      <div className={styles.row}>
        <span>
          Карточка {index + 1} из {order.length}
        </span>
        <label>
          <input
            type="checkbox"
            checked={reverse}
            onChange={(event) => setReverse(event.target.checked)}
          />{' '}
          Сначала перевод
        </label>
        <button type="button" className={styles.button} onClick={close}>
          К словарю
        </button>
      </div>
      <FlashCard
        key={`${index}/${id}/${reverse}`}
        card={card}
        reverse={reverse}
        onGrade={(grade) => {
          studentStore.update((state) => reviewWord(state, id, grade, dayKey()))
          if (grade === 1 && !again.includes(id)) setAgain([...again, id])
          setIndex(index + 1)
        }}
      />
    </div>
  )
}

function FlashCard({
  card,
  reverse,
  onGrade,
}: {
  card: SrsCard
  reverse: boolean
  onGrade: (grade: Grade) => void
}) {
  const [revealed, setRevealed] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <section className={styles.flashCard}>
      <h1 tabIndex={-1} ref={heading} lang={reverse ? 'ru' : 'en'}>
        {reverse ? card.translation : card.word}
      </h1>
      {!revealed ? (
        <button type="button" className={styles.primary} onClick={() => setRevealed(true)}>
          Показать ответ
        </button>
      ) : (
        <>
          <p lang={reverse ? 'en' : 'ru'}>
            {reverse ? card.word : card.translation} {card.ipa}
          </p>
          {card.example && <p lang="en">{card.example}</p>}
          <ListenButton text={card.word} language="en-US" />
          <div className={styles.row}>
            {GRADES.map(({ quality, label }) => (
              <button
                className={styles.button}
                type="button"
                key={quality}
                onClick={() => onGrade(quality)}
              >
                {label}{' '}
                <span className={styles.muted}>
                  · {review(card, quality, dayKey()).interval} дн.
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
