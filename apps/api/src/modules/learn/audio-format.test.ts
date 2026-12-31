import { expect, it } from 'vitest'
import { opus } from '../../voice/testing'
import { inspectLearnAudio } from './audio-format'

it('определяет Opus по контейнеру и считает длительность в шкале 48 кГц с pre-skip', () => {
  expect(inspectLearnAudio(opus())).toEqual({ mimeType: 'audio/ogg', durationMs: 194 })
  expect(inspectLearnAudio(opus({ granule: 9_000 }))).toEqual({
    mimeType: 'audio/ogg',
    durationMs: 181,
  })
})

it('отклоняет поддельный granule, битую контрольную сумму и усечённые данные', () => {
  expect(inspectLearnAudio(opus({ granule: 4_801 }))).toBeUndefined()
  expect(inspectLearnAudio(opus({ granule: 9_601 }))).toBeUndefined()
  const bytes = opus()
  expect(inspectLearnAudio(bytes.subarray(0, bytes.length - 1))).toBeUndefined()
  bytes[bytes.length - 1] = 0
  expect(inspectLearnAudio(bytes)).toBeUndefined()
  expect(inspectLearnAudio(new TextEncoder().encode('OggS OpusHead'))).toBeUndefined()
})
