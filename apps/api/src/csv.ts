// Апостроф обезвреживает значения, которые Excel и Google Таблицы считают формулами.
const FORMULA_START = /^[=+\-@\t\r]/

export function csvCell(value: string) {
  const safe = FORMULA_START.test(value) ? `'${value}` : value
  return `"${safe.replaceAll('"', '""')}"`
}

export const CSV_BOM = '\uFEFF'
export const csvLine = (row: readonly string[]) => `${row.map(csvCell).join(';')}\r\n`

export function csvExportStream<Row, Cursor>(
  header: readonly string[],
  batchAfter: (after: Cursor | undefined) => PromiseLike<readonly Row[]>,
  cursorOf: (row: Row) => Cursor,
  cells: (row: Row) => readonly string[],
  onError: (error: unknown) => void,
) {
  const encoder = new TextEncoder()
  let after: Cursor | undefined
  let started = false
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (!started) {
          started = true
          controller.enqueue(encoder.encode(CSV_BOM + csvLine(header)))
          return
        }
        const batch = await batchAfter(after)
        const last = batch.at(-1)
        if (last === undefined) {
          controller.close()
          return
        }
        controller.enqueue(encoder.encode(batch.map((row) => csvLine(cells(row))).join('')))
        after = cursorOf(last)
      } catch (error) {
        // Ошибка потока не даст браузеру принять обрезанный файл за целую выгрузку.
        onError(error)
        controller.error(new Error('Выгрузка CSV оборвалась'))
      }
    },
  })
}
