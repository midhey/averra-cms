import type { LearnBlock, LearnLessonContent } from '@averra/schema'
import { Fragment, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ExercisePlayer, type ExerciseResult } from './ExercisePlayer'
import { ListenButton } from './ListenButton'
import styles from './player.module.css'
import { RichText } from './RichText'

export type LessonPlayerProps = {
  lesson: LearnLessonContent & { id: string }
  language?: string
  onChecked?: (result: ExerciseResult) => void
  study?: { context: string; answered: readonly string[]; finishId?: string }
  wrapBlock?: (block: LearnBlock, player: ReactNode, number?: number) => ReactNode
  /**
   * Уровень заголовка урока. В кабинете урок — главное на странице (h1), а в предпросмотре админки
   * у страницы уже есть свой h1: второй сбивает навигацию по заголовкам
   */
  titleLevel?: 1 | 2
}

type ExerciseBlock = Extract<LearnBlock, { type: 'exercise' }>
type MaterialBlock = Exclude<LearnBlock, ExerciseBlock>
type Part = { id: string; title: string } & (
  | { block: MaterialBlock }
  | { exercises: ExerciseBlock[] }
)

function materialTitle(block: MaterialBlock): string {
  switch (block.type) {
    case 'theory':
      return 'Правило'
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
  return <LessonInstance key={props.lesson.id} {...props} />
}

function LessonInstance({
  lesson,
  language = 'en-US',
  onChecked,
  study,
  wrapBlock,
  titleLevel = 1,
}: LessonPlayerProps) {
  const Title = titleLevel === 1 ? 'h1' : 'h2'
  const prefix = useId()
  const partId = (id: string) => `${prefix}-part-${id}`
  const exerciseId = (id: string) => `${prefix}-exercise-${id}`
  const entryId = (id: string) => `${partId(id)}-start`
  const [practice, setPractice] = useState<{ part: string; exercise: string }>()
  const [currentPart, setCurrentPart] = useState<string>()
  const [focus, setFocus] = useState<{ id: string; fallback?: string }>()
  const mobileToc = useRef<HTMLDetailsElement>(null)
  const parts = useMemo(() => lessonParts(lesson.blocks), [lesson.blocks])
  const practicing = parts.find(
    (part) =>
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
    parts.findIndex(({ id }) => id === currentPart),
  )
  const current = parts[currentIndex]
  const showToc = Boolean(study && current)

  useEffect(() => {
    if (!showToc || practicing) return
    const sections = parts.flatMap(({ id }) => {
      const node = document.getElementById(`${prefix}-part-${id}`)
      return node ? [{ id, node }] : []
    })
    const first = sections[0]
    if (!first) return
    const { id: firstId, node } = first
    function onScroll() {
      const details = mobileToc.current
      if (details?.open) {
        if (details.contains(document.activeElement))
          details.querySelector('summary')?.focus({ preventScroll: true })
        details.open = false
      }
      // Отступ цели учитывает высоту закреплённого оглавления на узком экране.
      const margin = Number.parseFloat(getComputedStyle(node).scrollMarginBlockStart) || 0
      const active = sections.findLast(({ node }) => node.getBoundingClientRect().top <= margin + 1)
      setCurrentPart(active?.id ?? firstId)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [parts, prefix, practicing, showToc])

  useEffect(() => {
    if (!focus) return
    const target = document.getElementById(focus.id)
    const available =
      target && !target.matches(':disabled')
        ? target
        : focus.fallback
          ? document.getElementById(focus.fallback)
          : null
    available?.focus()
  }, [focus])

  function openPractice(part: Extract<Part, { exercises: ExerciseBlock[] }>) {
    const entry = part.exercises.find(({ props }) => !answered.has(props.id)) ?? part.exercises[0]
    if (!entry) return
    setPractice({ part: part.id, exercise: entry.id })
    setFocus({ id: exerciseId(entry.id) })
  }

  function closePractice() {
    if (!practice) return
    setPractice(undefined)
    setFocus({ id: entryId(practice.part) })
  }

  function continuePractice(
    part: Extract<Part, { exercises: ExerciseBlock[] }>,
    blockIndex: number,
  ) {
    const next = part.exercises[blockIndex + 1]
    if (next) {
      setPractice({ part: part.id, exercise: next.id })
      setFocus({ id: exerciseId(next.id) })
    } else {
      const following = parts[parts.indexOf(part) + 1]
      const fallback = entryId(part.id)
      setPractice(undefined)
      setFocus({ id: following ? partId(following.id) : (study?.finishId ?? fallback), fallback })
    }
  }

  const links =
    showToc &&
    parts.map((part) => {
      const hint =
        'exercises' in part
          ? ` · ${part.exercises.filter(({ props }) => answered.has(props.id)).length}/${part.exercises.length}`
          : part.block.type === 'vocabulary'
            ? ` · ${part.block.props.items.length}`
            : ''
      return (
        <a
          key={part.id}
          href={`#${partId(part.id)}`}
          aria-current={part.id === current?.id ? 'location' : undefined}
          onClick={() => {
            setCurrentPart(part.id)
            if (mobileToc.current?.open) mobileToc.current.open = false
            setFocus({ id: partId(part.id) })
          }}
        >
          {part.title}
          {hint}
        </a>
      )
    })

  return (
    <div
      className={styles.player}
      data-study={study ? '' : undefined}
      data-learn-practice={practicing ? '' : undefined}
    >
      {study && showToc && (
        <nav className={`${styles.toc} ${styles.desktopToc}`} aria-label="Части урока">
          <p>{study.context}</p>
          {links}
        </nav>
      )}
      {practicing && (
        <header className={styles.practiceHeader}>
          <button type="button" onClick={closePractice} aria-label="Закрыть упражнения">
            <span aria-hidden="true">×</span>
          </button>
          <progress aria-label="Выполнено упражнений" value={done} max={total} />
          <span>
            {done} из {total}
          </span>
        </header>
      )}
      <article className={`${styles.lesson} ${styles.stack}`}>
        <header className={styles.lessonIntro}>
          {lesson.topic && lesson.topic !== lesson.title && (
            <p className={styles.topic}>{lesson.topic}</p>
          )}
          <Title>{lesson.title}</Title>
        </header>
        {study && current && (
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
        )}
        {parts.map((part) => {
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
                <button
                  className={styles.practiceStart}
                  type="button"
                  id={entryId(part.id)}
                  onClick={() => openPractice(part)}
                >
                  Открыть упражнения
                </button>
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
                    onChecked={onChecked}
                    onContinue={current ? () => continuePractice(part, index) : undefined}
                  />
                )
                return (
                  <Fragment key={id}>
                    {wrapBlock ? wrapBlock(block, player, number) : player}
                  </Fragment>
                )
              })}
            </section>
          )
        })}
      </article>
    </div>
  )
}

function LessonMaterial({ block, language }: { block: MaterialBlock; language: string }) {
  switch (block.type) {
    case 'theory':
      return <RichText text={block.props.text} formCards />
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
    case 'summary':
      return (
        <ul>
          {block.props.items.map((item, index) => (
            <li key={`${item}-${index}`}>{item}</li>
          ))}
        </ul>
      )
    case 'sources':
      return (
        <ul>
          {block.props.items.map(({ title, url, license }, index) => (
            <li key={`${url}-${index}`}>
              <a href={url}>{title}</a>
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
        <li className={styles.row} key={`${text}-${index}`}>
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
        </li>
      ))}
    </ul>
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
  return (
    <>
      {dialogue.context && <p>{dialogue.context}</p>}
      <div className={styles.actions}>
        <ListenButton
          text={dialogue.lines.map((line) => line.text).join('\n')}
          language={language}
          label="Прослушать целиком"
          slow
        />
        <button
          type="button"
          aria-pressed={translated}
          onClick={() => setTranslated((shown) => !shown)}
        >
          Перевод
        </button>
      </div>
      <ul className={styles.rows}>
        {dialogue.lines.map(({ speaker, text, translation }, index) => (
          <li className={styles.row} key={`${text}-${index}`}>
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
          </li>
        ))}
      </ul>
    </>
  )
}
