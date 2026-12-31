import { describe, expect, it } from 'vitest'
import { checkVoice } from './check'
import { opus } from './testing'

// Проба озвучки для averra.sh voice on: контейнер работает — ещё не значит, что модель загрузилась

const ogg = opus()

describe('checkVoice', () => {
  it('контейнер ещё не слушает — повторяет, пока фраза не запишется', async () => {
    let calls = 0
    const speak = async () => {
      calls++
      if (calls < 3) throw new Error('fetch failed')
      return ogg
    }
    await expect(
      checkVoice(speak, { timeoutMs: 5000, retryMs: 1 }),
    ).resolves.toBeGreaterThanOrEqual(0)
    expect(calls).toBe(3)
  })

  it.each([
    ['только заголовок OggS', new TextEncoder().encode('OggS')],
    ['последняя страница обрезана', ogg.subarray(0, ogg.length - 1)],
    ['в контейнере нет Opus', opus({ codec: 'Speex   ' })],
    ['в заголовке Opus нет каналов', opus({ channels: 0 })],
    ['после начального пропуска длительность нулевая', opus({ preSkip: 9_600 })],
  ] as const)('пробная запись не читается: %s', async (_, bytes) => {
    await expect(checkVoice(async () => bytes, { timeoutMs: 5000, attempts: 1 })).rejects.toThrow(
      'Пробная запись не читается',
    )
  })

  it('модель не загружается или вместо записи мусор — ошибка с причиной', async () => {
    const options = { timeoutMs: 5000, attempts: 2, retryMs: 1 }
    const broken = async () => {
      throw new Error('Контейнер озвучки ответил 503')
    }
    await expect(checkVoice(broken, options)).rejects.toThrow('ответил 503')
    await expect(checkVoice(async () => new Uint8Array(10), options)).rejects.toThrow('не читается')
  })

  it('фраза не записалась за срок — не ждёт дольше', async () => {
    const hang = (_phrase: unknown, signal: AbortSignal) =>
      new Promise<Uint8Array>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason))
      })
    await expect(checkVoice(hang, { timeoutMs: 50 })).rejects.toThrow('не записалась за')
  })
})
