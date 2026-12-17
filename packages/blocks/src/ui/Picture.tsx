import { type Image, type ImageFormat, imageMimeTypes, type MediaMap } from '@averra/schema'
import { fallbackFormat, fullSizeUrl, largestVariant, srcSetOf, vectorVariant } from './media-file'
import styles from './Picture.module.css'

type PictureProps = {
  image: Image
  media: MediaMap
  /** Какой ширины картинка на экране: по этому браузер выбирает вариант из srcset */
  sizes: string
  /** Картинка первого экрана: грузить сразу и в первую очередь, а не лениво */
  priority: boolean
  /**
   * Грузить сразу, но без первоочередности: логотип шапки виден сразу, а первым грузится фото
   * первого экрана — по нему браузер меряет скорость страницы
   */
  eager?: boolean
  className?: string
  /** Предпросмотр для редактора: показываем удалённую картинку */
  preview?: boolean
}

/**
 * Картинка из медиатеки: AVIF и WebP для современных браузеров и исходный формат для
 * остальных, у каждого формата — набор ширин. width и height — размеры исходника: по ним
 * браузер заранее оставляет место под картинку, и вёрстка не прыгает при загрузке
 */
export function Picture({
  image,
  media,
  sizes,
  priority,
  eager,
  className,
  preview,
}: PictureProps) {
  const file = media[image.mediaId]
  // Ссылку на картинку не из медиатеки сайта не пропустит API. Если всё же нет — без картинки
  if (!file) {
    if (!preview) return null
    return (
      <span
        className={[styles.missing, className].filter(Boolean).join(' ')}
        role="img"
        aria-label="Картинка удалена из медиатеки — выберите другую"
      >
        Картинка удалена из медиатеки — выберите другую
      </span>
    )
  }

  const loading = priority || eager ? 'eager' : 'lazy'
  // Декоративная картинка — пустой alt: диктор её пропускает, даже если описание осталось
  const alt = image.decorative ? '' : image.alt

  // SVG — один файл без вариантов (логотип шапки). В блоки API его не пускает, но если он там
  // окажется, выводим его как есть, а не пустое место
  const vector = vectorVariant(file)
  if (vector) {
    return (
      <picture className={className}>
        <img
          className={styles.image}
          src={vector.url}
          width={file.width}
          height={file.height}
          alt={alt}
          loading={loading}
          decoding="async"
        />
      </picture>
    )
  }

  const srcSet = (format: ImageFormat) => srcSetOf(file, format)

  const fallback = fallbackFormat(file)
  const largest = largestVariant(file, fallback)
  if (!largest) return null

  const sources = (['avif', 'webp'] as const).filter(
    (format) => format !== fallback && srcSet(format) !== '',
  )

  return (
    <picture className={className}>
      {sources.map((format) => (
        <source key={format} type={imageMimeTypes[format]} srcSet={srcSet(format)} sizes={sizes} />
      ))}
      <img
        className={styles.image}
        src={largest.url}
        srcSet={srcSet(fallback)}
        sizes={sizes}
        width={file.width}
        height={file.height}
        alt={alt}
        loading={loading}
        fetchPriority={priority ? 'high' : undefined}
        decoding="async"
      />
    </picture>
  )
}

export { fullSizeUrl }
