import { readFile } from 'node:fs/promises'
import { inject } from 'vitest'

// Шаблон базы для тестов. Самое дорогое в тесте API — initdb PGlite и все миграции, а база до сида
// у всех одна. Поэтому globalSetup (template-setup.ts) один раз на прогон мигрирует пустой PGlite
// и кладёт его папку данных во временный файл, а createTestApi грузит её вместо initdb и миграций

declare module 'vitest' {
  interface ProvidedContext {
    /** Путь к снимку папки данных PGlite после миграций (нет — пакет без globalSetup) */
    averraDbTemplate?: string
  }
}

// Файл читается один раз на модуль: при isolate Vitest это раз на тестовый файл, а не на каждый API
let template: Promise<Blob> | undefined

/** Снимок базы для нового PGlite или undefined, если пакет запущен без globalSetup */
export function dbTemplate(): Promise<Blob> | undefined {
  const file = inject('averraDbTemplate')
  if (!file) return undefined
  template ??= readFile(file).then(
    (bytes) => new Blob([new Uint8Array(bytes)], { type: 'application/x-tar' }),
  )
  return template
}
