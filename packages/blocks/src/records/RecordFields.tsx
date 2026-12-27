import {
  type Image,
  type MediaMap,
  photoField,
  type RecordFieldValue,
  type RecordFieldView,
  recordFieldViews,
} from '@averra/schema'
import type { RecordBlockProps } from '../types'
import { gridSizes } from '../ui/grid-sizes'
import { fullSizeUrl, Picture } from '../ui/Picture'
import { Section } from '../ui/Section'
import { TextBody } from '../ui/TextBody'
import { TextLink } from '../ui/TextLink'
import { BlockNote } from './note'
import styles from './RecordFields.module.css'

// Сетка фото подбирает колонки сама: снимок не уже 300 px (RecordFields.module.css)
const PHOTO_SIZES = gridSizes(1, [
  [41, 2],
  [61.25, 3],
])

type RecordFieldsProps = RecordBlockProps<'record-fields'> & {
  /** На странице есть «Запись: начало страницы» — там уже стоит первое фото записи */
  heroShown: boolean
}

/**
 * Поля записи по порядку, у каждого свой заголовок. Две колонки, фото — во всю ширину. Пустое поле не
 * оставляет ни заголовка, ни места, а пустые все — блока нет
 */
export function RecordFields({
  id,
  data,
  media,
  preview,
  records,
  record,
  heroShown,
}: RecordFieldsProps) {
  if (!records || !record) {
    return preview ? <BlockNote id={id}>Здесь будут поля записи</BlockNote> : null
  }
  const shown = (image: Image) => media[image.mediaId] !== undefined || preview === true
  const cover = photoField(records.types.get(record.type)?.fields ?? [])?.name
  const fields = recordFieldViews(data, record, records).filter(({ name, value }) => {
    if (value.kind !== 'images') return true
    const count = value.images.filter(shown).length
    // Единственное фото уже стоит в начале страницы: второй раз подряд его не показываем
    return count > (heroShown && name === cover ? 1 : 0)
  })
  if (fields.length === 0) {
    if (!preview) return null
    return (
      <BlockNote id={id}>
        {data.items.length === 0
          ? 'Поля записи: выберите, какие показать'
          : 'У этой записи выбранные поля пустые: на сайте этого места не будет'}
      </BlockNote>
    )
  }
  return (
    <Section id={id} density="stacked">
      <div className={styles.fields}>
        {fields.map(({ name, title, value }) => (
          <div key={name} className={styles.field} data-kind={value.kind}>
            <h2 className={styles.title}>{title}</h2>
            <Value value={value} media={media} preview={preview} />
          </div>
        ))}
      </div>
    </Section>
  )
}

type ValueProps = { media: MediaMap; preview?: boolean | undefined }

function Value({ value, ...common }: ValueProps & { value: RecordFieldValue }) {
  switch (value.kind) {
    case 'text':
      return <p className={styles.text}>{value.text}</p>
    case 'paragraphs':
      return (
        <div className={styles.text}>
          <TextBody body={value.text} headingLevel={2} />
        </div>
      )
    case 'checks':
      return (
        // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров списка теряет роль list
        <ul role="list" className={styles.checks}>
          {/* Пункты не переставляются и рендерятся статично: ключ по месту */}
          {value.items.map((item, index) => (
            <li key={index} className={styles.check}>
              <CheckMark />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )
    case 'images':
      return <Photos images={value.images} {...common} />
    case 'link':
      return (
        <p>
          <TextLink
            href={value.link.href}
            // «Открывать в окне», как у кнопки (ButtonLink)
            data-av-window={value.link.window ? '' : undefined}
          >
            {value.link.label}
          </TextLink>
        </p>
      )
    case 'records':
      return (
        // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров списка теряет роль list
        <ul role="list" className={styles.related}>
          {value.items.map((item, index) => (
            <li key={index}>
              {item.href ? <TextLink href={item.href}>{item.title}</TextLink> : item.title}
            </li>
          ))}
        </ul>
      )
    case 'group':
      return <Group fields={value.fields} {...common} />
    case 'items':
      return (
        // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров списка теряет роль list
        <ul role="list" className={styles.items}>
          {value.items.map((fields, index) => (
            <li key={index} className={styles.card}>
              <Group fields={fields} {...common} />
            </li>
          ))}
        </ul>
      )
  }
}

/** Поля группы и пункта повторителя: подпись и значение, без новых заголовков в оглавлении */
const Group = ({ fields, ...common }: ValueProps & { fields: readonly RecordFieldView[] }) => (
  <dl className={styles.group}>
    {fields.map(({ name, title, value }) => (
      <div key={name} className={styles.row}>
        <dt className={styles.term}>{title}</dt>
        <dd className={styles.value}>
          <Value value={value} {...common} />
        </dd>
      </div>
    ))}
  </dl>
)

/** Фото сеткой; каждое — ссылка на снимок целиком, как в «Наших работах» */
function Photos({ images, media, preview }: ValueProps & { images: readonly Image[] }) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров списка теряет роль list
    <ul role="list" className={styles.photos}>
      {images.map((image, index) => {
        const file = media[image.mediaId]
        if (!file && !preview) return null
        const picture = (
          <Picture
            image={image}
            media={media}
            sizes={PHOTO_SIZES}
            priority={false}
            className={styles.photo}
            preview={preview}
          />
        )
        const full = file && fullSizeUrl(file)
        // Декоративной картинке имени у ссылки взять неоткуда — она остаётся просто картинкой
        const linked = full && !image.decorative && image.alt
        return (
          <li key={index}>
            {linked ? (
              <a className={styles.photoLink} href={full}>
                {picture}
              </a>
            ) : (
              picture
            )}
          </li>
        )
      })}
    </ul>
  )
}

const CheckMark = () => (
  <svg
    className={styles.mark}
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M3.5 9.5l3.5 3.5 7.5-8" />
  </svg>
)
