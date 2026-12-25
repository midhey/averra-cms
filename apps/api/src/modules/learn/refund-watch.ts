import { errorForLog } from '../../log-error'

type RefundWatchOptions = {
  /** signal — API останавливают: круг заканчивает начатое и не берёт следующее */
  check: (signal: AbortSignal) => Promise<void>
  intervalMs?: number
  firstDelayMs?: number
  logError?: (message: string, error: unknown) => void
}

/** Раз в 10 минут доводит незавершённые автоматические возвраты (LearnPaymentsService.checkRefunds) */
export function startRefundWatch({
  check,
  intervalMs = 10 * 60_000,
  firstDelayMs = 60_000,
  logError = console.error,
}: RefundWatchOptions) {
  const stopping = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | undefined

  function schedule(delay: number) {
    timer = setTimeout(() => {
      running = check(stopping.signal)
        .catch((error: unknown) =>
          logError('Продажи курсов: проверка возвратов не удалась', errorForLog(error)),
        )
        .finally(() => {
          running = undefined
          if (!stopping.signal.aborted) schedule(intervalMs)
        })
    }, delay)
  }

  schedule(firstDelayMs)
  return {
    async stop() {
      stopping.abort()
      clearTimeout(timer)
      await running
    },
  }
}
