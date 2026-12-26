import {
  formatBytes,
  imageMimeTypes,
  type MediaMimeType,
  mediaMimeTypes,
  recordTemplateKey,
  SVG_MIME_TYPE,
} from '@averra/schema'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { type ChangeEvent, useId, useRef, useState } from 'react'
import { api } from '../api'
import { apiRequestError, messageOf } from '../errors'
import { canDefineBlocks, canDefineRecordTypes, canEditHeader, canEditSeo } from '../permissions'
import { mediaQuery, queryKeys, siteQuery } from '../queries'
import { Button, buttonClassName, Spinner } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { cx } from '../ui/cx'
import { EmptyState } from '../ui/EmptyState'
import { Select, TextInput } from '../ui/Field'
import { focusAfterRemoval, neighbourTargets } from '../ui/focus-after-removal'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { ProgressBar } from '../ui/ProgressBar'
import styles from './MediaLibrary.module.scss'
import {
  deleteBlockedText,
  deleteQuestion,
  isSvgItem,
  type MediaItem,
  type MediaUse,
  mediaLabel,
  mediaSummary,
  mediaUseText,
  thumbnailUrl,
  tooLargeMessage,
} from './media-format'
import { uploadMedia } from './upload'

type MediaLibraryProps = {
  siteId: string
  /** Право media.delete (сейчас у всех ролей; решает всё равно API) */
  canDelete: boolean
  /** Режим выбора для поля «картинка»: карточка становится кнопкой «Выбрать» */
  onPick?: (media: MediaItem) => void
  /** Какая картинка уже стоит в поле */
  selectedId?: string | undefined
  /**
   * Можно ли SVG. На экране медиатеки, у логотипа с иконкой и логотипов «Клиентов» — да. В фото
   * блоков, SEO-картинке страницы и картинке для соцсетей — нет (их не пустит API): SVG там не
   * показываем и не предлагаем загрузить
   */
  allowSvg?: boolean
  mimeTypes?: readonly MediaMimeType[] | undefined
}

type Notice = { kind: 'busy' | 'done' | 'error'; text: string }

// Браузер покажет в выборе файлов только эти типы. Это удобство: проверяет тип API по содержимому
const acceptAll = Object.values(mediaMimeTypes)
const acceptRaster = Object.values(imageMimeTypes)

/**
 * Медиатека сайта: загрузка и сетка превью. На своём экране — с удалением, в поле «картинка» —
 * с выбором. Загрузить можно и прямо из выбора, не уходя из редактора
 */
export function MediaLibrary({
  siteId,
  canDelete,
  onPick,
  selectedId,
  allowSvg = true,
  mimeTypes,
}: MediaLibraryProps) {
  const queryClient = useQueryClient()
  const { data, error, isPending } = useQuery(mediaQuery(siteId))
  // Роль нужна только ссылкам «где стоит»: раздел, закрытый роли, ссылкой не предлагаем
  const { data: site } = useQuery({ ...siteQuery(siteId), enabled: !onPick })
  const allowed = mimeTypes ?? (allowSvg ? acceptAll : acceptRaster)
  const items = data?.items.filter(({ mimeType }) => allowed.includes(mimeType))
  const hidden = (data?.items.length ?? 0) - (items?.length ?? 0)
  const allowedNames = mimeTypes
    ?.map((type) => (type === SVG_MIME_TYPE ? 'SVG' : type.slice('image/'.length).toUpperCase()))
    .join(', ')
  const maxBytes = data?.maxBytes
  const inputId = useId()
  const hintId = useId()
  const [progress, setProgress] = useState<number>()
  const [notice, setNotice] = useState<Notice>()
  const [fileName, setFileName] = useState('')
  const [usage, setUsage] = useState('')
  const term = fileName.trim().toLocaleLowerCase('ru')
  const visibleItems = onPick
    ? items
    : items?.filter(
        (media) =>
          media.originalName.toLocaleLowerCase('ru').includes(term) &&
          (!usage || media.usage.length > 0 === (usage === 'used')),
      )
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.media(siteId) })

  const upload = useMutation({
    mutationFn: (file: File) => uploadMedia(siteId, file, setProgress),
    onSuccess: async (media) => {
      await refresh()
      // SVG в выборе для блока не показываем: без пояснения он «пропал» бы сразу после загрузки
      setNotice(
        !allowed.includes(media.mimeType)
          ? {
              kind: 'error',
              text: allowedNames
                ? `Файл «${media.originalName}» загружен. Для этого поля подходят ${allowedNames}`
                : `SVG «${media.originalName}» загружен в медиатеку, но сюда его поставить нельзя: SVG — только для логотипов и иконки сайта`,
            }
          : { kind: 'done', text: `Картинка «${media.originalName}» загружена` },
      )
    },
    onError: (failure, file) =>
      setNotice({
        kind: 'error',
        text: `Не удалось загрузить «${file.name}»: ${messageOf(failure)}`,
      }),
    onSettled: () => setProgress(undefined),
  })

  const confirm = useConfirm()
  // Куда перевести фокус, когда удалённая карточка уйдёт из сетки: считаем при нажатии, пока
  // карточка ещё на месте
  const removeFocus = useRef<Parameters<typeof focusAfterRemoval>[0]>([])
  const remove = useMutation({
    mutationFn: async (media: MediaItem) => {
      const res = await api.sites[':siteId'].media[':mediaId'].$delete({
        param: { siteId, mediaId: media.id },
      })
      if (res.status !== 204) throw await apiRequestError(res)
    },
    onSuccess: async (_, media) => {
      await refresh()
      setNotice({ kind: 'done', text: `Картинка «${media.originalName}» удалена` })
      focusAfterRemoval(removeFocus.current)
    },
    onError: (failure, media) =>
      setNotice({
        kind: 'error',
        text: `Не удалось удалить «${media.originalName}»: ${messageOf(failure)}`,
      }),
  })

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Тот же файл можно выбрать снова, например после ошибки
    event.target.value = ''
    if (!file) return
    const tooLarge = tooLargeMessage(file, maxBytes)
    if (tooLarge) {
      setNotice({ kind: 'error', text: `Не удалось загрузить «${file.name}»: ${tooLarge}` })
      return
    }
    setProgress(0)
    setNotice({ kind: 'busy', text: `Загружаю «${file.name}»…` })
    upload.mutate(file)
  }

  async function confirmRemove(media: MediaItem, button: HTMLElement) {
    // Кнопка выключена, но по клавише Enter её всё равно можно нажать (aria-disabled)
    if (media.usage.length > 0 || remove.isPending) return
    // «Удалить» уходит вместе с карточкой: фокус — на «Удалить» соседней, а если картинок не
    // осталось — на «Загрузить картинку». Итог диктор прочитает из строки состояния
    removeFocus.current = [
      ...neighbourTargets(button.closest('li'), '[data-remove-media]'),
      () => document.getElementById(inputId),
    ]
    const yes = await confirm({
      title: 'Удалить картинку?',
      description: deleteQuestion(media),
      confirmLabel: 'Удалить картинку',
      cancelLabel: 'Оставить',
    })
    if (!yes) return
    setNotice(undefined)
    remove.mutate(media)
  }

  return (
    <div className={styles.library}>
      <div className={styles.upload}>
        {/* Поле файла — настоящее (с клавиатуры и диктором), а видна его подпись в виде кнопки:
            кольцо фокуса поля рисуется на ней */}
        <input
          id={inputId}
          className={cx(styles.fileInput, 'visually-hidden')}
          type="file"
          accept={allowed.join(',')}
          aria-describedby={hintId}
          // Не disabled: поле с фокусом выключилось бы, и фокус упал бы на body. Пока идёт
          // загрузка, окно выбора файла просто не открывается
          aria-disabled={upload.isPending || undefined}
          aria-busy={upload.isPending || undefined}
          onClick={(event) => {
            if (upload.isPending) event.preventDefault()
          }}
          onChange={choose}
        />
        <label htmlFor={inputId} className={cx(buttonClassName(), styles.uploadButton)}>
          {upload.isPending ? <Spinner /> : <Icon name="upload" />}
          Загрузить картинку
        </label>
        <p id={hintId} className={styles.hint}>
          {allowedNames ?? 'JPEG, PNG, WebP или AVIF'}
          {maxBytes !== undefined && `, не больше ${formatBytes(maxBytes)}`}. Метаданные (в том
          числе место съёмки) удаляются, размеры для сайта нарезаются сами.
          {allowedNames
            ? allowed.includes(SVG_MIME_TYPE)
              ? ' SVG очищается от скриптов и внешних ссылок.'
              : ''
            : allowSvg
              ? ' SVG — для логотипов и иконки сайта: его очищают от скриптов и ссылок наружу'
              : ' SVG сюда не ставится: он только для логотипов и иконки сайта'}
        </p>
        {progress !== undefined && (
          <ProgressBar
            tone="action"
            size="thin"
            className={styles.progress}
            max={1}
            value={progress}
            aria-label="Загрузка картинки"
          />
        )}
      </div>

      {notice?.kind === 'error' ? (
        <InlineAlert tone="danger">
          <span className={styles.error}>{notice.text}</span>
        </InlineAlert>
      ) : (
        // Живая область есть всегда: диктор прочитает «Загружаю…» и «Загружена»
        <p role="status" className={styles.status}>
          {notice?.text}
        </p>
      )}

      {isPending && (
        <p className={styles.loading}>
          <Spinner />
          Загружаю медиатеку…
        </p>
      )}
      {error && (
        <InlineAlert tone="danger">Не удалось загрузить медиатеку: {messageOf(error)}</InlineAlert>
      )}
      {items?.length === 0 && (
        <EmptyState title="Картинок пока нет" icon="media" headingLevel={3}>
          {hidden === 0
            ? 'Загрузите первую — она появится здесь.'
            : allowedNames
              ? `Загрузите картинку в одном из подходящих форматов: ${allowedNames}.`
              : 'В медиатеке только SVG, а сюда нужна обычная картинка. Загрузите JPEG, PNG, WebP или AVIF.'}
        </EmptyState>
      )}

      {!onPick && Boolean(items?.length) && (
        <div className={styles.filters}>
          <TextInput
            type="search"
            icon="search"
            label="Имя файла"
            value={fileName}
            onChange={(event) => setFileName(event.target.value)}
          />
          <Select
            label="Использование"
            value={usage}
            onChange={(event) => setUsage(event.target.value)}
          >
            <option value="">Все файлы</option>
            <option value="used">Используется</option>
            <option value="unused">Не используется</option>
          </Select>
        </div>
      )}
      {Boolean(items?.length) && visibleItems?.length === 0 && (
        <EmptyState
          title="Файлы не найдены"
          icon="search"
          headingLevel={3}
          action={
            <Button
              onClick={() => {
                setFileName('')
                setUsage('')
              }}
            >
              Сбросить фильтры
            </Button>
          }
        >
          Измените имя файла или фильтр использования.
        </EmptyState>
      )}
      {visibleItems && visibleItems.length > 0 && (
        <ul className={styles.grid} aria-label="Картинки сайта">
          {visibleItems.map((media) => (
            <li
              key={media.id}
              className={cx(styles.card, media.id === selectedId && styles.selected)}
            >
              {/* Превью без alt: рядом подписано имя файла, а у кнопки выбора своё имя */}
              <img
                // Логотип SVG — целиком, а не обрезанный под рамку превью
                className={cx(styles.thumb, isSvgItem(media) && styles.whole)}
                src={thumbnailUrl(media.variants)}
                alt=""
                width={media.width}
                height={media.height}
                loading="lazy"
              />
              <span className={styles.name}>{media.originalName}</span>
              <span className={styles.muted}>{mediaSummary(media)}</span>
              {/* В выборе для поля «где стоит» не нужно: там выбирают, а не наводят порядок */}
              {!onPick && (
                <MediaUsage
                  usage={media.usage}
                  canDelete={canDelete}
                  links={{
                    header: site ? canEditHeader(site.access) : false,
                    seo: site ? canEditSeo(site.access) : false,
                    block: site ? canDefineBlocks(site.access) : false,
                    template: site ? canDefineRecordTypes(site.access) : false,
                  }}
                />
              )}
              <div className={styles.actions}>
                {onPick && (
                  <Button
                    variant={media.id === selectedId ? 'secondary' : 'primary'}
                    size="small"
                    icon={media.id === selectedId ? 'check' : undefined}
                    // Имя начинается с видимой подписи: голосовой ввод находит кнопку по ней
                    aria-label={[
                      media.id === selectedId ? 'Выбрана' : 'Выбрать',
                      mediaLabel(media),
                    ].join(' ')}
                    aria-pressed={media.id === selectedId}
                    onClick={() => onPick(media)}
                  >
                    {media.id === selectedId ? 'Выбрана' : 'Выбрать'}
                  </Button>
                )}
                {canDelete && (
                  <Button
                    variant="danger"
                    size="small"
                    icon="trash"
                    aria-label={`Удалить ${mediaLabel(media)}`}
                    aria-disabled={media.usage.length > 0 || remove.isPending ? true : undefined}
                    aria-describedby={media.usage.length > 0 ? `${media.id}-blocked` : undefined}
                    data-remove-media=""
                    onClick={(event) => confirmRemove(media, event.currentTarget)}
                  >
                    Удалить
                  </Button>
                )}
              </div>
              {canDelete && media.usage.length > 0 && (
                <p id={`${media.id}-blocked`} className={styles.blocked}>
                  {deleteBlockedText(media.usage)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export type UseLinks = { header: boolean; seo: boolean; block: boolean; template: boolean }

/** Где стоит картинка: список мест со ссылками туда, куда роль может зайти. Нигде — так и сказано */
export function MediaUsage({
  usage,
  links,
  canDelete = false,
}: {
  usage: readonly MediaUse[]
  links: UseLinks
  canDelete?: boolean
}) {
  if (usage.length === 0) {
    return <span className={styles.muted}>Нигде не стоит{canDelete ? ' — можно удалить' : ''}</span>
  }
  return (
    <ul className={styles.usage} aria-label="Где стоит картинка">
      {usage.map((use) => (
        <li key={useKey(use)}>
          <UseLink use={use} links={links} />
        </li>
      ))}
    </ul>
  )
}

const useKey = (use: MediaUse) =>
  use.kind === 'page' ? `page-${use.slug}` : use.kind === 'block' ? `block-${use.key}` : use.kind

function UseLink({ use, links }: { use: MediaUse; links: UseLinks }) {
  const text = mediaUseText(use)
  if (use.kind === 'page') {
    // Шаблон страницы записи открывает только тот, кто настраивает типы
    if (recordTemplateKey(use.slug) !== undefined && !links.template) return <>{text}</>
    return (
      <Link to="/pages/$slug" params={{ slug: use.slug }}>
        {text}
      </Link>
    )
  }
  if (use.kind === 'header' && links.header) return <Link to="/header">{text}</Link>
  if (use.kind === 'seo' && links.seo) return <Link to="/seo">{text}</Link>
  if (use.kind === 'block' && links.block && use.key !== '') {
    return (
      <Link to="/blocks/$key" params={{ key: use.key }}>
        {text}
      </Link>
    )
  }
  return <>{text}</>
}
