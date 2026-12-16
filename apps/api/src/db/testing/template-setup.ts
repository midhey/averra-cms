import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestProject } from 'vitest/node'
import { createDb } from '../client'
import { migrateDb } from '../migrate'
// Только тип: объявление averraDbTemplate в ProvidedContext. Сам vitest в главном процессе не нужен
import type {} from './template'

/**
 * globalSetup Vitest: снимок базы после миграций на весь прогон (см. template.ts). Подключается в
 * vitest.config.ts пакетов, тесты которых зовут createTestApi; без него createTestApi мигрирует
 * каждую базу сам, как раньше. Миграции с нуля всё равно идут в каждом прогоне — здесь и в тестах
 * миграций (db/migrate.test.ts и соседи). В режиме наблюдения снимок не пересобирается: после
 * правки миграций Vitest нужно перезапустить (dev/testing.md). Пересборка по хешу файлов миграций —
 * лишний код ради редкого случая, а перезапуск прост и надёжен
 */
export async function setup(project: TestProject) {
  const dir = await mkdtemp(join(tmpdir(), 'averra-db-template-'))
  const { db, close } = createDb()
  try {
    await migrateDb(db)
    // Сбросить буферы в файлы данных: снимок берёт папку как есть
    await db.$client.exec('CHECKPOINT')
    const dump = await db.$client.dumpDataDir('none')
    const file = join(dir, 'pgdata.tar')
    await writeFile(file, new Uint8Array(await dump.arrayBuffer()))
    project.provide('averraDbTemplate', file)
  } catch (error) {
    await rm(dir, { recursive: true, force: true })
    throw error
  } finally {
    await close()
  }
  return () => rm(dir, { recursive: true, force: true })
}
