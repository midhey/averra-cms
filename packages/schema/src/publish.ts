import { z } from 'zod'

/**
 * Сборка сайта на сервере после публикации: ждёт очереди, идёт, готова (новая версия
 * уже на сайте) или упала (на сайте осталась прежняя версия)
 */
export const SiteBuildStatus = z.enum(['queued', 'running', 'succeeded', 'failed'])
export type SiteBuildStatus = z.infer<typeof SiteBuildStatus>

/** Состояние сборки словами: одни для админки и команды состояния на сервере (status.js) */
export const SITE_BUILD_STATUS_LABELS: Record<SiteBuildStatus, string> = {
  queued: 'Ждёт очереди',
  running: 'Собирается',
  succeeded: 'Собран',
  failed: 'Сборка упала',
}

/**
 * Начало строки, которой рендерер сообщает о части сайта, не вышедшей в сборку: свой блок, свой вид
 * шапки или подвала, скрипт. Сборка при этом идёт дальше и кончается удачно, поэтому API вынимает
 * такие строки из вывода сборщика по этому началу и пишет их в журнал сборки — иначе блок пропадал
 * бы с сайта молча
 */
export const RENDER_WARNING_PREFIX = '[averra] не выведено:'

/**
 * Файл, которым рендерер называет сборке картинки своего снимка сайта: файлы только этих картинок
 * кладутся в релиз. Из того же снимка, что и HTML: спрошенный отдельно список мог бы разойтись с
 * ним, когда картинки меняют во время сборки. Служебный — из релиза API его убирает
 */
export const RELEASE_MEDIA_FILE = '_averra/media.json'

/** Сколько предупреждений сборки хранить: остальные — одной строкой «и ещё N» */
export const BUILD_WARNINGS_MAX = 50
/** Самое длинное предупреждение в журнале: причина, а не весь шаблон */
export const BUILD_WARNING_MAX_LENGTH = 500

/**
 * Строка для вывода сборщика: печатает рендерер (console.warn). Одной строкой: API разбирает вывод
 * построчно, и многострочная причина (ошибка шаблона) иначе обрезалась бы на первой строке
 */
export const renderWarning = (message: string) =>
  `${RENDER_WARNING_PREFIX} ${message.replace(/\s*\r?\n\s*/g, ' ').trim()}`

/**
 * Предупреждения рендерера из вывода сборщика: строки с RENDER_WARNING_PREFIX (где угодно в строке —
 * перед ней могут стоять метки времени и цвета терминала), без начала, без повторов, по порядку.
 * Больше BUILD_WARNINGS_MAX — последняя строка говорит, сколько ещё не показано
 */
export function buildWarningsFrom(output: string): string[] {
  const found = new Set<string>()
  for (const line of output.split(/\r?\n/)) {
    const at = line.indexOf(RENDER_WARNING_PREFIX)
    if (at === -1) continue
    const message = line.slice(at + RENDER_WARNING_PREFIX.length).trim()
    if (message) found.add(message.slice(0, BUILD_WARNING_MAX_LENGTH))
  }
  const all = [...found]
  if (all.length <= BUILD_WARNINGS_MAX) return all
  const rest = all.length - (BUILD_WARNINGS_MAX - 1)
  return [...all.slice(0, BUILD_WARNINGS_MAX - 1), `…и ещё ${rest}`]
}
