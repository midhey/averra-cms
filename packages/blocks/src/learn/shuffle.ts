// Порядок не скачет между рендерами и воспроизводится при повторном открытии упражнения.
export function shuffled<T>(items: readonly T[], key: string) {
  let seed = 0
  for (const char of key) seed = (seed * 31 + char.charCodeAt(0)) | 0
  const result = [...items]
  for (let index = result.length - 1; index > 0; index--) {
    seed = (seed + 0x6d2b79f5) | 0
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    const unit = ((value ^ (value >>> 14)) >>> 0) / 4294967296
    const other = Math.floor(unit * (index + 1))
    const currentItem = result[index] as T
    result[index] = result[other] as T
    result[other] = currentItem
  }
  return result
}
