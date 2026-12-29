import type { Transaction } from '@electric-sql/pglite'
import { onTestFinished, vi } from 'vitest'
import type { Db } from '../client'

/** Запрос, который берёт замок строк: таблица и его сила */
const rowLock = /from "(\w+)".* for (update|no key update|share|key share)\b/s

/**
 * Чужая транзакция, которая зафиксировалась, пока проверяемая ждала замок. У PGlite одно соединение,
 * и двух открытых транзакций разом в нём не бывает (сервер протокола поверх PGlite тоже держит
 * вторую до конца первой). Поэтому чужие правки выполняет сам тест — сразу после первого запроса,
 * который подошёл под `lock`: прочитанное до замка осталось прежним, прочитанное после — уже новое.
 * Само ожидание и взаимные блокировки так не проверить, для них нужен настоящий PostgreSQL.
 *
 * Возвращает взятые замки строк по порядку: по ним видно, что порядок не встречный
 */
export function whileWaiting(
  db: Db,
  lock: RegExp,
  meanwhile: (query: Transaction['query']) => Promise<unknown>,
) {
  const locks: string[] = []
  let committed = false
  const client = db.$client
  const begin = client.transaction.bind(client)
  const spy = vi.spyOn(client, 'transaction').mockImplementation(((
    run: (tx: Transaction) => Promise<unknown>,
  ) =>
    begin((tx) => {
      const query: Transaction['query'] = async (text, ...rest) => {
        const result = await tx.query(text, ...rest)
        const [, table, strength] = rowLock.exec(text) ?? []
        if (table) locks.push(`${table} for ${strength}`)
        if (!committed && lock.test(text)) {
          committed = true
          await meanwhile((other, ...params) => tx.query(other, ...params))
        }
        return result as never
      }
      return run(
        new Proxy(tx, {
          get: (target, key) => (key === 'query' ? query : Reflect.get(target, key)),
        }),
      )
    })) as typeof client.transaction)
  onTestFinished(() => spy.mockRestore())
  return { locks, committed: () => committed }
}
