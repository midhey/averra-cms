/**
 * Правка списка без изменения исходного. Готовых методов для этого (with, toSpliced) нет в Safari
 * до 16, а админка открывается с 15.4 — см. BROWSER_TARGET
 */

/** Список, где на месте index стоит item. index сразу за последним — добавить в конец */
export const replaceAt = <T>(list: readonly T[], index: number, item: T): T[] => [
  ...list.slice(0, index),
  item,
  ...list.slice(index + 1),
]

/** Список без элемента index */
export const removeAt = <T>(list: readonly T[], index: number): T[] =>
  list.filter((_, at) => at !== index)
