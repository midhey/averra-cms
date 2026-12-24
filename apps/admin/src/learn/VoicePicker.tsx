import { LearnAudioVoice, learnAudioVoices } from '@averra/schema'
import { useId, useRef, useState } from 'react'
import { IconButton } from '../ui/Button'
import { InlineAlert } from '../ui/InlineAlert'
import styles from './AudioScreen.module.scss'
import bella from './voices/bella.ogg'
import emma from './voices/emma.ogg'
import george from './voices/george.ogg'
import heart from './voices/heart.ogg'
import michael from './voices/michael.ogg'

// Одна и та же фраза пятью голосами: сравнить можно до первой записи и без сервера озвучки
const samples: Record<LearnAudioVoice, string> = {
  af_heart: heart,
  af_bella: bella,
  am_michael: michael,
  bf_emma: emma,
  bm_george: george,
}

export function VoicePicker({
  value,
  onChange,
  busy,
}: {
  value: LearnAudioVoice
  onChange: (voice: LearnAudioVoice) => void
  busy?: boolean
}) {
  const name = useId()
  const player = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState<LearnAudioVoice>()
  const [problem, setProblem] = useState(false)

  function toggle(voice: LearnAudioVoice) {
    const audio = player.current
    if (!audio) return
    if (playing === voice) return audio.pause()
    setProblem(false)
    setPlaying(voice)
    audio.src = samples[voice]
    audio.play().catch((error: unknown) => {
      // Второе нажатие прерывает первое воспроизведение: это не ошибка
      if (error instanceof DOMException && error.name === 'AbortError') return
      setPlaying(undefined)
      setProblem(true)
    })
  }

  return (
    <fieldset className={styles.voices} aria-busy={busy || undefined}>
      <legend>Голос</legend>
      {LearnAudioVoice.options.map((voice) => {
        const { name: title, about } = learnAudioVoices[voice]
        const active = playing === voice
        return (
          <div key={voice} className={styles.voice}>
            <label className={styles.voiceChoice}>
              <input
                type="radio"
                className={styles.voiceInput}
                name={name}
                value={voice}
                checked={voice === value}
                onChange={() => {
                  if (!busy) onChange(voice)
                }}
              />
              <span className={styles.voiceText}>
                <span className={styles.voiceName}>{title}</span>
                <span className={styles.voiceAbout}>{about}</span>
              </span>
            </label>
            <IconButton
              icon={active ? 'stop' : 'play'}
              label={`${active ? 'Остановить' : 'Прослушать'}: ${title}`}
              variant="secondary"
              onClick={() => toggle(voice)}
            />
          </div>
        )
      })}
      {/* biome-ignore lint/a11y/useMediaCaption: короткая звуковая проба для выбора голоса */}
      <audio
        ref={player}
        hidden
        onPause={() => setPlaying(undefined)}
        onEnded={() => setPlaying(undefined)}
      />
      {problem && <InlineAlert tone="danger">Не удалось воспроизвести пример.</InlineAlert>}
    </fieldset>
  )
}
