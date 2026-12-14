import type { Db } from '../db/client'
import { buildsRepo } from '../modules/builds/repo'

/** Чем кончилось ожидание сборки: итог из журнала или срок вышел, пока она ждала или шла */
export type RequestedBuild =
  | { outcome: 'succeeded' }
  | { outcome: 'failed'; error: string | null }
  | { outcome: 'pending'; started: boolean }

export type RequestBuildOptions = {
  /** Сколько ждать итога, мс */
  timeoutMs: number
  /** Как часто смотреть в журнал, мс */
  pollMs?: number
  now?: () => Date
}

/**
 * Завести сборку сайта в журнале и дождаться её итога — для команд сервера (импорт шаблона).
 * Сами они не собирают: сборка рядом со сборкой API удвоила бы пик памяти на маленьком VPS и
 * писала бы в те же папки релизов. Ждущую сборку из журнала берёт очередь API
 * (pollMs в createPublishQueue) — сборки по-прежнему идут по одной на установку
 */
export async function requestBuildAndWait(
  db: Db,
  siteId: string,
  { timeoutMs, pollMs = 1000, now = () => new Date() }: RequestBuildOptions,
): Promise<RequestedBuild> {
  const repo = buildsRepo(db)
  await repo.request(siteId, now())
  // Ждущая сборка у сайта одна (site_builds_one_queued): заведённая сейчас или та, что уже ждала, —
  // самая свежая в журнале. Обе прочитают опубликованное в начале сборки, то есть после импорта
  const build = await repo.latest(siteId)
  if (!build) return { outcome: 'failed', error: null }
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const row = await repo.find(build.id)
    // Сборки нет — сайт удалили вместе с журналом
    if (!row) return { outcome: 'failed', error: null }
    if (row.status === 'succeeded') return { outcome: 'succeeded' }
    if (row.status === 'failed') return { outcome: 'failed', error: row.error }
    if (Date.now() >= deadline) return { outcome: 'pending', started: row.status === 'running' }
    await new Promise((resolve) => setTimeout(resolve, pollMs))
  }
}
