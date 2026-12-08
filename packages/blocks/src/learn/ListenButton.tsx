import { learnAudioFor } from '@averra/schema'
import { type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { LearnAudioContext } from './audio-context'
import styles from './player.module.css'
import { PlayerButton } from './player-ui'
import { playLearnAudio } from './speech'

type ListenButtonProps = {
  text: string
  language: string
  label?: string
  accessibleLabel?: string
  slow?: boolean
  transcriptOnError?: boolean
  compact?: boolean
  audioUrl?: string
  renderPlayer?: (control: {
    label: string
    playing: boolean
    duration?: number | undefined
    toggle: () => void
  }) => ReactNode
}

export function ListenButton({
  text,
  language,
  label = 'Прослушать',
  accessibleLabel,
  slow = false,
  transcriptOnError = false,
  compact = false,
  audioUrl,
  renderPlayer,
}: ListenButtonProps) {
  const audio = useContext(LearnAudioContext)
  const url = audioUrl ?? learnAudioFor(audio, text, language)
  const recording = useRef<HTMLAudioElement>(null)
  const playback = useRef<ReturnType<typeof playLearnAudio>>(undefined)
  const [status, setStatus] = useState<'idle' | 'playing' | 'unavailable'>('idle')
  const [duration, setDuration] = useState<number>()
  useEffect(
    () => () => {
      const active = playback.current
      playback.current = undefined
      active?.cancel()
    },
    [],
  )

  function play(rate: number) {
    const active = playLearnAudio(text, language, rate, recording.current)
    playback.current = active
    setStatus(active ? 'playing' : 'unavailable')
    if (!active) return
    void active.promise.then((result) => {
      if (playback.current !== active) return
      playback.current = undefined
      setStatus(result === 'unavailable' ? 'unavailable' : 'idle')
    })
  }

  const playing = status === 'playing'
  const buttonLabel = playing ? 'Остановить озвучку' : (accessibleLabel ?? label)
  function toggle() {
    if (playing) playback.current?.cancel()
    else play(0.92)
  }

  return (
    <div className={styles.stack}>
      {url && (
        // biome-ignore lint/a11y/useMediaCaption: фраза рядом с кнопкой или раскрывается после задания
        <audio
          ref={recording}
          src={url}
          preload={renderPlayer ? 'metadata' : 'none'}
          onLoadedMetadata={
            renderPlayer &&
            (({ currentTarget }) => {
              if (Number.isFinite(currentTarget.duration)) setDuration(currentTarget.duration)
            })
          }
          hidden
        />
      )}
      {renderPlayer ? (
        renderPlayer({ label: buttonLabel, playing, duration, toggle })
      ) : (
        <div className={styles.actions}>
          <PlayerButton
            type="button"
            className={compact ? styles.listenIcon : undefined}
            look={compact ? (playing ? 'stop' : 'play') : undefined}
            aria-label={buttonLabel}
            title={compact ? (playing ? 'Остановить озвучку' : label) : undefined}
            onClick={toggle}
          >
            {compact ? (
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {playing ? (
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                ) : (
                  <path d="M11 5 6 9H3v6h3l5 4zm4 3a6 6 0 0 1 0 8m3-10a9 9 0 0 1 0 12" />
                )}
              </svg>
            ) : playing ? (
              'Остановить озвучку'
            ) : (
              label
            )}
          </PlayerButton>
          {slow && (
            <PlayerButton type="button" onClick={() => play(0.65)}>
              Медленно
            </PlayerButton>
          )}
        </div>
      )}
      {status === 'unavailable' && (
        <p role="status">
          Озвучка недоступна. {transcriptOnError && <q lang={language}>{text}</q>}
        </p>
      )}
    </div>
  )
}
