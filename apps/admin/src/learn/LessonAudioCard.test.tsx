// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { LessonAudio } from './audio-api'
import { LessonAudioCard } from './LessonAudioCard'

afterEach(cleanup)

const phrases = { enabled: true, voice: 'af_heart', total: 32, active: true } as const
const text = (audio: LessonAudio) =>
  render(<LessonAudioCard audio={audio} />).container.textContent?.replace(/\s+/g, ' ')

it('ждёт публикации, записывается, готова или скрыта', () => {
  expect(text({ ...phrases, ready: 24, queued: 0, unpublished: 8 })).toBe(
    'Озвучка урокаЖдёт публикации8 новых фраз запишутся после публикации.Остальные 24 фразы уже записаны.',
  )
  expect(text({ ...phrases, ready: 27, queued: 5, unpublished: 0 })).toContain(
    'ЗаписываюГотово 27 из 32 фраз.',
  )
  expect(text({ ...phrases, ready: 27, queued: 5, unpublished: 0, active: false })).toContain(
    'В очереди',
  )
  expect(text({ ...phrases, ready: 32, queued: 0, unpublished: 0 })).toContain(
    'Все 32 фразы записаны голосом Heart.',
  )
  expect(text({ ...phrases, total: 1, ready: 1, queued: 0, unpublished: 0 })).toContain(
    'Записана 1 фраза голосом Heart.',
  )
  expect(text({ enabled: false })).toBe('')
  expect(text({ ...phrases, total: 0, ready: 0, queued: 0, unpublished: 0 })).toBe('')
})
