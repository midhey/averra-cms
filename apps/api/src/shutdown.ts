import type { Server } from 'node:http'
import { errorForLog } from './log-error'

/**
 * Сколько ждать начатые запросы и обработчики. Вместе с SHUTDOWN_CLOSE_MS — меньше
 * stop_grace_period сервиса api в deploy/compose*.yaml: иначе Docker убьёт процесс посреди записи
 */
export const SHUTDOWN_DEADLINE_MS = 30_000

/** Сколько ждать закрытия почты и базы */
export const SHUTDOWN_CLOSE_MS = 5000

export type ShutdownOptions = {
  server: Server
  /** Фоновые обработчики: имя для лога и остановка, которая ждёт начатое */
  workers: ReadonlyArray<readonly [name: string, stop: () => Promise<void>]>
  /** Почта и база: последними, они нужны запросам и обработчикам до конца */
  close: () => Promise<void>
  log: (message: string) => void
  deadlineMs?: number
  closeMs?: number
}

/** Итог обещания или false, когда вышел срок */
async function within(promise: Promise<unknown>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms)
  })
  return Promise.race([promise.then(() => true), late]).finally(() => clearTimeout(timer))
}

/**
 * Остановка API: закрыть приём запросов, остановить обработчики одновременно, дождаться начатого
 * с общим сроком и только потом закрыть базу. По очереди обработчики останавливать нельзя: пока
 * ждём первого, остальные берут новую работу. true — всё завершилось само, false — что-то оборвано
 */
export async function shutdownApi({
  server,
  workers,
  close,
  log,
  deadlineMs = SHUTDOWN_DEADLINE_MS,
  closeMs = SHUTDOWN_CLOSE_MS,
}: ShutdownOptions) {
  const unfinished = new Set<string>()
  const track = async (name: string, stop: () => Promise<void>) => {
    unfinished.add(name)
    try {
      await stop()
    } catch (error) {
      log(`Остановка (${name}): ${String(errorForLog(error))}`)
    }
    unfinished.delete(name)
  }

  const requests = track(
    'запросы',
    () => new Promise<void>((resolve) => void server.close(() => resolve())),
  )
  // close() закрывает только простаивающие сейчас соединения. То, что освободится после ответа,
  // держало бы сервер до своего тайм-аута и приносило бы новые запросы
  const idle = setInterval(() => server.closeIdleConnections(), 50)
  const all = Promise.all([requests, ...workers.map(([name, stop]) => track(name, stop))])
  const finished = await within(all, deadlineMs)
  clearInterval(idle)
  if (!finished) {
    log(`Не дождались: ${[...unfinished].join(', ')}. API выходит`)
    server.closeAllConnections()
  }

  const closed = await within(
    close().catch((error: unknown) =>
      log(`Остановка (почта и база): ${String(errorForLog(error))}`),
    ),
    closeMs,
  )
  return finished && closed
}
