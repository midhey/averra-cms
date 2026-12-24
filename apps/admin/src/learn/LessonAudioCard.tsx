import { learnAudioVoices } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { countRu, pluralRu } from '../format/plural'
import { ProgressBar } from '../ui/ProgressBar'
import { mutedClassName, Section } from '../ui/Screen'
import { StatusPill } from '../ui/StatusPill'
import { type LessonAudio, lessonAudioQuery } from './audio-api'

const forms = ['фраза', 'фразы', 'фраз'] as const

/** lessonId — id строки урока, а не его ключ из адреса. Озвучка урока в его редакторе. Сбой запроса урок править не мешает: карточки просто нет */
export function LessonAudioPanel({ siteId, lessonId }: { siteId: string; lessonId: string }) {
  const { data } = useQuery(lessonAudioQuery(siteId, lessonId))
  return data ? <LessonAudioCard audio={data} /> : null
}

export function LessonAudioCard({ audio }: { audio: LessonAudio }) {
  if (!audio.enabled || !audio.total) return null
  const { total, ready, queued, unpublished, active } = audio
  if (unpublished)
    return (
      <Section
        title="Озвучка урока"
        actions={<StatusPill tone="neutral">Ждёт публикации</StatusPill>}
        panel
      >
        <p>
          {countRu(unpublished, ['новая фраза', 'новые фразы', 'новых фраз'])}{' '}
          {pluralRu(unpublished, ['запишется', 'запишутся', 'запишутся'])} после публикации.
        </p>
        {ready > 0 && (
          <p className={mutedClassName}>
            {pluralRu(ready, ['Ещё', 'Остальные', 'Остальные'])} {countRu(ready, forms)} уже{' '}
            {pluralRu(ready, ['записана', 'записаны', 'записаны'])}.
          </p>
        )}
      </Section>
    )
  if (queued)
    return (
      <Section
        title="Озвучка урока"
        actions={<StatusPill tone="neutral">{active ? 'Записываю' : 'В очереди'}</StatusPill>}
        panel
      >
        <p>
          Готово {ready} из {countRu(total, ['фразы', 'фраз', 'фраз'])}.
        </p>
        {/* Обёртка: в колонке карточки растягивающаяся полоса схлопнулась бы по высоте */}
        <div>
          <ProgressBar tone="action" aria-label="Озвучка урока" max={total} value={ready} />
        </div>
        <p className={mutedClassName}>Урок уже открыт ученикам. Записи появятся в нём сами.</p>
      </Section>
    )
  return (
    <Section title="Озвучка урока" actions={<StatusPill tone="success">Готово</StatusPill>} panel>
      <p>
        {pluralRu(total, ['Записана', 'Все', 'Все'])} {countRu(total, forms)}{' '}
        {pluralRu(total, ['', 'записаны ', 'записаны '])}голосом{' '}
        {learnAudioVoices[audio.voice].name}.
      </p>
    </Section>
  )
}
