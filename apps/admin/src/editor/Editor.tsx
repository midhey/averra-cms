import {
  type CustomBlockDraft,
  customH1Types,
  isRecordTemplateBlock,
  isStandalonePageSlug,
  MAIN_PAGE_SLUG,
  NOT_FOUND_PAGE_SLUG,
  type PageContent,
  type PageMove,
  type PageSeo,
  PageTitle,
  type PageWindow,
  pageSegment,
  pageSeoChecks,
  pageSlugParam,
  parentPageSlug,
  recordTemplateKey,
  recordTypeWords,
  type SiteSeo,
  seoAdvice,
  type Theme,
} from '@averra/schema'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { useLeaveGuard } from '../forms/leave-guard'
import type { FieldProps, Widgets } from '../forms/SchemaForm'
import { useDraftChrome } from '../header/use-draft-chrome'
import { useLearnPreview } from '../learn/use-learn-preview'
import { ImageField } from '../media/ImageField'
import { mediaMapOf } from '../media/media-format'
import { PageAddressButton } from '../pages/PageAddressButton'
import { refreshAfterMove } from '../pages/page-moves'
import { movedSlug } from '../pages/page-tree'
import { pagePath } from '../pages-format'
import { canDefineRecordTypes, canMovePages, canPublish, type SiteAccess } from '../permissions'
import { mediaQuery, queryKeys, recordTypesQuery, revisionQuery, themeQuery } from '../queries'
import { isRecordBlock, newRecordBlockProps } from '../records/record-preview'
import { useRecordPreview } from '../records/use-record-preview'
import {
  adviceText,
  checkPageSeo,
  normalizedSeo,
  type SeoField,
  seoFieldLabels,
} from '../seo/page-seo-format'
import { Button, IconButton, iconButtonClassName } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { CountBadge } from '../ui/CountBadge'
import { Select } from '../ui/Field'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import type { StatusTone } from '../ui/StatusPill'
import { moveItem } from '../ui/sortable'
import { TabList } from '../ui/Tabs'
import { NARROW_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { usePageTitle } from '../ui/use-page-title'
import { AddBlockDialog } from './AddBlockDialog'
import { BlockList } from './BlockList'
import { blockName } from './block-hint'
import { ConflictActions } from './ConflictActions'
import { catalog, customCatalog, entryTitle } from './catalog'
import { createBlock, type EditorBlock, insertBlock, removeBlock, updateBlockProps } from './draft'
import { draftState, type ServerPage, samePublished, stableJson } from './draft-state'
import styles from './Editor.module.scss'
import { History, type HistoryRevision } from './History'
import { restoredMessage, restoreQuestion, revisionLabel, revisionPreview } from './history-format'
import { Inspector } from './Inspector'
import {
  type DesktopZoom,
  DesktopZoomSwitch,
  type Device,
  DeviceSwitch,
  initialDevice,
  Preview,
  PreviewSkeleton,
} from './Preview'
import { PublishRail, type PublishStep } from './PublishRail'
import { copySlugs } from './page-copy'
import { type HeaderMode, SeoPanel, windowTitleError } from './SeoPanel'
import { type DraftFailure, isDraftChanged, useDraftActions } from './use-draft-save'
import { validateBlocks } from './validation'

export type EditorSite = {
  id: string
  name: string
  theme: Theme
  access: SiteAccess
  learnEnabled?: boolean | undefined
  /** SEO сайта для панели «SEO» страницы: шаблон заголовка, описание, картинка, адрес */
  seo: SiteSeo
}
export type EditorPage = {
  id: string
  slug: string
  title: string
  /** Тип записей, если это шаблон их страницы; null — страница обычная, даже с адресом вида -uslugi */
  recordTypeId?: string | null
  draft: PageContent
  publishedTitle: string | null
  published: unknown
  publishedAt: string | null
  /** Версия черновика: её сверяет API при сохранении и публикации */
  updatedAt: string
}

const PAGE_GONE =
  'Страницу удалили или перенесли, пока она была открыта. Сохраните правки как новую страницу — иначе они пропадут'

/** Колонка редактора; на узком экране — вкладка */
type Column = 'blocks' | 'preview' | 'fields' | 'seo'

/**
 * Шапка сайта на этой странице (полная, короткая или скрыта) и скрыт ли подвал — панель «SEO».
 * Скрытая шапка главнее короткой, поэтому в содержимое страницы уходит одно из двух
 */
type Chrome = { header: HeaderMode; hideFooter: boolean; window: PageWindow | null }

const chromeOf = (content: {
  hideHeader?: boolean | undefined
  shortHeader?: boolean | undefined
  hideFooter?: boolean | undefined
  window?: PageWindow | undefined
}): Chrome => ({
  header: content.hideHeader === true ? 'hidden' : content.shortHeader === true ? 'short' : 'full',
  hideFooter: content.hideFooter === true,
  // Страница-окно: её открывают поверх других ссылки с «Открывать в окне» (панель «SEO» → «Окно»)
  window: content.window ?? null,
})

const snapshotOf = (title: string, blocks: readonly EditorBlock[], seo: PageSeo, chrome: Chrome) =>
  JSON.stringify({ title, blocks, seo: normalizedSeo(seo) ?? null, ...chrome })

/** Что из ответа API нужно плашке состояния: черновик и опубликованная версия */
const serverPageOf = (page: EditorPage | ServerPage): ServerPage => ({
  title: page.title,
  draft: page.draft,
  publishedTitle: page.publishedTitle,
  published: page.published,
  publishedAt: page.publishedAt,
})

/** Созданная копия страницы, в которую правки ещё не записались: чья она и что в неё уже отправили */
type PageCopy = { id: string; slug: string; updatedAt: string; sent: Set<string> }

type EditorProps = {
  site: EditorSite
  page: EditorPage
  /** Опубликованные свои блоки сайта: каталог, проверка полей и предпросмотр */
  customBlocks?: readonly CustomBlockDraft[]
  /** Адрес только что сменили в этом же редакторе: открыта панель «SEO», фокус на «Раздел и адрес» */
  addressChanged?: boolean
}

const NO_CUSTOM_BLOCKS: readonly CustomBlockDraft[] = []

/** Советы SEO шаблону не нужны: в поиске страницы записей, а их заголовок и описание — в записи */
const NO_SEO_CHECKS: ReturnType<typeof pageSeoChecks> = []

export function Editor({
  site,
  page,
  customBlocks = NO_CUSTOM_BLOCKS,
  addressChanged = false,
}: EditorProps) {
  const [title, setTitle] = useState(page.title)
  const [blocks, setBlocks] = useState<readonly EditorBlock[]>(page.draft.blocks)
  // SEO страницы (панель «SEO»): заголовок, описание, картинка, canonical, noindex — в черновике
  const [seo, setSeo] = useState<PageSeo>(page.draft.seo ?? {})
  // Скрыть шапку и подвал сайта на этой странице (промо) — тоже часть черновика, флажки в панели
  // «SEO»
  const [chrome, setChrome] = useState<Chrome>(() => chromeOf(page.draft))
  const [selectedId, setSelectedId] = useState(page.draft.blocks[0]?.id ?? null)
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    snapshotOf(page.title, page.draft.blocks, page.draft.seo ?? {}, chromeOf(page.draft)),
  )
  // Страница, какой её последний раз отдал API: по ней плашка говорит, опубликовано ли
  const [server, setServer] = useState<ServerPage>(() => serverPageOf(page))
  // Версия черновика, на которой стоят правки. Сохранение и публикация присылают её, и API не даст
  // молча затереть черновик, который поменяли в другой вкладке или через MCP. Ref, а не состояние:
  // публикация после сохранения берёт версию из ответа сохранения в том же действии
  const version = useRef(page.updatedAt)
  // Копия, которую уже создало «Сохранить как новую страницу», а запись правок в неё не прошла:
  // повтор пишет в неё же, а не создаёт следующую копию
  const createdCopy = useRef<PageCopy | undefined>(undefined)
  // Черновик поменяли в другом месте (changed) или страницу удалили (deleted): что предложить —
  // загрузить свежий, сохранить свои правки поверх или новой страницей
  const [stale, setStale] = useState<'changed' | 'deleted' | 'restore' | false>(false)
  // Идёт «Сохранить поверх» или «Сохранить как новую страницу»
  const [rescuing, setRescuing] = useState(false)
  // Идёт возврат версии из истории: сохранять и публиковать в это время нельзя
  const [restoring, setRestoring] = useState(false)
  // Версия из истории, свежий черновик или копия страницы вот-вот заменят правки экрана: набранное
  // за это время пропало бы, поэтому поля закрыты
  const [locked, setLocked] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  // Панель «SEO» в колонке полей — вместо полей блока, как история
  const [seoOpen, setSeoOpen] = useState(addressChanged)
  const [adding, setAdding] = useState(false)
  const [device, setDevice] = useState<Device>(initialDevice)
  // «Компьютер» по умолчанию целиком в колонке; 100 % — когда нужно прочитать мелкий текст
  const [desktopZoom, setDesktopZoom] = useState<DesktopZoom>('fit')
  const [previewExpanded, setPreviewExpanded] = useState(false)
  // Версия из истории в предпросмотре. Черновик в редакторе она не трогает
  const [shownRevision, setShownRevision] = useState<HistoryRevision | null>(null)
  const ids = useId()
  const historyId = `${ids}-history`
  const seoPanelId = `${ids}-seo`
  const titleErrorId = `${ids}-title-error`

  // Шаблон страницы записи правят здесь же: адреса, заголовка и SEO у него нет — они у каждой записи
  // свои, а предпросмотр показывает его на записи
  const templateKey = page.recordTypeId === null ? undefined : recordTemplateKey(page.slug)
  const isTemplate = templateKey !== undefined
  const recordTypes = useQuery({
    ...recordTypesQuery(site.id),
    enabled: isTemplate || blocks.some(({ type }) => isRecordBlock(type)),
  })
  const templateType = isTemplate
    ? recordTypes.data?.find(({ key }) => key === templateKey)
    : undefined
  const pageName = isTemplate
    ? `Шаблон записи: ${templateType?.title ?? page.title}`
    : title.trim() || pagePath(page.slug)
  usePageTitle(pageName, site.name)

  // Узкий экран: колонки — вкладки. Роли вкладок нужны только там, где вкладки есть
  const narrow = useMediaQuery(NARROW_SCREEN)
  const [tab, setTab] = useState<Column>(addressChanged ? 'fields' : 'blocks')
  const tabId = (column: Column) => `${ids}-tab-${column}`
  const panelId = (column: Column) => `${ids}-panel-${column}`
  // Выбор блока на узком экране открывает «Поля», а кнопка выбора прячется вместе со списком:
  // фокус переводим на вкладку «Поля», а не теряем
  const focusFieldsTab = useRef(false)
  useEffect(() => {
    if (!focusFieldsTab.current) return
    focusFieldsTab.current = false
    document.getElementById(tabId('fields'))?.focus()
  })

  // Поля другого блока (или история) начинаются сверху, а не там, где прокрутили прошлые
  const fieldsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    fieldsRef.current?.scrollTo?.({ top: 0 })
  }, [selectedId, historyOpen, seoOpen])

  // Медиатека сайта: из неё поле «картинка» выбирает, а предпросмотр берёт адреса вариантов
  const library = useQuery(mediaQuery(site.id))
  const media = useMemo(() => mediaMapOf(library.data?.items ?? []), [library.data])
  const widgets = useMemo<Widgets>(
    () => ({ image: (props: FieldProps) => <ImageField {...props} siteId={site.id} /> }),
    [site.id],
  )

  // Каталог — встроенные блоки и свои блоки сайта; определения своих — для Page в предпросмотре
  const entries = useMemo(() => [...catalog, ...customCatalog(customBlocks)], [customBlocks])
  // Блоки с полями записи стоят только в шаблоне страницы записи: на обычную их не поставить
  const addable = useMemo(
    () => (isTemplate ? entries : entries.filter((entry) => !isRecordTemplateBlock(entry.type))),
    [entries, isTemplate],
  )
  const definitions = useMemo(
    () => Object.fromEntries(customBlocks.map((definition) => [definition.key, definition])),
    [customBlocks],
  )
  const titleOf = useCallback((type: string) => entryTitle(type, entries), [entries])

  const validation = useMemo(
    () => validateBlocks(blocks, customBlocks, isTemplate ? 'template' : 'page'),
    [blocks, customBlocks, isTemplate],
  )
  const invalidIds = useMemo(() => new Set(Object.keys(validation.blockErrors)), [validation])

  // Пока в форме ошибка, предпросмотр показывает последнюю правильную версию страницы
  const [previewContent, setPreviewContent] = useState(page.draft)
  useEffect(() => {
    if (validation.content) setPreviewContent(validation.content)
  }, [validation.content])

  const dirty = snapshotOf(title, blocks, seo, chrome) !== savedSnapshot
  // SEO страницы — по той же схеме, что у API: кривой canonical или длинное описание не сохранить
  const seoResult = checkPageSeo(seo)
  const seoErrorField = Object.keys(seoResult.errors)[0] as SeoField | undefined
  const seoError = seoErrorField && seoResult.errors[seoErrorField]
  const content: PageContent | null = validation.content
    ? {
        ...validation.content,
        ...(seoResult.seo ? { seo: seoResult.seo } : {}),
        ...(chrome.header === 'hidden' ? { hideHeader: true } : {}),
        ...(chrome.header === 'short' ? { shortHeader: true } : {}),
        ...(chrome.hideFooter ? { hideFooter: true } : {}),
        // Главная и 404 окном не бывают (API не сохранит): раздела «Окно» у них нет, поле не шлём
        ...(chrome.window && page.slug !== MAIN_PAGE_SLUG && page.slug !== NOT_FOUND_PAGE_SLUG
          ? { window: chrome.window }
          : {}),
      }
    : null
  // Советы SEO по черновику как есть: видны на кнопке «SEO» до публикации и публиковать не мешают
  // h1 бывает и у своего блока (свой первый экран): его видно по шаблону опубликованного определения
  const ownH1 = useMemo(() => customH1Types(customBlocks), [customBlocks])
  const seoChecks = useMemo(
    () =>
      isTemplate
        ? NO_SEO_CHECKS
        : pageSeoChecks(
            {
              slug: page.slug,
              title: title.trim(),
              blocks,
              seo: normalizedSeo(seo),
              window: chrome.window,
            },
            site.seo,
            { ownH1 },
          ),
    [isTemplate, page.slug, title, blocks, seo, site.seo, ownH1, chrome.window],
  )
  const advice = seoAdvice(seoChecks)
  // Предпросмотр — в опубликованной теме: на сайт страница выйдет в ней. Черновик темы виден на
  // экране «Тема»; без этой подписи правка темы казалась бы «потерянной» в редакторе.
  const theme = useQuery(themeQuery(site.id))
  const themeNote = theme.data?.unpublished ? (
    <>
      Страница показана в опубликованной теме. В теме есть непубликованные правки — их видно в
      разделе <Link to="/theme">«Тема»</Link>, на сайт они попадут после публикации темы.
    </>
  ) : undefined
  // Публиковать сейчас могут все роли, но право — по таблице: без него кнопки нет, и без слова
  // «правки не опубликованы» висело бы без подсказки, что делать дальше
  const publishNote = canPublish(site.access)
    ? undefined
    : 'Публиковать вашей роли нельзя: когда правки готовы, сообщите владельцу.'
  const adviceBadge =
    advice.length > 0 ? (
      <CountBadge
        count={advice.length}
        tone={advice.some((check) => check.level === 'problem') ? 'danger' : 'warning'}
      />
    ) : undefined
  const adviceWords =
    advice.length > 0 ? (
      <span className="visually-hidden">: {adviceText(advice.length)}</span>
    ) : undefined
  // Та же схема, что у API: те же правила (пробелы — тоже пусто, не больше 120 символов).
  // Сообщение совпадёт с ответом сервера, пока и тут и там включён setupZodMessages
  const titleError = PageTitle.safeParse(title).error?.issues[0]?.message
  const titleValid = titleError === undefined
  const windowError = windowTitleError(chrome.window)
  const canSave =
    content !== null && titleValid && seoError === undefined && windowError === undefined

  // Не даём случайно закрыть вкладку с несохранёнными правками
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const confirm = useConfirm()
  // И уйти по ссылке внутри админки («Назад к сайту») или кнопкой «Назад» браузера. Закрытие
  // вкладки ловит beforeunload выше, а свой у блокировщика по умолчанию включён всегда,
  // даже без правок
  useLeaveGuard({
    unsaved: dirty,
    description: 'На странице есть несохранённые изменения. Они пропадут.',
    beforeUnload: false,
  })

  const pageApi = api.sites[':siteId'].pages[':slug']
  const param = { siteId: site.id, slug: pageSlugParam(page.slug) }
  const queryClient = useQueryClient()
  // Список страниц показывает, есть ли неопубликованные правки, и когда опубликовано:
  // после сохранения и публикации он устарел. Сброс по префиксу задевает и эту страницу
  const refreshPages = () => queryClient.invalidateQueries({ queryKey: queryKeys.pages(site.id) })

  const restoreRevision = useMutation({
    mutationFn: async (revisionId: string) => {
      // Версия черновика, на котором открыт редактор: черновик, сохранённый за это время в другом
      // месте, возврат не затрёт (409, как у сохранения)
      const res = await pageApi.revisions[':revisionId'].restore.$post({
        param: { ...param, revisionId },
        json: { updatedAt: version.current },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    onSuccess: refreshPages,
  })

  // Черновик поменяли в другом месте: свежая версия с сервера вместо правок на экране
  const reload = useMutation({
    mutationFn: async () => {
      const res = await pageApi.$get({ param })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

  const shown = useQuery({
    ...revisionQuery(site.id, page.slug, shownRevision?.id ?? ''),
    enabled: shownRevision !== null,
  })
  // Снимок проверяем нынешними схемами: старую несовместимую версию блоки не нарисуют
  const shownPreview = useMemo(
    () => (shown.data && shownRevision ? revisionPreview(shown.data.content) : undefined),
    [shown.data, shownRevision],
  )
  const {
    learn,
    pending: learnPending,
    failed: learnFailed,
  } = useLearnPreview(site, [...blocks, ...(shownPreview?.content?.blocks ?? [])])
  const recordPreview = useRecordPreview({
    siteId: site.id,
    blocks: [...blocks, ...(shownPreview?.content?.blocks ?? [])],
    templateKey,
    sampleImageId: isTemplate ? library.data?.items[0]?.id : undefined,
  })
  const { record: shownRecord } = recordPreview
  // Ждём записи только при открытии страницы. Список, добавленный сейчас, дорисуется сам: заглушка
  // вместо всего предпросмотра сбила бы прокрутку
  const [opensWithRecords] = useState(
    () => isTemplate || page.draft.blocks.some(({ type }) => isRecordBlock(type)),
  )
  // Шапка и подвал — черновики с экрана «Шапка и подвал», с подписью, если они не на сайте (B12).
  // Страница — та, что в предпросмотре: скрытая или короткая шапка видна сразу
  const chromeContent = shownPreview?.content ?? {
    ...previewContent,
    hideHeader: chrome.header === 'hidden',
    shortHeader: chrome.header === 'short',
    hideFooter: chrome.hideFooter,
    // Окну крошки не положены: настройку «Окно» берём с экрана, а не из последнего сохранения
    window: isTemplate ? undefined : (chrome.window ?? undefined),
  }
  const siteFrame = useDraftChrome({
    siteId: site.id,
    siteName: site.name,
    // Крошки и текущий пункт меню у шаблона — той записи, на которой он показан
    slug: shownRecord?.slug ?? page.slug,
    content: chromeContent,
    media,
    customBlocks: definitions,
    title: shownRecord?.title ?? (title.trim() || pagePath(page.slug)),
    homeLabel: site.seo.homeLabel,
  })
  const recordNote = recordPreview.error
    ? `Записи не загрузились: ${messageOf(recordPreview.error)}.`
    : recordPreview.sample && recordPreview.options.length === 0
      ? 'Записей пока нет — шаблон показан на примере.'
      : undefined
  const previewNotes =
    recordNote || themeNote || siteFrame.note ? (
      <>
        {recordNote}
        {recordNote && (themeNote || siteFrame.note) ? ' ' : null}
        {themeNote}
        {themeNote && siteFrame.note ? ' ' : null}
        {siteFrame.note}
      </>
    ) : undefined

  // Снимок формы, которую отправили: после ответа он становится «сохранённым», даже если за время
  // запроса успели напечатать ещё — тогда правки останутся несохранёнными
  const sentSnapshot = useRef('')
  const draft = useDraftActions({
    unsaved: dirty,
    unpublished: !samePublished(server),
    prepare: () => {
      if (!content || !canSave) {
        return {
          ok: false,
          notice: { tone: 'danger', text: 'Исправьте ошибки на странице — потом сохраним' },
        }
      }
      sentSnapshot.current = snapshotOf(title, blocks, seo, chrome)
      return { ok: true, body: { title, content } }
    },
    saveRequest: async (body: { title: string; content: PageContent }) => {
      // page — id открытой страницы: на её адрес могла встать другая с той же версией черновика
      const res = await pageApi.$put({
        param,
        json: { ...body, updatedAt: version.current, page: page.id },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    savedBody: (saved) => ({ title: saved.title, content: saved.draft }),
    publishRequest: async () => {
      const res = await pageApi.publish.$post({
        param,
        json: { updatedAt: version.current, page: page.id },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    // Ответ на своё сохранение потерялся, а запрос дошёл: свежий черновик равен отправленному
    fresh: async () => {
      const next = await reload.mutateAsync()
      return {
        body: { title: next.title, content: next.draft },
        adoptVersion: () => {
          version.current = next.updatedAt
        },
      }
    },
    onSaved: async (saved) => {
      version.current = saved.updatedAt
      setSavedSnapshot(sentSnapshot.current)
      setServer(serverPageOf(saved))
      await refreshPages()
    },
    // Публикация заводит сборку сайта на сервере: её состояние на обзоре и в «Настройках сайта»
    // тоже устарело
    onPublished: async (published) => {
      setServer(serverPageOf(published))
      await Promise.all([
        refreshPages(),
        queryClient.invalidateQueries({ queryKey: queryKeys.build(site.id) }),
        // С шаблоном на сайте открываются и страницы записей: об этом говорят экраны типа и записи
        ...(isTemplate
          ? [
              queryClient.invalidateQueries({ queryKey: queryKeys.recordTypes(site.id) }),
              queryClient.invalidateQueries({ queryKey: queryKeys.records(site.id) }),
            ]
          : []),
      ])
    },
    // savedNotice нет: итог сохранения — сама строка состояния («Сохранено · правки не
    // опубликованы» и подобное)
    publishedNotice: () => ({ tone: 'success', text: 'Опубликовано. Обнови сайт, чтобы увидеть' }),
    onFailure: async (error, action) => {
      setStale(false)
      if (!(error instanceof ApiRequestError)) return undefined
      if (isDraftChanged(error)) return staleFailure(error)
      // Ошибки у полей — списком под сообщением, как их прислал API
      const lines = error.issues.map((issue) => `- ${issue.path}: ${issue.message}`)
      const start = action === 'save' ? 'Не удалось сохранить' : 'Не удалось опубликовать'
      return {
        conflict: false,
        notice: {
          tone: 'danger',
          text: [`${start}: API ответил ${error.status}: ${error.message}`, ...lines].join('\n'),
        },
      }
    },
  })
  const busy = draft.pending || restoring || reload.isPending || rescuing

  /**
   * Отказ 409 «черновик изменили» — при сохранении, публикации и возврате из истории. Удалили
   * страницу или поменяли черновик: ответ один, а выход разный
   */
  async function staleFailure(error: ApiRequestError, restoring = false): Promise<DraftFailure> {
    // По адресу может стоять уже другая страница: для правок этой она всё равно что удалена
    const exists = await pageApi.$get({ param }).then(
      async (res) => (res.status === 200 ? (await res.json()).id === page.id : res.status !== 404),
      () => true,
    )
    setStale(exists ? (restoring ? 'restore' : 'changed') : 'deleted')
    return {
      conflict: true,
      notice: {
        tone: 'danger',
        text:
          exists && restoring
            ? `${error.message}. Загрузите свежую версию и верните версию из истории ещё раз`
            : isTemplate
              ? exists
                ? `${error.message}. Загрузите свежую версию — правки на этом экране пропадут. Или сохраните свои правки поверх`
                : 'Тип записей удалили вместе с его шаблоном: сохранить правки некуда'
              : exists
                ? `${error.message}. Загрузите свежую версию — правки на этом экране пропадут. Или сохраните свои правки поверх либо как новую страницу`
                : PAGE_GONE,
      },
    }
  }
  const canSaveNow = dirty && canSave && !busy
  const canPublishNow = canSave && !busy && (dirty || draft.unpublished)

  /** Редактор берёт черновик из ответа API, как при открытии страницы: правки экрана пропадают */
  function adopt(next: EditorPage) {
    setTitle(next.title)
    setBlocks(next.draft.blocks)
    setSeo(next.draft.seo ?? {})
    setChrome(chromeOf(next.draft))
    setSavedSnapshot(
      snapshotOf(next.title, next.draft.blocks, next.draft.seo ?? {}, chromeOf(next.draft)),
    )
    setServer(serverPageOf(next))
    setSelectedId(next.draft.blocks[0]?.id ?? null)
    setPreviewContent(next.draft)
    setShownRevision(null)
    version.current = next.updatedAt
    createdCopy.current = undefined
    setStale(false)
  }

  async function loadFresh() {
    setLocked(true)
    try {
      adopt(await reload.mutateAsync())
      await refreshPages()
      draft.notify({ tone: 'success', text: 'Загружена свежая версия черновика' })
      // Кнопка ушла вместе с плашкой конфликта: фокус — на заголовок страницы, начало правки.
      // Итог диктор прочитает из строки состояния
      focusAfterRemoval([() => document.getElementById(`${ids}-title`)])
    } catch (error) {
      draft.notify({ tone: 'danger', text: `Не удалось загрузить: ${messageOf(error)}` })
    } finally {
      setLocked(false)
    }
  }

  const navigate = useNavigate()
  const router = useRouter()
  const origin = useRef(router.history.location.pathname)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // Пока шёл запрос, человек мог уйти и даже снова открыть этот же адрес в другом редакторе.
  const stillHere = () => mounted.current && router.history.location.pathname === origin.current

  /**
   * «Сохранить мои правки поверх»: после подтверждения черновик экрана заменяет свежий. Версия —
   * свежая, а не «без версии»: если черновик успеют поменять ещё раз, сохранение снова откажет
   */
  async function overwrite() {
    const yes = await confirm({
      title: 'Сохранить ваши правки поверх?',
      description:
        'Черновик страницы изменили в другом месте. Ваши правки заменят его целиком — чужие правки пропадут из черновика. На сайте ничего не изменится до публикации.',
      confirmLabel: 'Сохранить поверх',
      cancelLabel: 'Отмена',
    })
    if (!yes) return
    setRescuing(true)
    try {
      const res = await pageApi.$get({ param })
      const current = res.status === 200 ? await res.json() : undefined
      if (res.status === 404 || (current && current.id !== page.id)) {
        setStale('deleted')
        draft.notify({
          tone: 'danger',
          text: isTemplate
            ? 'Тип записей удалили вместе с его шаблоном: сохранить правки некуда'
            : PAGE_GONE,
        })
        return
      }
      if (!current) throw await apiRequestError(res)
      version.current = current.updatedAt
      if (await draft.save({ force: true })) setStale(false)
    } catch (error) {
      draft.notify({ tone: 'danger', text: `Не удалось сохранить: ${messageOf(error)}` })
    } finally {
      setRescuing(false)
    }
  }

  /**
   * «Сохранить как новую страницу»: правки экрана уходят в новую страницу со свободным адресом
   * (адрес-копия), и редактор открывает её. Исходную страницу это не трогает
   */
  async function saveAsNew() {
    if (!content || !canSave) {
      draft.notify({ tone: 'danger', text: 'Исправьте ошибки на странице — потом сохраним' })
      return
    }
    setRescuing(true)
    setLocked(true)
    try {
      const pagesApi = api.sites[':siteId'].pages
      let created: PageCopy | undefined
      // Прошлая попытка создала копию, но правки в неё не записались (обрыв, ошибка сервера) или
      // ответ на запись потерялся: пишем в ту же копию. Её удалили или её уже правит кто-то
      // другой — делаем новую
      const before = createdCopy.current
      if (before) {
        const param = { siteId: site.id, slug: pageSlugParam(before.slug) }
        const res = await pagesApi[':slug'].$get({ param })
        if (res.status === 200) {
          const copy = await res.json()
          const untouched =
            copy.id === before.id &&
            (copy.updatedAt === before.updatedAt ||
              before.sent.has(stableJson({ title: copy.title, content: copy.draft })))
          if (untouched) created = { ...before, updatedAt: copy.updatedAt }
        } else if (res.status !== 404) throw await apiRequestError(res)
        createdCopy.current = created
      }
      // Копия встаёт рядом с исходной. Раздел могли удалить вместе с ней — тогда на верхний уровень
      const section = parentPageSlug(page.slug)
      const inside =
        created !== undefined ||
        section === null ||
        (await pagesApi[':slug'].$get({ param: { siteId: site.id, slug: pageSlugParam(section) } }))
          .status === 200
      const copyOf = inside ? page.slug : pageSegment(page.slug)
      for (const slug of created ? [] : copySlugs(copyOf)) {
        const res = await pagesApi.$post({
          param: { siteId: site.id },
          json: { slug, title, template: 'empty' },
        })
        if (res.status === 201) {
          const { id, updatedAt } = await res.json()
          created = { id, slug, updatedAt, sent: new Set() }
          break
        }
        const error = await apiRequestError(res)
        // Адрес занят — пробуем следующий; другая причина — честная ошибка
        if (!error.issues.some((issue) => issue.path === 'slug')) throw error
      }
      if (!created) {
        throw new Error('Не нашлось свободного адреса для копии: создайте страницу вручную')
      }
      if (!createdCopy.current) {
        createdCopy.current = created
        // Копия уже есть в списке страниц, даже если запись правок ниже не пройдёт
        await refreshPages()
      }
      created.sent.add(stableJson({ title, content }))
      const saved = await pagesApi[':slug'].$put({
        param: { siteId: site.id, slug: pageSlugParam(created.slug) },
        json: { title, content, updatedAt: created.updatedAt, page: created.id },
      })
      if (saved.status !== 200) throw await apiRequestError(saved)
      createdCopy.current = undefined
      await refreshPages()
      // Правки — в новой странице: уходим к ней без вопроса о несохранённом
      if (stillHere())
        await navigate({ to: '/pages/$slug', params: { slug: created.slug }, ignoreBlocker: true })
    } catch (error) {
      draft.notify({
        tone: 'danger',
        text: `Не удалось сохранить как новую страницу: ${messageOf(error)}`,
      })
    } finally {
      setRescuing(false)
      setLocked(false)
    }
  }

  /** Адрес сменился: у редактора новый адрес, и он открывается заново на той же панели */
  async function addressMoved(moves: readonly PageMove[]) {
    const slug = movedSlug(page.slug, moves)
    if (stillHere())
      await navigate({
        to: '/pages/$slug',
        params: { slug },
        state: { addressChanged: slug },
        replace: true,
        ignoreBlocker: true,
      })
    await refreshAfterMove(queryClient, site.id, moves)
  }

  async function restore(revision: HistoryRevision) {
    if (
      dirty &&
      !(await confirm({
        title: `Вернуть версию ${revision.version}?`,
        description: restoreQuestion(revision),
        confirmLabel: 'Вернуть версию',
        cancelLabel: 'Оставить правки',
      }))
    ) {
      return
    }
    setRestoring(true)
    setLocked(true)
    draft.clear()
    try {
      adopt(await restoreRevision.mutateAsync(revision.id))
      draft.notify({ tone: 'success', text: restoredMessage(revision, canPublish(site.access)) })
    } catch (error) {
      // Черновик сохранили в другом месте: те же выходы, что при конфликте сохранения
      if (isDraftChanged(error)) draft.report(await staleFailure(error, true))
      else draft.notify({ tone: 'danger', text: messageOf(error) })
    } finally {
      setRestoring(false)
      setLocked(false)
    }
  }

  function toggleHistory() {
    setHistoryOpen(!historyOpen)
    setSeoOpen(false)
    setShownRevision(null)
    // На узком экране история — во вкладке полей: открыли — показываем её
    if (!historyOpen) setTab('fields')
  }

  function toggleSeo() {
    setSeoOpen(!seoOpen)
    setHistoryOpen(false)
    setShownRevision(null)
    if (!seoOpen) setTab('fields')
  }

  // Правят всё равно черновик: выбор блока возвращает к его полям и к его предпросмотру.
  // reveal — выбор из списка или после добавления: на узком экране открываются «Поля»
  const selectBlock = useCallback(
    (id: string, reveal = false) => {
      setSelectedId(id)
      setHistoryOpen(false)
      setSeoOpen(false)
      setShownRevision(null)
      if (reveal && narrow) {
        setTab('fields')
        focusFieldsTab.current = true
      }
    },
    [narrow],
  )

  // Правка блоков меняет черновик: предпросмотр возвращается к нему, иначе показанная версия
  // осталась бы с подписью «Черновик не изменился», хотя он уже изменился
  const editBlocks = (next: readonly EditorBlock[]) => {
    setBlocks(next)
    setShownRevision(null)
  }

  const addBlock = (type: string) => {
    const block = createBlock(type, blocks, entries)
    const types = queryClient.getQueryData(recordTypesQuery(site.id).queryKey)
    const start =
      types && newRecordBlockProps(type, { types, slug: page.slug, templateKey, blocks })
    if (start) block.props = start
    editBlocks(insertBlock(blocks, block, selectedId ?? undefined))
    setAdding(false)
    selectBlock(block.id, true)
  }

  const deleteBlock = (id: string) => {
    editBlocks(removeBlock(blocks, id))
    if (id === selectedId) setSelectedId(null)
  }

  const selected = blocks.find((block) => block.id === selectedId)
  const state = draftState(dirty, server)
  const notice = draft.notice
  // Пока что-то идёт — оно; потом итог действия (до новой правки); потом состояние черновика
  const pill: { label: string; tone: StatusTone } = draft.saving
    ? { label: 'Сохраняю…', tone: 'info' }
    : draft.publishing
      ? { label: 'Публикую…', tone: 'info' }
      : restoring
        ? { label: 'Возвращаю версию…', tone: 'info' }
        : notice?.tone === 'success' && !dirty
          ? { label: notice.text, tone: 'success' }
          : state
  const step: PublishStep = dirty ? 'edit' : draft.unpublished ? 'draft' : 'live'
  // Ссылка на страницу на сайте — когда у сайта есть адрес и страница уже публиковалась
  // У шаблона своей страницы нет: ссылка — на показанную запись, если её страница открывается
  const recordSlug = templateType?.pagesLive && shownRecord?.publishedAt ? shownRecord.slug : null
  const liveSlug = isTemplate ? recordSlug : page.slug
  const liveUrl =
    site.seo.url && server.publishedAt !== null && liveSlug !== null
      ? `${site.seo.url.replace(/\/+$/, '')}${pagePath(liveSlug)}`
      : null

  const showingRevision = shownRevision !== null
  const previewSelect = useCallback((id: string) => selectBlock(id), [selectBlock])
  const deviceSwitch = <DeviceSwitch value={device} onChange={setDevice} desktopLabel="Компьютер" />
  const previewToolbar = (
    <>
      {recordPreview.options.length > 0 && isTemplate && (
        <Select
          label="Запись в предпросмотре"
          hideLabel
          value={shownRecord?.id}
          onChange={(event) => recordPreview.select(event.target.value)}
          className={styles.recordSelect}
        >
          {recordPreview.options.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      )}
      {narrow && deviceSwitch}
      {device === 'desktop' && <DesktopZoomSwitch value={desktopZoom} onChange={setDesktopZoom} />}
      <Button
        size="small"
        aria-expanded={previewExpanded}
        onClick={() => {
          setTab('preview')
          setPreviewExpanded(!previewExpanded)
        }}
      >
        {previewExpanded ? 'Свернуть предпросмотр' : 'Развернуть предпросмотр'}
      </Button>
    </>
  )

  // Колонка: на широком экране — просто колонка, на узком — панель своей вкладки
  // «SEO» на узком экране — своя вкладка, но панель у неё та же, что у «Полей»
  const shownTab: Column = tab === 'fields' && seoOpen ? 'seo' : tab
  const columnProps = (column: Column) => {
    if (previewExpanded) return { hidden: column !== 'preview' }
    if (!narrow) return {}
    const own: Column = column === 'fields' && shownTab === 'seo' ? 'seo' : column
    return {
      role: 'tabpanel',
      // Один id на «Поля» и «SEO»: обе вкладки ведут в одну и ту же колонку
      id: panelId(column),
      'aria-labelledby': tabId(own),
      hidden: tab !== column,
    }
  }

  function chooseTab(next: Column) {
    if (next === 'seo') {
      if (!seoOpen) toggleSeo()
      else setTab('fields')
      return
    }
    // «Поля» и «SEO» делят панель: выбор «Полей» закрывает SEO
    if (next === 'fields' && seoOpen) setSeoOpen(false)
    setTab(next)
  }

  return (
    <div className={styles.editor}>
      <header className={styles.topbar}>
        {/* Именованная область: ориентир для диктора и место, где e2e ищет статус редактора.
            Живые области role="status" есть ещё у каждого списка с перетаскиванием */}
        <section className={styles.page} aria-label="Страница">
          {templateKey === undefined ? (
            <Link
              to="/"
              className={iconButtonClassName({ variant: 'secondary' })}
              aria-label="Назад к сайту"
              title="Назад к сайту"
            >
              <Icon name="chevron-left" />
            </Link>
          ) : (
            <Link
              // Шаблон открывают из настройки типа; кому она закрыта — к записям этого типа
              {...(canDefineRecordTypes(site.access)
                ? { to: '/record-types/$key', params: { key: templateKey } }
                : { to: '/records/$type', params: { type: templateKey } })}
              className={iconButtonClassName({ variant: 'secondary' })}
              aria-label="Назад к типу записей"
              title="Назад к типу записей"
            >
              <Icon name="chevron-left" />
            </Link>
          )}
          <div className={styles.titles}>
            {!isTemplate && <h1 className="visually-hidden">Редактор страницы «{pageName}»</h1>}
            <span className={styles.siteName}>
              {site.name}
              {isTemplate &&
                ` · один шаблон на все ${templateType ? recordTypeWords(templateType).many : 'записи'}`}
            </span>
            {isTemplate ? (
              // Имя шаблона даёт тип: на сайте его нет, и править здесь нечего
              <h1 id={`${ids}-title`} tabIndex={-1} className={styles.titleText}>
                {pageName}
              </h1>
            ) : (
              <div className={styles.titleRow} inert={locked}>
                <label className="visually-hidden" htmlFor={`${ids}-title`}>
                  Заголовок страницы
                </label>
                {/* Поле выглядит как текст, как в концепте. Что его можно править, подсказывают
                  карандаш рядом и подсказка при наведении */}
                <span className={styles.titleField}>
                  <input
                    id={`${ids}-title`}
                    className={styles.titleInput}
                    value={title}
                    autoComplete="off"
                    title="Заголовок страницы — нажмите, чтобы изменить"
                    onChange={(event) => setTitle(event.target.value)}
                    aria-invalid={titleValid ? undefined : true}
                    aria-describedby={titleValid ? undefined : titleErrorId}
                  />
                  <Icon name="edit" size={14} className={styles.titleEdit} />
                </span>
              </div>
            )}
          </div>
        </section>

        {!narrow && <div className={styles.devices}>{deviceSwitch}</div>}

        <div className={styles.actions} hidden={previewExpanded}>
          {/* Сохранить и опубликовать — в панели внизу, поэтому «SEO» и «История» помещаются с
              подписями. На узком экране «SEO» — четвёртая вкладка, а «История» — иконкой: полоса
              там и так в две строки. Число советов — значком, а словами — в подписи для диктора */}
          {!narrow && (
            <Button
              icon={isTemplate ? 'header' : 'search'}
              aria-expanded={seoOpen}
              aria-controls={seoOpen ? seoPanelId : undefined}
              onClick={toggleSeo}
            >
              {isTemplate ? 'Шапка и подвал' : 'SEO'}
              {adviceBadge}
              {adviceWords}
            </Button>
          )}
          {narrow ? (
            <IconButton
              label="История"
              icon="history"
              variant="secondary"
              size="small"
              aria-expanded={historyOpen}
              aria-controls={historyOpen ? historyId : undefined}
              onClick={toggleHistory}
            />
          ) : (
            <Button
              icon="history"
              aria-expanded={historyOpen}
              aria-controls={historyOpen ? historyId : undefined}
              onClick={toggleHistory}
            >
              История
            </Button>
          )}
        </div>
      </header>

      {(titleError !== undefined ||
        seoError !== undefined ||
        validation.pageErrors.length > 0 ||
        notice?.tone === 'danger') && (
        <div className={styles.alerts}>
          {titleError !== undefined && (
            <p id={titleErrorId} className={styles.pageError}>
              Заголовок страницы: {titleError}
            </p>
          )}
          {seoErrorField && seoError !== undefined && (
            <p className={styles.pageError}>
              SEO страницы, {seoFieldLabels[seoErrorField].toLowerCase()}: {seoError}
            </p>
          )}
          {validation.pageErrors.length > 0 && (
            <p className={styles.pageError}>{validation.pageErrors.join('. ')}</p>
          )}
          {notice?.tone === 'danger' && (
            <InlineAlert tone="danger" title="Не получилось">
              {notice.text}
              {stale && (
                <ConflictActions
                  stale={stale}
                  busy={busy}
                  loadingFresh={reload.isPending}
                  onLoadFresh={() => void loadFresh()}
                  onOverwrite={() => void overwrite()}
                  // Из шаблона обычная страница не выйдет: блоки с полями записи на ней не стоят
                  onSaveAsNew={isTemplate ? undefined : () => void saveAsNew()}
                />
              )}
            </InlineAlert>
          )}
        </div>
      )}

      <main className={styles.workspace} data-preview-expanded={previewExpanded || undefined}>
        {narrow && !previewExpanded && (
          <div className={styles.tabs}>
            <TabList
              label="Части редактора"
              items={[
                { id: 'blocks', label: 'Блоки' },
                { id: 'preview', label: 'Предпросмотр' },
                { id: 'fields', label: historyOpen ? 'История' : 'Поля' },
                {
                  id: 'seo',
                  label: isTemplate ? 'Шапка' : 'SEO',
                  count: advice.length > 0 ? advice.length : undefined,
                },
              ]}
              value={shownTab}
              onChange={chooseTab}
              tabId={tabId}
              panelId={(column) => panelId(column === 'seo' ? 'fields' : column)}
            />
          </div>
        )}

        <div className={styles.blocks} inert={locked} {...columnProps('blocks')}>
          <BlockList
            blocks={blocks}
            selectedId={selectedId}
            invalidIds={invalidIds}
            onSelect={(id) => selectBlock(id, true)}
            onMove={(from, to) => editBlocks(moveItem(blocks, from, to))}
            onRemove={deleteBlock}
            onAdd={() => setAdding(true)}
            actionsOnEvery={narrow}
            titleOf={titleOf}
          />
        </div>

        <section className={styles.preview} aria-label="Предпросмотр" {...columnProps('preview')}>
          {theme.isPending ||
          library.isPending ||
          siteFrame.pending ||
          (opensWithRecords && recordPreview.pending) ||
          (shownRevision && shown.isPending) ? (
            <PreviewSkeleton device={device} toolbar={previewToolbar} fluidDesktop />
          ) : (
            <Preview
              content={shownPreview?.content ?? previewContent}
              learn={learn}
              records={recordPreview.records}
              record={shownRecord}
              theme={theme.data?.published ?? site.theme}
              media={media}
              device={device}
              fluidDesktop
              desktopZoom={desktopZoom}
              note={previewNote(shownRevision, shown, shownPreview?.error) ?? previewNotes}
              selectedId={showingRevision ? null : selectedId}
              onSelectBlock={showingRevision ? undefined : previewSelect}
              toolbar={previewToolbar}
              customBlocks={definitions}
              crumbs={siteFrame.crumbs}
              before={siteFrame.before}
              extra={siteFrame.extra}
              placeKeys={siteFrame.placeKeys}
            />
          )}
        </section>

        {/* История остаётся доступной: на её кнопке фокус, а полей на этом месте сейчас нет */}
        <div
          ref={fieldsRef}
          className={styles.fields}
          inert={locked && !historyOpen}
          {...columnProps('fields')}
        >
          {historyOpen ? (
            <History
              id={historyId}
              siteId={site.id}
              slug={page.slug}
              selectedId={shownRevision?.id ?? null}
              restoring={busy}
              onSelect={setShownRevision}
              onRestore={restore}
            />
          ) : seoOpen ? (
            <SeoPanel
              id={seoPanelId}
              siteId={site.id}
              siteName={site.name}
              siteSeo={site.seo}
              slug={page.slug}
              template={isTemplate}
              addressAction={
                canMovePages(site.access) &&
                !isStandalonePageSlug(page.slug) && (
                  <PageAddressButton
                    siteId={site.id}
                    page={{ id: page.id, slug: page.slug, title: server.title }}
                    // Перенос меняет и ссылки в этой странице, и адрес редактора: правки экрана
                    // пропали бы вместе с ним
                    blocked={
                      dirty || busy
                        ? 'Сначала сохраните правки: редактор откроется заново'
                        : undefined
                    }
                    focusOnMount={addressChanged}
                    onMoved={addressMoved}
                  />
                )
              }
              pageTitle={title}
              seo={seo}
              errors={seoResult.errors}
              checks={seoChecks}
              library={library.data?.items}
              onChange={setSeo}
              headerMode={chrome.header}
              onHeaderModeChange={(header) => setChrome({ ...chrome, header })}
              hideFooter={chrome.hideFooter}
              onHideFooterChange={(hideFooter) => setChrome({ ...chrome, hideFooter })}
              window={chrome.window}
              onWindowChange={(window) => setChrome({ ...chrome, window })}
            />
          ) : (
            <Inspector
              block={selected}
              onHiddenChange={(hidden) => {
                if (selected) {
                  setBlocks(
                    blocks.map((block) =>
                      block.id === selected.id ? { ...block, hidden } : block,
                    ),
                  )
                }
              }}
              errors={selected ? (validation.blockErrors[selected.id] ?? {}) : {}}
              onChange={(props) => {
                if (selected) setBlocks(updateBlockProps(blocks, selected.id, props))
              }}
              widgets={widgets}
              entries={entries}
              learn={learn}
              learnPending={learnPending}
              learnFailed={learnFailed}
              recordSource={{
                siteId: site.id,
                types: recordTypes.data,
                failed: recordTypes.isError && !recordTypes.data,
                templateKey,
              }}
            />
          )}
        </div>
      </main>

      <PublishRail
        step={step}
        status={pill}
        liveUrl={liveUrl}
        publishNote={publishNote}
        canPublish={canPublish(site.access)}
        saving={draft.saving}
        publishing={draft.publishing}
        saveDisabled={!canSaveNow}
        publishDisabled={!canPublishNow}
        onSave={() => void draft.save()}
        onPublish={() => void draft.publish()}
        narrow={narrow}
        className={styles.rail}
      />

      <AddBlockDialog
        open={adding}
        onClose={() => setAdding(false)}
        onPick={addBlock}
        after={selected ? blockName(selected) : null}
        entries={addable}
      />
    </div>
  )
}

/** Подпись над предпросмотром, когда в нём не черновик, а версия из истории */
function previewNote(
  revision: HistoryRevision | null,
  query: { isPending: boolean; error: Error | null },
  incompatible?: string,
) {
  if (!revision) return undefined
  const label = revisionLabel(revision)
  if (query.error) return `${label}: не удалось загрузить — ${messageOf(query.error)}`
  if (incompatible) return `${label}: ${incompatible}. В предпросмотре черновик`
  if (query.isPending) return `${label}: загружаю…`
  return `${label} — так страница выглядела на сайте. Черновик не изменился`
}
