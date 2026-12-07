import {
  LearnAudioUrl,
  learnAudioFor,
  learnAudioLanguage,
  learnAudioPhraseId,
} from '@averra/schema'
import type { PublishedLesson } from './api'

const storageKey = 'averra-learn-vocab-audio'
const maxWords = 3_000

export const audioWordId = (word: string) =>
  learnAudioPhraseId({ language: learnAudioLanguage, text: word })

export function readWordAudio(): Record<string, string> {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    if (entries && typeof entries === 'object') {
      return Object.fromEntries(
        Object.entries(entries).filter(([, url]) => LearnAudioUrl.safeParse(url).success),
      )
    }
  } catch {
    // Словарь умеет читать слова и с недоступным локальным хранилищем.
  }
  return {}
}

export function rememberLessonWordAudio({ audio, blocks }: PublishedLesson) {
  if (!audio) return
  const words = blocks.flatMap((block) =>
    block.type === 'vocabulary' ? block.props.items.map(({ word }) => word) : [],
  )
  if (!words.length) return
  const entries = new Map(Object.entries(readWordAudio()))
  for (const word of words) {
    const url = learnAudioFor(audio, word, learnAudioLanguage)
    if (!url) continue
    const id = audioWordId(word)
    entries.delete(id)
    entries.set(id, url)
  }
  try {
    // Запись уже выдана вместе с доступным уроком. Сохраняем только ссылку в этом браузере.
    localStorage.setItem(
      storageKey,
      JSON.stringify(Object.fromEntries([...entries].slice(-maxWords))),
    )
  } catch {
    // При переполнении хранилища словарь сможет использовать голос браузера.
  }
}
