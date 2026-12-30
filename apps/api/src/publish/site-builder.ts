import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { errorLine } from '../log-error'
import type { MediaStorage } from '../media/storage'
import { BuildFailure, type SiteBuild } from './queue'
import { copyReferencedMedia, pruneUnusedAssets } from './release-files'
import { releaseName, siteReleases } from './releases'
import type { Render } from './renderer'

export type StaticSiteBuilderOptions = {
  /** PUBLISH_DIR: в нём папка на каждый сайт */
  publishDir: string
  /** Сколько версий сайта хранить (текущая не удаляется) */
  keepReleases: number
  storage: MediaStorage
  /** Картинки опубликованных страниц сайта (sitesRepo.publishedMediaIds) */
  publishedMedia: (siteId: string) => Promise<ReadonlySet<string>>
  render: Render
  log?: (message: string) => void
  now?: () => Date
}

/**
 * Сборка сайта в новую папку релиза и атомарная подмена текущей (src/publish/releases.ts). Шаги:
 * Astro собирает статику во временную папку → в неё ложатся файлы картинок опубликованных страниц,
 * на которые ссылается HTML → убирается то, на что страницы не ссылаются → папка становится
 * релизом, ссылка current — на него → старые релизы чистятся. Сбой на любом шаге до подмены удаляет
 * временную папку: сайт остаётся на прежней версии
 */
export function staticSiteBuilder({
  publishDir,
  keepReleases,
  storage,
  publishedMedia,
  render,
  log = () => {},
  now = () => new Date(),
}: StaticSiteBuilderOptions): SiteBuild {
  return async (siteId, signal) => {
    const releases = siteReleases(join(publishDir, siteId))
    const name = releaseName(now())
    const tmpDir = await releases.prepare(name)
    let peakRssBytes: number | undefined
    let warnings: string[] = []
    try {
      // Astro берёт снимок где-то посреди сборки. Картинку могли заменить и до него, и после, поэтому
      // годятся стоявшие на сайте и до сборки, и после: иначе страница вышла бы без файла картинки
      const before = await publishedMedia(siteId)
      const rendered = await render({ siteId, outDir: tmpDir, signal })
      peakRssBytes = rendered.peakRssBytes
      warnings = rendered.warnings ?? []
      const previous = await releases.current()
      await copyReferencedMedia({
        outDir: tmpDir,
        siteId,
        storage,
        mediaIds: new Set([...before, ...(await publishedMedia(siteId))]),
        previousDir: previous ? releases.pathOf(previous) : undefined,
      })
      await pruneUnusedAssets(tmpDir)
      const marker = join(tmpDir, RELEASE_MARKER)
      await mkdir(dirname(marker), { recursive: true })
      await writeFile(marker, `${RELEASE_FORMAT}\n`)
      await releases.publish(tmpDir, name)
    } catch (error) {
      await releases.discard(tmpDir)
      // Сборка прошла, а упал шаг после неё (картинки, подмена): память сборки всё равно в журнал
      if (error instanceof BuildFailure || peakRssBytes === undefined) throw error
      throw new BuildFailure(errorLine(error), peakRssBytes)
    }
    // Чистка после подмены: её сбой не делает сборку упавшей — новая версия уже на сайте
    try {
      await releases.prune(keepReleases)
    } catch (error) {
      log(`Сайт ${siteId}: не удалось удалить старые версии — ${errorLine(error)}`)
    }
    return { release: name, peakRssBytes, warnings }
  }
}

/**
 * Файл версии сайта с номером её формата. Номер другой или файла нет — версию собрала другая Averra,
 * и после обновления сайт собирается заново при старте API. Номер меняют, когда собранная страница
 * перестаёт сходиться с API: 2 — формы окон передают вход посетителя (SESSION_FIELD)
 */
export const RELEASE_MARKER = '_averra/format.txt'
const RELEASE_FORMAT = '2'

/** Сайт надо собрать: версии на диске нет или у неё другой формат */
export async function releaseOutdated(publishDir: string, siteId: string) {
  const releases = siteReleases(join(publishDir, siteId))
  const current = await releases.current()
  if (current === undefined) return true
  const format = await readFile(join(releases.pathOf(current), RELEASE_MARKER), 'utf8').catch(
    () => undefined,
  )
  return format?.trim() !== RELEASE_FORMAT
}
