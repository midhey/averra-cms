import { useQuery } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { type Path, pathKey } from '../forms/path'
import type { FieldProps } from '../forms/SchemaForm'
import { mediaQuery } from '../queries'
import { Button, IconButton } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { Dialog } from '../ui/Dialog'
import { TextInput } from '../ui/Field'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { Note } from '../ui/Note'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import styles from './ImageField.module.scss'
import { MediaCard } from './MediaCard'
import { MediaLibrary } from './MediaLibrary'
import { type MediaItem, mediaFormats, previewUrl, thumbnailUrl } from './media-format'

type ImageValue = { mediaId?: unknown; alt?: unknown; decorative?: unknown }

const asImage = (value: unknown): ImageValue | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as ImageValue)
    : undefined

/**
 * Поле «картинка»: карточка выбранной картинки (превью, имя, размеры и форматы) с «Заменить»
 * и описание (alt) — оно обязательно, если картинку не отметили декоративной (тогда на сайте
 * alt=""). Значение — { mediaId, alt, decorative? }, как в схеме Image. У логотипа
 * (Logo) alt нет — его описание название рядом — и можно SVG (пометка x-allow-svg).
 * Медиатека открывается окном (Dialog): фокус остаётся в нём, Esc закрывает, а загрузить
 * новую картинку можно прямо оттуда
 */
export function ImageField({
  siteId,
  preview = 'card',
  ...props
}: FieldProps & {
  siteId: string
  /** tile — крупное превью 4:3 с кнопками под ним: главное фото записи */
  preview?: 'card' | 'tile' | undefined
}) {
  const { schema, value, path, label, errors, onChange } = props
  const image = asImage(value)
  const mediaId = typeof image?.mediaId === 'string' ? image.mediaId : undefined
  const alt = typeof image?.alt === 'string' ? image.alt : ''
  const decorative = image?.decorative === true
  const { data: library } = useQuery(mediaQuery(siteId))
  const chosen = library?.items.find((media) => media.id === mediaId)
  const [picking, setPicking] = useState(false)
  const errorId = useId()
  const hintId = useId()
  const pickButton = useRef<HTMLButtonElement>(null)

  const at = (...rest: Path) => errors[pathKey([...path, ...rest])]
  const error = at() ?? at('mediaId')
  const altSchema = schema.properties?.alt
  const decorativeSchema = schema.properties?.decorative
  const allowSvg = schema['x-allow-svg'] === true

  function pick(media: MediaItem) {
    // Alt и флажок остаются прежними: заменили фото на похожее — описание обычно то же
    onChange(
      path,
      altSchema
        ? { mediaId: media.id, alt, ...(decorative ? { decorative } : {}) }
        : { mediaId: media.id },
    )
    setPicking(false)
  }

  const describedBy = [schema.description && hintId, error && errorId].filter(Boolean).join(' ')

  const tile = preview === 'tile'
  const phone = useMediaQuery(PHONE_SCREEN)
  function remove() {
    onChange(path, undefined)
    // «Убрать» исчезает вместе с картинкой: фокус — на «Выбрать картинку»
    focusAfterRemoval([pickButton.current])
  }

  return (
    <fieldset
      className={styles.field}
      aria-describedby={describedBy || undefined}
      // aria-invalid у группы полей не бывает: ошибку читает aria-describedby, рамка — по data
      data-invalid={error ? true : undefined}
    >
      {/* Без пометки «необязательно»: обязательна ли картинка, решает не сама схема поля,
          а соседние поля (у первого экрана — вариант «С картинкой»). Правило — в описании поля */}
      <legend className={styles.legend}>{label}</legend>
      {schema.description && <Note id={hintId}>{schema.description}</Note>}

      <MediaCard
        layout={preview}
        invalid={error !== undefined}
        thumbnail={
          mediaId && chosen
            ? tile
              ? previewUrl(chosen.variants)
              : thumbnailUrl(chosen.variants)
            : undefined
        }
        name={mediaId && chosen ? chosen.originalName : undefined}
        meta={
          mediaId && chosen ? (
            <>
              {chosen.width} × {chosen.height}
              {chosen.variants.length > 0 && ` · ${mediaFormats(chosen.variants)}`}
            </>
          ) : !mediaId ? (
            'Картинка не выбрана'
          ) : library ? (
            'Этой картинки нет в медиатеке сайта'
          ) : (
            'Загружаю…'
          )
        }
        action={
          <>
            <Button ref={pickButton} size="small" onClick={() => setPicking(true)}>
              {mediaId ? 'Заменить' : 'Выбрать картинку'}
            </Button>
            {/* Под крупным превью места на вторую подпись нет: корзина, как у пунктов списка */}
            {tile && image && (
              <IconButton
                size={phone ? 'medium' : 'small'}
                variant="danger"
                icon="trash"
                label="Убрать картинку"
                onClick={remove}
              />
            )}
          </>
        }
      />

      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}

      {image && (
        <>
          {decorativeSchema && (
            <Checkbox
              label={decorativeSchema.title ?? 'Декоративная картинка'}
              hint={
                decorative
                  ? 'На сайте у картинки будет пустой alt — диктор её пропустит'
                  : 'Ничего не сообщает, только украшает: фон, портрет рядом с именем'
              }
              checked={decorative}
              onChange={(event) => {
                const { decorative: _, ...rest } = image
                onChange(path, event.target.checked ? { ...rest, decorative: true } : rest)
              }}
            />
          )}
          {altSchema && !decorative && (
            <TextInput
              label={altSchema.title ?? 'Описание картинки (alt)'}
              hint="Что на картинке — коротко, как сказали бы вслух"
              error={at('alt')}
              value={alt}
              maxChars={altSchema.maxLength}
              shortCounter={tile}
              // Пустой alt храним пустой строкой: схема ответит «опишите картинку», а не «нет поля»
              onChange={(event) => onChange([...path, 'alt'], event.target.value)}
            />
          )}
          {!tile && (
            <Button
              variant="quiet"
              size="small"
              icon="trash"
              className={styles.remove}
              onClick={remove}
            >
              Убрать картинку
            </Button>
          )}
        </>
      )}

      <Dialog
        open={picking}
        onClose={() => setPicking(false)}
        title="Медиатека: выберите картинку"
        size="large"
      >
        {picking && (
          <MediaLibrary
            siteId={siteId}
            canDelete={false}
            onPick={pick}
            selectedId={mediaId}
            // Фото блоков — растр с вариантами: SVG сюда не пустит API. Логотипу SVG можно
            allowSvg={allowSvg}
          />
        )}
      </Dialog>
    </fieldset>
  )
}
