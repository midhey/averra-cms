import {
  type ExerciseResult,
  LearnPlayerUi,
  ListenButton,
  type PlayerButtonProps,
} from '@averra/blocks/learn-player'
import { type LearnBlock, learnReferenceArticlePath } from '@averra/schema'
import type { ContextType } from 'react'
import { Button, type ButtonSize, type IconButtonShape, iconButtonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { ChoiceOption } from '../ui/ChoiceOption'
import { cx } from '../ui/cx'
import { Disclosure } from '../ui/Disclosure'
import { Select, TextArea, TextInput } from '../ui/Field'
import { ProgressBar } from '../ui/ProgressBar'
import { Stamp } from '../ui/Stamp'
import { Sticker } from '../ui/Sticker'
import { TextLink, textLinkClassName } from '../ui/TextLink'
import styles from './lesson.module.scss'
import { xp } from './progress'
import student from './student.module.scss'

/**
 * Кнопка плеера — мастер Button. Кнопка-иконка озвучки (look play/stop) — iconButtonClassName:
 * размер и форму выбирает тот, кто ставит плеер, пропсами мастера, а не правилом страницы
 */
function notebookButton(icon: { size?: ButtonSize; shape?: IconButtonShape } = {}) {
  return function NotebookButton({ look, className, ...props }: PlayerButtonProps) {
    return (
      <Button
        {...props}
        data-learn-control=""
        className={cx(
          className,
          (look === 'play' || look === 'stop') &&
            iconButtonClassName({ variant: 'secondary', ...icon }),
        )}
        variant={look === 'primary' ? 'primary' : 'secondary'}
      />
    )
  }
}

export const lessonNotebook = {
  Button: notebookButton(),
  linkClassName: textLinkClassName(),
  Hint: ({ children }) => (
    <Sticker tilt="none" className={styles.hint}>
      <strong>Подсказка</strong> {children}
    </Sticker>
  ),
  Material: ({ kind, children }) =>
    kind === 'theory' ? (
      <div className={styles.rule}>{children}</div>
    ) : (
      <Sticker tilt="none" tone={2} className={styles.memory}>
        {children}
      </Sticker>
    ),
  Row: ({ kind, className, children }) =>
    kind === 'dialogue' ? (
      <Sticker as="li" className={cx(className, styles.dialogue)} font="body" tilt="none">
        {children}
      </Sticker>
    ) : (
      <Card as="li" padding="compact" className={className}>
        {children}
      </Card>
    ),
  Toc: ({ summary, ref, children }) => (
    <Disclosure summary={summary} ref={ref} variant="card">
      {children}
    </Disclosure>
  ),
  // Вариант ответа, поля и полоса прогресса плеера — те же мастера, что у остального кабинета:
  // вид урока и теста уровня не расходится с «Проверьте себя» справочника (общие миксины)
  Choice: ({ appearance, result, children }) => (
    <ChoiceOption appearance={appearance} result={result}>
      {children}
    </ChoiceOption>
  ),
  Field: (props) => {
    if (props.multiline) {
      const { multiline: _multiline, ...rest } = props
      return <TextArea {...rest} />
    }
    // size у нативного input — ширина в символах, у мастера TextInput — свой размер: не передаём
    const { multiline: _multiline, size: _size, ...rest } = props
    return <TextInput {...rest} />
  },
  Select: (props) => <Select {...props} />,
  Progress: (props) => <ProgressBar {...props} />,
} satisfies NonNullable<ContextType<typeof LearnPlayerUi>>

// «Слова урока»: озвучка — компактный круг (28 px, на сенсорном экране 44), строка остаётся строкой
const wordListNotebook = {
  ...lessonNotebook,
  Button: notebookButton({ size: 'compact', shape: 'round' }),
} satisfies NonNullable<ContextType<typeof LearnPlayerUi>>

export function LessonHelp({
  blocks,
  referenceSlug,
  language,
}: {
  blocks: readonly LearnBlock[]
  referenceSlug?: string | undefined
  language: string
}) {
  const words = blocks.flatMap((block) => (block.type === 'vocabulary' ? block.props.items : []))
  if (!words.length && !referenceSlug) return null
  return (
    <aside aria-label="Помощь по уроку" className={styles.help}>
      {words.length > 0 && (
        <Card
          as="section"
          padding="roomy"
          className={styles.words}
          aria-labelledby="lesson-help-words"
        >
          <div className={styles.wordsHead}>
            <h2 id="lesson-help-words" className={student.eyebrow}>
              Слова урока
            </h2>
            <span>попадут в словарь</span>
          </div>
          <LearnPlayerUi value={wordListNotebook}>
            {/* biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка. */}
            <ul role="list">
              {words.map(({ word, translation }, index) => (
                <li className={styles.word} key={`${word}-${index}`}>
                  <div>
                    <strong lang={language}>{word}</strong>
                    <p>{translation}</p>
                  </div>
                  <ListenButton
                    text={word}
                    language={language}
                    accessibleLabel={`Озвучить слово ${word}`}
                    compact
                  />
                </li>
              ))}
            </ul>
          </LearnPlayerUi>
        </Card>
      )}
      {referenceSlug && (
        <Card as="section" className={styles.reference} aria-labelledby="lesson-help-reference">
          <h2 id="lesson-help-reference" className={student.eyebrow}>
            В справочнике
          </h2>
          <p>Правило целиком: формы, исключения и примеры.</p>
          <TextLink variant="action" size="caption" href={learnReferenceArticlePath(referenceSlug)}>
            Открыть карточку <span aria-hidden="true">↗</span>
          </TextLink>
        </Card>
      )}
    </aside>
  )
}

export function PracticeSummary({
  ids,
  results,
}: {
  ids: readonly string[]
  results: Record<string, ExerciseResult>
}) {
  if (ids.some((id) => !Object.hasOwn(results, id))) return null
  const statuses = ids.map((id) => results[id]?.status)
  const correct = statuses.filter((status) => status === 'correct').length
  const skipped = statuses.filter((status) => status === 'skipped').length
  const checked = ids.length - skipped
  return (
    <Card className={styles.practiceSummary}>
      {checked > 0 && (
        <Stamp
          size="small"
          tone={correct === checked ? 'success' : 'accent'}
          label={`${correct} из ${checked} верно`}
        >
          {correct}/{checked}
        </Stamp>
      )}
      <div>
        <p className={student.eyebrow}>Итог упражнений</p>
        <p className={styles.practiceXp}>+{correct * xp.exercise} XP</p>
        {skipped > 0 && <p className={student.note}>Пропущено: {skipped}</p>}
      </div>
    </Card>
  )
}
