import { learnSpeechScore } from '@averra/schema'
import { useEffect, useRef, useState } from 'react'
import type { ExerciseFieldsProps } from './answer-fields'
import { ListenButton } from './ListenButton'
import styles from './player.module.css'
import { PlayerButton } from './player-ui'
import { recordSpeech } from './speech'

const recognitionMessages = {
  empty: 'Фразу не удалось услышать. Проверьте микрофон и повторите.',
  denied: 'Доступ к микрофону закрыт. Разрешите его в настройках браузера или пропустите проверку.',
  unavailable: 'Распознавание речи недоступно. Повторите за образцом и пропустите проверку.',
}

export function SpeakFields({
  exercise,
  language,
  checked,
  submit,
  saved,
  skip,
}: ExerciseFieldsProps<'speak'> & { skip: () => void }) {
  const recording = useRef<ReturnType<typeof recordSpeech>>(undefined)
  const [listening, setListening] = useState(false)
  const [heard, setHeard] = useState(() =>
    typeof saved === 'string'
      ? { text: saved, score: learnSpeechScore(exercise.phrase, saved) }
      : undefined,
  )
  const [error, setError] = useState('')

  function cancel() {
    const active = recording.current
    recording.current = undefined
    active?.cancel()
  }

  useEffect(() => cancel, [])

  async function record() {
    setHeard(undefined)
    setError('')
    const active = recordSpeech(language)
    if (!active) {
      setError(recognitionMessages.unavailable)
      return
    }
    recording.current = active
    setListening(true)
    const outcome = await active.promise
    if (recording.current !== active) return
    recording.current = undefined
    setListening(false)
    if (outcome.status === 'heard') {
      const [best] = outcome.transcripts
        .map((text) => ({ text, score: learnSpeechScore(exercise.phrase, text) }))
        .sort((a, b) => b.score - a.score)
      setHeard(best)
    } else if (outcome.status !== 'stopped') {
      setError(recognitionMessages[outcome.status])
    }
  }

  return (
    <>
      <p>Прочитайте фразу вслух.</p>
      <p className={styles.sentence} lang={language}>
        {exercise.phrase}
      </p>
      {exercise.translation && <p>{exercise.translation}</p>}
      <ListenButton text={exercise.phrase} language={language} label="Прослушать образец" slow />
      {!checked && (
        <div className={styles.actions}>
          {/* aria-disabled, а не disabled: нажатая кнопка не теряет фокус, пока слушает микрофон */}
          <PlayerButton
            type="button"
            aria-disabled={listening || undefined}
            aria-busy={listening || undefined}
            onClick={() => {
              if (!listening) void record()
            }}
          >
            {listening ? 'Микрофон слушает…' : heard ? 'Произнести ещё раз' : 'Произнести'}
          </PlayerButton>
          {listening && (
            <PlayerButton
              type="button"
              onClick={() => {
                cancel()
                setListening(false)
              }}
            >
              Остановить запись
            </PlayerButton>
          )}
          {heard && (
            <PlayerButton
              className={styles.check}
              look="primary"
              type="button"
              onClick={() => submit(heard.text)}
            >
              Проверить
            </PlayerButton>
          )}
          <PlayerButton
            type="button"
            onClick={() => {
              cancel()
              skip()
            }}
          >
            Пропустить проверку
          </PlayerButton>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {heard && (
        <p role="status">
          Распознано{' '}
          <q data-user-answer="" lang={language}>
            {heard.text}
          </q>
          . Совпало {Math.round(heard.score * 100)}% слов.
        </p>
      )}
    </>
  )
}
