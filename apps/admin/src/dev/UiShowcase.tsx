import {
  type CustomFieldInput,
  contrastMessage,
  defaultTheme,
  HeaderLayout,
  type HeaderTargetPage,
  headerLayoutTitles,
  type LearnAccess,
  type LearnAchievementIcon,
  type LearnLessonContent,
  type MenuItem,
  starterCustomBlock,
  type ThemeRadius,
  themeContrast,
  themePresets,
  themeRadiusTitles,
} from '@averra/schema'
import { adminSiteVariables } from '@averra/tokens/admin-theme'
import { type CSSProperties, type ReactNode, useId, useRef, useState } from 'react'
import { FieldsBuilder } from '../custom-blocks/FieldsBuilder'
import { AddBlockDialog } from '../editor/AddBlockDialog'
import {
  CodeProblems,
  CodeProblemsNote,
  focusCodeProblems,
  selectCodeLine,
} from '../editor/CodeProblems'
import { ConflictActions } from '../editor/ConflictActions'
import {
  type CatalogSection,
  catalog,
  catalogEntry,
  catalogSections,
  customCatalog,
  sectionTitle,
} from '../editor/catalog'
import { LearnBlockCourse } from '../editor/LearnBlockCourse'
import { HeaderLayoutSketch, MenuEditor } from '../header/HeaderParts'
import { roleHints, roleLabels } from '../invitations/invitation-format'
import { LeadSummaryView } from '../leads/LeadSummary'
import { AccessTerm } from '../learn/AccessTerm'
import { AudioCoverage } from '../learn/AudioCoverage'
import { AudioFailures } from '../learn/AudioFailures'
import { AudioPairingCommands, AudioServerCard } from '../learn/AudioScreen'
import type { AudioServer } from '../learn/audio-status'
import { LearnAccessLabel, LearnStatus, LessonStatus } from '../learn/authoring-ui'
import { type CabinetHomeDraft, CabinetHomeFields } from '../learn/CabinetHomeFields'
import { UnitAccessSwitch } from '../learn/CourseTree'
import { LessonAudioCard } from '../learn/LessonAudioCard'
import { LessonEditor } from '../learn/LessonEditor'
import { LessonPreview } from '../learn/LessonPreview'
import { PaymentStatus } from '../learn/PaymentStatus'
import { PlacementBankSummary } from '../learn/PlacementBankSummary'
import { blankReferenceContent, ReferenceArticleFields } from '../learn/ReferenceArticleFields'
import { RelatedTopics } from '../learn/ReferenceEditor'
import { MailTemplateEditor } from '../mail/MailTemplateEditor'
import { MediaCard } from '../media/MediaCard'
import { MediaUsage } from '../media/MediaLibrary'
import { deleteBlockedText, type MediaUse } from '../media/media-format'
import { CookieLookSketch } from '../seo/CookieLookSketch'
import { RedirectRows } from '../seo/RedirectRows'
import { SearchSnippet } from '../seo/SearchSnippet'
import { SeoChecks } from '../seo/SeoChecks'
import { SettingsCardActions } from '../seo/SettingsCard'
import { SocialCard } from '../seo/SocialCard'
import type { RedirectRow } from '../seo/seo-format'
import { SiteHeader } from '../shell/SiteHeader'
import { ColorRow, ContrastBadge, ThemeSwatch } from '../theme/ThemeParts'
import { escapeBlockedText, issuedDoneLabel } from '../tokens/token-format'
import { AchievementIconPicker } from '../ui/AchievementIconPicker'
import { AdminThemeControl } from '../ui/AdminThemeControl'
import {
  AppShell,
  NavGroup,
  NavGroups,
  NavLinkContent,
  navLinkClassName,
  SidebarSection,
  SidebarUser,
} from '../ui/AppShell'
import { Avatar } from '../ui/Avatar'
import { Button, buttonClassName, IconButton, iconButtonClassName } from '../ui/Button'
import { Card, cardClassName } from '../ui/Card'
import { CodeEditor } from '../ui/CodeEditor'
import { useConfirm } from '../ui/Confirm'
import { CountBadge } from '../ui/CountBadge'
import { DataTable } from '../ui/DataTable'
import { Dialog } from '../ui/Dialog'
import { Disclosure, disclosureVariants } from '../ui/Disclosure'
import { EmptyState } from '../ui/EmptyState'
import { Checkbox, FloatingInput, Select, TextArea, TextInput } from '../ui/Field'
import { Icon, iconNames } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { ItemActions } from '../ui/ItemActions'
import { LongTextField } from '../ui/LongTextField'
import { PageHeader } from '../ui/PageHeader'
import { Facts } from '../ui/Screen'
import { ScreenWidthToggle } from '../ui/ScreenWidthToggle'
import { LayoutThumbnail, SegmentedControl } from '../ui/SegmentedControl'
import { BarChart, LineChart } from '../ui/SeriesChart'
import { SkeletonLines } from '../ui/Skeleton'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { StatusPill, type StatusTone } from '../ui/StatusPill'
import { Steps } from '../ui/Steps'
import { Switch } from '../ui/Switch'
import { moveItem } from '../ui/sortable'
import { TabList, Tabs } from '../ui/Tabs'
import { usePageTitle } from '../ui/use-page-title'
import { CabinetKitShowcase, cabinetKitSections } from './CabinetKitShowcase'
import { MastersShowcase } from './MastersShowcase'
import { PageTreeShowcase } from './PageTreeShowcase'
import { RecordsShowcase } from './RecordsShowcase'
import styles from './UiShowcase.module.scss'

const showcasePalette = adminSiteVariables(
  themePresets.find(({ id }) => id === 'warm')?.theme ?? defaultTheme,
)

/** Каталог витрины: встроенные блоки и свой блок — раздел «Свои» и общий набросок */
const SHOWCASE_CATALOG = [
  ...catalog,
  ...customCatalog([starterCustomBlock('tariffs', 'Тарифы с наклейкой')]),
]

// Новые состояния — в конце: e2e читает первые четыре столбца по номеру
const BUTTON_STATES = ['rest', 'hover', 'focus', 'disabled', 'unavailable', 'busy'] as const

// Подписи состояний для людей: IconButton кладёт label в aria-label и title
const STATE_LABELS = {
  rest: 'обычная',
  hover: 'наведение',
  focus: 'фокус',
  disabled: 'выключена',
  unavailable: 'недоступна',
  busy: 'занята',
} as const satisfies Record<(typeof BUTTON_STATES)[number], string>
const BUTTON_KINDS: ReadonlyArray<{
  name: string
  variant: 'primary' | 'secondary' | 'quiet' | 'danger'
  label?: string
  icon?: boolean
}> = [
  { name: 'Главная', variant: 'primary', label: 'Главная кнопка' },
  { name: 'Вторичная', variant: 'secondary', label: 'Вторичная кнопка' },
  { name: 'Тихая', variant: 'quiet', label: 'Тихая кнопка' },
  { name: 'Опасная', variant: 'danger', label: 'Опасная кнопка' },
  { name: 'Иконка вторичная', variant: 'secondary', icon: true },
  { name: 'Иконка тихая', variant: 'quiet', icon: true },
]

const SHOWCASE_TEMPLATE = [
  '<div class="plans">',
  '  <script>alert(1)</script>',
  '  {% for plan in plans %}<p class="plan">{{ plan.name }}</p>{% endfor %}',
  '  <h1>{{ title }}</h1>',
  '</div>',
].join('\n')

const SHOWCASE_CSS = [
  '/* Карточки тарифов */',
  '.plans { display: grid; gap: var(--space-4); }',
  '@media (min-width: 40rem) {',
  '  .plan { color: #c00; }',
  '}',
].join('\n')

const SHOWCASE_FIELDS: CustomFieldInput[] = [
  { type: 'text', name: 'title', label: 'Заголовок', required: true },
  {
    type: 'repeater',
    name: 'plans',
    label: 'Тарифы',
    fields: [{ type: 'image', name: 'photo', label: 'Фото' }],
  },
]

/**
 * Файл логотипа 120 × 40 для карточки SVG: содержимое картинки, как у загруженного файла, а не
 * оформление админки, поэтому цвета в нём свои. Вытянутый — видно, что превью не обрезано
 */
const SAMPLE_SVG_LOGO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="40" height="40" rx="8" fill="#f60"/><rect x="48" y="12" width="72" height="16" rx="4" fill="#555"/></svg>',
)}`

/**
 * Витрина компонентов (только в разработке, /dev/ui): все состояния в одном месте — для экранов
 * экранов и для проверяющего. Данные выдуманные, в API витрина не ходит
 */

const sections = [
  { id: 'buttons', label: 'Кнопки', icon: 'overview' },
  { id: 'button-states', label: 'Ряд состояний кнопок', icon: 'overview' },
  { id: 'fields', label: 'Поля', icon: 'pages' },
  { id: 'code', label: 'Свои блоки', icon: 'blocks' },
  { id: 'choice', label: 'Выбор', icon: 'check' },
  { id: 'disclosure', label: 'Раскрывашки', icon: 'menu' },
  { id: 'tabs', label: 'Вкладки', icon: 'leads' },
  { id: 'sortable', label: 'Перестановка и аватар', icon: 'menu' },
  { id: 'masters', label: 'Составные мастера', icon: 'blocks' },
  { id: 'records', label: 'Записи', icon: 'records' },
  { id: 'statuses', label: 'Состояния', icon: 'status' },
  { id: 'theme', label: 'Тема сайта', icon: 'palette' },
  { id: 'header', label: 'Шапка и меню', icon: 'header' },
  { id: 'learn', label: 'Курсы', icon: 'book' },
  { id: 'charts', label: 'Графики', icon: 'status' },
  { id: 'cards', label: 'Карточки и таблица', icon: 'media' },
  { id: 'alerts', label: 'Сообщения', icon: 'info' },
  { id: 'screen-width', label: 'Ширина экрана', icon: 'expand-width' },
  { id: 'screens', label: 'Экраны: правки, доступ, медиатека', icon: 'pages' },
  { id: 'dialog', label: 'Окно', icon: 'mail' },
  { id: 'seo', label: 'SEO', icon: 'search' },
  { id: 'icons', label: 'Иконки', icon: 'settings' },
  ...cabinetKitSections,
] as const

/** Подписи групп меню витрины: компоненты, затем экраны целиком */
const showcaseGroups = [
  { title: 'Компоненты', from: 0, to: 9 },
  { title: 'Экраны', from: 9, to: sections.length - cabinetKitSections.length },
  // Мастер-компоненты кабинета и справочника — в теме сайта (data-learn-theme)
  { title: 'Кабинет', from: sections.length - cabinetKitSections.length, to: sections.length },
]

const leadFacts = [
  ['Имя', 'Мария Иванова'],
  ['Телефон', '+7 921 777-88-99'],
  ['Комментарий', 'Нужен ремонт ванной, 4 м²'],
] as const

type Page = { title: string; slug: string; tone: StatusTone; state: string; updated: string }

const pages: Page[] = [
  { title: 'Главная', slug: '/', tone: 'warning', state: 'Есть правки', updated: '15 минут назад' },
  { title: 'Цены', slug: '/ceny', tone: 'success', state: 'Опубликована', updated: 'вчера' },
  {
    title: 'Политика конфиденциальности',
    slug: '/privacy',
    tone: 'success',
    state: 'Опубликована',
    updated: '12 октября',
  },
  { title: 'Отзывы', slug: '/otzyvy', tone: 'neutral', state: 'Черновик', updated: '10 октября' },
]

const statuses: Array<[StatusTone, string]> = [
  ['info', 'Новая'],
  ['success', 'Опубликована'],
  ['neutral', 'Черновик'],
  ['warning', 'Есть правки'],
  ['danger', 'Ошибка сборки'],
  ['neutral', 'Обработана'],
]

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={styles.section}>
      <h2 id={`${id}-title`} className={styles.sectionTitle}>
        {title}
      </h2>
      {children}
    </section>
  )
}

/** Где стоит картинка в примере медиатеки: причина отказа удалить строится из тех же данных */
const mediaUsageExample: readonly MediaUse[] = [
  { kind: 'page', slug: 'ceny', title: 'Цены', state: 'both' },
  { kind: 'header' },
  { kind: 'seo', roles: ['картинка для соцсетей'] },
  { kind: 'cabinet-logo' },
  { kind: 'course-cover' },
  { kind: 'block', key: '', title: 'неопубликованный блок' },
]

const serverFacts = { cpus: 2, memoryGb: 4, freeDiskGb: 18, problems: [], installed: true }
const audioServers: AudioServer[] = [
  {
    ...serverFacts,
    state: 'ready',
    trialMs: 2100,
    checkedAt: '2026-12-24T09:40:00Z',
  },
  { ...serverFacts, state: 'unfit', memoryGb: 2, problems: ['memory'], installed: false },
  { ...serverFacts, state: 'missing', installed: false },
  { ...serverFacts, state: 'checking' },
  { ...serverFacts, state: 'down', downSince: '2026-12-24T09:40:00Z' },
]
const lessonPhrases = { enabled: true, voice: 'af_heart', total: 32, active: true } as const
const lessonAudio = [
  { ...lessonPhrases, ready: 24, queued: 0, unpublished: 8 },
  { ...lessonPhrases, ready: 27, queued: 5, unpublished: 0 },
  { ...lessonPhrases, ready: 32, queued: 0, unpublished: 0 },
]

export function UiShowcase() {
  usePageTitle('Витрина компонентов')
  const [device, setDevice] = useState<'phone' | 'tablet' | 'desktop'>('desktop')
  const [variant, setVariant] = useState<'center' | 'left' | 'split' | 'cover'>('split')
  const [radius, setRadius] = useState<ThemeRadius>('medium')
  const [tab, setTab] = useState<'new' | 'done' | 'all'>('new')
  const [audioPlace, setAudioPlace] = useState('computer')
  const [cookieMode, setCookieMode] = useState<'consent' | 'notice'>('consent')
  const [cookieLook, setCookieLook] = useState<'bar' | 'card' | 'modal'>('card')
  const [title, setTitle] = useState('Ремонт квартир под ключ — с фиксированной сметой')
  const [longText, setLongText] = useState(
    '## Условия доступа\n\nДоступ открывается сразу после регистрации. Ссылку на материалы можно найти в личном кабинете.\n\n- Откройте материалы\n- Сохраните ссылку',
  )
  const [slug, setSlug] = useState('ceny')
  const [consent, setConsent] = useState(true)
  const [columnSampleFull, setColumnSampleFull] = useState(false)
  const [wideSampleFull, setWideSampleFull] = useState(true)
  const [saving, setSaving] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  // Подтверждение админки (useConfirm): вместо системного confirm() во всех опасных действиях
  const confirm = useConfirm()
  const [confirmAnswer, setConfirmAnswer] = useState<string>()
  const [largeOpen, setLargeOpen] = useState(false)
  // Окно, которое Esc не закрывает (токен MCP: показывается один раз), и его подсказка
  const [lockedOpen, setLockedOpen] = useState(false)
  const [lockedHint, setLockedHint] = useState(false)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [picked, setPicked] = useState('')
  const [imageSide, setImageSide] = useState<'left' | 'right'>('left')
  const [catalogSection, setCatalogSection] = useState<CatalogSection>('all')
  const [template, setTemplate] = useState(SHOWCASE_TEMPLATE)
  const templateRef = useRef<HTMLTextAreaElement>(null)
  const templateProblemsId = useId()
  const [css, setCss] = useState(SHOWCASE_CSS)
  const [script, setScript] = useState(
    [
      'for (const block of blocks) {',
      '  // Класс добавляет скрипт: без него всё и так видно',
      "  block.classList.add('is-ready')",
      '}',
    ].join('\n'),
  )
  const [fields, setFields] = useState<CustomFieldInput[]>(SHOWCASE_FIELDS)
  const [column, setColumn] = useState<'blocks' | 'preview' | 'fields'>('blocks')
  const columnsId = useId()
  const [deleted, setDeleted] = useState(false)
  const [redirects, setRedirects] = useState<RedirectRow[]>([
    { key: 'r1', from: '/old-price', to: '/ceny' },
    { key: 'r2', from: '/ceny', to: '/old-price' },
    { key: 'r3', from: '/uslugi', to: '/' },
  ])

  const [section, setSection] = useState<string | undefined>(sections[0]?.id)

  const sidebar = (
    <>
      {/* Заголовок панели — тот же, что в оболочке админки: сайт у установки один */}
      <SiteHeader name="Ремонт у Ивана" url="https://remont-ivana.ru" />
      {/* Сворачиваемые группы — как в оболочке админки: у свёрнутой видны счётчик, отметка
          «внимание» и то, что текущий раздел внутри неё */}
      <NavGroups label="Разделы витрины">
        {showcaseGroups.map((group) => (
          <NavGroup
            key={group.title}
            title={group.title}
            current={sections.slice(group.from, group.to).find(({ id }) => id === section)?.id}
            badge={
              sections.slice(group.from, group.to).some(({ id }) => id === 'tabs')
                ? { value: 3, label: 'новых: 3' }
                : undefined
            }
          >
            {sections.slice(group.from, group.to).map(({ id, icon, label }) => (
              <li key={id}>
                <a
                  className={navLinkClassName}
                  href={`#${id}`}
                  aria-current={id === section ? 'page' : undefined}
                  onClick={() => setSection(id)}
                >
                  <NavLinkContent
                    icon={icon}
                    label={label}
                    badge={id === 'tabs' ? { value: 3, label: 'новых: 3' } : undefined}
                  />
                </a>
              </li>
            ))}
          </NavGroup>
        ))}
      </NavGroups>
      <SidebarSection bottom>
        <NavGroups label="Установка">
          <NavGroup title="Установка" attention>
            <li>
              <a className={navLinkClassName} href="#statuses">
                <NavLinkContent
                  label="Почта"
                  aside={
                    <StatusPill tone="success" appearance="dot">
                      работает
                    </StatusPill>
                  }
                />
              </a>
            </li>
            <li>
              <a className={navLinkClassName} href="#statuses">
                <NavLinkContent
                  label="Состояние"
                  aside={<span className={styles.mono}>v0.9.0</span>}
                />
              </a>
            </li>
          </NavGroup>
        </NavGroups>
        <SidebarUser name="Алексей Семёнов" roleName="Владелец" />
      </SidebarSection>
    </>
  )

  return (
    <AppShell sidebar={sidebar}>
      <main className={styles.page}>
        <PageHeader
          eyebrow="Только в режиме разработки"
          title="Витрина компонентов"
          meta={
            <>
              <span className={styles.mono}>@averra/ui · frontend-kit f904954</span>
              <StatusPill tone="success" appearance="dot">
                Опубликован 2 часа назад
              </StatusPill>
              <StatusPill tone="warning" appearance="dot">
                Неопубликованные правки на 1 странице
              </StatusPill>
            </>
          }
          actions={
            <>
              <a className={buttonClassName()} href="#fields">
                Новая страница
              </a>
              <Button variant="primary">Опубликовать правки</Button>
            </>
          }
        />
        <AdminThemeControl sitePreview={showcasePalette} />
        <Section id="themes" title="Оформления админки">
          <div
            className={styles.grid}
            data-site-palette={showcasePalette ? '' : undefined}
            style={showcasePalette as CSSProperties}
          >
            {(['averra', 'site'] as const).flatMap((appearance) =>
              (['light', 'dark'] as const).map((mode) => {
                const title = `${appearance === 'averra' ? 'Averra' : 'В цветах сайта'} · ${mode === 'light' ? 'светлый' : 'тёмный'}`
                return (
                  <article
                    key={title}
                    aria-label={title}
                    className={styles.themeSample}
                    data-theme-scope={mode}
                    data-theme-appearance={appearance}
                  >
                    <h3>{title}</h3>
                    <TextInput label="Название страницы" placeholder="Главная" />
                    <div className={styles.row}>
                      <Button variant="primary">Опубликовать страницу</Button>
                      <StatusPill tone="danger" appearance="dot">
                        Ошибка
                      </StatusPill>
                    </div>
                  </article>
                )
              }),
            )}
          </div>
        </Section>
        <a href="/dev/controls">Варианты переключателей и флажков в обеих темах</a>

        <Section id="buttons" title="Кнопки">
          <div className={styles.row}>
            <Button variant="primary">Опубликовать</Button>
            <Button>Сохранить</Button>
            <Button variant="quiet" icon="history">
              История
            </Button>
            <Button variant="danger" icon="trash">
              Удалить
            </Button>
          </div>
          <div className={styles.row}>
            <Button variant="primary" size="small">
              Маленькая главная
            </Button>
            <Button size="small" icon="download">
              Скачать CSV
            </Button>
            <Button variant="quiet" size="small">
              Отмена
            </Button>
            <Button variant="danger" size="small">
              Удалить
            </Button>
          </div>
          <div className={styles.row}>
            <Button variant="primary" size="large">
              Большая главная
            </Button>
            <Button size="large">Большая вторичная</Button>
            <Button variant="quiet" size="large">
              Большая тихая
            </Button>
          </div>
          <div className={styles.row}>
            <Button
              variant="primary"
              loading={saving}
              onClick={() => {
                setSaving(true)
                window.setTimeout(() => setSaving(false), 2000)
              }}
            >
              {saving ? 'Сохраняю…' : 'Сохранить с загрузкой'}
            </Button>
            <Button loading>Идёт проверка</Button>
            <Button variant="primary" disabled>
              Выключена
            </Button>
            <Button disabled>Выключена</Button>
          </div>
          <div className={styles.row}>
            <IconButton label="Назад к сайту" icon="chevron-left" variant="secondary" />
            <IconButton label="Другие действия" icon="menu" />
            <IconButton label="Закрыть" icon="close" size="small" />
            <IconButton label="Слушать" icon="play" variant="primary" size="large" />
            <IconButton label="Открыть сайт" icon="external" variant="secondary" size="small" />
            <IconButton label="Удалить строку" icon="trash" variant="danger" size="small" />
            <IconButton label="Выключена" icon="trash" disabled />
            {/* Число на кнопке: советы SEO страницы. Словами — в подписи для диктора */}
            <IconButton
              label="SEO: 2 совета"
              icon="search"
              variant="secondary"
              badge={<CountBadge count={2} tone="warning" />}
            />
            <Button icon="search">
              SEO
              <CountBadge count={3} tone="danger" />
              <span className="visually-hidden">: 3 совета</span>
            </Button>
            <a className={buttonClassName({ variant: 'quiet', size: 'small' })} href="#cards">
              Ссылка в виде кнопки
              <Icon name="arrow-right" />
            </a>
            {/* Ссылка-иконка: вид IconButton у ссылки («Назад к сайту» в редакторе) */}
            <a
              className={iconButtonClassName({ variant: 'secondary' })}
              href="#buttons"
              aria-label="Ссылка-иконка: к кнопкам"
              title="Ссылка-иконка: к кнопкам"
            >
              <Icon name="chevron-left" />
            </a>
          </div>
        </Section>

        <Section id="button-states" title="Ряд состояний кнопок">
          <p className={styles.note}>
            Каждый вид в шести состояниях: обычная, наведение, фокус, выключена (disabled),
            недоступна (aria-disabled: остаётся в фокусе, нажатие гасит сам компонент) и занята
            (loading: спиннер, aria-busy). Наведение и фокус показаны принудительно. У выключенных
            кнопок приглушённый текст и подсказка. Кнопки с рамкой сохраняют сплошную линию и
            получают плоскую заливку.
          </p>
          <div className={styles.states}>
            <table className={styles.statesTable}>
              <caption className="visually-hidden">Состояния кнопок</caption>
              <thead>
                <tr>
                  <td />
                  {BUTTON_STATES.map((state) => (
                    <th key={state} scope="col" className={styles.statesHead}>
                      {STATE_LABELS[state].charAt(0).toUpperCase() + STATE_LABELS[state].slice(1)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {BUTTON_KINDS.map((kind) => (
                  <tr key={kind.name}>
                    <th scope="row" className={styles.statesHead}>
                      {kind.name}
                    </th>
                    {BUTTON_STATES.map((state) => {
                      const demo = state === 'hover' || state === 'focus' ? state : undefined
                      return (
                        <td key={state}>
                          {kind.icon ? (
                            <IconButton
                              label={`${kind.name}: ${STATE_LABELS[state]}`}
                              icon="trash"
                              variant={kind.variant === 'quiet' ? 'quiet' : 'secondary'}
                              disabled={state === 'disabled'}
                              aria-disabled={state === 'unavailable' || undefined}
                              loading={state === 'busy'}
                              data-demo-state={demo}
                            />
                          ) : (
                            <Button
                              variant={kind.variant}
                              disabled={state === 'disabled'}
                              aria-disabled={state === 'unavailable' || undefined}
                              loading={state === 'busy'}
                              data-demo-state={demo}
                            >
                              {kind.label}
                            </Button>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section id="mail-template" title="Редактор письма: черновик от ИИ">
          <MailTemplateEditor
            template={{
              id: 'lead-received',
              title: 'Заявка получена',
              description: 'Пример редактора',
              vars: [{ name: 'siteName', label: 'Название сайта' }],
              blocks: [],
              defaultText: {
                subject: 'Заявка — {siteName}',
                preheader: 'Спасибо',
                body: 'Здравствуйте!\n\nВаша заявка получена.',
              },
              draft: {
                subject: 'Заявка — {siteName}',
                preheader: 'Спасибо',
                body: 'Здравствуйте!\n\nВаша заявка получена.',
              },
              version: 'demo',
              draftUpdatedBy: 'токен «Помощник»',
              draftUpdatedAt: '2026-11-01T09:00:00.000Z',
              published: null,
              publishedAt: null,
              publishedBy: null,
            }}
            onAction={async (action, text) => {
              if (action === 'preview')
                return {
                  subject: text.subject,
                  html: '<p>Ваша заявка получена.</p>',
                  text: text.body,
                }
              return null
            }}
          />
        </Section>
        <Section id="fields" title="Поля">
          <LongTextField
            label="Условия доступа"
            value={longText}
            onChange={setLongText}
            maxChars={300}
            format="text-body"
            hint="Пустая строка — абзац. Символы «## » и «- » добавляют подзаголовок и пункт списка."
            error={longText.trim() ? undefined : 'Введите текст'}
          />
          <div className={styles.grid}>
            <TextArea
              label="Заголовок"
              rows={2}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxChars={120}
              hint="станет h1 страницы"
            />
            <TextInput
              label="Адрес"
              prefix="/"
              mono
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              hint="Латиница в нижнем регистре, цифры и дефис"
            />
            <TextInput
              label="Почта для уведомлений"
              type="email"
              defaultValue="ivan@remont"
              error="Неверный адрес почты"
            />
            <TextInput
              label="Пароль"
              type="password"
              defaultValue="секрет-для-примера"
              hint="Глаз показывает символы"
            />
            <TextInput
              label="Новый пароль"
              type="password"
              defaultValue="1234"
              error="Пароль короче 12 символов"
            />
            <TextInput
              label="Найти страницу"
              hideLabel
              icon="search"
              type="search"
              placeholder="Найти страницу"
            />
            <Select label="Роль" defaultValue="client" hint={roleHints.client}>
              <option value="client">{roleLabels.client}</option>
              <option value="editor">{roleLabels.editor}</option>
            </Select>
            <TextInput label="Выключено" defaultValue="Нельзя изменить" disabled />
            <FloatingInput label="Электронная почта" type="email" autoComplete="email" />
            <FloatingInput label="Как к вам обращаться" defaultValue="Анна" hint="Необязательно" />
            <FloatingInput
              label="Электронная почта с ошибкой"
              type="email"
              defaultValue="anna@example"
              error="Укажите адрес с доменом, например anna@example.ru"
            />
            <Select label="Список выключен" defaultValue="client" disabled>
              <option value="client">{roleLabels.client}</option>
              <option value="editor">{roleLabels.editor}</option>
            </Select>
            <TextArea
              label="Описание длиннее предела"
              value="Слишком длинное описание страницы, которое не помещается в поиск"
              readOnly
              maxChars={40}
            />
          </div>
          <div className={styles.stack}>
            <Checkbox
              label="Согласие на обработку персональных данных"
              hint="Без отметки форма не отправится"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            <Switch
              label="Показывать уведомления"
              hint="Текущий стиль переключателя"
              defaultChecked
            />
            <Checkbox label="Обязательное поле" error="Отметьте флажок" />
            <Checkbox label="Выключен" disabled defaultChecked />
            <Checkbox label="Выключен, без отметки" disabled />
          </div>
        </Section>

        <Section id="code" title="Свои блоки">
          <div className={styles.stack}>
            {/* Строка 2 — ошибка (знак «!»), строка 4 — совет (знак «·»): не только цветом */}
            <CodeEditor
              label="Шаблон Liquid"
              hint="Tab уходит к следующему полю, отступы — пробелами"
              language="liquid"
              value={template}
              onChange={setTemplate}
              textareaRef={templateRef}
              rows={6}
              marks={
                new Map([
                  [2, 'error'],
                  [4, 'warning'],
                ])
              }
            />
            <CodeProblems
              id={templateProblemsId}
              problems={[
                { part: 'template', level: 'error', line: 2, message: 'Проверьте ключ поля' },
              ]}
              onJump={(line) => selectCodeLine(templateRef.current, line)}
            />
            <CodeProblemsNote
              count={1}
              listId={templateProblemsId}
              onShow={() => {
                selectCodeLine(templateRef.current, 2, false)
                focusCodeProblems(templateProblemsId)
              }}
            />
            <CodeEditor label="CSS блока" language="css" value={css} onChange={setCss} rows={5} />
            <CodeEditor
              label="Скрипт блока"
              hint="Подсветка JS: комментарии, строки, ключевые слова"
              language="js"
              value={script}
              onChange={setScript}
              rows={4}
            />
            <FieldsBuilder
              fields={fields}
              onChange={setFields}
              errors={{ 'fields.0.name': 'Ключ «title» уже есть на этом уровне' }}
              path="fields"
            />
          </div>
        </Section>

        <Section id="choice" title="Выбор">
          <SegmentedControl
            legend="Ширина предпросмотра"
            options={[
              { value: 'phone', label: 'Телефон' },
              { value: 'tablet', label: 'Планшет' },
              { value: 'desktop', label: 'Десктоп' },
            ]}
            value={device}
            onChange={setDevice}
          />
          {/* Общая рамка показывает режим просмотра всей дорожки. */}
          <SegmentedControl
            legend="Ширина (только просмотр)"
            disabled
            options={[
              { value: 'phone', label: 'Телефон' },
              { value: 'tablet', label: 'Планшет' },
            ]}
            value="phone"
            onChange={() => {}}
          />
          {/* Выбор сохраняется: группа в фокусе, новый выбор не принимается (aria-busy) */}
          <SegmentedControl
            legend="Ширина (сохраняется)"
            busy
            options={[
              { value: 'phone', label: 'Телефон' },
              { value: 'tablet', label: 'Планшет' },
            ]}
            value="tablet"
            onChange={() => {}}
          />
          {/* С переносом: в узкой колонке — сетка 2×2, подписи целиком (скругления темы) */}
          <div className={styles.narrow}>
            <SegmentedControl
              legend="Скругления"
              wrap
              options={(['none', 'small', 'medium', 'large'] as const).map((value) => ({
                value,
                label: themeRadiusTitles[value],
              }))}
              value={radius}
              onChange={setRadius}
            />
          </div>
          <div className={styles.narrow}>
            <SegmentedControl
              legend="Вариант"
              appearance="cards"
              options={[
                {
                  value: 'left',
                  label: 'Слева',
                  thumbnail: <LayoutThumbnail sketch="left" />,
                },
                {
                  value: 'center',
                  label: 'По центру',
                  thumbnail: <LayoutThumbnail sketch="centered" />,
                },
                {
                  value: 'split',
                  label: 'С картинкой',
                  thumbnail: <LayoutThumbnail sketch="split" />,
                },
                {
                  value: 'cover',
                  label: 'На фото',
                  thumbnail: <LayoutThumbnail sketch="cover" />,
                },
              ]}
              value={variant}
              onChange={setVariant}
            />
          </div>
          <div className={styles.narrow}>
            <SegmentedControl
              legend="Картинка"
              appearance="cards"
              options={(['left', 'right'] as const).map((side) => ({
                value: side,
                label: side === 'left' ? 'Слева' : 'Справа',
                thumbnail: (
                  <LayoutThumbnail sketch={side === 'left' ? 'image-left' : 'image-right'} />
                ),
              }))}
              value={imageSide}
              onChange={setImageSide}
            />
          </div>
          {/* Пилюли с переносом: разделы каталога «Добавить блок» */}
          <SegmentedControl
            legend="Раздел каталога"
            appearance="chips"
            options={catalogSections.map((value) => ({
              value,
              label: value === 'all' ? `Все · ${catalog.length}` : sectionTitle(value),
            }))}
            value={catalogSection}
            onChange={setCatalogSection}
          />
          <SegmentedControl
            legend="Карточки с радиокнопкой, один вариант недоступен"
            appearance="radios"
            options={[
              {
                value: 'server',
                label: 'Сервер',
                description: 'Сервер не подходит',
                disabled: true,
              },
              { value: 'computer', label: 'Компьютер', description: 'Работает, пока он включён.' },
              { value: 'both', label: 'Оба', description: 'Самый быстрый вариант.' },
            ]}
            value={audioPlace}
            onChange={setAudioPlace}
          />
          <div className={styles.narrow}>
            <SegmentedControl
              legend="Режим cookie-уведомления"
              appearance="list"
              options={[
                {
                  value: 'consent',
                  label: 'Согласие до аналитики · рекомендуем',
                  description: 'Метрика и GA подключаются только после «Принять все».',
                },
                {
                  value: 'notice',
                  label: 'Только уведомление',
                  description: 'Аналитика работает сразу, посетитель видит «Понятно».',
                },
              ]}
              value={cookieMode}
              onChange={setCookieMode}
            />
          </div>
          <div className={styles.narrow}>
            <SegmentedControl
              legend="Вид уведомления"
              appearance="cards"
              fill
              options={(['bar', 'card', 'modal'] as const).map((look) => ({
                value: look,
                label: { bar: 'Плашка снизу', card: 'Карточка в углу', modal: 'Окно по центру' }[
                  look
                ],
                thumbnail: <CookieLookSketch look={look} />,
              }))}
              value={cookieLook}
              onChange={setCookieLook}
            />
          </div>
        </Section>

        <Section id="disclosure" title="Раскрывашки">
          {/* Каждый вид мастер-Disclosure: свёрнутый и раскрытый. Вид — проп, не правка summary */}
          <div className={styles.grid}>
            {disclosureVariants.map((variant) => (
              <div key={variant} className={styles.stack}>
                <Disclosure variant={variant} summary={`${variant}: свёрнуто`}>
                  <p>Содержимое вида {variant}.</p>
                </Disclosure>
                <Disclosure variant={variant} summary={`${variant}: раскрыто`} open>
                  <p>Содержимое вида {variant}: поля и текст под заголовком.</p>
                </Disclosure>
              </div>
            ))}
          </div>
        </Section>

        <Section id="tabs" title="Вкладки">
          <Tabs
            label="Фильтр заявок"
            wrap
            items={[
              { id: 'new', label: 'Новые', count: 3 },
              { id: 'done', label: 'Обработанные', count: 24 },
              { id: 'all', label: 'Все' },
            ]}
            value={tab}
            onChange={setTab}
          >
            <p className={styles.muted}>
              {
                {
                  new: 'Три новые заявки: Мария, Олег, Анна.',
                  done: 'Обработанные заявки за 180 дней.',
                  all: 'Все заявки сайта.',
                }[tab]
              }
            </p>
          </Tabs>
          {/* Вкладки со своими панелями: так колонки редактора становятся вкладками на телефоне.
              Невыбранная панель — hidden, а не размонтирована */}
          <div className={styles.stack}>
            <TabList
              label="Части редактора (пример)"
              items={[
                { id: 'blocks', label: 'Блоки' },
                { id: 'preview', label: 'Предпросмотр' },
                { id: 'fields', label: 'Поля' },
              ]}
              value={column}
              onChange={setColumn}
              tabId={(id) => `${columnsId}-tab-${id}`}
              panelId={(id) => `${columnsId}-panel-${id}`}
            />
            {(['blocks', 'preview', 'fields'] as const).map((id) => (
              <div
                key={id}
                role="tabpanel"
                id={`${columnsId}-panel-${id}`}
                aria-labelledby={`${columnsId}-tab-${id}`}
                hidden={column !== id}
                // biome-ignore lint/a11y/noNoninteractiveTabindex: панель без фокусируемого по WAI-ARIA — остановка Tab
                tabIndex={0}
                className={styles.muted}
              >
                {
                  {
                    blocks: 'Список блоков страницы.',
                    preview: 'Предпросмотр страницы.',
                    fields: 'Поля выбранного блока.',
                  }[id]
                }
              </div>
            ))}
          </div>
        </Section>

        <Section id="sortable" title="Перестановка и аватар">
          <p className={styles.note}>
            Пункт списка: ручка (мышью, пальцем и с клавиатуры — пробел, стрелки, пробел) и стрелки
            рядом. На краю списка стрелка выключена, фокус переходит на соседнюю.
          </p>
          <SortableDemo />
          <div className={styles.row}>
            <Avatar name="Алексей Семёнов" />
            <Avatar name="Мария Иванова" tone="brand" />
            <Avatar name="42" />
            <span className={styles.muted}>
              Обычный, brand (шапка кабинета) и без букв в имени — значок
            </span>
          </div>
        </Section>

        <Section id="masters" title="Составные мастера">
          <MastersShowcase />
        </Section>

        <Section id="records" title="Записи">
          <RecordsShowcase />
        </Section>

        <Section id="statuses" title="Состояния">
          <div className={styles.row}>
            <StatusPill tone="neutral">Скрыт на сайте</StatusPill>
            <StatusPill tone="accent" appearance="label">
              12 уроков
            </StatusPill>
            <StatusPill tone="neutral" appearance="chip">
              48 уроков
            </StatusPill>
            <StatusPill tone="neutral" appearance="chip">
              от 990 ₽
            </StatusPill>
            {statuses.map(([tone, label]) => (
              <StatusPill key={label} tone={tone}>
                {label}
              </StatusPill>
            ))}
            <AccessTerm expiresAt={null} />
            <AccessTerm expiresAt="2026-11-30T12:00:00Z" now={Date.parse('2026-11-29')} />
            <AccessTerm expiresAt="2026-11-28T12:00:00Z" now={Date.parse('2026-11-29')} />
            <PaymentStatus status="pending" />
            <PaymentStatus status="succeeded" />
            <PaymentStatus status="canceled" />
            <PaymentStatus status="succeeded" refundStatus="pending" />
            <PaymentStatus status="refunded" />
            <StatusPill tone="warning">Без чека</StatusPill>
          </div>
          <div className={styles.row}>
            <StatusPill tone="success" appearance="dot">
              работает
            </StatusPill>
            <StatusPill tone="warning" appearance="dot">
              письма не уходят
            </StatusPill>
            <StatusPill tone="danger" appearance="dot">
              бэкап не удался
            </StatusPill>
            <StatusPill tone="info" appearance="dot">
              идёт сборка
            </StatusPill>
            <StatusPill tone="neutral" appearance="dot">
              не настроено
            </StatusPill>
          </div>
          <div className={styles.row}>
            <Steps
              label="Шаги: идёт"
              items={[
                { id: 'pull', label: 'Загрузка новой версии', state: 'done' },
                { id: 'backup', label: 'Бэкап базы и медиатеки', state: 'current' },
                { id: 'migrate', label: 'Запуск и миграции базы', state: 'pending' },
                { id: 'finish', label: 'Готово', state: 'pending' },
              ]}
            />
            <Steps
              label="Шаги: откат"
              items={[
                { id: 'migrate', label: 'Запуск и миграции базы', state: 'done' },
                {
                  id: 'verify',
                  label: 'Проверка админки и сайта',
                  state: 'failed',
                  hint: 'API не ответил за 3 минуты',
                },
                { id: 'finish', label: 'Откат на прежнюю версию', state: 'current' },
              ]}
            />
            <Steps
              label="Шаги: откат закончен"
              items={[
                { id: 'migrate', label: 'Запуск и миграции базы', state: 'failed' },
                { id: 'verify', label: 'Проверка админки и сайта', state: 'skipped' },
                { id: 'finish', label: 'Откат на прежнюю версию', state: 'done' },
              ]}
            />
          </div>
        </Section>

        <Section id="theme" title="Тема сайта">
          <ThemeShowcase />
        </Section>

        <Section id="header" title="Шапка и меню">
          <HeaderShowcase />
        </Section>

        <Section id="learn" title="Курсы">
          <LearnShowcase />
          <Card>
            <div className={styles.stack}>
              <AudioCoverage title="Есть записи" ready={12} total={20} />
              <AudioCoverage title="В очереди" ready={0} total={8} />
              <AudioCoverage title="Без фраз" ready={0} total={0} />
              <AudioFailures
                total={7}
                phrases={[
                  {
                    key: 'long',
                    text: 'Good morning! Where did you go last weekend? I went to the lake with my friends…',
                    reason: 'long',
                  },
                  { key: 'failed', text: 'Nice to meet you.', reason: 'failed' },
                ]}
              />
              <AudioPairingCommands origin="https://admin.example.test" code="ABCD-2345" />
            </div>
          </Card>
          <div className={styles.stack}>
            {audioServers.map((server) => (
              <AudioServerCard key={server.state} server={server} queued={12} />
            ))}
            {lessonAudio.map((audio) => (
              <LessonAudioCard key={`${audio.ready}-${audio.unpublished}`} audio={audio} />
            ))}
          </div>
        </Section>

        <Section id="charts" title="Графики">
          <div className={styles.stack}>
            <BarChart
              title="Выручка за неделю"
              valueLabel="Рубли"
              points={[
                { label: 'Понедельник', axisLabel: 'Пн', value: 500 },
                { label: 'Вторник', axisLabel: 'Вт', value: -100, detail: 'Один возврат' },
                { label: 'Среда', axisLabel: 'Ср', value: 300 },
              ]}
            />
            <LineChart
              title="Прогресс по юнитам"
              category="Юнит"
              valueLabel="Дошли"
              max={100}
              formatValue={(value) => `${value}%`}
              points={[
                { label: 'Первый юнит', axisLabel: '1', value: 100 },
                { label: 'Второй юнит', axisLabel: '2', value: 60, marker: 'Первый платный юнит' },
                { label: 'Третий юнит', axisLabel: '3', value: 45 },
              ]}
            />
            <BarChart title="Пустой график" valueLabel="Ученики" />
            <BarChart title="График загружается" valueLabel="Ученики" loading />
            <LineChart
              title="График с ошибкой"
              valueLabel="Ученики"
              error="Сервер не ответил"
              onRetry={() => {}}
            />
          </div>
        </Section>

        <Section id="cards" title="Карточки и таблица">
          <div className={styles.stats}>
            <a className={cardClassName({ interactive: true })} href="#tabs">
              <span className={styles.statLabel}>Новые заявки</span>
              <span className={styles.statFigure}>3</span>
              <span className={styles.statLink}>Разобрать →</span>
            </a>
            <Card>
              <span className={styles.statLabel}>Страницы</span>
              <span className={styles.statFigure}>4</span>
              <span className={styles.statLabel}>3 опубликованы, 1 черновик</span>
            </Card>
            <Card>
              <span className={styles.statLabel}>Последняя сборка</span>
              <span className={styles.statValue}>Успешно, 41 с</span>
              <span className={styles.statLabel}>сегодня в 12:14</span>
            </Card>
            <Card>
              <span className={styles.statLabel}>Бэкап</span>
              <span className={styles.statValue}>Ночью, 03:00</span>
              <span className={styles.statLabel}>хранится 14 копий</span>
            </Card>
          </div>
          {/* Выбранная карточка-ссылка (aria-current), как заявка в списке рядом с карточкой. В
              принудительных цветах её отличает обводка: цвет рамки там не различить */}
          <ul className={styles.picks} aria-label="Заявки в списке">
            <li>
              <a
                className={cardClassName({ padding: 'compact', interactive: true })}
                href="#cards"
                aria-current="page"
              >
                <span className={styles.statLabel}>Главная · 5 минут назад</span>
                <span className={styles.pickName}>Мария Иванова</span>
              </a>
            </li>
            <li>
              <a className={cardClassName({ padding: 'compact', interactive: true })} href="#cards">
                <span className={styles.statLabel}>Цены · вчера</span>
                <span className={styles.pickName}>Пётр Смирнов</span>
              </a>
            </li>
          </ul>
          {/* Сведения раскладываются по ширине своего списка, а не окна: в широкой карточке —
              в две колонки, в узкой (карточка заявки рядом со списком на 1024 px) — столбиком */}
          <div className={styles.factsRow}>
            <Card>
              <Facts label="Сведения в широкой карточке" items={leadFacts} />
            </Card>
            <Card className={styles.narrowCard}>
              <Facts label="Сведения в узкой карточке" items={leadFacts} />
            </Card>
          </div>
          <DataTable
            caption="Страницы сайта"
            showCaption
            columns={[
              {
                key: 'title',
                header: 'Страница',
                cell: (page) => <a href="#cards">{page.title}</a>,
              },
              { key: 'slug', header: 'Адрес', mono: true, cell: (page) => page.slug },
              {
                key: 'state',
                header: 'Состояние',
                cell: (page) => <StatusPill tone={page.tone}>{page.state}</StatusPill>,
              },
              { key: 'updated', header: 'Изменена', muted: true, cell: (page) => page.updated },
            ]}
            rows={pages}
            rowKey={(page) => page.slug}
            currentRowKey="/ceny"
          />
          {/* Узкая рамка: колонки не помещаются, «Удалить» прижата к краю, у края тень (data-more) */}
          <div className={styles.narrowTable} data-testid="pinned-table">
            <DataTable
              caption="Страницы с прижатой колонкой действий"
              columns={[
                {
                  key: 'title',
                  header: 'Страница',
                  wrap: 'nowrap',
                  cell: (page: Page) => page.title,
                },
                { key: 'slug', header: 'Адрес', mono: true, cell: (page: Page) => page.slug },
                {
                  key: 'updated',
                  header: 'Изменена',
                  muted: true,
                  cell: (page: Page) => page.updated,
                },
                {
                  key: 'actions',
                  header: <span className="visually-hidden">Действия</span>,
                  align: 'end',
                  wrap: 'nowrap',
                  pinned: true,
                  cell: (page: Page) => (
                    <Button variant="danger" size="small" aria-label={`Удалить ${page.title}`}>
                      Удалить
                    </Button>
                  ),
                },
              ]}
              rows={pages}
              rowKey={(page) => page.slug}
            />
          </div>
          <PageTreeShowcase />
          <LeadSummaryExample />
          <DataTable
            caption="Заявки"
            columns={[{ key: 'name', header: 'Имя', cell: (row: { name: string }) => row.name }]}
            rows={[]}
            rowKey={(row) => row.name}
            empty={
              <EmptyState title="Заявок пока нет" icon="leads">
                Они появятся, когда посетитель отправит форму на опубликованном сайте.
              </EmptyState>
            }
          />
        </Section>

        <Section id="alerts" title="Сообщения">
          <Card aria-label="Скелетон загрузки">
            <SkeletonLines label="Загружаем данные карточки" />
          </Card>
          <InlineAlert tone="info" title="Сайт собирается">
            Обычно это меньше минуты. Страница обновится сама.
          </InlineAlert>
          <InlineAlert tone="success" live>
            Настройки почты сохранены (итог действия — role="status").
          </InlineAlert>
          <InlineAlert tone="warning" title="Ссылки в письмах ведут на localhost">
            Задайте ADMIN_URL с адресом админки.
          </InlineAlert>
          <InlineAlert
            tone="danger"
            title="Не вышло сохранить"
            action={<Button size="small">Повторить</Button>}
          >
            API не отвечает. Правки на месте, попробуйте ещё раз.
          </InlineAlert>
          {/* Конфликт версий на экранах темы, шапки, подвала, скрипта, своих блоков и писем — и при
              возврате версии из истории */}
          <InlineAlert
            tone="danger"
            live
            action={<Button size="small">Загрузить свежую версию</Button>}
          >
            Черновик темы изменили в другом месте (другая вкладка, коллега или токен MCP), пока он
            был открыт. Загрузите свежую версию — правки на этом экране пропадут, нужное скопируйте
            заранее
          </InlineAlert>
          {/* Конфликт версий в редакторе страниц: черновик поменяли и страницу удалили */}
          <InlineAlert tone="danger" title="Не получилось">
            Черновик страницы изменили в другом месте (другая вкладка, коллега или токен MCP), пока
            он был открыт. Загрузите свежую версию — правки на этом экране пропадут. Или сохраните
            свои правки поверх либо как новую страницу
            <ConflictActions
              stale="changed"
              busy={false}
              loadingFresh={false}
              onLoadFresh={() => {}}
              onOverwrite={() => {}}
              onSaveAsNew={() => {}}
            />
          </InlineAlert>
          {/* Конфликт версий в Learn: банк теста — свежая версия или поверх, без копии */}
          <InlineAlert tone="danger" title="Черновик теста уровня изменили в другом месте">
            Загрузите свежую версию — правки на этом экране пропадут — или сохраните свои правки
            поверх: тогда пропадут чужие.
            <ConflictActions
              stale="changed"
              busy={false}
              loadingFresh={false}
              onLoadFresh={() => {}}
              onOverwrite={() => {}}
            />
          </InlineAlert>
          <InlineAlert tone="danger" title="Не получилось">
            Страницу удалили, пока она была открыта: сохранить её нельзя. Сохраните правки как новую
            страницу — иначе они пропадут
            <ConflictActions
              stale="deleted"
              busy={false}
              loadingFresh={false}
              onLoadFresh={() => {}}
              onOverwrite={() => {}}
              onSaveAsNew={() => {}}
            />
          </InlineAlert>
        </Section>

        <Section id="screen-width" title="Ширина экрана">
          <p className={styles.note}>Переключатель в шапке виден при ширине окна от 1200 px.</p>
          <div className={styles.row}>
            <ScreenWidthToggle
              pressed={columnSampleFull}
              onToggle={() => setColumnSampleFull(!columnSampleFull)}
            />
            <ScreenWidthToggle
              pressed={wideSampleFull}
              onToggle={() => setWideSampleFull(!wideSampleFull)}
            />
          </div>
        </Section>

        <Section id="screens" title="Экраны: правки, доступ, медиатека">
          {/* Единая «Сохранить» экрана: без правок выключена, с правками — рядом число карточек */}
          <div className={styles.row}>
            <Button variant="primary" aria-disabled="true">
              Сохранить
            </Button>
            <span className={styles.mono}>без правок</span>
          </div>
          <div className={styles.row}>
            <Button variant="primary">Сохранить</Button>
            <StatusPill tone="warning" appearance="dot">
              Не сохранено карточек: 2
            </StatusPill>
          </div>
          {/* Раздел закрыт для роли: спокойное предупреждение с причиной, а не красная ошибка */}
          <div>
            <h3>Нет доступа к разделу «Уведомления»</h3>
            <InlineAlert tone="warning">
              Уведомления настраивают владелец и администратор сайта
            </InlineAlert>
          </div>
          {/* Медиатека: где стоит картинка; «Удалить» выключена, причина — рядом */}
          <Card>
            <MediaUsage
              links={{ header: true, seo: true, block: false, template: false }}
              usage={mediaUsageExample}
            />
            <div className={styles.row}>
              <Button variant="danger" size="small" icon="trash" aria-disabled="true">
                Удалить
              </Button>
              <span className={styles.mono}>{deleteBlockedText(mediaUsageExample)}</span>
            </div>
            <MediaUsage
              links={{ header: true, seo: true, block: false, template: false }}
              usage={[]}
              canDelete
            />
          </Card>
        </Section>

        <Section id="dialog" title="Окно">
          <div className={styles.row}>
            <Button variant="danger" icon="trash" onClick={() => setDialogOpen(true)}>
              Удалить страницу…
            </Button>
            <Button
              onClick={async () => {
                const yes = await confirm({
                  title: 'Отключить доступ для Анны?',
                  description:
                    'Все её входы завершатся сразу, войти снова она не сможет. Вернуть доступ можно в списке участников.',
                  confirmLabel: 'Отключить доступ',
                  cancelLabel: 'Оставить',
                })
                setConfirmAnswer(yes ? 'Доступ отключён (понарошку).' : 'Оставили как было.')
              }}
            >
              Подтверждение…
            </Button>
            <Button onClick={() => setLargeOpen(true)}>Большое окно…</Button>
            <Button
              onClick={() => {
                setLockedHint(false)
                setLockedOpen(true)
              }}
            >
              Окно без закрытия по Esc…
            </Button>
            <Button icon="plus" onClick={() => setCatalogOpen(true)}>
              Каталог блоков…
            </Button>
            <p className={styles.muted} aria-live="polite">
              {deleted ? 'Страница «Отзывы» удалена (понарошку).' : ''}
              {picked ? `Выбран блок «${picked}» (понарошку).` : ''}
              {confirmAnswer ?? ''}
            </p>
          </div>
          {/* Самое широкое окно — настоящий каталог редактора: поиск, разделы, наброски, «новый» */}
          <AddBlockDialog
            open={catalogOpen}
            onClose={() => setCatalogOpen(false)}
            onPick={(type) => {
              setPicked(catalogEntry(type, SHOWCASE_CATALOG).title)
              setCatalogOpen(false)
            }}
            after={null}
            entries={SHOWCASE_CATALOG}
          />
          <Dialog
            open={lockedOpen}
            onClose={() => setLockedOpen(false)}
            escapeCloses={false}
            onEscapeBlocked={() => setLockedHint(true)}
            title="Токен «Для нейронки» выпущен"
            description="Показывается один раз: нажатие Esc окно не закрывает, чтобы токен не потерялся."
            footer={
              <Button variant="primary" onClick={() => setLockedOpen(false)}>
                {issuedDoneLabel}
              </Button>
            }
          >
            <p className={styles.muted} aria-live="polite">
              {lockedHint ? escapeBlockedText : 'Нажмите Esc: окно останется, появится подсказка.'}
            </p>
          </Dialog>
          <Dialog
            open={largeOpen}
            onClose={() => setLargeOpen(false)}
            size="large"
            title="Добавить блок"
            description="Большое окно — как каталог «Добавить блок» в редакторе."
          >
            <ul className={styles.icons}>
              {['Первый экран', 'Преимущества', 'Цены', 'Отзывы', 'Форма заявки'].map((name) => (
                <li key={name} className={cardClassName({ padding: 'compact' })}>
                  {name}
                </li>
              ))}
            </ul>
          </Dialog>
          <Dialog
            open={dialogOpen}
            onClose={() => setDialogOpen(false)}
            title="Удалить страницу «Отзывы»?"
            description="Черновик и история удалятся. На сайте страница пропадёт после публикации."
            footer={
              <>
                <Button onClick={() => setDialogOpen(false)}>Отмена</Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setDeleted(true)
                    setDialogOpen(false)
                  }}
                >
                  Удалить
                </Button>
              </>
            }
          >
            <TextInput label="Причина (необязательно)" />
          </Dialog>
        </Section>

        <Section id="seo" title="SEO">
          <div className={styles.grid}>
            <MediaCard
              meta="Картинка не выбрана"
              action={<Button size="small">Выбрать картинку</Button>}
            />
            <MediaCard
              name="logo-remont.png"
              meta="512 × 512 · AVIF, WebP, PNG"
              square
              action={<Button size="small">Заменить</Button>}
            />
            <MediaCard
              meta="Этой картинки нет в медиатеке сайта"
              invalid
              action={<Button size="small">Заменить</Button>}
            />
            {/* Только просмотр (редактор на экране шапки): без кнопки выбора */}
            <MediaCard name="logo-remont.png" meta="512 × 512 · AVIF, WebP, PNG" square />
            {/* Логотип из SVG: формат в подписи, превью — сам файл */}
            <MediaCard
              thumbnail={SAMPLE_SVG_LOGO}
              whole
              name="logo-remont.svg"
              meta="120 × 40 · SVG"
              action={<Button size="small">Заменить</Button>}
            />
            <SearchSnippet
              address="remont-ivana.ru › ceny"
              title="Цены — Ремонт у Ивана"
              description="Ремонт квартир под ключ в Твери: фиксированная смета, свои бригады и гарантия 3 года."
            />
            <SearchSnippet address="remont-ivana.ru" title="Ремонт у Ивана" description="" />
            {/* SEO страницы в редакторе: строка Яндекса и Google с обрезкой по их пределам */}
            <SearchSnippet
              engine="yandex"
              address="remont-ivana.ru › ceny"
              title="Цены на ремонт квартир под ключ в Твери: смета за день, цена в договоре и гарантия"
              description="Ремонт квартир под ключ в Твери: фиксированная смета, свои бригады и гарантия 3 года. Приезжаем на замер бесплатно и на следующий день присылаем подробную смету по каждой комнате."
            />
            <SearchSnippet
              engine="google"
              siteName="Ремонт у Ивана"
              address="remont-ivana.ru › ceny"
              title="Цены на ремонт квартир под ключ в Твери: смета за день, цена в договоре и гарантия"
              description="Ремонт квартир под ключ в Твери: фиксированная смета, свои бригады и гарантия 3 года. Приезжаем на замер бесплатно и на следующий день присылаем подробную смету по каждой комнате."
            />
            <SocialCard
              domain="remont-ivana.ru"
              title="Цены на ремонт квартир"
              description="Фиксированная смета, свои бригады и гарантия 3 года."
              imageNote="без адреса сайта картинки нет"
            />
            <SeoChecks
              checks={[
                {
                  id: 'description',
                  level: 'problem',
                  title: 'Описания нет',
                  advice: 'Поисковик возьмёт кусок текста со страницы сам, часто неудачный.',
                },
                {
                  id: 'title',
                  level: 'warning',
                  title: 'Заголовок 64 символа: Google может обрезать',
                  advice: 'Google показывает около 60 символов, Яндекс — чуть больше.',
                },
                {
                  id: 'h1',
                  level: 'good',
                  title: 'Главный заголовок (h1) один: «Ремонт под ключ»',
                },
                { id: 'alt', level: 'good', title: 'У всех картинок есть описание (alt)' },
              ]}
            />
          </div>
          {/* Кнопки карточки раздела: всё сохранено и есть несохранённые правки */}
          <div className={styles.row}>
            <SettingsCardActions saveLabel="Сохранить" pending={false} unsaved={false} />
            <SettingsCardActions saveLabel="Сохранить редиректы" pending={false} unsaved />
          </div>
          <RedirectRows
            rows={redirects}
            names={(row) => ({ from: `${row.key}.from`, to: `${row.key}.to` })}
            error={(name) =>
              name === 'r2.to'
                ? 'Петля: цепочка редиректов от /ceny возвращается на /ceny'
                : undefined
            }
            warning={(row) =>
              row.from === '/uslugi'
                ? 'По этому адресу есть страница «Услуги»: редирект не сработает. Удалите строку или страницу'
                : undefined
            }
            onChange={(key, part, value) =>
              setRedirects((rows) =>
                rows.map((row) => (row.key === key ? { ...row, [part]: value } : row)),
              )
            }
            onRemove={(key) => setRedirects((rows) => rows.filter((row) => row.key !== key))}
            onAdd={() =>
              setRedirects((rows) => [...rows, { key: `r${Date.now()}`, from: '', to: '' }])
            }
          />
          <InlineAlert tone="warning" title="Сайт скрыт от поисковиков">
            Так и задумано, пока сайт делают. Перед запуском снимите флажок.
          </InlineAlert>
        </Section>

        <Section id="icons" title="Иконки">
          <ul className={styles.icons}>
            {iconNames.map((name) => (
              <li key={name} className={styles.iconItem}>
                <Icon name={name} />
                <span className={styles.mono}>{name}</span>
              </li>
            ))}
          </ul>
        </Section>

        <CabinetKitShowcase Section={Section} />
      </main>
    </AppShell>
  )
}

const SORTABLE_DEMO = [
  { id: 'hero', label: 'Первый экран' },
  { id: 'prices', label: 'Цены' },
  { id: 'faq', label: 'Вопросы' },
]

/** Перестановка на витрине: та же разметка пункта, что в списках редактора */
function SortableDemo() {
  const [items, setItems] = useState(SORTABLE_DEMO)
  const move = (from: number, to: number) => setItems((list) => [...moveItem(list, from, to)])
  return (
    <SortableList entries={items} noun="пункт" onMove={move}>
      <ol className={styles.sortableDemo}>
        {items.map((item, index) => (
          <SortableDemoItem
            key={item.id}
            id={item.id}
            label={item.label}
            index={index}
            count={items.length}
            onMove={move}
          />
        ))}
      </ol>
    </SortableList>
  )
}

function SortableDemoItem({
  id,
  label,
  index,
  count,
  onMove,
}: {
  id: string
  label: string
  index: number
  count: number
  onMove: (from: number, to: number) => void
}) {
  const sortable = useSortableItem(id)
  return (
    <li ref={sortable.ref} style={sortable.style} className={styles.sortableItem}>
      <DragHandle handle={sortable.handle} label={`Перетащить пункт «${label}»`} />
      <span className={styles.sortableLabel}>{label}</span>
      <ItemActions noun="пункт" name={label} index={index} count={count} onMove={onMove} />
    </li>
  )
}

function LeadSummaryExample() {
  const [days, setDays] = useState<'7' | '30' | '90'>('30')
  return (
    <LeadSummaryView
      days={days}
      onDaysChange={setDays}
      data={
        days === '7'
          ? {
              total: 0,
              sources: [],
              pages: [],
              forms: [],
            }
          : {
              total: 3,
              sources: [
                { label: 'ya', count: 2 },
                { label: 'прямой заход', count: 1 },
              ],
              pages: [{ label: '/', count: 3 }],
              forms: [
                { label: 'Замер', pageSlug: 'index', blockId: 'form', source: 'block', count: 3 },
              ],
            }
      }
    />
  )
}

/**
 * Тема сайта: отметки контраста (ок, мало у блокирующей пары — ошибка, мало у пары-предупреждения
 * — предупреждение), строки цвета с ошибкой и без проверки, миниатюры готовых тем
 */
function LearnShowcase() {
  const [access, setAccess] = useState<LearnAccess>('free')
  const [achievementIcon, setAchievementIcon] = useState<LearnAchievementIcon>('medal')
  const [home, setHome] = useState<CabinetHomeDraft>({ title: 'Учимся *шаг за шагом*' })
  const [draft, setDraft] = useState<LearnLessonContent>({
    title: 'Знакомство',
    topic: 'Глагол to be',
    blocks: [
      { id: 'rule', type: 'theory', props: { text: 'С **I** употребляется **am**.' } },
      {
        id: 'task',
        type: 'exercise',
        props: {
          id: 'task',
          type: 'choice',
          prompt: 'I ___ ready.',
          options: ['am', 'is'],
          answer: 0,
        },
      },
      {
        id: 'question',
        type: 'exercise',
        props: { id: 'question', type: 'choice', prompt: '', options: ['am', 'are'], answer: 1 },
      },
    ],
  })
  const [published, setPublished] = useState<LearnLessonContent>()
  const [lessonRevision, setLessonRevision] = useState(0)
  const [reference, setReference] = useState(blankReferenceContent)
  return (
    <>
      <div className={styles.row}>
        <LearnAccessLabel access="free" />
        <LearnAccessLabel access="locked" />
        <LearnStatus published={false} />
        <LearnStatus published changed />
        <LearnStatus published />
      </div>
      <div className={styles.row}>
        <UnitAccessSwitch title="Знакомство" access={access} onChange={setAccess} />
        <LessonStatus published changed={false} />
        <LessonStatus published changed />
        <LessonStatus published={false} changed />
      </div>
      <AchievementIconPicker
        legend="Значок достижения"
        value={achievementIcon}
        onChange={setAchievementIcon}
      />
      <AchievementIconPicker
        legend="Значок достижения при сохранении"
        value={achievementIcon}
        onChange={setAchievementIcon}
        disabled
      />
      <Disclosure variant="card" summary="Главная кабинета">
        <CabinetHomeFields value={home} onChange={setHome} />
      </Disclosure>
      <LearnBlockCourse courseSlug="english" needsTest={false} learn={null} onChange={() => {}} />
      <PlacementBankSummary
        questions={[
          { skill: 'grammar', level: 'A1' },
          { skill: 'vocabulary', level: 'B1' },
        ]}
      />
      <Disclosure variant="card" summary="Редактор статьи справочника">
        <ReferenceArticleFields value={reference} errors={{}} onChange={setReference} />
        <RelatedTopics
          current="to-be"
          articles={[{ key: 'present-simple', title: 'Present Simple', level: 'A1' }]}
          selected={reference.related}
          onChange={(related) => setReference({ ...reference, related })}
        />
      </Disclosure>
      <LessonEditor
        lessonId="showcase"
        initial={draft}
        sets={['basic', 'language']}
        unpublished={draft !== published}
        canPublish
        revision={lessonRevision}
        save={async (content, revision) => {
          setDraft(content)
          setLessonRevision(revision + 1)
          return revision + 1
        }}
        publish={async () => setPublished(draft)}
        refresh={async () => {}}
      />
      <Disclosure variant="card" summary="Оглавление и упражнения в кабинете ученика">
        <LessonPreview
          study={{ context: 'Юнит 1 · Урок 1', answered: [] }}
          lesson={{
            id: 'showcase-student',
            title: 'Формы глагола to be',
            blocks: [
              {
                id: 'rule',
                type: 'theory',
                props: { text: '- **I am** — я\n- **they are** — они' },
              },
              {
                id: 'choice',
                type: 'exercise',
                props: {
                  id: 'choice',
                  type: 'choice',
                  prompt: 'I ___ ready.',
                  options: ['am', 'is'],
                  answer: 0,
                  explanation: 'После I ставим am.',
                },
              },
              {
                id: 'gap',
                type: 'exercise',
                props: {
                  id: 'gap',
                  type: 'gap',
                  prompt: 'They ___ ready.',
                  answers: ['are'],
                  explanation: 'После they ставим are.',
                },
              },
            ],
          }}
        />
      </Disclosure>
    </>
  )
}

function ThemeShowcase() {
  const checks = themeContrast({ ...defaultTheme.colors, accent: '#ffe066' })
  const [accent, setAccent] = useState('#ffe066')
  const accentCheck = themeContrast({
    ...defaultTheme.colors,
    accent: /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#ffe066',
  }).find((check) => check.id === 'accent-background')
  return (
    <>
      <div className={styles.row}>
        {checks
          .filter((check) => ['text-background', 'accent-background'].includes(check.id))
          .map((check) => (
            <ContrastBadge key={check.id} check={check} />
          ))}
        {/* Пар-предупреждений в теме сейчас нет, но отметка их умеет: тон решает blocking */}
        {checks
          .filter((check) => check.id === 'accent-surface')
          .map((check) => (
            <ContrastBadge key={check.id} check={{ ...check, blocking: false }} />
          ))}
      </div>
      <div className={styles.themeRows}>
        <ColorRow
          colorRole="accent"
          title="Акцент (кнопки, ссылки)"
          value={accent}
          swatch={/^#[0-9a-f]{6}$/i.test(accent) ? accent : '#ffe066'}
          check={accentCheck}
          error={accentCheck && !accentCheck.ok ? contrastMessage(accentCheck) : undefined}
          disabled={false}
          onChange={setAccent}
        />
        <ColorRow
          colorRole="border"
          title="Линии и рамки"
          value={defaultTheme.colors.border}
          swatch={defaultTheme.colors.border}
          check={undefined}
          error={undefined}
          disabled
          onChange={() => {}}
        />
      </div>
      <div className={styles.row}>
        {themePresets.map((preset) => (
          <span key={preset.id} className={styles.themeSwatch}>
            <ThemeSwatch theme={preset.theme} />
          </span>
        ))}
      </div>
    </>
  )
}

const showcasePages: HeaderTargetPage[] = [
  {
    slug: 'index',
    title: 'Ремонт квартир',
    published: true,
    hideHeader: false,
    hideFooter: false,
    overlay: false,
    blocks: [
      { id: 'pricing-1', type: 'pricing', label: 'Цены', draft: true, published: true },
      { id: 'form-1', type: 'form', label: 'Заявка', draft: true, published: false },
    ],
  },
  {
    slug: 'raboty',
    title: 'Работы',
    published: false,
    hideHeader: false,
    hideFooter: false,
    overlay: false,
    blocks: [],
  },
]

/**
 * Шапка: миниатюры четырёх раскладок и редактор меню — пункт с ошибкой, пункт с предупреждением
 * (цель не опубликована) и обычный; перестановка ручкой и стрелками работает
 */
function HeaderShowcase() {
  const [layout, setLayout] = useState<HeaderLayout>('classic')
  const [learnAvailable, setLearnAvailable] = useState(false)
  const [menu, setMenu] = useState<readonly MenuItem[]>([
    { label: 'Цены', mobileLabel: 'Цены и тарифы', page: 'index', block: 'pricing-1' },
    { label: 'Работы', mobileLabel: '', page: 'raboty' },
    { label: '', mobileLabel: '', page: 'index', block: 'form-1' },
    // Внешняя ссылка: поле адреса и «Открывать в новой вкладке» включено по умолчанию
    { label: 'Telegram', mobileLabel: '', url: 'https://t.me/remont' },
    { label: 'Обучение', mobileLabel: '', learn: 'courses' },
  ])
  return (
    <>
      <SegmentedControl
        legend="Раскладка шапки"
        appearance="cards"
        columns={2}
        options={HeaderLayout.options.map((value) => ({
          value,
          label: headerLayoutTitles[value],
          thumbnail: <HeaderLayoutSketch layout={value} />,
        }))}
        value={layout}
        onChange={setLayout}
      />
      <MenuEditor
        items={menu}
        pages={showcasePages}
        learnAvailable={learnAvailable}
        errors={menu[2]?.label === '' ? { 'menu.2.label': 'Обязательное поле' } : {}}
        warnings={
          new Map([
            [
              1,
              'Пункт меню «Работы»: страница «Работы» не опубликована — опубликуйте её или выберите другую',
            ],
          ])
        }
        onChange={setMenu}
      />
      <Switch
        label="Кабинет обучения доступен"
        checked={learnAvailable}
        onChange={(event) => setLearnAvailable(event.target.checked)}
      />
    </>
  )
}
