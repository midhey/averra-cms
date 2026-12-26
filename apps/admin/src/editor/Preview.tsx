import { type CustomBlockMap, customBlockSheets, Page, themeBackgroundCss } from '@averra/blocks'
import baseCss from '@averra/blocks/base.css?inline'
import {
  customBlockKeysOf,
  type LearnLanding,
  type MediaMap,
  type PageContent,
  type PageCrumb,
  type RecordIndex,
  type SiteRecord,
  type Theme,
  visibleBlocks,
} from '@averra/schema'
import { themeToCss } from '@averra/tokens'
import {
  Component,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { previewStyleNodes } from '../styles/global-style'
import { previewFontCss } from '../theme/preview-fonts'
import { cx } from '../ui/cx'
import { InlineAlert } from '../ui/InlineAlert'
import { SegmentedControl } from '../ui/SegmentedControl'
import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import { NARROW_SCREEN } from '../ui/use-media-query'
import styles from './Preview.module.scss'
import { blockIdAt, previewSelectionCss, type SelectionColors } from './preview-selection'

/** Ширина рамки предпросмотра по устройству */
export const DEVICE_WIDTHS = { phone: 375, tablet: 768, desktop: 1280 } as const
export type Device = keyof typeof DEVICE_WIDTHS
const deviceLabels: Record<Device, string> = {
  phone: 'Телефон',
  tablet: 'Планшет',
  desktop: 'Десктоп',
}

/**
 * С какой ширины начать предпросмотр: на узком экране «десктоп» в масштабе не прочитать — шрифт и
 * контраст не разглядеть, поэтому там начинаем с телефона
 */
export const initialDevice = (): Device =>
  window.matchMedia?.(NARROW_SCREEN).matches ? 'phone' : 'desktop'

/** Переключатель ширины предпросмотра: в полосе редактора, на узком экране — над предпросмотром */
export function DeviceSwitch({
  value,
  onChange,
  desktopLabel = deviceLabels.desktop,
}: {
  value: Device
  onChange: (device: Device) => void
  desktopLabel?: string
}) {
  return (
    <SegmentedControl
      legend="Ширина предпросмотра"
      hideLegend
      options={(Object.keys(DEVICE_WIDTHS) as Device[]).map((name) => ({
        value: name,
        label: name === 'desktop' ? desktopLabel : deviceLabels[name],
      }))}
      value={value}
      onChange={onChange}
    />
  )
}

/**
 * Ширина «Компьютера» в редакторе: с 1024 px у сайта включаются десктопные стили. Колонка уже —
 * кадр этой ширины уменьшается целиком, шире — кадр занимает её всю в масштабе 1:1
 */
export const FLUID_DESKTOP_WIDTH = 1024

/** fit — кадр «Компьютера» по ширине колонки, actual — 100 % с горизонтальной прокруткой */
export type DesktopZoom = 'fit' | 'actual'

/**
 * Масштаб «Компьютера»: целиком по ширине колонки или в натуральную величину, когда нужно
 * прочитать мелкий текст. Только для «Компьютера» — телефон и планшет всегда вписаны в колонку
 */
export function DesktopZoomSwitch({
  value,
  onChange,
}: {
  value: DesktopZoom
  onChange: (zoom: DesktopZoom) => void
}) {
  return (
    <SegmentedControl
      legend="Масштаб предпросмотра"
      hideLegend
      options={[
        { value: 'fit', label: 'По ширине' },
        { value: 'actual', label: '100 %' },
      ]}
      value={value}
      onChange={onChange}
    />
  )
}

const EMPTY_DOCUMENT = '<!doctype html><html lang="ru"><head></head><body></body></html>'

export function PreviewSkeleton({
  device,
  toolbar,
  fluidDesktop,
}: {
  device: Device
  toolbar?: ReactNode
  fluidDesktop?: boolean
}) {
  return (
    <div className={styles.preview}>
      {toolbar && <div className={styles.toolbar}>{toolbar}</div>}
      <div className={styles.stage}>
        <div
          className={styles.pendingFrame}
          style={
            fluidDesktop && device === 'desktop'
              ? undefined
              : { maxInlineSize: DEVICE_WIDTHS[device] }
          }
        >
          <Skeleton className={styles.pendingContent} label="Загружаем предпросмотр страницы">
            <SkeletonBar width="short" />
            <SkeletonBar shape="heading" width="medium" />
            <SkeletonBar width="medium" />
            <SkeletonBar shape="card" />
          </Skeleton>
        </div>
      </div>
    </div>
  )
}

type PreviewProps = {
  content: PageContent
  learn?: LearnLanding | null | undefined
  /** Записи для блоков записей и запись, на которой показан шаблон (useRecordPreview) */
  records?: RecordIndex | undefined
  record?: SiteRecord | undefined
  theme: Theme
  /** Картинки сайта: блоки берут из справочника адреса вариантов, как на опубликованном сайте */
  media: MediaMap
  device: Device
  /**
   * «Компьютер» занимает всю ширину колонки, но не уже FLUID_DESKTOP_WIDTH: в узкой колонке кадр
   * уменьшен (desktopZoom fit) или показан 1:1 с горизонтальной прокруткой (actual)
   */
  fluidDesktop?: boolean
  desktopZoom?: DesktopZoom | undefined
  /** Что показано, если не черновик: например, версия из истории */
  note?: ReactNode
  /** Выбранный блок черновика: он подсвечен рамкой */
  selectedId: string | null
  /** Щелчок по блоку в предпросмотре. Без него (версия из истории) выбирать нечего */
  onSelectBlock?: ((id: string) => void) | undefined
  /** Действия над рамкой, вне прокрутки страницы */
  toolbar?: ReactNode
  /** Перед страницей в iframe: шапка сайта на экране «Шапка и подвал» */
  before?: ReactNode
  /** После страницы в iframe: cookie-уведомление и подвал на экране «Cookie и согласие» */
  extra?: ReactNode
  /** Подпись iframe для диктора */
  title?: string
  /** Хлебные крошки над страницей — как на сайте (pageCrumbs) */
  crumbs?: readonly PageCrumb[] | undefined
  /**
   * Прокрутить к низу страницы: на вкладке «Подвал» смотрят подвал, а не первый экран. Значение —
   * ключ того, что внизу (например, данные подвала): прокручиваем при открытии и при его смене,
   * а не на каждую перерисовку — иначе человека, прокрутившего предпросмотр вверх, вернёт вниз
   */
  scrollToEnd?: string | undefined
  /** Опубликованные свои блоки сайта (в редакторе своего блока — его черновик) */
  customBlocks?: CustomBlockMap | undefined
  /** Ключи своих блоков вне страницы — свои шапка и подвал в before и extra: их CSS тоже нужен */
  placeKeys?: readonly string[] | undefined
}

/** Роли темы админки для подсветки: их значения читаем из её документа */
function readSelectionColors(): SelectionColors {
  const style = getComputedStyle(document.documentElement)
  return {
    selection: style.getPropertyValue('--color-preview-selection') || 'currentcolor',
    hover: style.getPropertyValue('--color-preview-hover') || 'currentcolor',
  }
}

/**
 * Предпросмотр — те же компоненты блоков, что собирают сайт, только внутри iframe.
 * Так стили лендинга не смешиваются со стилями админки, а медиазапросы срабатывают
 * по ширине выбранного устройства. Подсветка выбранного блока и выбор щелчком — свой стиль
 * и обработчик в iframe: в блоках и на опубликованном сайте их нет
 */
export function Preview(props: PreviewProps) {
  const { content, theme, media, device, note, selectedId, onSelectBlock, toolbar, before, extra } =
    props
  const [frameDocument, setFrameDocument] = useState<Document | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  // Ширина колонки без полей; null — ещё не измерили, кадр пока в масштабе 1:1
  const [available, setAvailable] = useState<number | null>(null)
  const fluid = props.fluidDesktop === true && device === 'desktop'
  // 100 % — прежний вид: кадр 1:1 и горизонтальная прокрутка, мерить колонку незачем
  const actual = fluid && props.desktopZoom === 'actual'
  const width = fluid ? Math.max(FLUID_DESKTOP_WIDTH, available ?? 0) : DEVICE_WIDTHS[device]
  const scale = actual || available === null ? 1 : Math.min(1, available / width)
  const selectionStyle = useMemo(() => frameDocument?.createElement('style'), [frameDocument])
  // CSS своих блоков страницы — после темы, каждому свой <style>, как в <head> сайта: меняется
  // вместе с содержимым, а не с темой
  const customStyles = useRef<HTMLStyleElement[]>([])
  const customBlocks = props.customBlocks
  const placeKeys = props.placeKeys?.join(' ') ?? ''
  const customSheets = useMemo(
    () =>
      customBlocks
        ? customBlockSheets(
            [
              ...new Set([
                ...placeKeys.split(' ').filter(Boolean),
                ...customBlockKeysOf({ blocks: visibleBlocks(content.blocks) }),
              ]),
            ],
            customBlocks,
            media,
          )
        : [],
    [content, customBlocks, media, placeKeys],
  )
  const blockIds = useMemo(() => new Set(content.blocks.map((block) => block.id)), [content])

  // Рамка уменьшается целиком, если колонка уже выбранной рамки (и «Компьютера» в 1024 px)
  useLayoutEffect(() => {
    const stage = stageRef.current
    if (actual || !stage) return
    // Скрытая вкладка (узкий экран) шириной 0: масштаб не трогаем, пока её не покажут
    const fit = (next: number) => {
      if (next > 0) setAvailable(next)
    }
    // Первый замер делаем сами: ResizeObserver присылает размеры только на кадре отрисовки,
    // а в фоновой вкладке кадров нет
    const style = getComputedStyle(stage)
    fit(
      stage.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight),
    )
    const observer = new ResizeObserver(([entry]) => {
      if (entry) fit(entry.contentRect.width)
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [actual])

  // Стили в iframe: CSS блоков из админки (без её глобального слоя), базовые стили лендинга,
  // шрифты и тема сайта и подсветка выбранного блока. Vite подменяет стили при правках, поэтому
  // следим за <head> админки и копируем заново
  useLayoutEffect(() => {
    if (!frameDocument || !selectionStyle) return
    // Шрифты темы — перед её переменными, фон-картинка страницы — после, как в <head> сайта
    const themeCss = previewFontCss(theme) + themeToCss(theme) + themeBackgroundCss(theme, media)
    const sync = () => {
      const copied = previewStyleNodes(document).map((node) => node.cloneNode(true))
      frameHead(frameDocument).replaceChildren(
        ...copied,
        styleElement(frameDocument, baseCss),
        styleElement(frameDocument, themeCss),
        ...customStyles.current,
        selectionStyle,
      )
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [frameDocument, theme, media, selectionStyle])

  // Правка CSS одного блока меняет один тег: остальные стили браузер не разбирает заново
  useLayoutEffect(() => {
    if (!frameDocument || !selectionStyle) return
    const current = customStyles.current
    const next = customSheets.map((css, index) => {
      const style = current[index] ?? frameDocument.createElement('style')
      if (style.textContent !== css) style.textContent = css
      return style
    })
    for (const style of current.slice(next.length)) style.remove()
    selectionStyle.before(...next.slice(current.length))
    customStyles.current = next
  }, [frameDocument, selectionStyle, customSheets])

  const interactive = onSelectBlock !== undefined
  useEffect(() => {
    if (!selectionStyle) return
    selectionStyle.textContent = previewSelectionCss({
      selectedId,
      scale,
      colors: readSelectionColors(),
      interactive,
    })
  }, [selectionStyle, selectedId, scale, interactive])

  // Выбранный в списке блок, которого не видно, — прокручиваем к нему
  useEffect(() => {
    const view = frameDocument?.defaultView
    if (!view || selectedId === null || !interactive) return
    const block = Document.prototype.getElementById.call(frameDocument, selectedId)
    if (!block) return
    const { top, bottom } = block.getBoundingClientRect()
    if (bottom > 0 && top < view.innerHeight) return
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    view.scrollTo({ top: view.scrollY + top, behavior: calm ? 'auto' : 'smooth' })
  }, [frameDocument, selectedId, interactive])

  // Вкладка «Подвал»: низ страницы в окне — при открытии и при смене ключа (подвал меняет
  // высоту, пока его настраивают). Ушли с «Подвала» (ключ пропал) — обратно к началу страницы:
  // на «Шапке» и «Меню» смотрят шапку, а обычная шапка внизу страницы осталась бы за краем окна
  const scrollToEnd = props.scrollToEnd
  const wasAtEnd = useRef(false)
  useEffect(() => {
    const view = frameDocument?.defaultView
    if (!view) return
    const atEnd = scrollToEnd !== undefined
    if (!atEnd && !wasAtEnd.current) return
    wasAtEnd.current = atEnd
    const frame = view.requestAnimationFrame(() =>
      view.scrollTo({ top: atEnd ? frameDocument.documentElement.scrollHeight : 0 }),
    )
    return () => view.cancelAnimationFrame(frame)
  }, [frameDocument, scrollToEnd])

  // Ссылки в предпросмотре никуда не уводят, кроме якорей внутри страницы. Щелчок по блоку
  // выбирает его. Элементы iframe — из другого окна, поэтому не instanceof Element, а closest
  useEffect(() => {
    if (!frameDocument) return
    const onClick = (event: MouseEvent) => {
      const target = event.target as { closest?: (selector: string) => Element | null } | null
      const link = typeof target?.closest === 'function' ? target.closest('a') : null
      if (link && !link.getAttribute('href')?.startsWith('#')) event.preventDefault()
      const id = onSelectBlock ? blockIdAt(event.target, blockIds) : null
      if (id !== null) onSelectBlock?.(id)
    }
    frameDocument.addEventListener('click', onClick)
    return () => frameDocument.removeEventListener('click', onClick)
  }, [frameDocument, onSelectBlock, blockIds])

  return (
    <div className={styles.preview}>
      {toolbar && <div className={styles.toolbar}>{toolbar}</div>}
      {/* Живая область есть всегда, даже пустая: так экранный диктор прочитает смену версии */}
      <div className={styles.note} aria-live="polite">
        {note && <InlineAlert tone="info">{note}</InlineAlert>}
      </div>
      <div ref={stageRef} className={cx(styles.stage, actual && styles.fluid)}>
        <div className={styles.frameBox} style={actual ? undefined : { width: width * scale }}>
          <iframe
            title={props.title ?? 'Предпросмотр страницы'}
            className={styles.frame}
            srcDoc={EMPTY_DOCUMENT}
            sandbox="allow-same-origin"
            // Без уменьшения transform не ставим: scale(1) — лишний слой и «не none» для проверок
            style={
              actual
                ? undefined
                : {
                    width,
                    height: `${100 / scale}%`,
                    transform: scale < 1 ? `scale(${scale})` : undefined,
                  }
            }
            onLoad={(event) => setFrameDocument(event.currentTarget.contentDocument)}
          />
        </div>
      </div>
      {frameDocument &&
        createPortal(
          <PreviewBoundary content={content} record={props.record}>
            {before}
            <Page
              content={content}
              media={media}
              customBlocks={customBlocks}
              learn={props.learn}
              records={props.records}
              record={props.record}
              crumbs={props.crumbs}
              preview
            />
            {extra}
          </PreviewBoundary>,
          frameBody(frameDocument),
        )}
    </div>
  )
}

function styleElement(owner: Document, css: string) {
  const style = owner.createElement('style')
  style.textContent = css
  return style
}

type BoundarySource = { content: PageContent; record: SiteRecord | undefined }
type BoundaryProps = BoundarySource & { children: ReactNode }
type BoundaryState = BoundarySource & { failed: boolean }

/**
 * Упавший блок ломает только предпросмотр, а не весь редактор с несохранёнными правками:
 * без этой границы ошибку поймал бы экран ошибки роутера. Новое содержимое или другая
 * запись — новая попытка
 */
class PreviewBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = {
    failed: false,
    content: this.props.content,
    record: this.props.record,
  }

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true }
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState) {
    const { content, record } = props
    return content === state.content && record === state.record
      ? null
      : { failed: false, content, record }
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <p style={{ padding: 24, font: '16px system-ui' }}>Предпросмотр не получилось нарисовать</p>
    )
  }
}

// head и body документа предпросмотра — через прототип Document: <img name="head"> в разметке
// страницы браузер отдал бы вместо document.head. Шаблоны своих блоков name у img не пропускают,
// но предпросмотр не должен ломаться и от старых или чужих данных
const documentGetter = (name: 'head' | 'body') =>
  Object.getOwnPropertyDescriptor(Document.prototype, name)?.get

function frameHead(owner: Document): HTMLHeadElement {
  return documentGetter('head')?.call(owner) ?? owner.head
}

function frameBody(owner: Document): HTMLElement {
  return documentGetter('body')?.call(owner) ?? owner.body
}
