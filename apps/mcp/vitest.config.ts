import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // База для createTestApi — снимок после миграций на весь прогон, а не initdb и миграции в
    // каждом файле (apps/api/src/db/testing/template.ts)
    globalSetup: ['./src/test/db-template-setup.ts'],
    // learn.test.ts поднимает API с PGlite в beforeAll. В `pnpm check` рядом идут тесты остальных
    // пакетов, и под этой нагрузкой хук не укладывался в 10 секунд по умолчанию, хотя отдельно файл
    // проходит за пару секунд. Те же пределы, что у API
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
