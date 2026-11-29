import type { LearnBlock, LearnLessonContent } from '@averra/schema'
import { useState } from 'react'
import { ExercisePlayer, type ExerciseResult } from './ExercisePlayer'
import { ListenButton } from './ListenButton'
import styles from './player.module.css'
import { RichText } from './RichText'

export type LessonPlayerProps = {
  lesson: LearnLessonContent & { id: string }
  language?: string
  onChecked?: (result: ExerciseResult) => void
}

export function LessonPlayer({ lesson, language = 'en-US', onChecked }: LessonPlayerProps) {
  return (
    <article className={`${styles.lesson} ${styles.stack}`} key={lesson.id}>
      <h1>{lesson.title}</h1>
      {lesson.blocks.map((block) => (
        <LessonBlock key={block.id} block={block} language={language} onChecked={onChecked} />
      ))}
    </article>
  )
}

function LessonBlock({
  block,
  language,
  onChecked,
}: {
  block: LearnBlock
  language: string
  onChecked?: LessonPlayerProps['onChecked']
}) {
  switch (block.type) {
    case 'theory':
      return (
        <section className={styles.stack}>
          <h2>Теория</h2>
          <RichText text={block.props.text} />
        </section>
      )
    case 'examples':
      return <TextPairs title="Примеры" items={block.props.items} language={language} />
    case 'phrases':
      return (
        <TextPairs
          title={block.props.title ?? 'Фразы'}
          items={block.props.items}
          language={language}
        />
      )
    case 'vocabulary':
      return (
        <section className={styles.stack}>
          <h2>Слова урока</h2>
          <ul className={styles.rows}>
            {block.props.items.map(({ word, ipa, translation, example }, index) => (
              <li className={styles.row} key={`${word}-${index}`}>
                <div>
                  <p>
                    <strong lang={language}>{word}</strong>{' '}
                    {ipa && <span className={styles.note}>{ipa}</span>}
                  </p>
                  <p>{translation}</p>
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
                />
              </li>
            ))}
          </ul>
        </section>
      )
    case 'dialogue':
      return <Dialogue dialogue={block.props} language={language} />
    case 'exercise':
      return <ExercisePlayer exercise={block.props} language={language} onChecked={onChecked} />
    case 'summary':
      return (
        <section className={styles.stack}>
          <h2>Что запомнить</h2>
          <ul>
            {block.props.items.map((item, index) => (
              <li key={`${item}-${index}`}>{item}</li>
            ))}
          </ul>
        </section>
      )
    case 'sources':
      return (
        <section className={styles.stack}>
          <h2>Источники</h2>
          <ul>
            {block.props.items.map(({ title, url, license }, index) => (
              <li key={`${url}-${index}`}>
                <a href={url}>{title}</a>
                {license && ` (${license})`}
              </li>
            ))}
          </ul>
        </section>
      )
  }
}

function TextPairs({
  title,
  items,
  language,
}: {
  title: string
  items: readonly [string, string][]
  language: string
}) {
  return (
    <section className={styles.stack}>
      <h2>{title}</h2>
      <ul className={styles.rows}>
        {items.map(([text, translation], index) => (
          <li className={styles.row} key={`${text}-${index}`}>
            <div>
              <p lang={language}>{text}</p>
              <p className={styles.note}>{translation}</p>
            </div>
            <ListenButton
              text={text}
              language={language}
              accessibleLabel={`Прослушать фразу ${text}`}
            />
          </li>
        ))}
      </ul>
    </section>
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
    <section className={styles.stack}>
      <h2 lang={language}>{dialogue.title}</h2>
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
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
