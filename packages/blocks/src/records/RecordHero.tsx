import { recordHeroView } from '@averra/schema'
import type { RecordBlockProps } from '../types'
import { ButtonLink } from '../ui/ButtonLink'
import { Picture } from '../ui/Picture'
import { Section } from '../ui/Section'
import { BlockNote } from './note'
import styles from './RecordHero.module.css'

// Две колонки — с 60rem: там под каждую есть её 27,5rem (RecordHero.module.css)
const SIZES = '(min-width: 72rem) 36rem, (min-width: 60rem) 50vw, 100vw'

/**
 * Начало страницы записи: название, краткий текст, выделенное поле (цена), кнопка и фото. Чего у
 * записи нет, то не занимает места: без фото текст встаёт на всю ширину
 */
export function RecordHero({
  id,
  data,
  headingLevel,
  media,
  priority,
  preview,
  records,
  record,
}: RecordBlockProps<'record-hero'>) {
  if (!records || !record) {
    return preview ? <BlockNote id={id}>Здесь будут название, цена и фото записи</BlockNote> : null
  }
  const { title, text, highlight, photo } = recordHeroView(record, records)
  const Heading = headingLevel === 1 ? 'h1' : 'h2'
  const image = photo && (media[photo.mediaId] || preview) ? photo : undefined
  return (
    <Section id={id} density="stacked">
      <div className={styles.hero}>
        <div className={styles.text}>
          <Heading className={styles.title}>{title}</Heading>
          {text && <p className={styles.short}>{text}</p>}
          {highlight && <p className={styles.highlight}>{highlight}</p>}
          {data.button && <ButtonLink {...data.button} />}
        </div>
        {image && (
          <Picture
            image={image}
            media={media}
            sizes={SIZES}
            priority={priority}
            className={styles.photo}
            preview={preview}
          />
        )}
      </div>
    </Section>
  )
}
