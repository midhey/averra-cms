import { ListenButton } from '@averra/blocks/learn-player'
import { learnAudioLanguage, pluralRu } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { FloatingInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { learnQueries, useCabinetAchievements } from './api'
import { dayKey, displayDate } from './dates'
import { StudentDataSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { restoreWord, reviewWord, withoutWord, withWord } from './progress'
import { SiteScale } from './SiteScale'
import { dueQueue, GRADES, type Grade, isLearnedWord, review } from './srs'
import type { SrsCard } from './state-schema'
import page from './student.module.scss'
import { studentStore, useStudent } from './student-store'
import { useProfileLoading } from './sync'
import { usePageTitle } from './View'
import { audioWordId, readWordAudio } from './vocab-audio'

const wordsForms = ['слово', 'слова', 'слов'] as const

type Stage = 'new' | 'learning' | 'learned'
const stages: Record<Stage, { label: string; filter: string; level: number }> = {
  new: { label: 'Новое', filter: 'Новые', level: 1 },
  learning: { label: 'Учу', filter: 'Учу', level: 2 },
  learned: { label: 'Выучено', filter: 'Выучено', level: 3 },
}
const stageOf = (card: SrsCard): Stage =>
  card.reps === 0 ? 'new' : isLearnedWord(card) ? 'learned' : 'learning'

type Filter = 'all' | 'due' | Stage

export function VocabPage() {
  usePageTitle('Мой словарь')
  const { state, hasSnapshot } = useStudent()
  const profileLoading = useProfileLoading()
  const theme = useQuery(learnQueries.theme)
  const [wordRecordings] = useState(readWordAudio)
  const recordings = theme.data?.voiceEnabled ? wordRecordings : undefined
  const [ids, setIds] = useState<string[]>()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [removed, setRemoved] = useState<{ key: string; card: SrsCard }>()
  const clearRemoved = useCallback(() => setRemoved(undefined), [])
  // Кнопка «Удалить» пропадает вместе со строкой, и фокус с клавиатуры уходил бы в body. После
  // удаления или возврата переводим его на соседнее слово, а если слов не осталось — на заголовок
  const focusWord = useRef<string | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const key = focusWord.current
    if (key === null) return
    focusWord.current = null
    const target =
      key === ''
        ? null
        : list.current?.querySelector<HTMLElement>(`[data-remove="${CSS.escape(key)}"]`)
    ;(target ?? title.current)?.focus()
  })
  const today = dayKey()
  const cards = Object.entries(state.vocab)
  const queue = dueQueue(state.vocab, today)
  if (ids)
    return <ReviewSession ids={ids} recordings={recordings} close={() => setIds(undefined)} />
  if (profileLoading && !hasSnapshot) return <StudentDataSkeleton view="vocab" />
  const count = (stage: Stage) => cards.filter(([, card]) => stageOf(card) === stage).length
  const needle = query.trim().toLocaleLowerCase('ru')
  const shown = cards.filter(([, card]) => {
    if (filter === 'due' && card.due > today) return false
    if (filter !== 'all' && filter !== 'due' && stageOf(card) !== filter) return false
    return (
      !needle ||
      card.word.toLocaleLowerCase('ru').includes(needle) ||
      card.translation.toLocaleLowerCase('ru').includes(needle)
    )
  })
  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: `Все · ${cards.length}` },
    { id: 'due', label: `К повтору · ${queue.length}` },
    ...(['new', 'learning', 'learned'] as const).map((id) => ({ id, label: stages[id].filter })),
  ]
  return (
    <>
      <header className={page.titleRow}>
        <div className={page.head}>
          <h1 ref={title} tabIndex={-1}>
            Мой словарь
          </h1>
          {cards.length === 0 ? (
            <p>Пока пусто. Слова появятся здесь после завершения уроков со словарём.</p>
          ) : (
            <p className={page.note}>
              {cards.length} {pluralRu(cards.length, wordsForms)}
              {queue.length > 0
                ? ` · ${queue.length} ждут повторения сегодня`
                : ' · на сегодня все слова повторены'}
            </p>
          )}
        </div>
        {cards.length === 0 ? (
          <LearnLink to="/courses" className={styles.primary}>
            К урокам
          </LearnLink>
        ) : (
          queue.length > 0 && (
            <button
              className={styles.primary}
              type="button"
              onClick={() => setIds(queue.map(([id]) => id))}
            >
              Повторить слова
              <span className={page.count} aria-hidden="true">
                {queue.length}
              </span>
            </button>
          )
        )}
      </header>
      {cards.length > 0 && (
        <dl className={page.stages}>
          {(['new', 'learning', 'learned'] as const).map((stage) => (
            <div key={stage} data-stage={stage}>
              <dt>{stages[stage].filter}</dt>
              <dd>{count(stage)}</dd>
              <span
                aria-hidden="true"
                style={{ inlineSize: `${(count(stage) / cards.length) * 100}%` }}
              />
            </div>
          ))}
        </dl>
      )}
      <AddWord />
      {cards.length > 0 && (
        <section className={page.section} aria-labelledby="learn-vocab-words">
          <h2 id="learn-vocab-words" className={page.hidden}>
            Все слова
          </h2>
          <div className={page.toolbar}>
            {/* biome-ignore lint/a11y/useSemanticElements: группа переключателей, а не поля формы */}
            <div role="group" aria-label="Какие слова показать" className={page.filters}>
              {filters.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className={page.search}>
              <span className={page.hidden}>Найти слово</span>
              <input
                type="search"
                placeholder="Найти слово"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          </div>
          {shown.length === 0 ? (
            <p className={page.note}>Таких слов нет.</p>
          ) : (
            <ul className={page.words} ref={list}>
              {shown.map(([id, card], index) => {
                const stage = stageOf(card)
                return (
                  <li key={id}>
                    <div>
                      <h3 lang="en">{card.word}</h3>
                      {card.ipa && <p className={page.note}>{card.ipa}</p>}
                    </div>
                    <div>
                      <p>{card.translation}</p>
                      {card.example && (
                        <p className={page.note} lang="en">
                          {card.example}
                        </p>
                      )}
                    </div>
                    <p className={page.stage} data-level={stages[stage].level}>
                      <span aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                      {stages[stage].label}
                    </p>
                    <p className={page.due} data-now={card.due <= today || undefined}>
                      {card.due <= today
                        ? 'Пора повторить'
                        : `Повтор ${displayDate(card.due, { day: 'numeric', month: 'short' })}`}
                    </p>
                    <div className={page.wordActions}>
                      <SiteScale>
                        <ListenButton
                          text={card.word}
                          language={learnAudioLanguage}
                          audioUrl={recordings?.[audioWordId(card.word)]}
                          accessibleLabel={`Прослушать ${card.word}`}
                          compact
                        />
                      </SiteScale>
                      <button
                        type="button"
                        className={page.remove}
                        data-remove={id}
                        aria-label={`Удалить ${card.word}`}
                        title="Удалить из словаря"
                        onClick={() => {
                          focusWord.current = shown[index + 1]?.[0] ?? shown[index - 1]?.[0] ?? ''
                          studentStore.update((state) => withoutWord(state, id))
                          setRemoved({ key: id, card })
                        }}
                      >
                        <Icon name="trash" size={18} />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
      <Undo
        removed={removed}
        clear={clearRemoved}
        restored={(key) => {
          focusWord.current = key
        }}
      />
    </>
  )
}

/**
 * Слово удаляется сразу, без вопроса «вы уверены?»: вернуть его можно кнопкой здесь. Пока фокус
 * внутри уведомления, оно не исчезает — иначе кнопка пропала бы из-под клавиатуры
 */
function Undo({
  removed,
  clear,
  restored,
}: {
  removed?: { key: string; card: SrsCard }
  clear: () => void
  restored: (key: string) => void
}) {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!removed) {
      setHeld(false)
      return
    }
    if (held) return
    const timer = setTimeout(clear, 10_000)
    return () => clearTimeout(timer)
  }, [removed, clear, held])
  return (
    <div className={page.toastSlot} role="status">
      {removed && (
        <div className={page.toast}>
          Слово «{removed.card.word}» удалено
          <button
            type="button"
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
            onClick={() => {
              studentStore.update((state) => restoreWord(state, removed.key, removed.card))
              restored(removed.key)
              clear()
            }}
          >
            Вернуть
          </button>
        </div>
      )}
    </div>
  )
}

function AddWord() {
  const achievements = useCabinetAchievements()
  const [status, setStatus] = useState('')
  return (
    <form
      className={page.addWord}
      aria-labelledby="learn-add-word"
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
          const next = withWord(state, { word, translation }, dayKey(), achievements)
          added = next !== state
          return next
        })
        if (added) form.reset()
        setStatus(added ? 'Слово добавлено.' : 'Это слово с таким переводом уже есть.')
      }}
    >
      <h2 id="learn-add-word" className={page.hidden}>
        Добавить слово
      </h2>
      <FloatingInput label="Слово или фраза" name="word" required />
      <FloatingInput label="Перевод" name="translation" required />
      <button className={styles.primary} type="submit">
        <Icon name="plus" size={16} /> Добавить
      </button>
      <p role="status" className={page.status}>
        {status}
      </p>
    </form>
  )
}

function ReviewSession({
  ids,
  recordings,
  close,
}: {
  ids: string[]
  recordings?: Record<string, string>
  close: () => void
}) {
  const achievements = useCabinetAchievements()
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
        audioUrl={recordings?.[audioWordId(card.word)]}
        reverse={reverse}
        onGrade={(grade) => {
          studentStore.update((state) => reviewWord(state, id, grade, dayKey(), achievements))
          if (grade === 1 && !again.includes(id)) setAgain([...again, id])
          setIndex(index + 1)
        }}
      />
    </div>
  )
}

function FlashCard({
  card,
  audioUrl,
  reverse,
  onGrade,
}: {
  card: SrsCard
  audioUrl?: string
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
          <SiteScale>
            <ListenButton text={card.word} language={learnAudioLanguage} audioUrl={audioUrl} />
          </SiteScale>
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
