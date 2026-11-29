import { useEffect, useRef, useState } from 'react'
import styles from './player.module.css'
import { playSpeech } from './speech'

type ListenButtonProps = {
  text: string
  language: string
  label?: string
  accessibleLabel?: string
  slow?: boolean
  transcriptOnError?: boolean
}

export function ListenButton({
  text,
  language,
  label = 'Прослушать',
  accessibleLabel,
  slow = false,
  transcriptOnError = false,
}: ListenButtonProps) {
  const playback = useRef<ReturnType<typeof playSpeech>>(undefined)
  const [status, setStatus] = useState<'idle' | 'playing' | 'unavailable'>('idle')
  useEffect(
    () => () => {
      const active = playback.current
      playback.current = undefined
      active?.cancel()
    },
    [],
  )

  function play(rate: number) {
    const active = playSpeech(text, language, rate)
    playback.current = active
    setStatus(active ? 'playing' : 'unavailable')
    if (!active) return
    void active.promise.then((result) => {
      if (playback.current !== active) return
      playback.current = undefined
      setStatus(result === 'unavailable' ? 'unavailable' : 'idle')
    })
  }

  return (
    <div className={styles.stack}>
      <div className={styles.actions}>
        <button
          type="button"
          aria-label={status === 'playing' ? undefined : accessibleLabel}
          onClick={() => (status === 'playing' ? playback.current?.cancel() : play(0.92))}
        >
          {status === 'playing' ? 'Остановить озвучку' : label}
        </button>
        {slow && (
          <button type="button" onClick={() => play(0.65)}>
            Медленно
          </button>
        )}
      </div>
      {status === 'unavailable' && (
        <p role="status">
          Озвучка недоступна. {transcriptOnError && <q lang={language}>{text}</q>}
        </p>
      )}
    </div>
  )
}
