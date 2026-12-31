import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { ExistingPageSlug, type OgCard, RELEASE_MEDIA_FILE, ThemeColor, Uuid } from '@averra/schema'
import { z } from 'zod'
import { errorLine } from '../log-error'
import { ICON_FILES, type IconFile } from '../media/favicon'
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
  render: Render
  images?: {
    card: (card: OgCard) => Promise<Uint8Array>
    icon: (key: {
      siteId: string
      mediaId: string
      background: string
      file: IconFile
    }) => Promise<Uint8Array>
  }
  log?: (message: string) => void
  now?: () => Date
}

// Путь и цвета для SVG проверяем и на границе процесса сборщика.
const ReleaseMedia = z.object({
  ids: z.array(Uuid()),
  icon: z.object({ mediaId: Uuid(), background: ThemeColor }).nullable(),
  cards: z.array(
    z.object({
      slug: ExistingPageSlug,
      card: z.object({
        title: z.string(),
        siteName: z.string(),
        domain: z.string(),
        colors: z.object({
          background: ThemeColor,
          text: ThemeColor,
          muted: ThemeColor,
          accent: ThemeColor,
        }),
      }),
    }),
  ),
})

/** Картинки снимка, из которого собраны страницы (RELEASE_MEDIA_FILE). Из релиза файл убирается */
async function prepareReleaseImages(
  outDir: string,
  siteId: string,
  images: StaticSiteBuilderOptions['images'],
  signal: AbortSignal,
) {
  const path = join(outDir, RELEASE_MEDIA_FILE)
  const stored: unknown = JSON.parse(await readFile(path, 'utf8'))
  await rm(path)
  // Рендерер прежней версии уже положил готовые файлы в папку.
  if (Array.isArray(stored)) return new Set(z.array(z.string()).parse(stored))
  const { ids, icon, cards } = ReleaseMedia.parse(stored)
  if (!images && (icon || cards.length)) throw new Error('Не подключена отрисовка картинок релиза')
  if (images && icon) {
    for (const file of ICON_FILES) {
      signal.throwIfAborted()
      await writeFile(join(outDir, file), await images.icon({ siteId, file, ...icon }))
    }
  }
  if (images) {
    for (const { slug, card } of cards) {
      signal.throwIfAborted()
      const target = join(outDir, 'og', `${slug}.png`)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, await images.card(card))
    }
  }
  return new Set(ids)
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
  images,
  render,
  log = () => {},
  now = () => new Date(),
}: StaticSiteBuilderOptions): SiteBuild {
  return async (siteId, signal, buildId) => {
    const releases = siteReleases(join(publishDir, siteId))
    const name = releaseName(now(), buildId)
    const tmpDir = await releases.prepare(name)
    let peakRssBytes: number | undefined
    let warnings: string[] = []
    try {
      const rendered = await render({ siteId, outDir: tmpDir, signal })
      peakRssBytes = rendered.peakRssBytes
      warnings = rendered.warnings ?? []
      const previous = await releases.current()
      await copyReferencedMedia({
        outDir: tmpDir,
        siteId,
        storage,
        mediaIds: await prepareReleaseImages(tmpDir, siteId, images, signal),
        previousDir: previous ? releases.pathOf(previous) : undefined,
      })
      await pruneUnusedAssets(tmpDir)
      const marker = join(tmpDir, RELEASE_MARKER)
      await mkdir(dirname(marker), { recursive: true })
      await writeFile(marker, `${RELEASE_FORMAT}\n`)
      await releases.publish(
        tmpDir,
        name,
        buildId ? { buildId, warnings, peakRssBytes } : undefined,
      )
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
