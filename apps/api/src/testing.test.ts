import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createTestApi } from './testing'

it('close тестового API можно звать повторно: второй вызов ждёт первый и не бросает', async () => {
  const api = await createTestApi()
  // Медиатека появляется на диске при первой записи: создаём её, чтобы close было что удалять
  await mkdir(api.mediaDir, { recursive: true })
  await writeFile(join(api.mediaDir, 'probe.txt'), 'x')
  const first = api.close()
  const second = api.close()
  expect(second).toBe(first)
  await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined])
  await expect(api.close()).resolves.toBeUndefined()
  expect(existsSync(api.mediaDir)).toBe(false)
})
