import { errorForLog } from '../../log-error'

type RefundWatchOptions = {
  check: () => Promise<void>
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
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | undefined

  function schedule(delay: number) {
    timer = setTimeout(() => {
      running = check()
        .catch((error: unknown) =>
          logError('Продажи курсов: проверка возвратов не удалась', errorForLog(error)),
        )
        .finally(() => {
          running = undefined
          if (!stopped) schedule(intervalMs)
        })
    }, delay)
  }

  schedule(firstDelayMs)
  return {
    async stop() {
      stopped = true
      clearTimeout(timer)
      await running
    },
  }
}
