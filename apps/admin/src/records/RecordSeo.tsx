import {
  PageSeo,
  type RecordField,
  SEO_DESCRIPTION_MAX,
  SEO_TITLE_MAX,
  shortTextField,
} from '@averra/schema'
import { useRef, useState } from 'react'
import { type FieldErrors, zodFieldErrors } from '../forms/field-errors'
import { MediaPickField } from '../media/MediaPickField'
import { Button } from '../ui/Button'
import { TextInput } from '../ui/Field'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { LongTextField } from '../ui/LongTextField'
import { mutedClassName, Section } from '../ui/Screen'
import { Switch } from '../ui/Switch'
import styles from './RecordSeo.module.scss'
import { seoSourceText } from './record-form'

type RecordSeoProps = {
  siteId: string
  fields: readonly RecordField[]
  title: string
  values: Readonly<Record<string, unknown>>
  seo: PageSeo
  errors: FieldErrors
  onChange: (seo: PageSeo) => void
}

/** Поиск и соцсети: обычно всё берётся из записи, своё задают, когда нужно другое */
export function RecordSeo({
  siteId,
  fields,
  title,
  values,
  seo,
  errors,
  onChange,
}: RecordSeoProps) {
  const own = Object.values(seo).some((value) => value !== undefined && value !== '')
  const [open, setOpen] = useState(own)
  const openButton = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  // Свои значения пришли с сервера, пока карточка закрыта: спрятать их было бы нечестно
  const shown = open || own
  const set = <K extends keyof PageSeo>(key: K, value: PageSeo[K]) =>
    onChange({ ...seo, [key]: value })
  const short = shortTextField(fields)
  const shortText = short ? values[short.name] : undefined
  const shownErrors = { ...zodFieldErrors(PageSeo.safeParse(seo).error), ...errors }

  return (
    <Section title="Для поиска и соцсетей" panel>
      <p className={mutedClassName}>
        {shown ? 'Пустое поле — берётся из записи.' : seoSourceText(fields)}
      </p>
      {shown ? (
        <div className={styles.fields}>
          <TextInput
            ref={titleRef}
            label="Заголовок"
            value={seo.title ?? ''}
            placeholder={title.trim()}
            maxChars={SEO_TITLE_MAX}
            shortCounter
            error={shownErrors.title}
            onChange={(event) => set('title', event.target.value || undefined)}
          />
          <LongTextField
            label="Описание"
            expandable={false}
            rows={3}
            value={seo.description ?? ''}
            placeholder={typeof shortText === 'string' ? shortText : undefined}
            maxChars={SEO_DESCRIPTION_MAX}
            shortCounter
            error={shownErrors.description}
            onChange={(value) => set('description', value || undefined)}
          />
          <MediaPickField
            siteId={siteId}
            label="Картинка для соцсетей"
            name="seo.image"
            value={seo.image?.mediaId ?? null}
            error={shownErrors.image ?? shownErrors['image.mediaId']}
            onChange={(mediaId) => set('image', mediaId ? { mediaId } : undefined)}
          />
          <Switch
            label="Скрыть от поисковиков"
            checked={seo.noindex === true}
            onChange={(event) => set('noindex', event.target.checked || undefined)}
          />
          <Button
            size="small"
            variant="quiet"
            className={styles.action}
            onClick={() => {
              onChange({})
              setOpen(false)
              focusAfterRemoval([() => openButton.current])
            }}
          >
            Брать из записи
          </Button>
        </div>
      ) : (
        <Button
          ref={openButton}
          size="small"
          className={styles.action}
          onClick={() => {
            setOpen(true)
            requestAnimationFrame(() => titleRef.current?.focus())
          }}
        >
          Задать своё
        </Button>
      )}
    </Section>
  )
}
