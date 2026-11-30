import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // learn.test.ts поднимает API с PGlite и миграциями в beforeAll. В `pnpm check` рядом идут тесты
    // остальных пакетов, и под этой нагрузкой хук не укладывался в 10 секунд по умолчанию, хотя
    // отдельно файл проходит за пару секунд. Те же пределы, что у API
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
