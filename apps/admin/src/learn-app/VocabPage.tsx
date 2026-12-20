import { LearnPlayerUi, ListenButton } from '@averra/blocks/learn-player'
import { countRu, learnAudioLanguage, pluralRu } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, buttonClassName, IconButton } from '../ui/Button'
import { CardStack } from '../ui/CardStack'
import { cx } from '../ui/cx'
import { Disclosure } from '../ui/Disclosure'
import { FloatingInput, TextInput } from '../ui/Field'
import { FilterChips } from '../ui/FilterChips'
import { HandNote } from '../ui/HandNote'
import { PaperSheet } from '../ui/PaperSheet'
import { Tape } from '../ui/Tape'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { learnQueries, useCabinetAchievements } from './api'
import { CabinetHeading } from './CabinetHeading'
import cabinet from './cabinet.module.scss'
import { dayKey, displayDate } from './dates'
import { StudentDataSkeleton } from './LearnSkeleton'
import { lessonNotebook } from './LessonNotebook'
import { LearnLink } from './navigation'
import { restoreWord, withoutWord, withWord } from './progress'
import { dueQueue } from './srs'
import type { SrsCard } from './state-schema'
import { studentStore, useStudent } from './student-store'
import { useProfileLoading } from './sync'
import { usePageTitle } from './View'
import styles from './VocabPage.module.scss'
import { VocabReview } from './VocabReview'
import { type Stage, stageOf, stages, VocabStage } from './VocabStage'
import { audioWordId, readWordAudio } from './vocab-audio'

const wordsForms = ['слово', 'слова', 'слов'] as const
const PAGE_SIZE = 10
/** Слово и перевод по 1500 символов с примером и счётчиками укладываются в предел карточки */
const wordMaxLength = 1500

type Filter = 'all' | 'due' | Stage
type WordEntry = [string, SrsCard]

export function VocabPage({ reviewing }: { reviewing: boolean }) {
  usePageTitle(reviewing ? 'Повторение слов' : 'Мой словарь')
  const { state, hasSnapshot } = useStudent()
  const profileLoading = useProfileLoading()
  const { data: theme } = useQuery(learnQueries.theme)
  const [wordRecordings] = useState(readWordAudio)
  const recordings = theme?.voiceEnabled ? wordRecordings : undefined
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [removed, setRemoved] = useState<{ key: string; card: SrsCard }>()
  const clearRemoved = useCallback(() => setRemoved(undefined), [])
  const focusWord = useRef<string | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const wasReviewing = useRef(reviewing)
  useEffect(() => {
    if (wasReviewing.current && !reviewing) title.current?.focus()
    wasReviewing.current = reviewing
  }, [reviewing])
  // После удаления строки фокус остаётся в списке, а без строк возвращается к заголовку.
  useEffect(() => {
    const key = focusWord.current
    if (key === null) return
    focusWord.current = null
    const target = key
      ? list.current?.querySelector<HTMLElement>(`[data-remove="${CSS.escape(key)}"]`)
      : null
    ;(target ?? title.current)?.focus()
  })

  const today = dayKey()
  const queue = dueQueue(state.vocab, today)
  // На телефоне вместо стопки карточек — кнопка повтора под этапами (макет VocabV3Mobile)
  const phone = useMediaQuery(PHONE_SCREEN)
  if (profileLoading && !hasSnapshot) return <StudentDataSkeleton view="vocab" />
  if (reviewing) return <VocabReview ids={queue.map(([id]) => id)} recordings={recordings} />

  const cards = Object.entries(state.vocab)
  const counts = { new: 0, learning: 0, learned: 0 }
  for (const [, card] of cards) counts[stageOf(card).id]++
  const needle = query.trim().toLocaleLowerCase('ru')
  const shown = cards.filter(([, card]) => {
    if (filter === 'due' && card.due > today) return false
    if (filter !== 'all' && filter !== 'due' && stageOf(card).id !== filter) return false
    return (
      !needle ||
      [card.word, card.translation].some((text) => text.toLocaleLowerCase('ru').includes(needle))
    )
  })
  const filters: { value: Filter; label: string; count: number }[] = [
    { value: 'all', label: 'Все', count: cards.length },
    {
      value: 'due',
      label: 'К повтору',
      count: cards.filter(([, card]) => card.due <= today).length,
    },
    ...stages.map(({ id, label }) => ({ value: id, label, count: counts[id] })),
  ]
  const first = queue[0]?.[1]

  return (
    <>
      <CabinetHeading
        className={styles.heading}
        aside={
          first &&
          !phone && (
            <CardStack className={styles.preview}>
              <Tape position="top-right" />
              <div className={styles.previewCopy}>
                <p className={styles.label}>На сегодня</p>
                <strong lang={learnAudioLanguage}>{first.word}</strong>
                {queue.length > 1 && (
                  <HandNote size="small">
                    …и ещё {countRu(queue.length - 1, ['карточка', 'карточки', 'карточек'])}
                  </HandNote>
                )}
              </div>
              <LearnLink
                to="/vocab"
                search={{ review: true }}
                className={cx(
                  buttonClassName({ variant: 'primary', size: 'xl' }),
                  styles.reviewAction,
                )}
              >
                Повторить слова <span className={styles.count}>{queue.length}</span>
              </LearnLink>
            </CardStack>
          )
        }
      >
        <HandNote>
          слова из уроков возвращаются сами <span aria-hidden="true">✎</span>
        </HandNote>
        <h1 ref={title} tabIndex={-1}>
          Мой словарь
        </h1>
        {cards.length === 0 ? (
          <>
            <p>Пока пусто. Слова появятся здесь после завершения уроков со словарём.</p>
            <LearnLink
              to="/courses"
              className={cx(buttonClassName({ variant: 'primary' }), styles.emptyAction)}
            >
              К урокам
            </LearnLink>
          </>
        ) : (
          <>
            <p className={styles.summary}>
              {countRu(cards.length, wordsForms)} ·{' '}
              <strong>
                {queue.length > 0
                  ? `${queue.length} ${pluralRu(queue.length, ['ждёт', 'ждут', 'ждут'])} повторения сегодня`
                  : 'На сегодня всё повторено'}
              </strong>
            </p>
            <div className={styles.stages}>
              <div className={styles.stageTrack} aria-hidden="true">
                {stages.map(({ id }) => (
                  <span key={id} data-stage={id} style={{ flexGrow: counts[id] }} />
                ))}
              </div>
              <dl className={styles.stageLegend} aria-label="Слова по этапам">
                {stages.map(({ id, label }) => (
                  <div key={id} data-stage={id}>
                    <dt>{label}</dt>
                    <dd>{counts[id]}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {queue.length > 0 && phone && (
              <LearnLink
                to="/vocab"
                search={{ review: true }}
                className={cx(
                  buttonClassName({ variant: 'primary', size: 'xl' }),
                  styles.reviewNarrow,
                )}
              >
                Повторить слова <span className={styles.count}>{queue.length}</span>
              </LearnLink>
            )}
          </>
        )}
      </CabinetHeading>

      <div className={cx(cabinet.sections, styles.sections)}>
        <AddWord />
        {cards.length > 0 && (
          <section className={cabinet.section} aria-labelledby="learn-vocab-words">
            <h2 id="learn-vocab-words" className="visually-hidden">
              Все слова
            </h2>
            <div className={styles.toolbar}>
              <FilterChips
                label="Какие слова показать"
                options={filters}
                value={filter}
                onChange={(value) => {
                  setFilter(value)
                  setLimit(PAGE_SIZE)
                }}
              />
              <TextInput
                type="search"
                label="Найти слово"
                placeholder="Найти слово"
                hideLabel
                icon="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setLimit(PAGE_SIZE)
                }}
              />
            </div>
            {shown.length === 0 ? (
              <p role="status" className={cabinet.muted}>
                Таких слов нет.
              </p>
            ) : (
              <PaperSheet numbered rule="plain" className={styles.words}>
                <div className={styles.wordHead} aria-hidden="true">
                  <span>Слово</span>
                  <span>Перевод и пример</span>
                  <span>Этап</span>
                  <span>Повтор</span>
                </div>
                {/* biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка. */}
                <ol ref={list} role="list" aria-label="Слова">
                  {shown.slice(0, limit).map(([id, card], index) => (
                    <WordRow
                      key={id}
                      entry={[id, card]}
                      today={today}
                      audioUrl={recordings?.[audioWordId(card.word)]}
                      remove={() => {
                        focusWord.current = shown[index + 1]?.[0] ?? shown[index - 1]?.[0] ?? ''
                        studentStore.update((current) => withoutWord(current, id))
                        setRemoved({ key: id, card })
                      }}
                    />
                  ))}
                </ol>
              </PaperSheet>
            )}
            {shown.length > limit && (
              <Button
                className={styles.more}
                onClick={() => {
                  // Фокус — на первое новое слово: на последней порции кнопка исчезнет
                  focusWord.current = shown[limit]?.[0] ?? null
                  setLimit(limit + PAGE_SIZE)
                }}
              >
                Показать ещё {countRu(shown.length - limit, wordsForms)}
              </Button>
            )}
          </section>
        )}
        <Undo
          removed={removed}
          clear={clearRemoved}
          focusAfter={(key) => {
            focusWord.current = key
          }}
        />
      </div>
    </>
  )
}

function WordRow({
  entry: [id, card],
  today,
  audioUrl,
  remove,
}: {
  entry: WordEntry
  today: string
  audioUrl: string | undefined
  remove: () => void
}) {
  const due = card.due <= today
  return (
    <li className={styles.wordRow} data-due={due || undefined}>
      <div className={styles.wordTerm}>
        <h3 lang={learnAudioLanguage}>{card.word}</h3>
        {card.ipa && <p className={cabinet.muted}>{card.ipa}</p>}
      </div>
      <div className={styles.wordMeaning}>
        <p>{card.translation}</p>
        {card.example && (
          <p className={cabinet.muted} lang={learnAudioLanguage}>
            {card.example}
          </p>
        )}
      </div>
      <VocabStage card={card} />
      <p className={styles.due} data-now={due || undefined}>
        {due ? (
          'Пора повторить'
        ) : (
          <>
            Повтор{' '}
            <time dateTime={card.due}>
              {displayDate(card.due, { day: 'numeric', month: 'short' })}
            </time>
          </>
        )}
      </p>
      <div className={styles.wordActions}>
        <LearnPlayerUi value={lessonNotebook}>
          <ListenButton
            text={card.word}
            language={learnAudioLanguage}
            audioUrl={audioUrl}
            accessibleLabel={`Прослушать ${card.word}`}
            compact
          />
        </LearnPlayerUi>
        <IconButton
          variant="secondary"
          label={`Удалить ${card.word}`}
          data-remove={id}
          icon="trash"
          onClick={remove}
        />
      </div>
    </li>
  )
}

/**
 * «Вернуть» после удаления слова. Уведомление не исчезает по таймеру: с клавиатуры до него много
 * Tab, и за десять секунд можно не успеть. Оно стоит до следующего удаления (тогда вернуть можно
 * последнее слово), до «Вернуть» или до «Скрыть». `focusAfter('')` — фокус на заголовок словаря
 */
function Undo({
  removed,
  clear,
  focusAfter,
}: {
  removed: { key: string; card: SrsCard } | undefined
  clear: () => void
  focusAfter: (key: string) => void
}) {
  return (
    <div className={styles.toastSlot} role="status">
      {removed && (
        <div className={styles.toast}>
          Слово «{removed.card.word}» удалено
          <Button
            size="small"
            onClick={() => {
              studentStore.update((state) => restoreWord(state, removed.key, removed.card))
              focusAfter(removed.key)
              clear()
            }}
          >
            Вернуть
          </Button>
          <IconButton
            label="Скрыть уведомление"
            icon="close"
            size="small"
            onClick={() => {
              // Кнопка исчезает вместе с уведомлением: фокус — на заголовок словаря
              focusAfter('')
              clear()
            }}
          />
        </div>
      )}
    </div>
  )
}

function AddWord() {
  const achievements = useCabinetAchievements()
  const mobile = useMediaQuery(PHONE_SCREEN)
  const [expanded, setExpanded] = useState(false)
  const [status, setStatus] = useState('')
  return (
    <Disclosure
      className={styles.addWord}
      summary={<span className={styles.addWordSummary}>+ своё слово</span>}
      variant="add"
      open={!mobile || expanded}
      onToggle={(event) => {
        if (mobile) setExpanded(event.currentTarget.open)
      }}
    >
      <form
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
        <h2 id="learn-add-word" className={mobile ? 'visually-hidden' : undefined}>
          + своё слово
        </h2>
        {/* Предел карточки на сервере — 4000 символов JSON со словом, переводом и счётчиками:
            длиннее он молча пропустил бы слово. Поэтому поле не даёт ввести больше */}
        <FloatingInput label="Слово или фраза" name="word" required maxLength={wordMaxLength} />
        <FloatingInput label="Перевод" name="translation" required maxLength={wordMaxLength} />
        <Button type="submit" size="large" className={styles.addAction}>
          Добавить
        </Button>
        <p role="status" className={styles.status}>
          {status}
        </p>
      </form>
    </Disclosure>
  )
}
