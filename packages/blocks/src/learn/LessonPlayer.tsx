import {
  type LearnAudioMap,
  type LearnBlock,
  type LearnExercise,
  type LearnLessonContent,
  learnAudioFor,
  learnAudioLanguage,
  learnDialogueText,
} from '@averra/schema'
import {
  Fragment,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { LearnAudioContext } from './audio-context'
import { ExercisePlayer, type ExerciseResult, exerciseRevision } from './ExercisePlayer'
import { ListenButton } from './ListenButton'
import styles from './player.module.css'
import { LearnPlayerUi, PlayerButton, PlayerProgress } from './player-ui'
import { RichText } from './RichText'

export type LessonPlayerProps = {
  lesson: LearnLessonContent & { id: string; audio?: LearnAudioMap }
  language?: string
  /** exercise — задание в той редакции, на которую ответил ученик */
  onChecked?: (result: ExerciseResult, exercise: LearnExercise) => void
  study?: {
    context: string
    answered: readonly string[]
    finishId?: string
    frame?: (player: ReactNode, navigation: LessonNavigation) => ReactNode
    practiceSummary?: (exerciseIds: readonly string[]) => ReactNode
  }
  wrapBlock?: (block: LearnBlock, player: ReactNode, number?: number) => ReactNode
  /**
   * Уровень заголовка урока. В кабинете урок — главное на странице (h1), а в предпросмотре админки
   * у страницы уже есть свой h1: второй сбивает навигацию по заголовкам
   */
  titleLevel?: 1 | 2
}

export type LessonNavigation = {
  steps: readonly { id: string; done: boolean }[]
  index: number
  /** Короткая подсказка к шагу для панели внизу: «прочитайте правило», «ответьте на 2 из 5» */
  hint?: string | undefined
  previous?: () => void
  next?: () => void
  last: boolean
}

type ExerciseBlock = Extract<LearnBlock, { type: 'exercise' }>
type MaterialBlock = Exclude<LearnBlock, ExerciseBlock>
type ExercisePart = { id: string; title: string; exercises: ExerciseBlock[] }
type Part = ExercisePart | { id: string; title: string; block: MaterialBlock }

/**
 * Теория, которая начинается с заголовка, называется им, а не «Правило»: так в уроке появляется шаг
 * «Твоя очередь». Заголовок уходит в название шага, поэтому в тексте его уже нет
 */
function theoryHeading(text: string): { title: string; text: string } | undefined {
  // Переносы — и Windows (\r\n), как в parseTextBody. Разметка выделения — та же, что в RichText:
  // звёздочка без пары — часть заголовка
  const [, heading, rest] = /^\s*##[^\S\r\n]+(\S.*?)\s*?\r?\n([\s\S]*\S)/u.exec(text) ?? []
  const title = heading?.replace(/\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*/g, '$1$2').trim()
  return title && rest ? { title, text: rest } : undefined
}

function materialTitle(block: MaterialBlock): string {
  switch (block.type) {
    case 'theory':
      return theoryHeading(block.props.text)?.title ?? 'Правило'
    case 'examples':
      return 'Примеры'
    case 'vocabulary':
      return 'Слова урока'
    case 'dialogue':
      return block.props.title
    case 'phrases':
      return block.props.title ?? 'Фразы'
    case 'summary':
      return 'Что запомнить'
    case 'sources':
      return 'Источники'
  }
}

// Подсказка шага в панели урока (макеты): что сделать здесь, рукописью по центру
function materialHint(block: MaterialBlock): string | undefined {
  switch (block.type) {
    case 'theory':
      return /^(твоя|ваша) очередь/iu.test(materialTitle(block))
        ? 'выполните задание и сверьтесь с образцом'
        : 'прочитайте правило и примеры'
    case 'examples':
    case 'phrases':
      return 'прочитайте и послушайте примеры'
    case 'vocabulary':
      return 'слова попадут в ваш словарь'
    case 'dialogue':
      return 'послушайте диалог целиком'
    case 'summary':
      return 'запомните главное'
    case 'sources':
      return undefined
  }
}

function lessonParts(blocks: LearnBlock[]) {
  const parts: Part[] = []
  for (const block of blocks) {
    const previous = parts.at(-1)
    if (block.type !== 'exercise') parts.push({ id: block.id, title: materialTitle(block), block })
    else if (previous && 'exercises' in previous) previous.exercises.push(block)
    else parts.push({ id: block.id, title: 'Упражнения', exercises: [block] })
  }
  return parts
}

export function LessonPlayer(props: LessonPlayerProps) {
  return (
    <LearnAudioContext value={props.lesson.audio}>
      <LessonInstance key={props.lesson.id} {...props} />
    </LearnAudioContext>
  )
}

function LessonInstance({
  lesson,
  language = learnAudioLanguage,
  onChecked,
  study,
  wrapBlock,
  titleLevel = 1,
}: LessonPlayerProps) {
  const Title = titleLevel === 1 ? 'h1' : 'h2'
  const ui = useContext(LearnPlayerUi)
  const prefix = useId()
  const partId = (id: string) => `${prefix}-part-${id}`
  const exerciseId = (id: string) => `${prefix}-exercise-${id}`
  const entryId = (id: string) => `${partId(id)}-start`
  const [practice, setPractice] = useState<{ part: string; exercise: string }>()
  const [focus, setFocus] = useState<{ id: string; fallback?: string; top?: boolean }>()
  // Проверенные ответы живут дольше самих упражнений: на другом шаге упражнение не выводится, а по
  // возвращении показывает прежний ответ, а не чистую форму для пересдачи
  const [results, setResults] = useState<Record<string, ExerciseResult>>({})
  const mobileToc = useRef<HTMLDetailsElement>(null)
  const anchorScroll = useRef<number>(undefined)
  // Ученик сам прокрутил страницу после перехода по оглавлению. Без этого сдвиг прокрутки от
  // сворачивания оглавления (страница стала короче) выглядел бы как прокрутка и уводил на
  // последнюю часть
  const userScrolled = useRef(false)
  const parts = useMemo(() => lessonParts(lesson.blocks), [lesson.blocks])
  const [position, setPosition] = useState(() => ({
    id: parts[0]?.id,
    visited: new Set<string>(),
  }))
  const framed = Boolean(study?.frame)
  const hasTitleInFrame = Boolean(framed && ui)
  // Тетрадь в рамке урока (кабинет): по одному шагу на экран, как на макетах. Остальные части не
  // выводятся, «Дальше» и оглавление переключают шаг
  const paged = hasTitleInFrame
  const topic = lesson.topic !== lesson.title ? lesson.topic : undefined
  const practicing = parts.find(
    (part): part is ExercisePart =>
      part.id === practice?.part &&
      'exercises' in part &&
      part.exercises.some(({ id }) => id === practice.exercise),
  )
  const exercises = parts.flatMap((part) => ('exercises' in part ? part.exercises : []))
  const answered = new Set(study?.answered)
  const total = exercises.length
  const done = exercises.filter(({ props }) => answered.has(props.id)).length
  const lastNumber = new Map(exercises.map(({ id }, index) => [id, index + 1]))
  const currentIndex = Math.max(
    0,
    parts.findIndex(({ id }) => id === (practicing?.id ?? position.id)),
  )
  const current = parts[currentIndex]
  // В тетради заголовок части скрыт, поэтому собственное название шага видно только пометкой
  const headed = Boolean(
    current &&
      'block' in current &&
      current.block.type === 'theory' &&
      theoryHeading(current.block.props.text),
  )
  const showToc = Boolean(study && current)
  const selectPart = useCallback((id: string) => {
    setPosition((previous) => {
      if (id === previous.id) return previous
      const visited = new Set(previous.visited)
      if (previous.id) visited.add(previous.id)
      return { id, visited }
    })
  }, [])

  useEffect(() => {
    if (!showToc || practicing || paged) return
    const sections = parts.flatMap(({ id }) => {
      const node = document.getElementById(`${prefix}-part-${id}`)
      return node ? [{ id, node }] : []
    })
    const first = sections[0]
    if (!first) return
    const { id: firstId, node } = first
    function onScroll() {
      const details = mobileToc.current
      if (details?.open && !ui) {
        if (details.contains(document.activeElement))
          details.querySelector('summary')?.focus({ preventScroll: true })
        details.open = false
      }
      // У конца страницы якорь может не дойти до верхней полосы. Оставляем выбранную часть
      // текущей, пока ученик снова не прокрутит страницу.
      if (anchorScroll.current !== undefined && !userScrolled.current) {
        anchorScroll.current = window.scrollY
        return
      }
      if (anchorScroll.current === window.scrollY) return
      anchorScroll.current = undefined
      // Отступ цели учитывает высоту закреплённого оглавления на узком экране.
      const margin = Number.parseFloat(getComputedStyle(node).scrollMarginBlockStart) || 0
      const root = document.documentElement
      const padding = framed ? Number.parseFloat(getComputedStyle(root).scrollPaddingBlockStart) : 0
      const edge = margin + (padding || 0) + 1
      const atEnd =
        framed && window.scrollY > 0 && window.scrollY + window.innerHeight >= root.scrollHeight - 1
      const active = atEnd
        ? sections.at(-1)
        : sections.findLast(({ node }) => node.getBoundingClientRect().top <= edge)
      selectPart(active?.id ?? firstId)
    }
    function onIntent(event: Event) {
      // Перетаскивание полосы прокрутки приходит нажатием на сам корень документа
      if (event.type === 'pointerdown' && event.target !== document.documentElement) return
      userScrolled.current = true
    }
    const intents = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const
    for (const type of intents) window.addEventListener(type, onIntent, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      for (const type of intents) window.removeEventListener(type, onIntent)
      window.removeEventListener('scroll', onScroll)
    }
  }, [framed, paged, parts, prefix, practicing, selectPart, showToc, ui])

  useEffect(() => {
    if (!focus) return
    const target = document.getElementById(focus.id)
    const available =
      target && !target.matches(':disabled')
        ? target
        : focus.fallback
          ? document.getElementById(focus.fallback)
          : null
    if (!available) return
    if (framed) {
      available.focus({ preventScroll: true })
      // Шаг тетради показываем с самого верха: прокрутка к части прятала пометку шага под полосу
      if (!focus.top) available.scrollIntoView?.({ block: 'start' })
      anchorScroll.current = window.scrollY
      userScrolled.current = false
    } else available.focus()
  }, [focus, framed])

  function goToPart(part: Part) {
    if (mobileToc.current?.open) mobileToc.current.open = false
    setPractice(undefined)
    selectPart(part.id)
    setFocus({ id: partId(part.id), top: paged })
    // Новый шаг начинается сверху экрана
    if (paged && document.scrollingElement) document.scrollingElement.scrollTop = 0
  }

  function showExercise(part: ExercisePart, exercise: ExerciseBlock) {
    selectPart(part.id)
    setPractice({ part: part.id, exercise: exercise.id })
    setFocus({ id: exerciseId(exercise.id) })
  }

  function openPractice(part: ExercisePart) {
    const entry = part.exercises.find(({ props }) => !answered.has(props.id)) ?? part.exercises[0]
    if (entry) showExercise(part, entry)
  }

  function closePractice() {
    if (!practice) return
    setPractice(undefined)
    setFocus({ id: entryId(practice.part) })
  }

  function continuePractice(part: ExercisePart, blockIndex: number) {
    const next = part.exercises[blockIndex + 1]
    const following = parts[parts.indexOf(part) + 1]
    if (next) showExercise(part, next)
    else if (following) goToPart(following)
    else {
      const fallback = entryId(part.id)
      setPractice(undefined)
      setFocus({ id: study?.finishId ?? fallback, fallback })
    }
  }

  const steps = parts.map((part) => ({
    id: part.id,
    done:
      'exercises' in part
        ? part.exercises.every(({ props }) => answered.has(props.id))
        : position.visited.has(part.id),
  }))
  const links =
    showToc &&
    parts.map((part, index) => {
      const done = framed && steps[index]?.done
      const hint =
        'exercises' in part
          ? ` · ${part.exercises.filter(({ props }) => answered.has(props.id)).length}/${part.exercises.length}`
          : part.block.type === 'vocabulary'
            ? ` · ${part.block.props.items.length}`
            : ''
      return (
        <a
          key={part.id}
          className={ui?.linkClassName}
          href={`#${partId(part.id)}`}
          aria-current={part.id === current?.id ? (framed ? 'step' : 'location') : undefined}
          aria-description={done ? 'Пройдено' : undefined}
          onClick={(event) => {
            if (framed) event.preventDefault()
            goToPart(part)
          }}
        >
          {framed && (
            <span className={styles.stepMark} data-done={done || undefined} aria-hidden="true">
              {done && (
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                >
                  <path d="m3 8 3 3 7-7" strokeWidth="2" />
                </svg>
              )}
            </span>
          )}
          <span>
            {part.title}
            {hint}
          </span>
        </a>
      )
    })

  const player = (
    <div
      className={styles.player}
      data-study={study ? '' : undefined}
      data-framed={framed || undefined}
      data-notebook={ui ? '' : undefined}
      data-learn-practice={practicing ? '' : undefined}
    >
      {study && showToc && !ui && (
        <nav className={`${styles.toc} ${styles.desktopToc}`} aria-label="Части урока">
          <p>{framed ? 'В этом уроке' : study.context}</p>
          {links}
        </nav>
      )}
      {practicing && !framed && (
        <header className={styles.practiceHeader}>
          <button type="button" onClick={closePractice} aria-label="Закрыть упражнения">
            <span aria-hidden="true">×</span>
          </button>
          <PlayerProgress aria-label="Выполнено упражнений" value={done} max={total} />
          <span>
            {done} из {total}
          </span>
        </header>
      )}
      <article className={`${styles.lesson} ${styles.stack}`}>
        {(!hasTitleInFrame || topic || headed) && (
          <header className={styles.lessonIntro}>
            {framed && ui && current && (
              // Свой заголовок — как написал автор: в нём бывают Present Simple и имена
              <p className={styles.stepKind}>
                {headed ? current.title : current.title.toLocaleLowerCase('ru')}
              </p>
            )}
            {topic && <p className={styles.topic}>{topic}</p>}
            {!hasTitleInFrame && <Title>{lesson.title}</Title>}
          </header>
        )}
        {study &&
          current &&
          (ui ? (
            <div className={styles.notebookToc}>
              <ui.Toc summary={`В уроке · ${current.title}`} ref={mobileToc}>
                <nav className={styles.toc} aria-label="Части урока">
                  {links}
                </nav>
              </ui.Toc>
            </div>
          ) : (
            <details className={styles.mobileToc} ref={mobileToc}>
              <summary>
                <span className={styles.tocTitle}>В уроке · {current.title}</span>
                <span className={styles.tocCount}>
                  {currentIndex + 1} из {parts.length}
                </span>
              </summary>
              <nav className={styles.toc} aria-label="Части урока">
                {links}
              </nav>
            </details>
          ))}
        {parts.map((part) => {
          if (paged && part.id !== current?.id) return null
          const id = partId(part.id)
          const titleId = `${id}-title`
          if ('block' in part) {
            const player = (
              <section
                className={`${styles.stack} ${styles.material}`}
                id={id}
                aria-labelledby={titleId}
                tabIndex={study ? -1 : undefined}
                data-kind={part.block.type}
              >
                <h2 id={titleId}>{part.title}</h2>
                <LessonMaterial block={part.block} language={language} />
              </section>
            )
            return (
              <Fragment key={part.id}>
                {wrapBlock ? wrapBlock(part.block, player) : player}
              </Fragment>
            )
          }
          return (
            <section
              key={part.id}
              className={`${styles.stack} ${styles.practice}`}
              id={id}
              aria-labelledby={titleId}
              tabIndex={study ? -1 : undefined}
              data-current={practicing?.id === part.id || undefined}
            >
              <h2 id={titleId}>{part.title}</h2>
              {study && (
                <PlayerButton
                  className={styles.practiceStart}
                  type="button"
                  id={entryId(part.id)}
                  look="primary"
                  onClick={() => openPractice(part)}
                >
                  Открыть упражнения
                </PlayerButton>
              )}
              {part.exercises.map((block, index) => {
                const { id, props } = block
                const current = practicing?.id === part.id && practice?.exercise === id
                const number = lastNumber.get(id)
                const player = (
                  <ExercisePlayer
                    id={study ? exerciseId(id) : undefined}
                    exercise={props}
                    language={language}
                    number={number}
                    saved={results[exerciseRevision(props)]}
                    onChecked={(result) => {
                      setResults((previous) => ({
                        ...previous,
                        [exerciseRevision(props)]: result,
                      }))
                      onChecked?.(result, props)
                    }}
                    current={current}
                    onContinue={
                      current && !framed ? () => continuePractice(part, index) : undefined
                    }
                  />
                )
                return (
                  <Fragment key={id}>
                    {wrapBlock ? wrapBlock(block, player, number) : player}
                  </Fragment>
                )
              })}
              {study?.practiceSummary?.(part.exercises.map(({ props }) => props.id))}
            </section>
          )
        })}
      </article>
    </div>
  )

  if (!study?.frame) return player
  const previousPart = parts[currentIndex - 1]
  const nextPart = parts[currentIndex + 1]
  const answeredHere =
    current && 'exercises' in current
      ? current.exercises.filter(({ props }) => answered.has(props.id)).length
      : 0
  const navigation: LessonNavigation = {
    index: currentIndex,
    steps,
    hint:
      current &&
      ('exercises' in current
        ? answeredHere < current.exercises.length
          ? `ответьте на задания: ${answeredHere} из ${current.exercises.length}`
          : 'готово — можно идти дальше'
        : materialHint(current.block)),
    previous: previousPart && (() => goToPart(previousPart)),
    next: nextPart && (() => goToPart(nextPart)),
    last: !nextPart,
  }
  if (practicing) {
    const index = practicing.exercises.findIndex(({ id }) => id === practice?.exercise)
    const exercise = practicing.exercises[index]
    const previous = practicing.exercises[index - 1]
    navigation.previous = previous ? () => showExercise(practicing, previous) : closePractice
    navigation.next =
      exercise && answered.has(exercise.props.id)
        ? () => continuePractice(practicing, index)
        : undefined
    navigation.last = !nextPart && index === practicing.exercises.length - 1
  }
  return study.frame(player, navigation)
}

function LessonMaterial({ block, language }: { block: MaterialBlock; language: string }) {
  const ui = useContext(LearnPlayerUi)
  switch (block.type) {
    case 'theory': {
      const { text } = theoryHeading(block.props.text) ?? block.props
      const rule = <RichText text={text} formCards />
      return ui ? <ui.Material kind="theory">{rule}</ui.Material> : rule
    }
    case 'examples':
    case 'phrases':
      return <TextPairs items={block.props.items} language={language} />
    case 'vocabulary':
      return (
        <ul className={`${styles.rows} ${styles.vocabulary}`}>
          {block.props.items.map(({ word, ipa, translation, example }, index) => (
            <li className={styles.row} key={`${word}-${index}`}>
              <div>
                <p>
                  <strong lang={language}>{word}</strong>{' '}
                  {ipa && <span className={styles.ipa}>{ipa}</span>}
                </p>
                <p className={styles.note}>{translation}</p>
                {example && (
                  <p className={styles.note} lang={language}>
                    {example}
                  </p>
                )}
              </div>
              <ListenButton
                text={word}
                language={language}
                accessibleLabel={`Прослушать слово ${word}`}
                compact
              />
            </li>
          ))}
        </ul>
      )
    case 'dialogue':
      return <Dialogue dialogue={block.props} language={language} />
    case 'summary': {
      const summary = (
        <ul>
          {block.props.items.map((item, index) => (
            <li key={`${item}-${index}`}>{item}</li>
          ))}
        </ul>
      )
      return ui ? <ui.Material kind="summary">{summary}</ui.Material> : summary
    }
    case 'sources':
      return (
        <ul>
          {block.props.items.map(({ title, url, license }, index) => (
            <li key={`${url}-${index}`}>
              <a className={ui?.linkClassName} href={url}>
                {title}
              </a>
              {license && ` (${license})`}
            </li>
          ))}
        </ul>
      )
  }
}

function TextPairs({ items, language }: { items: readonly [string, string][]; language: string }) {
  return (
    <ul className={`${styles.rows} ${styles.examples}`}>
      {items.map(([text, translation], index) => (
        <MaterialRow kind="example" key={`${text}-${index}`}>
          <ListenButton
            text={text}
            language={language}
            accessibleLabel={`Прослушать фразу ${text}`}
            compact
          />
          <div>
            <p lang={language}>
              <strong>{text}</strong>
            </p>
            <p className={styles.note}>{translation}</p>
          </div>
        </MaterialRow>
      ))}
    </ul>
  )
}

function MaterialRow({ kind, children }: { kind: 'example' | 'dialogue'; children: ReactNode }) {
  const ui = useContext(LearnPlayerUi)
  return ui ? (
    <ui.Row kind={kind} className={styles.materialRow}>
      {children}
    </ui.Row>
  ) : (
    <li className={styles.row}>{children}</li>
  )
}

function Dialogue({
  dialogue,
  language,
}: {
  dialogue: Extract<LearnBlock, { type: 'dialogue' }>['props']
  language: string
}) {
  const [translated, setTranslated] = useState(false)
  const ui = useContext(LearnPlayerUi)
  const audio = useContext(LearnAudioContext)
  const transcript = learnDialogueText(dialogue.lines)
  return (
    <>
      {dialogue.context && <p>{dialogue.context}</p>}
      <div className={styles.actions}>
        {(!ui || learnAudioFor(audio, transcript, language)) && (
          <ListenButton
            text={transcript}
            language={language}
            label={ui ? 'Весь диалог' : 'Прослушать целиком'}
            slow
          />
        )}
        <PlayerButton
          type="button"
          aria-pressed={translated}
          onClick={() => setTranslated((shown) => !shown)}
        >
          Перевод
        </PlayerButton>
      </div>
      <ul className={styles.rows}>
        {dialogue.lines.map(({ speaker, text, translation }, index) => (
          <MaterialRow kind="dialogue" key={`${text}-${index}`}>
            <div>
              <p lang={language}>
                {speaker && <strong>{speaker}. </strong>}
                {text}
              </p>
              {translated && <p className={styles.note}>{translation}</p>}
            </div>
            <ListenButton
              text={text}
              language={language}
              accessibleLabel={`Прослушать реплику ${text}`}
              compact
            />
          </MaterialRow>
        ))}
      </ul>
    </>
  )
}
