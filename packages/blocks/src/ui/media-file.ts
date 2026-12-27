import type { ImageFormat, MediaFile } from '@averra/schema'

// Выбор вариантов картинки — без React: им пользуются и Picture, и фильтры своих блоков

/** Запасной формат — исходный JPEG или PNG. Если исходник был WebP или AVIF, запасной — WebP */
export const fallbackFormat = (file: MediaFile): ImageFormat =>
  file.variants
    .map((variant) => variant.format)
    .find((format): format is 'jpeg' | 'png' => format === 'jpeg' || format === 'png') ?? 'webp'

export const largestVariant = (file: MediaFile, format: ImageFormat) =>
  file.variants
    .filter((variant) => variant.format === format)
    .reduce<MediaFile['variants'][number] | undefined>(
      (best, variant) => (!best || variant.width > best.width ? variant : best),
      undefined,
    )

/** Самый узкий вариант не уже width; картинка сама уже — самый широкий из тех, что есть */
export const variantFor = (file: MediaFile, format: ImageFormat, width: number) =>
  file.variants
    .filter((variant) => variant.format === format && variant.width >= width)
    .sort((a, b) => a.width - b.width)[0] ?? largestVariant(file, format)

/** Набор ширин одного формата для srcset: «адрес 640w, адрес 1280w» */
export const srcSetOf = (file: MediaFile, format: ImageFormat) =>
  file.variants
    .filter((variant) => variant.format === format)
    // filter уже дал новый массив, менять его на месте можно; toSorted нет в Safari до 16
    .sort((a, b) => a.width - b.width)
    .map((variant) => `${variant.url} ${variant.width}w`)
    .join(', ')

/** SVG-вариант: один файл без нарезки */
export const vectorVariant = (file: MediaFile) =>
  file.variants.find((variant) => variant.format === 'svg')

/**
 * Адрес картинки в полном размере: самый широкий вариант формата, который откроет любой браузер
 * (у SVG — сам файл). Им фото галереи ведёт на снимок целиком — без JavaScript и лайтбокса
 */
export function fullSizeUrl(file: MediaFile) {
  return vectorVariant(file)?.url ?? largestVariant(file, fallbackFormat(file))?.url
}
