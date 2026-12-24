import type { LearnAudioSettings } from '@averra/schema'
import { inspectLearnAudio, learnAudioDurationFits } from './audio-format'
import type { LearnAudioRepo } from './audio-repo'

/** Контейнер voice (deploy/voice) и сервер, на котором он работает */
export type VoiceHost = {
  /** Озвучка поставлена (averra.sh voice on) */
  installed: boolean
  facts: () => Promise<{ cpus: number; memoryBytes: number; freeDiskBytes: number | undefined }>
  speak: (
    phrase: { text: string } & Pick<LearnAudioSettings, 'voice' | 'speed'>,
    signal: AbortSignal,
  ) => Promise<Uint8Array>
}

/** Контейнер ответил, но именно эту фразу записать не смог: остальные пробуем дальше */
export class PhraseRejected extends Error {}

export type VoiceProblem = 'memory' | 'disk' | 'slow'

const GIB = 1024 ** 3
// VPS «на 4 ГБ» видит около 3,8 ГиБ. Модель занимает до 1,3 ГБ рядом с базой, API и сборкой сайта
const MIN_MEMORY = 3.5 * GIB
// Образ — около 1 ГБ, и столько же нужно на его следующую версию при обновлении
const MIN_FREE_DISK = 3 * GIB
const SLOW_TRIAL_MS = 20_000
const SPEAK_TIMEOUT_MS = 5 * 60_000
const POLL_MS = 60_000
const RETRY_MS = 30_000
const REJECTED_MS = 60 * 60_000
const TRIAL = { text: 'Where did you go last weekend?', voice: 'af_heart', speed: 1 } as const

/**
 * Генерация на сервере: проверка, подходит ли он, и разбор очереди по одной фразе. Один процесс —
 * один обработчик, как у писем и сборок сайта
 */
export function startLearnVoice({
  audio,
  host,
  log,
  pollMs = POLL_MS,
  retryMs = RETRY_MS,
}: {
  audio: LearnAudioRepo
  host: VoiceHost
  log: (message: string) => void
  pollMs?: number
  retryMs?: number
}) {
  const stopped = new AbortController()
  const rejected = new Map<string, number>()
  let checking: Promise<void> | undefined
  let trial: { ms: number; at: Date } | undefined
  let downSince: Date | undefined
  let working: Promise<void> | undefined
  let again = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const speak = (phrase: Parameters<VoiceHost['speak']>[0]) =>
    host.speak(phrase, AbortSignal.any([stopped.signal, AbortSignal.timeout(SPEAK_TIMEOUT_MS)]))

  async function inspect() {
    const { cpus, memoryBytes, freeDiskBytes } = await host.facts()
    const problems: VoiceProblem[] = []
    if (memoryBytes < MIN_MEMORY) problems.push('memory')
    // После установки место уже занято образом: проверять его поздно
    if (!host.installed && freeDiskBytes !== undefined && freeDiskBytes < MIN_FREE_DISK)
      problems.push('disk')
    if (host.installed && trial && trial.ms > SLOW_TRIAL_MS) problems.push('slow')
    return {
      cpus,
      memoryGb: Math.round(memoryBytes / GIB),
      freeDiskGb: freeDiskBytes === undefined ? undefined : Math.floor(freeDiskBytes / GIB),
      problems,
    }
  }

  async function state() {
    const facts = await inspect()
    const current = facts.problems.length
      ? 'unfit'
      : !host.installed
        ? 'missing'
        : checking
          ? 'checking'
          : downSince
            ? 'down'
            : trial
              ? 'ready'
              : 'checking'
    return {
      ...facts,
      state: current as 'unfit' | 'missing' | 'checking' | 'down' | 'ready',
      installed: host.installed,
      ...(trial && { trialMs: trial.ms, checkedAt: trial.at.toISOString() }),
      ...(downSince && { downSince: downSince.toISOString() }),
    }
  }

  async function runCheck() {
    if ((await inspect()).problems.some((problem) => problem !== 'slow')) return
    try {
      // Первая фраза загружает модель, замер — по второй
      await speak({ ...TRIAL, text: 'Hello.' })
      const started = performance.now()
      const bytes = await speak(TRIAL)
      if (!inspectLearnAudio(bytes)) throw new Error('Пробная запись не читается')
      trial = { ms: Math.round(performance.now() - started), at: new Date() }
      downSince = undefined
      log(`Озвучка на сервере: пробная фраза за ${trial.ms} мс`)
    } catch {
      if (stopped.signal.aborted) return
      downSince ??= new Date()
      log('Озвучка на сервере не отвечает')
    }
  }

  function check() {
    if (!host.installed || stopped.signal.aborted) return
    checking ??= runCheck()
      .catch(() => log('Проверка озвучки на сервере не завершилась'))
      .finally(() => {
        checking = undefined
        if (downSince) schedule(retryMs)
        else wake()
      })
  }

  async function record(siteId: string) {
    for (const [key, until] of rejected) if (until <= Date.now()) rejected.delete(key)
    const [item] = (await audio.queue(siteId, 'server', 1, rejected)).items
    if (!item) return false
    try {
      const bytes = await speak(item)
      const info = inspectLearnAudio(bytes)
      if (!info || !learnAudioDurationFits(item.text, info.durationMs))
        throw new PhraseRejected('Запись не подходит фразе')
      await audio.save(siteId, 'server', item, bytes, info)
    } catch (error) {
      if (!(error instanceof PhraseRejected)) throw error
      rejected.set(item.key, Date.now() + REJECTED_MS)
      log(`Сервер не смог озвучить фразу ${item.key}`)
    }
    return true
  }

  async function pass() {
    // Проверка и очередь по одной: контейнер всё равно записывает фразы последовательно
    await checking
    if (stopped.signal.aborted || !trial || downSince || (await inspect()).problems.length) return
    for (const siteId of await audio.serverSites()) {
      try {
        while (!stopped.signal.aborted && (await record(siteId))) again = false
      } finally {
        audio.release(siteId, 'server')
      }
    }
  }

  function schedule(ms: number) {
    clearTimeout(timer)
    if (stopped.signal.aborted) return
    timer = setTimeout(() => (downSince ? check() : wake()), ms)
    timer.unref?.()
  }

  function wake() {
    if (!host.installed || stopped.signal.aborted) return
    if (working) {
      again = true
      return
    }
    working = pass()
      .catch(() => {
        if (stopped.signal.aborted) return
        // Причину не печатаем: в ошибке бывает текст урока
        downSince = new Date()
        log('Озвучка на сервере остановилась, повторю позже')
      })
      .finally(() => {
        working = undefined
        if (again && !downSince) {
          again = false
          wake()
        } else schedule(downSince ? retryMs : pollMs)
      })
  }

  check()

  return {
    state,
    check,
    wake,
    async stop() {
      stopped.abort()
      clearTimeout(timer)
      audio.wake()
      await Promise.allSettled([checking, working])
    },
  }
}

export type LearnVoice = ReturnType<typeof startLearnVoice>
