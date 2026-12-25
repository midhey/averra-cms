import { statfs } from 'node:fs/promises'
import { availableParallelism, totalmem } from 'node:os'
import { PhraseRejected, type VoiceHost } from '../modules/learn/audio-server'

/**
 * Контейнер озвучки (deploy/voice/server.mjs) во внутренней сети. Память и процессор в контейнере
 * API видны как у всего сервера: предела у него в compose.yaml нет
 */
export function voiceHost({ url, diskPath }: { url?: string; diskPath: string }): VoiceHost {
  return {
    installed: url !== undefined,
    async facts() {
      const disk = await statfs(diskPath).catch(() => undefined)
      return {
        cpus: availableParallelism(),
        memoryBytes: totalmem(),
        freeDiskBytes: disk && disk.bavail * disk.bsize,
      }
    },
    async speak(phrase, signal) {
      if (!url) throw new Error('Озвучка на сервере не установлена')
      const response = await fetch(new URL('/speak', url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: phrase.text, voice: phrase.voice, speed: phrase.speed }),
        signal,
      })
      if (response.status === 413) throw new PhraseRejected('long')
      if (response.status === 422) throw new PhraseRejected('failed')
      if (!response.ok) throw new Error(`Контейнер озвучки ответил ${response.status}`)
      return new Uint8Array(await response.arrayBuffer())
    },
  }
}
