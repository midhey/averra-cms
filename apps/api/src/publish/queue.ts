import type { Db } from '../db/client'
import { errorForLog, errorLine } from '../log-error'
import { buildsRepo } from '../modules/builds/repo'

// Очередь сборок сайтов на сервере. Без Node API: её тип видят маршруты, а сама
// сборка (процесс Astro, папки релизов) приходит снаружи функцией build из index.ts

/**
 * Итог удачной сборки: какая папка релиза стала текущей, сколько памяти заняла сборка и что
 * рендерер не вывел (свой блок, шапка, подвал, скрипт) — сборка удачна, а этого на сайте нет
 */
export type BuildResult = { release: string; peakRssBytes?: number; warnings?: string[] }

/**
 * Собирает опубликованный сайт и делает новую версию текущей. Ошибка — сайт не тронут.
 * signal — остановка API: сборку прервать (процесс сборщика убить), не дожидаясь конца. buildId —
 * её запись в журнале
 */
export type SiteBuild = (
  siteId: string,
  signal: AbortSignal,
  buildId?: string,
) => Promise<BuildResult>

/** Сборка упала: причина для журнала и, если успели узнать, пиковая память процесса */
export class BuildFailure extends Error {
  override name = 'BuildFailure'
  constructor(
    message: string,
    readonly peakRssBytes?: number,
  ) {
    super(message)
  }
}

/** Что видят маршруты: попросить пересобрать сайт. Ответа не ждут — сборка идёт в очереди */
export type SitePublisher = {
  request(siteId: string): Promise<void>
  /**
   * Пересобрать чуть позже (SOON_DELAY_MS): для правок, которые идут пачкой (публикация уроков
   * курса одного за другим), — одна сборка на пачку. Нет — маршрут просит request сразу
   */
  requestSoon?(siteId: string): void | Promise<void>
}

/**
 * Через сколько, мс, собрать сайт после requestSoon: в пределах 30–60 с, за которые владелец
 * успевает опубликовать несколько уроков, — одна сборка вместо нескольких на слабом VPS
 */
export const SOON_DELAY_MS = 45_000

export type PublishQueueDeps = {
  db: Db
  build: SiteBuild
  /** Релиз, который сейчас на сайте, если его сделала эта сборка. Без него — не узнаём (тесты) */
  releaseOf?: (siteId: string, buildId: string) => Promise<BuildResult | undefined>
  log: (message: string) => void
  now?: () => Date
  /**
   * Как часто, мс, смотреть в журнал за ждущими сборками, которые завела команда сервера вне
   * процесса API (импорт шаблона). Не задано — не смотреть (тесты)
   */
  pollMs?: number
  /** Задержка requestSoon, мс. По умолчанию SOON_DELAY_MS */
  soonMs?: number
  /** Паузы между попытками записать итог сборки, мс. По умолчанию RECORD_RETRIES_MS */
  recordRetriesMs?: readonly number[]
}

/** База могла перезапускаться, пока шла сборка: итог пишем ещё несколько раз */
const RECORD_RETRIES_MS = [1000, 5000, 15_000]

/**
 * Сборки идут по одной на всю установку: сборка Astro — самое тяжёлое на VPS с 1–2 ГБ, две сразу
 * удвоили бы пик памяти. Тем более не идут параллельно две сборки одного сайта. Публикация, пока
 * сайт собирается, заводит ещё одну сборку после текущей (опубликованное читается в начале
 * сборки, и новая правка в текущую могла не попасть); публикация, пока сборка ждёт, новой не
 * заводит. Очередь живёт в процессе API: API на установке один, а журнал сборок — в базе
 * (buildsRepo), он переживает перезапуск (recover). Команды сервера сами не собирают: они заводят
 * ждущую сборку в журнале, и очередь API берёт её, заглядывая в журнал раз в pollMs
 */
export function createPublishQueue({
  db,
  build,
  releaseOf,
  log,
  now = () => new Date(),
  pollMs,
  soonMs = SOON_DELAY_MS,
  recordRetriesMs = RECORD_RETRIES_MS,
}: PublishQueueDeps) {
  const repo = buildsRepo(db)
  // Сайты, которые ждут сборки, по порядку и без повторов
  const waiting: string[] = []
  // Сборки, которые идут в этом процессе: markInterrupted не должен счесть их прерванными
  // перезапуском. Вторая защита к порядку в index.ts (пометка до serve())
  const running = new Set<string>()
  // До записи итога не меняем current ещё раз: при перезапуске он подтверждает активацию.
  const pending = new Map<string, { id: string; result: BuildResult; at: Date }>()
  let loop: Promise<void> | undefined
  let stopped = false
  // Остановка API прерывает идущую сборку: ждать её до PUBLISH_TIMEOUT_SECONDS при docker stop
  // нельзя, общий срок остановки короче (shutdown.ts). Прерванная остаётся в журнале «идёт» и при
  // следующем старте помечается прерванной и собирается заново (recover)
  const aborter = new AbortController()
  let poller: ReturnType<typeof setInterval> | undefined
  let polling = false
  // Отложенные сборки (requestSoon): сайт → таймер. Живут в памяти, поэтому stop() не теряет их, а
  // заводит ждущими в журнале — их соберёт следующий старт
  const soon = new Map<string, ReturnType<typeof setTimeout>>()

  function kick() {
    if (loop || stopped || waiting.length === 0) return
    loop = drain().finally(() => {
      loop = undefined
      // Сайт мог встать в очередь, пока цикл заканчивался
      kick()
    })
  }

  async function drain() {
    for (let siteId = waiting.shift(); siteId && !stopped; siteId = waiting.shift()) {
      try {
        await runOne(siteId)
      } catch (error) {
        // Сбой базы при записи журнала: сборку не повторяем молча, но очередь не останавливаем
        log(`Сборка сайта ${siteId}: не удалось записать журнал — ${String(errorForLog(error))}`)
      }
    }
  }

  async function runOne(siteId: string) {
    const previous = pending.get(siteId)
    if (previous) {
      await repo.succeed(previous.id, previous.result, previous.at)
      pending.delete(siteId)
    }
    const id = await repo.start(siteId, now())
    // Ждущей сборки нет: её взял прежний проход (сайт встал в очередь второй раз, пока
    // сборка ещё не началась) или сайт удалили
    if (!id) return
    running.add(id)
    try {
      await buildAndRecord(siteId, id)
    } finally {
      running.delete(id)
    }
    await repo.prune(siteId)
  }

  async function buildAndRecord(siteId: string, id: string) {
    const started = Date.now()
    let result: BuildResult
    try {
      result = await build(siteId, aborter.signal, id)
    } catch (error) {
      if (stopped) {
        log(`Сборка сайта ${siteId} прервана остановкой API: соберётся заново при старте`)
        return
      }
      const message = errorLine(error)
      const peak = error instanceof BuildFailure ? error.peakRssBytes : undefined
      log(`Сборка сайта ${siteId} упала, на сайте прежняя версия: ${message.slice(0, 500)}`)
      const at = now()
      await record(() => repo.fail(id, message, peak, at))
      return
    }
    log(
      `Сайт ${siteId} собран за ${Math.round((Date.now() - started) / 1000)} с: релиз ${result.release}` +
        (result.peakRssBytes ? `, пик памяти ${Math.round(result.peakRssBytes / 2 ** 20)} МБ` : ''),
    )
    // Не выведенное — и в журнал API: по нему разбирают сборку на сервере без админки
    const warnings = result.warnings ?? []
    if (warnings.length > 0) {
      log(`Сайт ${siteId}: не выведено при сборке — ${warnings.length}:\n${warnings.join('\n')}`)
    }
    const at = now()
    try {
      await record(() => repo.succeed(id, result, at))
    } catch (error) {
      pending.set(siteId, { id, result, at })
      throw error
    }
  }

  /**
   * Пишет итог сборки, а при сбое базы — ещё раз. Сбой записи не делает сборку упавшей: новая версия
   * уже на сайте. Не записалось совсем — сборка остаётся в журнале «идёт», очередь повторит запись
   * при опросе журнала или перед следующей сборкой. После перезапуска поможет markInterrupted
   */
  async function record(write: () => Promise<void>) {
    for (const pause of recordRetriesMs) {
      try {
        return await write()
      } catch (error) {
        if (stopped) throw error
        log(`Итог сборки не записан, повторим: ${String(errorForLog(error))}`)
        await pauseFor(pause)
      }
    }
    await write()
  }

  /** Пауза, которую обрывает остановка API */
  const pauseFor = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms)
      aborter.signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
    })

  function enqueue(siteId: string) {
    if (!waiting.includes(siteId)) waiting.push(siteId)
    kick()
  }

  async function request(siteId: string) {
    // После stop() API ещё дожидается начатых запросов (shutdown.ts). Публикация среди них всё
    // равно записывает ждущую сборку: её подберёт recover при следующем старте, иначе сайт остался
    // бы на старой версии до новой публикации
    await repo.request(siteId, now())
    if (!stopped) enqueue(siteId)
  }

  /**
   * Собрать сайт через soonMs. Сайт уже ждёт отложенной сборки — второй таймер не заводится: та
   * сборка прочитает опубликованное в своём начале и возьмёт и эту правку. Правка после того, как
   * таймер сработал, заведёт новый — с ним и следующую сборку
   */
  async function requestSoon(siteId: string) {
    // Таймер после остановки не сработает: сборка сразу ложится в журнал до следующего старта
    if (stopped) return request(siteId)
    if (soon.has(siteId)) return
    soon.set(
      siteId,
      setTimeout(() => {
        soon.delete(siteId)
        request(siteId).catch((error: unknown) =>
          log(
            `Сайт ${siteId}: не удалось поставить сборку в очередь — ${String(errorForLog(error))}`,
          ),
        )
      }, soonMs),
    )
  }

  /**
   * Ждущие сборки из журнала, о которых процесс не знает (их завела команда сервера), — в
   * очередь. Сайт, который уже ждёт или собирается, второй раз не встаёт: идущую сборку сменит
   * ждущая, её возьмёт runOne после текущей
   */
  async function pickUp() {
    if (stopped || polling) return
    polling = true
    try {
      for (const siteId of pending.keys()) enqueue(siteId)
      for (const siteId of await repo.queuedSites()) enqueue(siteId)
    } catch (error) {
      log(`Не удалось проверить журнал сборок: ${String(errorForLog(error))}`)
    } finally {
      polling = false
    }
  }

  /**
   * Сборки, которые прежний API сделал текущими, но не успел или не смог записать удачными (база
   * была недоступна дольше всех повторов), — удачные: эта версия уже на сайте
   */
  async function recordPublished() {
    if (!releaseOf) return
    for (const { id, siteId } of await repo.runningBuilds()) {
      if (running.has(id)) continue
      const result = await releaseOf(siteId, id)
      if (result) await repo.succeed(id, result, now())
    }
  }

  /**
   * Старт API, шаг 1 — до того, как сервер начнёт принимать запросы: сборки, прерванные прошлым
   * перезапуском, помечаются упавшими. Возвращает их сайты и сайты с ждущими сборками — их
   * соберёт resume. До serve(): публикация не успеет начать сборку, которую сочли бы прерванной.
   * Сборки, уже идущие в этом процессе, не трогаются, даже если вызвать его позже
   */
  async function markInterrupted() {
    await recordPublished()
    return repo.recover(now(), [...running])
  }

  /**
   * Старт API, шаг 2 — когда сервер слушает порт (сборщик ходит в этот API): сайты из
   * markInterrupted и сайты из ensure (опубликованные, у которых на диске нет текущей версии:
   * свежая установка, потерянная папка) встают в очередь
   */
  async function resume(sites: readonly string[], ensure: readonly string[] = []) {
    for (const siteId of [...sites, ...ensure.filter((id) => !sites.includes(id))]) {
      await request(siteId)
    }
    // Сборщик ходит в API, поэтому журнал смотрится только с этой минуты: сервер уже слушает порт
    if (pollMs && !poller && !stopped) poller = setInterval(() => void pickUp(), pollMs)
  }

  return {
    request,
    requestSoon,

    /** Дождаться, пока очередь опустеет (тесты; остановка API — через stop) */
    async idle() {
      while (loop) await loop
    },

    /**
     * Остановка API: новых сборок не брать, идущую прервать и дождаться, пока она уберёт за собой.
     * Ждущие и прерванная остаются в журнале до следующего старта (recover)
     */
    async stop() {
      stopped = true
      clearInterval(poller)
      aborter.abort()
      // Отложенные сборки — в журнал ждущими: таймер умрёт с процессом, а правка уже на сайте
      // не попала бы до следующей публикации
      for (const [siteId, timer] of soon) {
        clearTimeout(timer)
        try {
          await repo.request(siteId, now())
        } catch (error) {
          log(
            `Сайт ${siteId}: не удалось записать отложенную сборку — ${String(errorForLog(error))}`,
          )
        }
      }
      soon.clear()
      while (loop) await loop
    },

    markInterrupted,
    resume,

    /** Оба шага старта подряд (тесты; в index.ts между ними — serve()) */
    async recover(ensure: readonly string[] = []) {
      const sites = await markInterrupted()
      await resume(sites, ensure)
      return sites
    },
  }
}

export type PublishQueue = ReturnType<typeof createPublishQueue>
