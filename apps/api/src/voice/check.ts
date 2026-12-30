import type { voiceHost } from './client'

const PHRASE = { text: 'Hello.', voice: 'af_heart', speed: 1 } as const

/** Начало файла Ogg: контейнер отвечает только им. Разбор записи целиком — дело модуля обучения */
const isOgg = (bytes: Uint8Array) => new TextDecoder().decode(bytes.subarray(0, 4)) === 'OggS'

/**
 * Записывает ли контейнер озвучки фразы. Он отвечает и тогда, когда модель в нём не загружается,
 * поэтому верить можно только записи. Свежий контейнер начинает слушать не сразу — отсюда
 * повторы. Первая фраза загружает модель, а перед ней может стоять проба самого API: ждём до
 * общего срока. Возвращает, за сколько миллисекунд записалась фраза
 */
export async function checkVoice(
  speak: ReturnType<typeof voiceHost>['speak'],
  {
    timeoutMs,
    attempts = 10,
    retryMs = 5000,
  }: { timeoutMs: number; attempts?: number; retryMs?: number },
) {
  const deadline = AbortSignal.timeout(timeoutMs)
  for (let attempt = 1; ; attempt++) {
    const started = performance.now()
    try {
      const bytes = await speak(PHRASE, deadline)
      if (!isOgg(bytes)) throw new Error('Пробная запись не читается')
      return Math.round(performance.now() - started)
    } catch (error) {
      if (deadline.aborted) {
        throw new Error(`Пробная фраза не записалась за ${Math.round(timeoutMs / 1000)} с`)
      }
      if (attempt >= attempts) throw error
      await new Promise((resolve) => setTimeout(resolve, retryMs))
    }
  }
}
