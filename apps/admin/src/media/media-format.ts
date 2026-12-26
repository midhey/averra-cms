import {
  fileTooLargeMessage,
  formatBytes,
  isSvgFile,
  MAX_SVG_BYTES,
  type MediaMap,
  SVG_MIME_TYPE,
  svgTooLargeMessage,
} from '@averra/schema'
import type { InferResponseType } from 'hono/client'
import type { api } from '../api'
import { formatDateTime } from '../pages-format'

/** Медиатека так, как её отдаёт API: картинки и лимит размера файла */
export type MediaLibraryData = InferResponseType<
  (typeof api.sites)[':siteId']['media']['$get'],
  200
>

/** Картинка медиатеки так, как её отдаёт API */
export type MediaItem = MediaLibraryData['items'][number]

type Variant = Pick<MediaItem['variants'][number], 'format' | 'width' | 'url'>

/** Размеры и вес для подписи под превью: 1200 × 800 · 240 КБ, у SVG — с пометкой формата */
export const mediaSummary = (
  media: Pick<MediaItem, 'width' | 'height' | 'size'> & { mimeType?: string },
) =>
  [
    `${media.width} × ${media.height}`,
    media.mimeType === SVG_MIME_TYPE && 'SVG',
    formatBytes(media.size),
  ]
    .filter(Boolean)
    .join(' · ')

/** SVG ставится только туда, где его допускает API: логотип и иконка сайта */
export const isSvgItem = (media: Pick<MediaItem, 'mimeType'>) => media.mimeType === SVG_MIME_TYPE

/** Порядок форматов в подписи: сначала современные, их браузер и возьмёт */
const FORMAT_ORDER = ['avif', 'webp', 'jpeg', 'png', 'svg'] as const

/** Форматы вариантов для подписи под превью: «AVIF, WebP» — без повторов, по порядку выше */
export function mediaFormats(variants: readonly Pick<Variant, 'format'>[]) {
  const present = new Set(variants.map((variant) => variant.format))
  return FORMAT_ORDER.filter((format) => present.has(format))
    .map((format) => (format === 'webp' ? 'WebP' : format.toUpperCase()))
    .join(', ')
}

/** Превью для сетки — самый маленький WebP: его понимает любой браузер админки и он лёгкий */
export function thumbnailUrl(variants: readonly Variant[]) {
  const webp = variants.filter((variant) => variant.format === 'webp')
  const smallest = (webp.length > 0 ? webp : variants).reduce<Variant | undefined>(
    (best, variant) => (!best || variant.width < best.width ? variant : best),
    undefined,
  )
  return smallest?.url
}

/** Крупное превью в форме: самый маленький WebP, которого хватает на колонку с запасом под ретину */
export function previewUrl(variants: readonly Variant[], width = 640) {
  const webp = variants.filter((variant) => variant.format === 'webp')
  const enough = (webp.length > 0 ? webp : variants)
    .toSorted((a, b) => a.width - b.width)
    .find((variant) => variant.width >= width)
  return (
    enough?.url ?? (webp.length > 0 ? webp : variants).toSorted((a, b) => b.width - a.width)[0]?.url
  )
}

/** Справочник для блоков в предпросмотре: те же поля, что отдаёт снимок сайта рендереру */
export function mediaMapOf(
  items: readonly Pick<MediaItem, 'id' | 'width' | 'height' | 'variants'>[],
): MediaMap {
  return Object.fromEntries(
    items.map(({ id, width, height, variants }) => [
      id,
      {
        width,
        height,
        variants: variants.map(({ format, width, height, url }) => ({
          format,
          width,
          height,
          url,
        })),
      },
    ]),
  )
}

/**
 * Файл больше лимита API — отказ ещё до отправки, тем же текстом, что сказал бы API. На такой
 * файл API отвечает 413, не дочитав тело, и обрывает соединение: браузер (тем более через
 * прокси) увидел бы сетевой сбой вместо понятной причины. Лимит неизвестен — решит API
 */
export function tooLargeMessage(
  file: Pick<File, 'size' | 'type' | 'name'>,
  maxBytes: number | undefined,
) {
  if (maxBytes !== undefined && file.size > maxBytes) return fileTooLargeMessage(maxBytes)
  // У SVG свой предел, меньше общего: API ответил бы 413 уже после отправки
  if (isSvgFile(file) && file.size > MAX_SVG_BYTES) return svgTooLargeMessage()
  return undefined
}

type LabelledMedia = Pick<MediaItem, 'originalName' | 'width' | 'height' | 'createdAt'>

/**
 * Имя картинки для кнопок и вопросов: файл, размеры и когда загружена. Одного имени файла
 * мало — iOS называет каждое фото image.jpg, и диктор не отличил бы одну кнопку от другой
 */
export const mediaLabel = (media: LabelledMedia, timeZone?: string) =>
  `«${media.originalName}», ${media.width} × ${media.height}, ${formatDateTime(media.createdAt, timeZone)}`

/** Подтверждение удаления: чтобы не удалить не ту картинку из похожих превью */
export const deleteQuestion = (media: LabelledMedia, timeZone?: string) =>
  `Удалить картинку ${mediaLabel(media, timeZone)} из медиатеки? Вернуть её не получится.`

/** Место, где стоит картинка, так, как его отдаёт API (медиатека) */
export type MediaUse = MediaItem['usage'][number]

const useStates = { draft: 'черновик', published: 'на сайте', both: 'черновик и сайт' }

/** Где стоит картинка — словами для карточки медиатеки */
export function mediaUseText(use: MediaUse) {
  switch (use.kind) {
    case 'page':
      return `Страница «${use.title}» — ${useStates[use.state]}`
    case 'record':
      return `${use.typeTitle}: «${use.title}» — ${useStates[use.state]}`
    case 'header':
      return 'Шапка и подвал'
    case 'theme':
      return `Тема: ${use.roles.join(', ')}`
    case 'seo':
      return `SEO: ${use.roles.join(', ')}`
    case 'achievement':
      return 'Достижения в кабинете'
    case 'cabinet-logo':
      return 'Логотип кабинета'
    case 'course-cover':
      return 'Обложка курса'
    case 'block':
      return use.key === '' ? 'Свой неопубликованный блок' : `Свой блок «${use.title}»`
  }
}

/**
 * Почему картинку нельзя удалить, пока она стоит на сайте: одной строкой и по видам мест. Нет
 * мест — undefined. Совпадает с тем, что ответит API на удаление: страницы, шапка, SEO и свои
 * блоки не дают удалить картинку
 */
export function deleteBlockedText(usage: readonly MediaUse[]) {
  if (usage.length === 0) return undefined
  const places: string[] = []
  const pages = usage.filter((use) => use.kind === 'page')
  if (pages.length > 0) {
    // Опубликовать нужно, только если картинка уже на сайте: из черновика она уходит сразу
    const onSite = pages.some((use) => use.state !== 'draft')
    places.push(onSite ? 'со страниц (и опубликуйте их)' : 'со страниц')
  }
  const records = usage.filter((use) => use.kind === 'record')
  if (records.length > 0) {
    const onSite = records.some((use) => use.state !== 'draft')
    places.push(onSite ? 'из записей (и опубликуйте их)' : 'из записей')
  }
  if (usage.some((use) => use.kind === 'header')) places.push('из «Шапки и подвала»')
  if (usage.some((use) => use.kind === 'theme')) places.push('из «Темы»')
  if (usage.some((use) => use.kind === 'seo')) places.push('из настроек SEO')
  if (usage.some((use) => use.kind === 'achievement')) places.push('из достижений кабинета')
  if (usage.some((use) => use.kind === 'cabinet-logo')) places.push('из настроек кабинета')
  if (usage.some((use) => use.kind === 'course-cover')) {
    places.push('из обложки курса (и опубликуйте курс)')
  }
  if (usage.some((use) => use.kind === 'block')) places.push('из своего блока')
  const list =
    places.length > 1 ? `${places.slice(0, -1).join(', ')} и ${places.at(-1)}` : places[0]
  return `Удалить нельзя: сначала уберите картинку ${list}`
}
