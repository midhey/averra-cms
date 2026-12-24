import type { LearnAudioFailureReason } from '@averra/schema'
import { countRu } from '../format/plural'
import { InlineAlert } from '../ui/InlineAlert'
import styles from './AudioScreen.module.scss'
import type { AudioStatus } from './audio-api'

const reasons: Record<LearnAudioFailureReason, string> = {
  long: 'Запись длиннее 2 минут. Разделите диалог или текст на части.',
  failed: 'Записать не получилось. Попробуем ещё раз через час.',
}

/** Фразы, которые не записались: без этого счётчик готовности просто стоял бы на месте */
export function AudioFailures({ total, phrases }: AudioStatus['failed']) {
  if (!total) return null
  const rest = total - phrases.length
  return (
    <InlineAlert
      tone="warning"
      title={
        total === 1
          ? 'Не записалась 1 фраза'
          : `Не записались ${countRu(total, ['фраза', 'фразы', 'фраз'])}`
      }
    >
      <ul className={styles.failures} aria-label="Фразы без записи">
        {phrases.map(({ key, text, reason }) => (
          <li key={key}>
            <strong className={styles.failedText}>{text}</strong> {reasons[reason]}
          </li>
        ))}
      </ul>
      {rest > 0 && <p>И ещё {countRu(rest, ['фраза', 'фразы', 'фраз'])}.</p>}
    </InlineAlert>
  )
}
