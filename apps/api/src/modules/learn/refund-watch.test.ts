import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startRefundWatch } from './refund-watch'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('проверяет возвраты по кругу, переживает сбой и дожидается начатого круга при остановке', async () => {
  const logError = vi.fn()
  let finish = () => {}
  const check = vi
    .fn<(signal: AbortSignal) => Promise<void>>()
    .mockRejectedValueOnce(new Error('База недоступна'))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
  const watch = startRefundWatch({ check, firstDelayMs: 10, intervalMs: 100, logError })
  await vi.advanceTimersByTimeAsync(10)
  expect(check).toHaveBeenCalledTimes(1)
  expect(logError).toHaveBeenCalledTimes(1)

  // Пока круг не закончен, следующий не начинается
  await vi.advanceTimersByTimeAsync(500)
  expect(check).toHaveBeenCalledTimes(2)

  const signal = check.mock.lastCall?.[0]
  expect(signal?.aborted).toBe(false)
  let stopped = false
  const stopping = watch.stop().then(() => {
    stopped = true
  })
  await vi.advanceTimersByTimeAsync(0)
  expect(stopped).toBe(false)
  // Круг узнаёт об остановке сразу и сам решает, где закончить
  expect(signal?.aborted).toBe(true)
  finish()
  await stopping
  await vi.advanceTimersByTimeAsync(1000)
  expect(check).toHaveBeenCalledTimes(2)
})
