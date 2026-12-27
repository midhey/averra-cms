import {
  canonicalPath,
  MAIN_PAGE_SLUG,
  NOT_FOUND_PAGE_SLUG,
  type PageSeo,
  PageWindow,
  pageDocumentTitle,
  pageNoindex,
  SEO_DESCRIPTION_MAX,
  SEO_TITLE_MAX,
  type SeoCheck,
  SHARE_IMAGE_ALT_MAX,
  type SiteSeo,
  WINDOW_TITLE_MAX,
  type WindowSurface,
  type WindowWidth,
  windowSurfaceTitles,
  windowWidthTitles,
} from '@averra/schema'
import { type ReactNode, useId, useState } from 'react'
import { MediaPickField } from '../media/MediaPickField'
import { type MediaItem, thumbnailUrl } from '../media/media-format'
import { pagePath } from '../pages-format'
import type { SearchEngine, SeoField } from '../seo/page-seo-format'
import { SearchSnippet } from '../seo/SearchSnippet'
import { SeoChecks } from '../seo/SeoChecks'
import { SocialCard } from '../seo/SocialCard'
import { snippetAddress } from '../seo/seo-format'
import { TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { LongTextField } from '../ui/LongTextField'
import { Note } from '../ui/Note'
import { SegmentedControl } from '../ui/SegmentedControl'
import { Switch } from '../ui/Switch'
import { useDebouncedValue } from '../ui/use-debounced-value'
import styles from './Inspector.module.scss'
import panel from './SeoPanel.module.scss'

type SeoPanelProps = {
  id: string
  siteId: string
  siteName: string
  /** SEO сайта: шаблон заголовка, описание и картинка по умолчанию, адрес */
  siteSeo: SiteSeo
  slug: string
  /** Шаблон страницы записи: остаются только шапка и подвал, остальное — у самих записей */
  template?: boolean | undefined
  /** Под адресом: кнопка «Раздел и адрес». Нет — адрес страницы не меняется или нет права */
  addressAction?: ReactNode
  /** Заголовок страницы из полосы редактора — как он есть сейчас */
  pageTitle: string
  seo: PageSeo
  /** Ошибки полей по схеме страницы: с ними черновик не сохранить */
  errors: Partial<Record<SeoField, string>>
  checks: readonly SeoCheck[]
  /** Медиатека сайта: превью картинки страницы и сайта */
  library: readonly MediaItem[] | undefined
  onChange: (seo: PageSeo) => void
  /** Шапка сайта на этой странице: полная, короткая (служебная страница) или скрыта (промо) */
  headerMode: HeaderMode
  onHeaderModeChange: (mode: HeaderMode) => void
  /** Скрыть подвал сайта на этой странице: останутся только ссылки на документы */
  hideFooter: boolean
  onHideFooterChange: (hidden: boolean) => void
  /** Страница-окно: null — обычная страница */
  window: PageWindow | null
  onWindowChange: (window: PageWindow | null) => void
}

const widthOptions = (['narrow', 'medium', 'wide'] as const).map((value) => ({
  value,
  label: windowWidthTitles[value],
})) satisfies readonly { value: WindowWidth; label: string }[]

const surfaceOptions = (['background', 'surface'] as const).map((value) => ({
  value,
  label: windowSurfaceTitles[value],
})) satisfies readonly { value: WindowSurface; label: string }[]

/** Ошибка заголовка окна по схеме страницы: длинный не сохранить */
export const windowTitleError = (window: PageWindow | null) =>
  window ? PageWindow.safeParse(window).error?.issues[0]?.message : undefined

/** Шапка на странице: полная, короткая (логотип и «← На главную») или скрыта */
export type HeaderMode = 'full' | 'short' | 'hidden'

const headerModes = [
  { value: 'full', label: 'Полная', description: 'Меню, кнопка и телефон — как на всём сайте' },
  {
    value: 'short',
    label: 'Короткая',
    description: 'Логотип и «← На главную»: для «Спасибо», документов и своей 404',
  },
  { value: 'hidden', label: 'Скрыта', description: 'Для промо-страницы: без шапки и меню сайта' },
] as const satisfies readonly { value: HeaderMode; label: string; description: string }[]

/** На главной «Короткая» не действует (шапка там всегда полная): варианта в списке нет */
const withoutShort = headerModes.filter((mode) => mode.value !== 'short')

const engines = [
  { value: 'yandex', label: 'Яндекс' },
  { value: 'google', label: 'Google' },
] as const

const hostOf = (url: string | null) => (url && URL.canParse(url) ? new URL(url).host : '')

/**
 * SEO страницы: проверки, заголовок и описание для поиска с примером строки в Яндексе и Google,
 * картинка для соцсетей с превью ссылки, canonical и noindex. Часть черновика: на сайт попадает с
 * публикацией, как блоки. Шаблон заголовка, картинка и описание по умолчанию — у сайта, в разделе
 * «SEO»: здесь они видны подсказками
 */
export function SeoPanel({
  id,
  siteId,
  siteName,
  siteSeo,
  slug,
  template = false,
  addressAction,
  pageTitle,
  seo,
  errors,
  checks,
  library,
  onChange,
  headerMode,
  onHeaderModeChange,
  hideFooter,
  onHideFooterChange,
  window,
  onWindowChange,
}: SeoPanelProps) {
  const ids = useId()
  const [engine, setEngine] = useState<SearchEngine>('yandex')
  const notFound = slug === NOT_FOUND_PAGE_SLUG
  const set = <K extends keyof PageSeo>(key: K, value: PageSeo[K]) =>
    onChange({ ...seo, [key]: value })

  const templated = pageDocumentTitle({ slug, title: pageTitle.trim() }, siteSeo.titleTemplate)
  const documentTitle = pageDocumentTitle(
    { slug, title: pageTitle.trim(), seo },
    siteSeo.titleTemplate,
  )
  const description = seo.description?.trim() || siteSeo.description
  const domain = hostOf(siteSeo.url)
  const ownUrl = `${siteSeo.url ?? ''}${canonicalPath(slug)}`

  // Картинка для соцсетей: своя, иначе сайта, иначе карточка из заголовка (её рисует API). Адрес
  // карточки — с заголовком, который перестали набирать: не просить картинку на каждую букву.
  // Странице 404 карточку не рисуют (на сайте её нет): у неё своя картинка, сайта или никакой
  const card = !seo.image && !siteSeo.ogImage && siteSeo.url !== null && !notFound
  const cardTitle = useDebouncedValue(pageTitle.trim(), 600)
  const pageImage = seo.image && library?.find((item) => item.id === seo.image?.mediaId)
  const siteImage = siteSeo.ogImage
    ? library?.find((item) => item.id === siteSeo.ogImage)
    : undefined
  const chosen = pageImage ?? (seo.image ? undefined : siteImage)
  const chosenUrl = chosen && thumbnailUrl(chosen.variants)
  const image = chosenUrl
    ? { src: chosenUrl, alt: `Картинка для соцсетей: ${chosen.originalName}` }
    : card && cardTitle
      ? {
          src: `/api/sites/${siteId}/og-card?title=${encodeURIComponent(cardTitle)}`,
          alt: `Карточка из заголовка «${cardTitle}» в цветах сайта`,
        }
      : undefined
  const imageNote = seo.image
    ? 'своя картинка'
    : siteSeo.ogImage
      ? 'картинка сайта'
      : card
        ? 'карточка из заголовка'
        : notFound
          ? 'у страницы 404 карточки из заголовка нет'
          : 'без адреса сайта картинки нет'

  const headerSection = (
    <section className={panel.group} aria-labelledby={`${ids}-header`}>
      <h3 id={`${ids}-header`} className={panel.heading}>
        Шапка сайта
      </h3>
      <SegmentedControl
        legend={template ? 'Шапка на страницах записей' : 'Шапка на этой странице'}
        appearance="list"
        options={slug === MAIN_PAGE_SLUG && headerMode !== 'short' ? withoutShort : headerModes}
        value={headerMode}
        onChange={onHeaderModeChange}
      />
      <p className={panel.note}>
        Сама шапка — в разделе «Шапка и подвал».
        {slug === MAIN_PAGE_SLUG && ' На главной короткой шапки нет: она для служебных страниц.'}
      </p>
    </section>
  )
  const footerSection = (
    <section className={panel.group} aria-labelledby={`${ids}-footer`}>
      <h3 id={`${ids}-footer`} className={panel.heading}>
        Подвал сайта
      </h3>
      <Switch
        checked={hideFooter}
        onChange={(event) => onHideFooterChange(event.target.checked)}
        label={template ? 'Скрыть подвал на страницах записей' : 'Скрыть подвал на этой странице'}
        hint="Внизу останутся только ссылки на политику и настройки cookie. Сам подвал — в разделе «Шапка и подвал»"
      />
    </section>
  )

  if (template) {
    return (
      <aside id={id} className={styles.panel} aria-label="Шапка и подвал на страницах записей">
        <div className={styles.header}>
          <span className={styles.kicker}>Шаблон записи</span>
          <h2 className={styles.heading}>Шапка и подвал</h2>
        </div>
        <Note>
          Адрес, заголовок и описание для поиска у каждой записи свои — их задают в самой записи.
        </Note>
        {headerSection}
        {footerSection}
      </aside>
    )
  }

  return (
    <aside id={id} className={styles.panel} aria-label="SEO страницы">
      <div className={styles.header}>
        <span className={styles.kicker}>Страница</span>
        <h2 className={styles.heading}>SEO</h2>
        <p className={styles.anchor}>
          Адрес: <code>{pagePath(slug)}</code>
        </p>
        {addressAction}
      </div>
      {notFound && (
        <InlineAlert tone="info" title="Служебная страница 404">
          Её показывают на адресах, где страницы нет. Поисковикам она не видна.
        </InlineAlert>
      )}

      <SeoChecks checks={checks} />

      <section className={panel.group} aria-labelledby={`${ids}-search`}>
        <h3 id={`${ids}-search`} className={panel.heading}>
          Поиск
        </h3>
        <TextInput
          label="SEO-заголовок"
          name="seo.title"
          value={seo.title ?? ''}
          maxChars={SEO_TITLE_MAX}
          placeholder={templated}
          error={errors.title}
          onChange={(event) => set('title', event.target.value)}
          hint={`Заголовок во вкладке и в поиске, пишется целиком — шаблон сайта не добавляется. Пусто — «${templated}»`}
        />
        <LongTextField
          label="Описание"
          name="seo.description"
          value={seo.description ?? ''}
          maxChars={SEO_DESCRIPTION_MAX}
          error={errors.description}
          onChange={(value) => set('description', value)}
          hint={
            siteSeo.description
              ? '1–2 предложения о том, что на странице, 70–160 символов. Пусто — описание сайта из раздела «SEO»'
              : '1–2 предложения о том, что на странице, 70–160 символов: их покажут поиск и соцсети'
          }
        />
        <SegmentedControl
          legend="Поисковик"
          hideLegend
          options={engines}
          value={engine}
          onChange={setEngine}
        />
        <SearchSnippet
          engine={engine}
          siteName={siteName}
          address={snippetAddress('', siteSeo.url, pagePath(slug))}
          title={documentTitle}
          description={notFound ? '' : description}
        />
      </section>

      <section className={panel.group} aria-labelledby={`${ids}-social`}>
        <h3 id={`${ids}-social`} className={panel.heading}>
          Соцсети
        </h3>
        <MediaPickField
          siteId={siteId}
          label="Картинка для соцсетей"
          name="seo.image"
          value={seo.image?.mediaId ?? null}
          onChange={(mediaId) => set('image', mediaId ? { mediaId } : undefined)}
          error={errors.image}
          hint={
            siteSeo.ogImage
              ? 'JPEG или PNG, лучше 1200 × 630. Пусто — общая картинка сайта'
              : notFound
                ? 'JPEG или PNG, лучше 1200 × 630. Пусто — без картинки'
                : 'JPEG или PNG, лучше 1200 × 630. Пусто — карточка из заголовка страницы в цветах сайта'
          }
        />
        <TextInput
          label="Заголовок для соцсетей"
          name="seo.shareTitle"
          value={seo.shareTitle ?? ''}
          maxChars={SEO_TITLE_MAX}
          placeholder={seo.title?.trim() || pageTitle.trim()}
          error={errors.shareTitle}
          onChange={(event) => set('shareTitle', event.target.value)}
          hint="В превью ссылки в Telegram, ВКонтакте и других: можно живее и с призывом. Пусто — SEO-заголовок"
        />
        <LongTextField
          label="Описание для соцсетей"
          name="seo.shareDescription"
          value={seo.shareDescription ?? ''}
          maxChars={SEO_DESCRIPTION_MAX}
          error={errors.shareDescription}
          onChange={(value) => set('shareDescription', value)}
          hint="Текст под заголовком в превью ссылки. Пусто — описание для поисковиков"
        />
        <TextInput
          label="Что на картинке"
          name="seo.imageAlt"
          value={seo.imageAlt ?? ''}
          maxChars={SHARE_IMAGE_ALT_MAX}
          error={errors.imageAlt}
          onChange={(event) => set('imageAlt', event.target.value)}
          hint="Описание картинки для незрячих в соцсетях (og:image:alt). У карточки из заголовка пусто — сам заголовок"
        />
        <SocialCard
          domain={domain}
          title={seo.shareTitle?.trim() || seo.title?.trim() || pageTitle.trim()}
          description={notFound ? '' : seo.shareDescription?.trim() || description}
          image={image}
          imageNote={imageNote}
        />
      </section>

      {!notFound && (
        <section className={panel.group} aria-labelledby={`${ids}-indexing`}>
          <h3 id={`${ids}-indexing`} className={panel.heading}>
            Индексация
          </h3>
          <TextInput
            label="Канонический адрес (canonical)"
            name="seo.canonical"
            mono
            inputMode="url"
            value={seo.canonical ?? ''}
            placeholder={ownUrl}
            error={errors.canonical}
            onChange={(event) => set('canonical', event.target.value)}
            hint="Пусто — адрес этой страницы. Другой адрес — если страница копирует другую (та же акция по двум адресам): поисковик покажет тот, а эту уберёт из карты сайта"
          />
          {/* Окно скрыто по умолчанию (pageNoindex): флажок стоит сам, снятый хранится как
              noindex: false. У обычной страницы снятый флажок не хранится — правкой не считается */}
          <Switch
            checked={pageNoindex({ seo, window })}
            onChange={(event) =>
              set(
                'noindex',
                window
                  ? event.target.checked
                    ? undefined
                    : false
                  : event.target.checked || undefined,
              )
            }
            label="Скрыть страницу от поисковиков"
            hint={
              window
                ? 'Страница-окно скрыта по умолчанию: окно с формой в поиске не нужно, в карте сайта его нет. Снимите флажок, только если страницу должны находить в поиске'
                : 'noindex, и страницы не будет в карте сайта. Для служебных страниц: «Спасибо», политика, черновые акции'
            }
          />
        </section>
      )}

      {headerSection}

      {!notFound && slug !== MAIN_PAGE_SLUG && (
        <section className={panel.group} aria-labelledby={`${ids}-window`}>
          <h3 id={`${ids}-window`} className={panel.heading}>
            Окно
          </h3>
          <Switch
            checked={window !== null}
            onChange={(event) => onWindowChange(event.target.checked ? PageWindow.parse({}) : null)}
            label="Открывать страницу окном"
            hint="Кнопки и пункты меню с «Открывать в окне», которые ведут сюда, откроют блоки этой страницы поверх текущей. Без JavaScript и по прямому адресу — обычная страница"
          />
          {window && (
            <>
              <TextInput
                label="Заголовок окна"
                name="window.title"
                value={window.title}
                maxChars={WINDOW_TITLE_MAX}
                error={windowTitleError(window)}
                onChange={(event) => onWindowChange({ ...window, title: event.target.value })}
                hint="Над содержимым окна. Пусто — без заголовка: у формы он свой"
              />
              <SegmentedControl
                legend="Ширина окна"
                options={widthOptions}
                value={window.width}
                onChange={(width) => onWindowChange({ ...window, width })}
              />
              <SegmentedControl
                legend="Фон окна"
                options={surfaceOptions}
                value={window.surface}
                onChange={(surface) => onWindowChange({ ...window, surface })}
              />
              <Switch
                checked={window.closeOnBackdrop}
                onChange={(event) =>
                  onWindowChange({ ...window, closeOnBackdrop: event.target.checked })
                }
                label="Закрывать кликом мимо окна"
                hint="Esc и кнопка «Закрыть» закрывают окно всегда. Для длинной формы клик мимо лучше выключить: случайный клик не закроет окно посреди ввода"
              />
              <p className={panel.note}>
                Свой CSS окон — в разделе «Тема». На телефоне окно — шторкой снизу.
              </p>
            </>
          )}
        </section>
      )}

      {footerSection}
    </aside>
  )
}
