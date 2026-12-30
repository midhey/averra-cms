import {
  initialLearnState,
  type LearnSrsCard,
  LearnSyncRequest,
  learnBatchBytes,
  learnBatchSize,
} from '@averra/schema'
import { expect, it } from 'vitest'
import { anonymousBatches, emptySnapshot, learnBatches, splitBatch } from './sync-batches'

const studentId = '8c14a850-081b-4537-9e1c-c4c976bf0308'
const now = '2026-12-14T10:00:00.000Z'
const bodyBytes = (batch: unknown) =>
  new TextEncoder().encode(JSON.stringify({ studentId, batch })).length

function card(index: number, length: number): LearnSrsCard {
  return {
    word: `слово ${index}`,
    translation: 'п'.repeat(length),
    example: 'пример '.repeat(length / 7),
    ef: 2.5,
    interval: 0,
    reps: 0,
    lapses: 0,
    due: '2026-12-14',
    addedAt: '2026-12-14',
  }
}

function withCards(count: number, length: number) {
  const vocab = Object.fromEntries(
    Array.from({ length: count }, (_, index) => [`w${index}`, card(index, length)]),
  )
  return { ...initialLearnState(), xp: 5, vocab }
}

it('режет длинные карточки слов на пакеты, которые укладываются в лимит сервера', () => {
  const after = withCards(learnBatchSize, 8000)
  const batches = learnBatches(initialLearnState(), after, now)
  expect(batches.length).toBeGreaterThan(1)
  for (const batch of batches) {
    expect(bodyBytes(batch)).toBeLessThanOrEqual(learnBatchBytes)
    expect(LearnSyncRequest.safeParse({ studentId, batch }).success).toBe(true)
  }
  expect(batches.flatMap(({ vocab }) => vocab ?? []).map(({ key }) => key)).toEqual(
    Object.keys(after.vocab),
  )
  expect(batches.filter(({ stats }) => stats?.xp)).toHaveLength(1)
})

it('сохраняет деление по числу записей для коротких изменений', () => {
  const batches = learnBatches(initialLearnState(), withCards(learnBatchSize + 1, 10), now)
  expect(batches.map(({ vocab }) => vocab?.length)).toEqual([learnBatchSize, 1])
  expect(learnBatches(initialLearnState(), initialLearnState(), now)).toEqual([])
})

it('делит пакет из старой очереди, который сервер отклонил как слишком большой', () => {
  const after = withCards(learnBatchSize, 8000)
  const old = {
    id: crypto.randomUUID(),
    vocab: Object.entries(after.vocab).map(([key, value]) => ({
      key,
      card: value,
      updatedAt: now,
    })),
    stats: { xp: 5, activity: [], achievements: [] },
  }
  expect(bodyBytes(old)).toBeGreaterThan(learnBatchBytes)
  const parts = splitBatch(old)
  expect(parts?.length).toBeGreaterThan(1)
  for (const part of parts ?? []) expect(bodyBytes(part)).toBeLessThanOrEqual(learnBatchBytes)
  expect(parts?.flatMap(({ vocab }) => vocab ?? [])).toEqual(old.vocab)
  expect(splitBatch({ id: crypto.randomUUID(), vocab: old.vocab.slice(0, 1) })).toBeUndefined()
})

it('гостевой прогресс прибавляет опыт к аккаунту, а файл уходит со своими счётчиками', () => {
  const guest = { ...initialLearnState(), xp: 40, activity: { '2026-12-10': 30, '2026-12-11': 10 } }
  const server = {
    ...emptySnapshot(),
    state: { ...initialLearnState(), xp: 100, activity: { '2026-12-10': 50 } },
  }
  const [added] = anonymousBatches(guest, server, now)
  expect(added?.stats).toMatchObject({
    xp: 40,
    activity: [
      ['2026-12-10', 30],
      ['2026-12-11', 10],
    ],
  })
  const [snapshot] = anonymousBatches(guest, server, now, true)
  expect(snapshot?.stats).toEqual(added?.stats)
  // Перенос помечен: сервер сверит доступ к закрытым урокам на сейчас, а не на день урока, и
  // узнает счётчики файла, даже если большой пакет пришлось делить
  expect(added?.imported).toBe(true)
  expect(snapshot?.imported).toBe('file')
  const large = { ...guest, vocab: withCards(learnBatchSize, 8000).vocab }
  const batches = anonymousBatches(large, server, now, true)
  const whole = {
    ...batches[0],
    id: crypto.randomUUID(),
    vocab: batches.flatMap((b) => b.vocab ?? []),
  }
  for (const parts of [batches, splitBatch(whole) ?? []]) {
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every(({ imported }) => imported === 'file')).toBe(true)
  }
})
