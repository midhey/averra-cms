import type { AppType } from '@averra/api'
import {
  ApiError,
  BLOCK_CATEGORIES,
  blocks,
  CustomBlockDraft,
  CustomBlockKey,
  customBlockProps,
  customBlockType,
  customH1Types,
  DRAFT_CHANGED_CODE,
  DraftVersion,
  describeApiError,
  draftVersion,
  ExistingPageSlug,
  Footer,
  footerLayoutTitles,
  footerToneTitles,
  Header,
  headerLayoutTitles,
  headerLinkHref,
  isCustomBlockType,
  isPageBlockDefinition,
  isRecordTemplateBlock,
  LearnAccess,
  LearnAudioStatus,
  LearnCourseContent,
  LearnCreateLesson,
  LearnCreateReferenceArticle,
  LearnCreateUnit,
  LearnDraftRevision,
  LearnKey,
  LearnLessonContent,
  LearnLessonDraft,
  LearnMenuLinks,
  LearnPlacementBank,
  LearnPlacementDraft,
  LearnReferenceContent,
  LearnUnitContent,
  learnBlockCatalog,
  learnBlockTypes,
  learnExerciseCatalog,
  learnExerciseTypes,
  MailTemplateText,
  opensNewTab,
  PAGE_LIST_DEFAULT,
  PAGE_LIST_MAX,
  PageContent,
  PageDraftVersion,
  PageListFilters,
  PageSegment,
  PageTitle,
  pageSeoChecks,
  pageSlugParam,
  RecordContent,
  RecordFieldDef,
  RecordTypeKey,
  readFooter,
  readHeader,
  readTheme,
  recordValuesSchema,
  SEO_DESCRIPTION_RANGE,
  SEO_TITLE_RANGE,
  SiteScript,
  type SiteSeo,
  SLUG_RECOMMENDED_MAX,
  SVG_MIME_TYPE,
  seoAdvice,
  stableJson,
  ThemeInput,
  themeFontTitles,
  Uuid,
} from '@averra/schema'
import type { McpServer } from '@modelcontextprotocol/server'
import type { ClientResponse, hc } from 'hono/client'
import { z } from 'zod'
import { customBlockRules } from './custom-block-rules'
import { imageFile, UploadImageInput } from './image-upload'

export { customBlockRules }

export type Api = ReturnType<typeof hc<AppType>>

/** Сайт из GET /api/sites/:siteId — только SEO, нужное советам по странице */
const SiteWithSeo = z.object({
  seo: z.object({
    titleTemplate: z.string(),
    description: z.string(),
    ogImage: z.string().nullable(),
    url: z.string().nullable(),
    hideFromSearch: z.boolean(),
  }),
})

/**
 * Черновик из ответа API — ровно то, что нужно советам. Блоки — как есть (проверки читают их и
 * недописанными), SEO — без строгих правил: незнакомое поле или значение не ломает разбор
 */
const SavedDraft = z.object({
  title: z.string(),
  draft: z.object({
    blocks: z.array(z.looseObject({ id: z.string(), type: z.string(), props: z.unknown() })),
    seo: z
      .looseObject({
        title: z.string().optional().catch(undefined),
        description: z.string().optional().catch(undefined),
        image: z.looseObject({ mediaId: z.string() }).optional().catch(undefined),
        canonical: z.string().optional().catch(undefined),
        noindex: z.boolean().optional().catch(undefined),
      })
      .optional()
      .catch(undefined),
    // Страница-окно по умолчанию скрыта от поисковиков: совет SEO должен это знать
    window: z.unknown().optional(),
  }),
})

/** Версия черновика из ответа API; установка до сверки версий её не отдаёт — тогда null */
const versionOf = z
  .string()
  .nullable()
  .optional()
  .catch(null)
  .transform((value) => value ?? null)

/**
 * Тема из GET /api/sites/:siteId/theme: правим актуальный черновик, сохраняя опубликованное.
 * readTheme допускает поля и шрифты установки новее MCP
 */
const SiteThemeView = z.object({
  draft: z.unknown().transform((theme) => readTheme(theme)),
  published: z.unknown().transform((theme) => readTheme(theme)),
  unpublished: z.boolean().catch(false),
  // Версия черновика (draft-version.ts). Установка до сверки версий её не отдаёт — тогда null
  version: versionOf,
})

/** Подвал из GET /api/sites/:siteId/footer — так же через readFooter */
const SiteFooterView = z.object({
  published: z.unknown().transform((footer) => (footer ? readFooter(footer) : null)),
  draft: z.unknown().transform((footer) => readFooter(footer)),
  unpublished: z.boolean().catch(false),
  version: versionOf,
})

/**
 * Шапка из GET /api/sites/:siteId/header: что на сайте (null — шапку не публиковали) и черновик.
 * Читает readHeader: установка новее MCP могла добавить поле, и это не повод для ошибки
 */
const SiteHeaderView = z.object({
  published: z.unknown().transform((header) => (header ? readHeader(header) : null)),
  draft: z.unknown().transform((header) => readHeader(header)),
  unpublished: z.boolean().catch(false),
  learnMenu: LearnMenuLinks.nullable().optional().catch(undefined),
  version: versionOf,
})

const SiteRef = z.object({
  siteId: Uuid()
    .optional()
    .describe('Id сайта. Не нужен: по умолчанию — сайт, на который выпущен токен'),
})
type SiteRef = z.output<typeof SiteRef>

/**
 * Версия черновика в схеме инструмента — обязательна: агент передаёт version из get_* (или из
 * ответа прошлого сохранения), и API не даст молча затереть правку человека. null — только для
 * нового (черновика ещё нет) или если get_* вернул null: установка старше сверки версий
 */
const versionField = (read: string) =>
  DraftVersion.nullable().describe(
    `Версия черновика: version из ${read} или из ответа прошлого сохранения. null — только если черновика ещё нет или ${read} вернул version: null. Если черновик есть, null отклоняется без записи`,
  )
/**
 * Та же версия для вызова из кода (скрипты, тесты): без неё MCP берёт версию текущего черновика и
 * пишет поверх него, как раньше. Агенту это недоступно: в схеме инструмента поле обязательно
 */
const optionalVersion = DraftVersion.nullable().optional()

const LearnCourseRef = SiteRef.extend({ slug: LearnKey.describe('Адрес курса из list_courses') })
const LearnLessonRef = LearnCourseRef.extend({
  lessonId: LearnKey.describe('Ключ урока из get_course'),
})
const SaveLessonDraftInput = LearnLessonRef.extend(LearnLessonDraft.shape).extend({
  revision: LearnDraftRevision.optional(),
})
const SaveLessonDraftTool = SaveLessonDraftInput.extend({
  revision: LearnDraftRevision.describe(
    'Ревизия черновика: revision из get_lesson или из ответа прошлого save_lesson_draft',
  ),
})
const ReferenceArticleRef = LearnCourseRef.extend({
  key: LearnKey.describe('Ключ статьи из list_reference_articles'),
})
const ReferenceArticleDraftInput = LearnCourseRef.extend(LearnCreateReferenceArticle.shape)
const SaveReferenceArticleInput = ReferenceArticleDraftInput.extend({ version: optionalVersion })
const SaveReferenceArticleTool = ReferenceArticleDraftInput.extend({
  version: versionField('get_reference_article'),
})
const ReferenceArticleRow = z.object({
  key: LearnKey,
  draft: LearnReferenceContent,
  published: LearnReferenceContent.nullable(),
  version: versionOf,
})
const PlacementRef = SiteRef.extend({
  courseSlug: LearnKey.describe('Адрес курса (slug из list_courses)'),
})
const SavePlacementDraftInput = PlacementRef.extend({
  placement: LearnPlacementDraft,
  version: optionalVersion,
})
const SavePlacementDraftTool = SavePlacementDraftInput.extend({
  version: versionField('get_placement'),
})
const CreateUnitDraftInput = LearnCourseRef.extend(LearnCreateUnit.shape)
const CreateLessonDraftInput = LearnCourseRef.extend(LearnCreateLesson.shape).extend({
  unitId: LearnKey.describe('Ключ юнита из get_course'),
})

const CourseDraftRow = z.object({
  slug: LearnKey,
  draft: LearnCourseContent,
  published: LearnCourseContent.nullable(),
})
const CourseDraftOutline = CourseDraftRow.extend({
  units: z.array(
    z.object({
      key: LearnKey,
      draft: LearnUnitContent,
      published: LearnUnitContent.nullable(),
      access: LearnAccess,
      draftAccess: LearnAccess.nullable(),
      lessons: z.array(z.object({ id: LearnKey, title: z.string(), published: z.boolean() })),
    }),
  ),
})
const LessonDraftRow = z.object({
  key: LearnKey,
  unitKey: LearnKey,
  draft: LearnLessonContent,
  published: LearnLessonContent.nullable(),
  draftRevision: LearnDraftRevision.optional().catch(undefined),
})
const PlacementDraftRow = z.object({
  draft: LearnPlacementDraft.shape.questions,
  published: LearnPlacementBank.nullable(),
  version: versionOf,
})

const placementRules = [
  'У каждого вопроса уникальный id и уровень A1–C2.',
  'В skill укажи grammar (грамматика), vocabulary (лексика),',
  'reading (чтение с passage) или listening (аудирование с текстом для озвучки в audio).',
  'В options 3–4 разных варианта, answer — индекс единственного верного варианта с нуля.',
  'Тест подбирает сложность по ответам и оценивает уровни навыков с учётом сложности вопросов.',
  'Пропуск учитывается как неверный ответ.',
].join(' ')
const placementExample = JSON.stringify({
  courseSlug: 'english',
  placement: {
    questions: [
      {
        id: 'be-1',
        skill: 'grammar',
        level: 'A1',
        prompt: 'I ___ ready.',
        options: ['am', 'is', 'are'],
        answer: 0,
      },
    ],
  },
} satisfies z.input<typeof SavePlacementDraftInput>)

function lessonBlockCatalog() {
  return {
    blocks: [
      ...(Object.keys(learnBlockCatalog) as (keyof typeof learnBlockCatalog)[]).map((type) => ({
        type,
        ...learnBlockCatalog[type],
        props: z.toJSONSchema(learnBlockTypes[type].shape.props, { io: 'input' }),
      })),
      {
        type: 'exercise',
        title: 'Упражнение',
        description: 'Выбери тип из exercises и передай его поля в props вместе с type и id.',
        props: z.toJSONSchema(learnBlockTypes.exercise.shape.props, { io: 'input' }),
      },
    ],
    exercises: (Object.keys(learnExerciseCatalog) as (keyof typeof learnExerciseCatalog)[]).map(
      (type) => ({
        type,
        ...learnExerciseCatalog[type],
        props: z.toJSONSchema(learnExerciseTypes[type], { io: 'input' }),
      }),
    ),
    rules: [
      'Порядок блоков сохраняется. У каждого блока свой id: строчные латинские буквы, цифры и дефисы.',
      'У упражнения свой props.id, уникальный в уроке. При правке сохраняй ключи существующих упражнений для истории ответов.',
      'Выбирай упражнения из наборов exerciseSets курса. Правила с несколькими полями проверяет API, а ошибки приходят с путями к полям.',
    ],
  }
}

const RecordTypeRef = SiteRef.extend({
  type: RecordTypeKey.describe('Ключ типа записей из list_record_types, например uslugi'),
})
const RecordRef = SiteRef.extend({ id: Uuid().describe('Id записи из list_records') })

/**
 * Запись целиком: правка существующей — id и updatedAt, новая — type и slug. Значения проверяет API
 * по полям типа: здесь их ещё не знают
 */
export const SaveRecordDraftInput = SiteRef.extend({
  id: Uuid().optional().describe('Id записи, которую правишь. Для новой не передавай'),
  type: RecordTypeKey.optional().describe('Только для новой записи: ключ типа'),
  slug: PageSegment.optional().describe(
    'Только для новой записи: её часть адреса, латиница, цифры и дефис. Полный адрес — раздел типа и она',
  ),
  title: PageTitle.describe('Название записи: заголовок её страницы и карточки'),
  content: RecordContent.describe(
    'values — значения по ключам полей типа (схема — values в list_record_types), seo — как у страницы',
  ),
  updatedAt: PageDraftVersion.optional().describe(
    'Версия черновика: updatedAt из get_record или из ответа прошлого save_record_draft. Обязательна при правке',
  ),
})
type SaveRecordDraftInput = z.output<typeof SaveRecordDraftInput>

/** Тип из ответа API — то, что нужно, чтобы заполнить запись. Незнакомый вид поля пропускается */
const RecordTypeRow = z.object({
  key: z.string(),
  title: z.string(),
  section: z.object({ slug: z.string(), title: z.string(), published: z.boolean() }).nullable(),
  ownPages: z.boolean(),
  pagesLive: z.boolean(),
  records: z.number(),
  publishedRecords: z.number(),
  fields: z.array(z.unknown()).transform((fields) =>
    fields.flatMap((field) => {
      const parsed = RecordFieldDef.safeParse(field)
      return parsed.success ? [parsed.data] : []
    }),
  ),
})
const RecordRow = z.object({
  id: z.string(),
  slug: z.string(),
  address: z.string().nullable(),
  title: z.string(),
  values: z.record(z.string(), z.unknown()),
  live: z.boolean(),
  updatedAt: z.string(),
  publishedAt: z.string().nullable(),
  hasUnpublishedChanges: z.boolean(),
})

/** Состояние одним словом: draft — на сайте нет, unpublished — есть неопубликованные изменения */
const stateOf = (item: { publishedAt: string | null; hasUnpublishedChanges: boolean }) =>
  item.publishedAt === null ? 'draft' : item.hasUnpublishedChanges ? 'unpublished' : 'published'

export const SaveThemeDraftInput = SiteRef.extend({ theme: ThemeInput, version: optionalVersion })
export const SaveHeaderDraftInput = SiteRef.extend({ header: Header, version: optionalVersion })
export const SaveFooterDraftInput = SiteRef.extend({ footer: Footer, version: optionalVersion })
const SaveThemeDraftTool = SaveThemeDraftInput.extend({ version: versionField('get_theme') })
const SaveHeaderDraftTool = SaveHeaderDraftInput.extend({ version: versionField('get_header') })
const SaveFooterDraftTool = SaveFooterDraftInput.extend({
  version: versionField('get_footer (или footerVersion из get_header)'),
})

export const ListPagesInput = SiteRef.extend(PageListFilters.shape).extend({
  limit: z.number().int().min(1).max(PAGE_LIST_MAX).default(PAGE_LIST_DEFAULT),
  offset: z.number().int().min(0).max(2_147_483_647).default(0),
})

const PageListItem = z.object({
  slug: z.string(),
  title: z.string(),
  updatedAt: z.string(),
  publishedAt: z.string().nullable(),
  hasUnpublishedChanges: z.boolean(),
})

const UploadedImage = z.object({
  id: Uuid(),
  width: z.number(),
  height: z.number(),
  mimeType: z.string(),
})

const PageRef = z.object({
  // Одна установка — один сайт, и токен выпущен на него: id указывать не нужно
  siteId: Uuid()
    .optional()
    .describe('Id сайта. Не нужен: по умолчанию — сайт, на который выпущен токен'),
  // Мягкая схема, как у API: страницы со старыми адресами тоже читают и правят. Адрес новой страницы по
  // строгим правилам проверит API
  slug: ExistingPageSlug.default('index').describe(
    'Адрес страницы на сайте без крайних косых черт: латиница в нижнем регистре, цифры, дефис между ними. Главная — index. Вложенная страница — вместе с разделом: o-studii/vakansii. Раздел — тоже страница и должен уже быть, частей в адресе — до четырёх',
  ),
})
type PageRef = z.output<typeof PageRef>

// Содержимое страницы описывает та же схема, что проверяет её в API:
// нейронка видит те же правила, которыми потом проверят её работу
export const SaveDraftInput = PageRef.extend({
  title: PageTitle.describe('Заголовок страницы, его видно во вкладке'),
  content: PageContent,
  updatedAt: PageDraftVersion.nullable().optional(),
})
type SaveDraftInput = z.output<typeof SaveDraftInput>
export const SaveDraftTool = SaveDraftInput.extend({
  updatedAt: PageDraftVersion.nullable().describe(
    'Версия черновика: updatedAt из get_page или из ответа прошлого save_draft. null — только для новой страницы, которой ещё нет',
  ),
})

/** Публикация: версия черновика, который агент сохранил или прочитал сам */
export const PublishPageInput = PageRef.extend({ updatedAt: PageDraftVersion.optional() })
type PublishPageInput = z.output<typeof PublishPageInput>
const PublishPageTool = PageRef.extend({
  updatedAt: PageDraftVersion.describe(
    'Версия черновика, который ты сохранил или прочитал: updatedAt из ответа save_draft или get_page',
  ),
})

/** Встроенные блоки с появлением при прокрутке — из схем, чтобы правило не отставало от блоков */
export const revealBlockTypes: string[] = blocks
  .filter((block) => 'reveal' in block.props.shape)
  .map((block) => block.type)

const rules = [
  'Страница — это { blocks: [...] }, не больше 50 блоков.',
  'У каждого блока уникальный id: латиница, цифры, _ и -. Он же якорь: кнопка с href "#contact" ведёт к блоку с id "contact".',
  'Главный заголовок страницы (h1) получает первый видимый блок hero (или свой блок с <h1> в шаблоне, если он первый экран), поэтому начинай страницу с него. Скрытые блоки не участвуют в выборе h1.',
  'Ссылки только https://, http://, /, #, mailto: и tel:.',
  'Лишних полей быть не должно: используй только поля из схем блоков.',
  'Картинка — { mediaId, alt }: mediaId из медиатеки этого сайта (её пополняют в админке), alt обязателен — коротко, что на картинке. Картинка, которая только украшает (фон, портрет рядом с именем), — { mediaId, alt: "", decorative: true }: на сайте у неё пустой alt, диктор её пропустит. Чужой или выдуманный mediaId API не примет. hero в вариантах split («С картинкой», картинка сбоку) и cover («На фото», фото на весь блок, прозрачная шапка ложится на него) без картинки не пройдёт, в других вариантах картинки быть не должно. SVG из медиатеки (mimeType image/svg+xml) — только для логотипа и иконки сайта и для логотипов клиентов (clients, поле logo — { mediaId } без alt): в остальные картинки блоков и seo.image его ставить нельзя.',
  'Видео (video) — ссылка url на ролик YouTube, Rutube или VK Видео (из адресной строки или «Поделиться»; другие адреса не пройдут), title обязателен, caption и cover — необязательны. cover — своя обложка { mediaId, alt }, лучше 16:9: без неё на странице заглушка в цветах сайта, обложку площадки страница не грузит. Плеер включается по клику, без JavaScript — ссылка на ролик.',
  'Форма заявки (form): у каждого поля уникальный ключ name (латиница, цифры, _; website и consent заняты), тип из списка, у select — варианты options. policyUrl — ссылка на политику конфиденциальности, обязательна; consentUrl — ссылка на текст согласия на обработку персональных данных (/consent), необязательна, но с 2025 года согласие — отдельный документ. Способ связи: у вариантов select необязательный contact (telegram, vk, phone, email — вид связи), а у поля type text — contactBy: name этого select; тогда контакт проверяется по выбранному способу (ник Telegram, телефон, почта), а не принимается любым. contactBy без select, где у вариантов указан contact, форма не сохранит. Форма работает без JavaScript, заявки видны только в админке: через MCP их не прочитать (персональные данные).',
  'Текст (text) — заголовок и текст с лёгкой разметкой: пустая строка — новый абзац, строка с «- » — пункт списка, с «## » — подзаголовок. HTML не работает, он покажется как текст.',
  'category у блока — раздел каталога: «Начало страницы» ставь первым, «Связь» (форма) — ближе к концу. Обычный порядок лендинга: hero, text-image или features, stats, steps, pricing, gallery, reviews, clients, team, faq, cta или form, contacts.',
  'Не выдумывай факты: числа, цены, сроки, гарантии и отзывы бери из брифа. Если их нет — оставь заглушку в квадратных скобках, как в example («[12]», «от [цена] ₽/м²»), чтобы человек заменил её.',
  'text-image — текст с той же разметкой, что у text, и необязательная картинка слева или справа (imagePosition). stats — 2–4 факта { value, label }, value короткий: «12», «3 года». steps — 3–6 шагов. pricing — 2–4 тарифа, featured: true — не больше чем у одного. faq — 1–20 вопросов { question, answer }; вопросы страницы уходят и в разметку FAQPage для поисковиков.',
  'gallery — 1–24 фото { image, caption }, image необязателен (без него — пустая плашка до замены). reviews — 1–12 отзывов { quote, name, caption, photo }: только настоящие отзывы из брифа, иначе заглушки. clients — 2–24 клиента { name, logo }, name — название компании, оно же alt логотипа. team — 1–24 человека { name, role, photo }. contacts — телефон (phone), почта (email), адрес (address), часы (hours) строками, хотя бы одно из phone, email, address; карта — mapService (yandex или 2gis) и необязательные coordinates «широта, долгота», ссылку «Открыть на карте» блок строит сам, чужую карту не встраивает. markup: true добавляет разметку организации из настроек «SEO → Организация» — ставь, только если человек об этом просил.',
  `SEO страницы — необязательное поле seo рядом с blocks: { title, description, shareTitle, shareDescription, image, imageAlt, canonical, noindex }, все поля необязательны. Без title заголовок во вкладке и в поиске собирается по шаблону сайта из заголовка страницы; title пишется целиком, шаблон к нему не добавляется — лучше ${SEO_TITLE_RANGE.min}–${SEO_TITLE_RANGE.max} символов. description — 1–2 предложения о том, что на странице, ${SEO_DESCRIPTION_RANGE.min}–${SEO_DESCRIPTION_RANGE.max} символов (без него берётся описание сайта).`,
  'seo.shareTitle и seo.shareDescription — заголовок и описание для превью ссылки в мессенджерах и соцсетях (og:title, og:description), если они должны отличаться от поисковых: короче и живее; пусто — title и description. seo.imageAlt — что на картинке для соцсетей (og:image:alt), коротко, для незрячих.',
  'seo.image — { mediaId } картинки для соцсетей из медиатеки, лучше 1200 × 630; без неё — картинка сайта, а если нет и её — карточка из заголовка страницы. seo.canonical — путь на этом сайте (/ceny/) или https://…, только если страница копирует другую; иначе не задавай. noindex: true скрывает страницу от поисковиков — только для служебных страниц («Спасибо», политика). Страница-окно (content.window) скрыта от поисковиков и без noindex; noindex: false открывает её поиску.',
  `Адрес новой страницы — короткий, 2–4 слова, не длиннее ${SLUG_RECOMMENDED_MAX} символов. У картинок в блоках alt описывает, что на картинке, а не имя файла.`,
  'get_page и save_draft возвращают seoChecks — советы по SEO черновика (warning — стоит поправить, problem — важно). Публиковать они не мешают, но поправь их, если можешь.',
  'Страница с адресом 404 — служебная: её показывают на адресах, где страницы нет. Делай её из блоков, как обычную, с кнопкой на главную.',
  'Окно: необязательное поле window рядом с blocks — { title, width: "narrow" | "medium" | "wide", surface: "background" | "surface", closeOnBackdrop } — делает страницу окном (например, страница /zapis/ с формой заявки): кнопка с window: true (button у hero, cta, pricing, text-image) открывает её поверх текущей страницы, без JavaScript и Ctrl-кликом — обычный переход на неё. title — заголовок окна (до 80 символов), closeOnBackdrop: false — не закрывать кликом мимо окна (длинная форма). Ставь window: true у кнопки, только если страница по ссылке — окно; на внешнюю ссылку окно не открыть. Главная (index) и страница 404 окном быть не могут: API не сохранит у них window.',
  `Анимации встроенных блоков — только если человек просил: reveal: "up" или "fade" у ${revealBlockTypes.join(', ')} — карточки появляются при прокрутке; smooth: true у faq — ответы раскрываются плавно. Без JavaScript и при «уменьшить движение» в системе всё видно сразу.`,
  'Список записей (record-list) — карточки или строки услуг, работ и других записей: source "type" и recordType — ключ из list_record_types, pick "manual" и records — выбранные вручную id. source "relation" работает только в шаблоне страницы записи. Содержимое карточек правят в самих записях (save_record_draft).',
  'save_draft сохраняет черновик. На сайт он попадает только после publish_page.',
  'У любого блока страницы рядом с id, type и props есть необязательный hidden: true — скрыть на сайте, false или отсутствие — показать. Содержимое и порядок сохраняются; скрытый блок не выводится в предпросмотре и на сайте, не служит якорем меню. Изменение попадёт на сайт после publish_page и останется в истории.',
  'Свои блоки установки (custom: true, тип custom:<ключ>) ставятся на страницу так же: { id, type: "custom:tariffs", props } по их схеме props. Их сделал разработчик студии под этот сайт — бери их, если они подходят по смыслу. Новый блок можно предложить черновиком определения (list_custom_blocks, save_custom_block_draft, check_custom_block) — если владелец включил токену это право; публикует определение только человек в админке, и до этого блока на страницах нет.',
  'Шапка, меню и подвал — одни на весь сайт, их черновики доступны с правом «Черновики темы, шапки и подвала» (save_header_draft, save_footer_draft), публикует и откатывает человек в админке. Пункты меню ведут на страницу или блок по его id — не меняй id блоков, на которые ссылается меню, и не удаляй такие блоки без просьбы человека: пункт перестанет вести к разделу. Пункт или кнопка с url ведут на другой сайт, телефон или почту (href в get_header). hideHeader: true рядом с blocks скрывает шапку на этой странице, hideFooter: true — подвал (ссылки на документы остаются) — только для промо-страницы и если человек об этом просил. shortHeader: true — короткая шапка (логотип и «← На главную» вместо меню и кнопки) для служебной страницы: «Спасибо», документа, страницы 404 — ставь, если человек просил или делаешь такую страницу. Черновик подвала сохраняет save_footer_draft; публикует человек в админке. Сохраняя черновик, передавай hideHeader, shortHeader, hideFooter, seo и window, если они уже были: без них поле пропадёт (а страница-окно станет обычной страницей).',
]

/** Как заполнять записи: приходит вместе с типами */
const recordRules = [
  'Название записи — отдельно (title), среди полей его нет. Значения — по ключам полей (name), пустое необязательное поле не передавай.',
  'Поле-связь (relation) — список id записей другого типа (recordType): их даёт list_records. Выдуманный id API не примет.',
  'inCard — поле видно в карточке списка, highlight — выделено, required — без него запись не опубликовать (черновик сохранится).',
  'Картинка — { mediaId, alt } из медиатеки, как в блоках. Список с фотографиями — массив { image: { mediaId, alt } } по схеме поля.',
  'Не выдумывай факты: цены, сроки и работы бери из брифа, иначе оставь заглушку в квадратных скобках.',
  'Список записей на странице — блок record-list: source "type", recordType — ключ типа. Страницу одной записи отдельно не создают: она строится из шаблона, который человек правит в админке.',
]

/**
 * Свои блоки из GET /api/sites/:siteId/custom-blocks — только опубликованные определения. Каждое
 * читается схемой: установка новее MCP могла добавить вид поля, и такой блок просто не попадёт в
 * каталог, а не сломает его
 */
const CustomBlocksView = z.object({
  blocks: z.array(z.object({ published: z.unknown() })).catch([]),
})

const publishedCustomBlocks = (body: unknown) =>
  CustomBlocksView.parse(body).blocks.flatMap((block) => {
    const definition = CustomBlockDraft.safeParse(block.published)
    return definition.success ? [definition.data] : []
  })

/** Определение своего блока, как его сохраняет нейронка: та же схема, что у API (ключ — внутри) */
export const SaveCustomBlockInput = z.object({
  definition: CustomBlockDraft,
  version: optionalVersion,
})
export type SaveCustomBlockInput = z.output<typeof SaveCustomBlockInput>
const SaveCustomBlockTool = SaveCustomBlockInput.extend({
  version: versionField('get_custom_block (list_custom_blocks)'),
})

export const CustomBlockRef = z.object({
  key: CustomBlockKey.describe('Ключ своего блока: латиница, цифры, дефис (tariffs)'),
})
export type CustomBlockRef = z.output<typeof CustomBlockRef>

/**
 * Проверка блока: либо ключ (проверяется сохранённый черновик), либо определение целиком (ещё не
 * сохранённое). data — свои данные блока вместо примера, чтобы увидеть длинные и пустые значения
 */
export const CheckCustomBlockInput = z
  .object({
    key: CustomBlockKey.optional().describe('Ключ: проверить сохранённый черновик'),
    definition: CustomBlockDraft.optional().describe('Определение целиком: проверить не сохраняя'),
    data: z
      .record(z.string(), z.unknown())
      .optional()
      .describe('Данные блока вместо примера: те же поля, что у props на странице'),
  })
  .refine((input) => (input.key === undefined) !== (input.definition === undefined), {
    message: 'Нужно одно из двух: key (черновик) или definition (определение целиком)',
  })
export type CheckCustomBlockInput = z.output<typeof CheckCustomBlockInput>

/**
 * Определения из ответа API читаются схемой по одному: установка новее MCP могла добавить вид
 * поля, и такой блок отдаётся без определения, а не ломает весь список
 */
const CustomBlockViews = z.object({
  blocks: z
    .array(
      z.object({
        key: z.string(),
        draft: z.unknown(),
        published: z.unknown(),
        unpublished: z.boolean().catch(false),
        version: versionOf,
      }),
    )
    .catch([]),
})

const CustomBlockDetail = z.object({
  draft: z.unknown(),
  published: z.unknown(),
  unpublished: z.boolean().catch(false),
  problems: z.array(z.unknown()).catch([]),
  usage: z.array(z.unknown()).catch([]),
  version: versionOf,
})

const CheckResult = z.object({
  problems: z.array(
    z.object({
      part: z.enum(['template', 'css', 'example', 'fields', 'script']),
      level: z.enum(['error', 'warning']),
      message: z.string(),
      line: z.number().optional(),
      path: z.string().optional(),
    }),
  ),
  html: z.string().nullable(),
  css: z.string(),
})

/** Скрипт сайта, как его сохраняет нейронка: код и домены для CSP — та же схема, что у API */
export const SaveSiteScriptInput = z.object({ script: SiteScript, version: optionalVersion })
export type SaveSiteScriptInput = z.output<typeof SaveSiteScriptInput>
const SaveSiteScriptTool = SaveSiteScriptInput.extend({ version: versionField('get_site_script') })

/** Скрипт сайта из ответа API: незнакомое поле не ломает разбор */
const SiteScriptState = z.object({
  draft: z.unknown(),
  published: z.unknown(),
  unpublished: z.boolean().catch(false),
  problems: z.array(z.unknown()).catch([]),
  version: versionOf,
})

const WHO_PUBLISHES_SCRIPT =
  'Публикует скрипт сайта только человек: в админке «Скрипт сайта» → «Опубликовать». Токен публиковать не может.'

/** Ответ сохранения существующего блока: чем это грозит правкам человека */
const DRAFT_REPLACED_NOTE =
  'Прежний черновик заменён целиком, истории черновиков нет. Если ты не читал черновик перед сохранением (list_custom_blocks), в нём могли быть правки человека — предупреди его, что они могли пропасть. Если правил только ты, ничего говорить не нужно'

const WHO_PUBLISHES =
  'Публикует определение человек: «Свои блоки» → блок → «Опубликовать». До этого блок нельзя ставить на страницу (type "custom:<ключ>"): save_draft страницы проверяет её по опубликованным определениям.'

/**
 * Каталог блоков для нейронки: те же Zod-схемы, что в API, но в виде JSON Schema. Свои блоки
 * установки (custom) — после встроенных: схема полей строится из их определения так же, как в API
 */
export function blockCatalog(custom: readonly CustomBlockDraft[] = []) {
  return {
    rules,
    blocks: [
      // Блоки с полями записи стоят только в шаблоне её страницы, а его через MCP не правят
      ...blocks
        .filter((block) => !isRecordTemplateBlock(block.type))
        .map((block) => ({
          type: block.type as string,
          title: block.title,
          description: block.description,
          category: BLOCK_CATEGORIES[block.category],
          custom: false,
          props: z.toJSONSchema(block.props, { io: 'input' }),
          example: block.example as unknown,
        })),
      ...custom.map((block) => ({
        type: customBlockType(block.key),
        title: block.title,
        description: block.description,
        category: BLOCK_CATEGORIES[block.category],
        custom: true,
        props: z.toJSONSchema(customBlockProps(block.fields), { io: 'input' }),
        example: block.example,
      })),
    ],
  }
}

const createTokenHint =
  'Попроси владельца выпустить токен в админке (Разработка → Доступ для ИИ) или выпусти его ' +
  'командой pnpm token:create --name mcp и положи строку CMS_API_TOKEN=… в apps/mcp/.env ' +
  '(или в env сервера averra в .mcp.json). Потом перезапусти MCP-сервер'

export const missingTokenMessage = `Нужен токен API: без него MCP не пускают в Averra CMS. ${createTokenHint}`

/** Что делать агенту, когда черновик изменили после того, как он его прочитал */
export const draftChangedHint = (read: string) =>
  `Черновик изменили после того, как ты его прочитал: человек в админке, другая вкладка или другой агент. Перечитай ${read}, перенеси свои правки на свежий черновик и сохрани с новой версией из ответа. Чужие правки не затирай и не сохраняй без версии`

const isDraftChanged = (status: number, body: unknown) =>
  status === 409 && ApiError.safeParse(body).data?.error.code === DRAFT_CHANGED_CODE

/**
 * Сохранение со сверкой версии: read — чем перечитать черновик (для подсказки агенту), saved —
 * проверка «в базе уже ровно мой черновик». Свой прошлый запрос мог дойти, а ответ потеряться:
 * тогда 409 — не чужая правка, и ответом служит свежий черновик
 */
type DraftCheck = { read: string; saved?: () => Promise<unknown> }

/** API на этом компьютере — идёт разработка: только тогда уместны localhost и pnpm */
const isLocalApi = (client: Api) =>
  ['localhost', '127.0.0.1', '[::1]'].includes(client.api.sites.$url().hostname)

const requestFailed = (local: boolean, cause: unknown) =>
  new Error(
    local
      ? 'API не отвечает. Запусти его: pnpm dev'
      : 'API не отвечает. Проверь адрес в CMS_API_URL и что сайт открывается',
    { cause },
  )

async function unwrapResponse(
  local: boolean,
  request: () => Promise<ClientResponse<unknown>>,
  draft?: DraftCheck,
) {
  let res: ClientResponse<unknown>
  try {
    res = await request()
  } catch (cause) {
    throw requestFailed(local, cause)
  }
  // Прокси перед выключенным API отвечает своей страницей или пустым телом — не JSON
  const body: unknown = await res.json().catch(() => undefined)
  if (res.status === 401) {
    throw new Error(`API не принял токен: он отозван или неверный. ${createTokenHint}`)
  }
  if (body === undefined) {
    throw new Error(
      `API ответил ${res.status} без JSON: установка недоступна или перезапускается. Повтори позже`,
    )
  }
  if (draft && isDraftChanged(res.status, body)) {
    const saved = await draft.saved?.().catch(() => undefined)
    if (saved !== undefined) return saved
    throw new Error(`${describeApiError(res.status, body)}\n${draftChangedHint(draft.read)}`)
  }
  if (!res.ok) throw new Error(describeApiError(res.status, body))
  return body
}

/**
 * Установки старше сверки версий (до 0.16) отвечают 400 на незнакомое поле версии в теле: схема
 * там строгая. Тогда запрос повторяется без поля, а ответ инструмента честно говорит: сверки нет.
 * Версия в адресе (?version=) такого не требует: лишний параметр старые установки пропускают
 */
async function withVersionFallback(
  local: boolean,
  name: string,
  withVersion: () => Promise<ClientResponse<unknown>>,
  without: () => Promise<ClientResponse<unknown>>,
) {
  const first = await withVersion().catch((cause: unknown) => {
    throw requestFailed(local, cause)
  })
  if (first.status !== 400) return { response: first, checked: true }
  const body: unknown = await first.clone().json()
  const issues = ApiError.safeParse(body).data?.error.issues ?? []
  if (!issues.some((issue) => issue.path === name || issue.message.includes(name))) {
    return { response: first, checked: true }
  }
  const response = await without().catch((cause: unknown) => {
    throw requestFailed(local, cause)
  })
  return { response, checked: false }
}

/** Отказ на version: null, когда у черновика версия есть: сохранение вслепую затёрло бы чужое */
export const versionRequiredMessage = (read: string) =>
  `У черновика уже есть версия: прочитай ${read} и передай version из ответа. Ничего не записано: без версии сохранение затёрло бы правки человека`

/**
 * С какой версией сохранять. version: null — «черновика нет или установка без версий»: MCP
 * перечитывает черновик, и если версия у него есть (актуальная установка), отказывает без записи.
 * Без сверки пишет, только когда get_* сам вернул version: null (установка старше 0.16).
 * undefined — вызов из кода: поверх текущего черновика, с его версией
 */
async function baseVersion(
  version: string | null | undefined,
  current: () => Promise<string | null>,
  read: string,
) {
  if (version) return version
  const now = await current()
  if (version === null && now !== null) throw new Error(versionRequiredMessage(read))
  return now ?? undefined
}

/** Пометка в ответе, когда установка старая и версию не сверила */
const NO_VERSION_CHECK =
  'Установка старше 0.16 не сверяет версию черновика: сохранено без сверки. Если человек правил черновик после твоего чтения, его правки могли пропасть — предупреди его'

/** Свежий черновик равен отправленному: проверка для DraftCheck.saved */
const sameDraft =
  (read: () => Promise<unknown>, draftOf: (fresh: unknown) => unknown, sent: unknown) =>
  async () => {
    const fresh = await read()
    return stableJson(draftOf(fresh)) === stableJson(sent) ? fresh : undefined
  }

const field = (name: string) => (value: unknown) =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[name] : undefined

/**
 * Операции поверх API. MCP для API — обычный клиент, как админка, только входит токеном.
 * Без клиента (нет токена) каждая операция с API отвечает, как токен получить
 */
export function cmsTools(client: Api | undefined) {
  if (!client) {
    const fail = async (): Promise<never> => {
      throw new Error(missingTokenMessage)
    }
    return {
      listBlocks: async () => blockCatalog(),
      listLessonBlocks: lessonBlockCatalog,
      listCourses: fail,
      learnAudioStatus: fail,
      getCourse: fail,
      getLesson: fail,
      saveLessonDraft: fail,
      listReferenceArticles: fail,
      getReferenceArticle: fail,
      createReferenceArticleDraft: fail,
      saveReferenceArticleDraft: fail,
      getPlacement: fail,
      savePlacementDraft: fail,
      createLessonDraft: fail,
      createUnitDraft: fail,
      listSites: fail,
      listPages: fail,
      uploadImage: fail,
      getPage: fail,
      saveDraft: fail,
      listRecordTypes: fail,
      listRecords: fail,
      getRecord: fail,
      saveRecordDraft: fail,
      publishPage: fail,
      getTheme: fail,
      getHeader: fail,
      getFooter: fail,
      saveThemeDraft: fail,
      saveHeaderDraft: fail,
      saveFooterDraft: fail,
      listCustomBlocks: fail,
      getCustomBlock: fail,
      saveCustomBlockDraft: fail,
      checkCustomBlock: fail,
      getSiteScript: fail,
      listMailTemplates: fail,
      saveMailTemplateDraft: fail,
      previewMailTemplate: fail,
      saveSiteScriptDraft: fail,
    }
  }
  const local = isLocalApi(client)
  const unwrap = (request: () => Promise<ClientResponse<unknown>>, draft?: DraftCheck) =>
    unwrapResponse(local, request, draft)
  const sites = client.api.sites
  const courses = sites[':siteId'].learn.courses
  const course = courses[':slug']
  const lesson = course.lessons[':id']
  const reference = course.reference
  const article = reference[':key']
  const customBlocksApi = sites[':siteId']['custom-blocks']
  const page = sites[':siteId'].pages[':slug']
  const recordTypes = sites[':siteId']['record-types']
  const record = sites[':siteId'].records[':id']
  // SEO сайта (шаблон заголовка, описание и картинка по умолчанию, адрес) — для советов по
  // странице: GET /api/sites/:siteId отдаёт их и токену. Установка старше 3.13 seo не отдаёт —
  // тогда undefined
  const siteSeoOf = async (siteId: string): Promise<SiteSeo | undefined> => {
    const site = SiteWithSeo.safeParse(
      await unwrap(() => sites[':siteId'].$get({ param: { siteId } })),
    )
    return site.success ? site.data.seo : undefined
  }
  const ownH1Of = async (siteId: string) => {
    try {
      const body = await unwrap(() => customBlocksApi.$get({ param: { siteId } }))
      return customH1Types(publishedCustomBlocks(body))
    } catch {
      return undefined
    }
  }
  /**
   * Советы SEO по черновику — те же проверки, что в панели «SEO» редактора. Советы — добавка:
   * MCP студии ходит и в установки клиентов старее себя, и черновик к этому моменту уже сохранён.
   * Любой сбой (старый API без site.seo, незнакомый черновик после отката, API не ответил на
   * второй запрос) — не повод уронить get_page или ответить ошибкой на сохранённое: тогда
   * страница уходит без советов
   */
  const seoChecksOf = async (siteId: string, slug: string, saved: unknown) => {
    try {
      const parsed = SavedDraft.safeParse(saved)
      if (!parsed.success) return undefined
      const siteSeo = await siteSeoOf(siteId)
      if (!siteSeo) return undefined
      const { title, draft } = parsed.data
      // h1 бывает у своего блока: без его определений совет «нет h1» был бы ложным. Определения
      // читаем, только если на странице есть свои блоки; не прочитались — совет по встроенным
      const ownH1 = draft.blocks.some((block) => isCustomBlockType(block.type))
        ? await ownH1Of(siteId)
        : undefined
      const checks = pageSeoChecks(
        { slug, title, blocks: draft.blocks, seo: draft.seo, window: draft.window },
        siteSeo,
        ownH1 ? { ownH1 } : {},
      )
      return seoAdvice(checks).map(({ level, title, advice }) => ({ level, title, advice }))
    } catch {
      return undefined
    }
  }
  // Сайт токена (GET /api/site) — один раз на сервер: токен выпущен на один сайт и не меняется
  let tokenSite: Promise<string> | undefined
  const siteOf = (siteId: string | undefined) => {
    if (siteId) return Promise.resolve(siteId)
    tokenSite ??= unwrap(() => client.api.site.$get()).then(
      (site) => z.object({ id: z.string() }).parse(site).id,
    )
    // Сбой (API не отвечает) не запоминается: следующий вызов спросит снова
    tokenSite.catch(() => {
      tokenSite = undefined
    })
    return tokenSite
  }
  return {
    listLessonBlocks: lessonBlockCatalog,
    learnAudioStatus: async ({ siteId }: SiteRef) => {
      const param = { siteId: await siteOf(siteId) }
      return LearnAudioStatus.parse(
        await unwrap(() => sites[':siteId'].learn.audio.$get({ param })),
      )
    },
    listCourses: async ({ siteId }: SiteRef) => {
      const param = { siteId: await siteOf(siteId) }
      const rows = z.array(CourseDraftRow).parse(await unwrap(() => courses.$get({ param })))
      return rows.map(({ slug, draft, published }) => ({
        slug,
        title: draft.title,
        description: draft.description,
        ...(draft.category && { category: draft.category }),
        exerciseSets: draft.exerciseSets,
        ...(draft.coverMediaId !== undefined && { coverMediaId: draft.coverMediaId }),
        published: published !== null,
      }))
    },
    getCourse: async ({ siteId, slug }: z.output<typeof LearnCourseRef>) => {
      const param = { siteId: await siteOf(siteId), slug }
      const { draft, published, units } = CourseDraftOutline.parse(
        await unwrap(() => course.$get({ param })),
      )
      return {
        slug,
        ...draft,
        published: published !== null,
        units: units.map((unit) => ({
          id: unit.key,
          ...unit.draft,
          access: unit.draftAccess ?? unit.access,
          published: unit.published !== null,
          lessons: unit.lessons,
        })),
      }
    },
    getLesson: async ({ siteId, slug, lessonId }: z.output<typeof LearnLessonRef>) => {
      const param = { siteId: await siteOf(siteId), slug, id: lessonId }
      const { key, unitKey, draft, published, draftRevision } = LessonDraftRow.parse(
        await unwrap(() => lesson.$get({ param })),
      )
      // revision — версия черновика: её передают в save_lesson_draft
      return { slug, id: key, unitId: unitKey, draft, published, revision: draftRevision ?? null }
    },
    saveLessonDraft: async ({
      siteId,
      slug,
      lessonId,
      content,
      revision,
    }: z.input<typeof SaveLessonDraftInput>) => {
      const param = { siteId: await siteOf(siteId), slug, id: lessonId }
      const read = () => unwrap(() => lesson.$get({ param }))
      // Вызов из кода без ревизии: API требует её от токена (иначе 428) — берём ревизию черновика
      const current =
        revision === undefined
          ? z.object({ draftRevision: LearnDraftRevision }).parse(await read()).draftRevision
          : revision
      const { response, checked } = await withVersionFallback(
        local,
        'revision',
        () => lesson.$put({ param, json: { content, revision: current } }),
        () => lesson.$put({ param, json: { content } }),
      )
      const saved = await unwrap(async () => response, {
        read: 'get_lesson',
        saved: sameDraft(read, field('draft'), content),
      })
      const next = z.object({ draftRevision: LearnDraftRevision }).safeParse(saved)
      return {
        slug,
        id: lessonId,
        status: 'draft',
        revision: next.success ? next.data.draftRevision : null,
        ...(revision !== undefined && !checked && { note: NO_VERSION_CHECK }),
      }
    },
    listReferenceArticles: async ({ siteId, slug }: z.output<typeof LearnCourseRef>) => {
      const param = { siteId: await siteOf(siteId), slug }
      return unwrap(() => reference.$get({ param }))
    },
    getReferenceArticle: async ({ siteId, slug, key }: z.output<typeof ReferenceArticleRef>) => {
      const param = { siteId: await siteOf(siteId), slug, key }
      return ReferenceArticleRow.parse(await unwrap(() => article.$get({ param })))
    },
    createReferenceArticleDraft: async ({
      siteId,
      slug,
      ...json
    }: z.input<typeof ReferenceArticleDraftInput>) => {
      const param = { siteId: await siteOf(siteId), slug }
      await unwrap(() => reference.$post({ param, json }))
      return { slug, key: json.key, status: 'draft' }
    },
    saveReferenceArticleDraft: async ({
      siteId,
      slug,
      key,
      content,
      version,
    }: z.input<typeof SaveReferenceArticleInput>) => {
      const param = { siteId: await siteOf(siteId), slug, key }
      const read = () => unwrap(() => article.$get({ param }))
      const base = await baseVersion(
        version,
        async () => versionOf.parse(field('version')(await read())),
        'get_reference_article',
      )
      const saved = await unwrap(
        () => article.$put({ param, query: { version: base }, json: { content } }),
        { read: 'get_reference_article', saved: sameDraft(read, field('draft'), content) },
      )
      return { slug, key, status: 'draft', version: versionOf.parse(field('version')(saved)) }
    },
    getPlacement: async ({ siteId, courseSlug }: z.output<typeof PlacementRef>) => {
      const param = { siteId: await siteOf(siteId), slug: courseSlug }
      const { draft, published, version } = PlacementDraftRow.parse(
        await unwrap(() => course.placement.$get({ param })),
      )
      return {
        courseSlug,
        draft,
        published,
        version,
        ...(!draft.length && !published && { message: 'У курса нет теста уровня' }),
      }
    },
    savePlacementDraft: async ({
      siteId,
      courseSlug,
      placement,
      version,
    }: z.input<typeof SavePlacementDraftInput>) => {
      const param = { siteId: await siteOf(siteId), slug: courseSlug }
      const read = () => unwrap(() => course.placement.$get({ param }))
      const base = await baseVersion(
        version,
        async () => {
          const res = await course.placement.$get({ param }).catch((cause: unknown) => {
            throw requestFailed(local, cause)
          })
          // Банка ещё нет — создание. Версия «пусто» в ?version=: банк, который появится между
          // чтением и записью, даст 409, а не будет затёрт
          if (res.status === 404) {
            const body: unknown = await res.clone().json()
            if (ApiError.safeParse(body).data?.error.message.includes('нет теста уровня')) {
              return null
            }
          }
          return versionOf.parse(field('version')(await unwrap(async () => res)))
        },
        'get_placement',
      )
      const saved = await unwrap(
        () =>
          course.placement.$put({
            param,
            query: { version: base ?? draftVersion(null) },
            json: placement,
          }),
        { read: 'get_placement', saved: sameDraft(read, field('draft'), placement.questions) },
      )
      return {
        courseSlug,
        status: 'draft',
        questions: placement.questions.length,
        version: versionOf.parse(field('version')(saved)),
      }
    },
    createLessonDraft: async ({
      siteId,
      slug,
      unitId,
      id,
      content,
    }: z.input<typeof CreateLessonDraftInput>) => {
      const param = { siteId: await siteOf(siteId), slug, id: unitId }
      await unwrap(() => course.units[':id'].lessons.$post({ param, json: { id, content } }))
      return { slug, unitId, id, status: 'draft' }
    },
    createUnitDraft: async ({
      siteId,
      slug,
      id,
      content,
    }: z.input<typeof CreateUnitDraftInput>) => {
      const param = { siteId: await siteOf(siteId), slug }
      await unwrap(() => course.units.$post({ param, json: { id, content } }))
      return { slug, id, status: 'draft' }
    },
    /**
     * Каталог со своими блоками сайта токена. Свои блоки — добавка: установка до них (404) или
     * сбой чтения не мешают отдать встроенные
     */
    listBlocks: async () => {
      try {
        const param = { siteId: await siteOf(undefined) }
        const body = await unwrap(() => sites[':siteId']['custom-blocks'].$get({ param }))
        // Свои виды шапки и подвала на страницу не ставятся: в каталоге блоков их нет
        return blockCatalog(publishedCustomBlocks(body).filter(isPageBlockDefinition))
      } catch {
        return blockCatalog()
      }
    },
    listSites: () => unwrap(() => sites.$get()),
    listPages: async (raw: z.input<typeof ListPagesInput>) => {
      const { siteId, q, state, limit, offset } = ListPagesInput.parse(raw)
      const param = { siteId: await siteOf(siteId) }
      const response = await sites[':siteId'].pages
        .$get({
          param,
          query: { q, state, limit: String(limit), offset: String(offset) },
        })
        .catch((cause: unknown) => {
          throw requestFailed(local, cause)
        })
      const items = z.array(PageListItem).parse(await unwrap(async () => response))
      const total = z.coerce
        .number()
        .int()
        .nonnegative()
        .parse(response.headers.get('X-Total-Count') ?? undefined)
      return {
        items: items.map((item) => ({
          ...item,
          state: stateOf(item),
        })),
        total,
        limit,
        offset,
      }
    },
    uploadImage: async (input: UploadImageInput) => {
      const file = await imageFile(input)
      const param = { siteId: await siteOf(undefined) }
      const uploaded = UploadedImage.parse(
        await unwrap(() => sites[':siteId'].media.$post({ param, form: { file } })),
      )
      return {
        mediaId: uploaded.id,
        width: uploaded.width,
        height: uploaded.height,
        mimeType: uploaded.mimeType,
        usage:
          uploaded.mimeType === SVG_MIME_TYPE
            ? 'SVG — для логотипов и иконки: { mediaId }. В обычные картинки блоков не ставится'
            : 'В картинке блока: { mediaId, alt }, alt — описание до 200 символов. В логотипе: { mediaId }. Для полей темы и SEO используйте mediaId по схеме поля; настройки меняет человек в админке',
      }
    },
    getPage: async ({ siteId, slug }: PageRef) => {
      const param = { siteId: await siteOf(siteId), slug: pageSlugParam(slug) }
      const found = await unwrap(() => page.$get({ param }))
      return { ...(found as object), seoChecks: await seoChecksOf(param.siteId, slug, found) }
    },
    /**
     * Черновик страницы. updatedAt — версия из get_page или прошлого сохранения: API сверит её и не
     * затрёт правку человека. null — новая страница: создаётся отдельным запросом, и занятый адрес
     * не превращается в тихую перезапись (и удалённая страница не воскресает)
     */
    saveDraft: async ({ siteId, slug, title, content, updatedAt }: SaveDraftInput) => {
      const param = { siteId: await siteOf(siteId), slug: pageSlugParam(slug) }
      let version = updatedAt ?? undefined
      let create = updatedAt === null
      // Вызов из кода без версии: API требует её от токена (иначе 428) — берём версию текущего
      // черновика, а страницы нет — создаём, как с null
      if (updatedAt === undefined) {
        const current = await page.$get({ param }).catch((cause: unknown) => {
          throw requestFailed(local, cause)
        })
        if (current.status === 404) create = true
        else {
          const fresh = await unwrap(async () => current)
          version = z.object({ updatedAt: PageDraftVersion }).parse(fresh).updatedAt
        }
      }
      if (create) {
        const created = await sites[':siteId'].pages
          .$post({ param: { siteId: param.siteId }, json: { slug, title, template: 'empty' } })
          .catch((cause: unknown) => {
            throw requestFailed(local, cause)
          })
        if (created.status === 409) {
          const { error } = z
            .object({ error: z.object({ message: z.string() }) })
            .parse(await created.json())
          // Нет раздела или адрес занят записью: причину и что делать говорит API
          const taken = await page.$get({ param }).catch((cause: unknown) => {
            throw requestFailed(local, cause)
          })
          if (taken.status !== 200) throw new Error(error.message)
          throw new Error(
            `Страница /${slug}/ уже есть. Прочитай её через get_page, перенеси свои правки на её черновик и сохрани с её updatedAt`,
          )
        }
        const fresh = await unwrap(async () => created)
        version = z.object({ updatedAt: PageDraftVersion }).parse(fresh).updatedAt
      }
      const read = () => unwrap(() => page.$get({ param }))
      const { response, checked } = await withVersionFallback(
        local,
        'updatedAt',
        () => page.$put({ param, json: { title, content, updatedAt: version } }),
        () => page.$put({ param, json: { title, content } }),
      )
      const saved = await unwrap(async () => response, {
        read: 'get_page',
        saved: sameDraft(
          read,
          (fresh) => ({ title: field('title')(fresh), content: field('draft')(fresh) }),
          { title, content },
        ),
      })
      return {
        updatedAt: z.string().nullable().catch(null).parse(field('updatedAt')(saved)),
        seoChecks: await seoChecksOf(param.siteId, slug, saved),
        ...(version !== undefined && !checked && { note: NO_VERSION_CHECK }),
      }
    },
    /** Типы записей со схемой значений: по ней нейронка собирает values, а API потом проверяет их */
    listRecordTypes: async ({ siteId }: SiteRef) => {
      const param = { siteId: await siteOf(siteId) }
      const types = z.array(RecordTypeRow).parse(await unwrap(() => recordTypes.$get({ param })))
      return {
        types: types.map((type) => ({
          ...type,
          values: z.toJSONSchema(recordValuesSchema(type.fields, 'draft'), { io: 'input' }),
        })),
        rules: recordRules,
      }
    },
    listRecords: async ({ siteId, type }: z.output<typeof RecordTypeRef>) => {
      const param = { siteId: await siteOf(siteId), key: type }
      const list = z
        .object({ records: z.array(RecordRow), related: z.record(z.string(), z.string()) })
        .parse(await unwrap(() => recordTypes[':key'].records.$get({ param })))
      return {
        items: list.records.map((item) => ({ ...item, state: stateOf(item) })),
        related: list.related,
      }
    },
    getRecord: async ({ siteId, id }: z.output<typeof RecordRef>) => {
      const param = { siteId: await siteOf(siteId), id }
      return unwrap(() => record.$get({ param }))
    },
    /**
     * Черновик записи. Правка — с версией из чтения: API сверит её и не затрёт правку человека. Новая
     * запись создаётся отдельным запросом: занятый адрес не превращается в тихую перезапись
     */
    saveRecordDraft: async (input: SaveRecordDraftInput) => {
      const { id, type, slug, title, content, updatedAt } = input
      const siteId = await siteOf(input.siteId)
      const view = z.object({
        id: z.string(),
        address: z.string().nullable(),
        updatedAt: z.string(),
        pageGaps: z.array(z.string()).nullable(),
      })
      if (id === undefined) {
        if (type === undefined || slug === undefined) {
          throw new Error('Для новой записи нужны type и slug, для правки — id и updatedAt')
        }
        const param = { siteId, key: type }
        const json = { slug, title, content }
        const saved = await unwrap(() => recordTypes[':key'].records.$post({ param, json }))
        return { created: true, ...view.parse(saved) }
      }
      if (type !== undefined || slug !== undefined) {
        throw new Error(
          'type и slug — только для новой записи: тип не меняется, а адрес меняет человек в админке',
        )
      }
      if (updatedAt === undefined) {
        throw new Error('Прочитай get_record и передай updatedAt из ответа. Ничего не записано')
      }
      const param = { siteId, id }
      const saved = await unwrap(
        () => record.$put({ param, json: { title, content, updatedAt } }),
        {
          read: 'get_record',
          saved: sameDraft(
            () => unwrap(() => record.$get({ param })),
            (fresh) => ({ title: field('title')(fresh), content: field('content')(fresh) }),
            { title, content },
          ),
        },
      )
      return { created: false, ...view.parse(saved) }
    },
    /**
     * Тема на сайте: цвета, шрифты (с названиями) и скругления — чтобы подбирать тексты и картинки
     * под стиль. Правку начинаем с черновика: там могут быть ещё не опубликованные правки человека
     */
    getTheme: async ({ siteId }: SiteRef) => {
      const param = { siteId: await siteOf(siteId) }
      const view = SiteThemeView.parse(await unwrap(() => sites[':siteId'].theme.$get({ param })))
      const { heading, body, accent } = view.published.fonts
      return {
        theme: view.published,
        published: view.published,
        draft: view.draft,
        fonts: {
          heading: themeFontTitles[heading],
          body: themeFontTitles[body],
          // Не выбран — на сайте работает шрифт заголовков
          ...(accent && { accent: themeFontTitles[accent] }),
        },
        unpublishedDraft: view.unpublished,
        // Версия черновика — её передают в save_theme_draft
        version: view.version,
      }
    },
    /**
     * Шапка, меню и подвал на сайте: раскладка, пункты меню с адресами (страница, блок или
     * внешняя ссылка), логотип, вид, подвал и черновики — чтобы не ломать ссылки меню правкой
     * страниц. Черновики читаем перед правкой, чтобы сохранить работу человека
     */
    getHeader: async ({ siteId }: SiteRef) => {
      const param = { siteId: await siteOf(siteId) }
      const view = SiteHeaderView.parse(await unwrap(() => sites[':siteId'].header.$get({ param })))
      const footer = SiteFooterView.parse(
        await unwrap(() => sites[':siteId'].footer.$get({ param })),
      )
      const link = <T extends Parameters<typeof headerLinkHref>[0]>(item: T) => ({
        ...item,
        href: headerLinkHref(item, view.learnMenu),
        newTab: opensNewTab(item),
      })
      const describe = (header: NonNullable<typeof view.published>) => ({
        ...header,
        layoutTitle: headerLayoutTitles[header.layout],
        menu: header.menu.map(link),
        button: header.button && link(header.button),
      })
      const describeFooter = (shown: NonNullable<typeof footer.published>) => ({
        ...shown,
        layoutTitle: footerLayoutTitles[shown.layout],
        toneTitle: footerToneTitles[shown.tone],
      })
      return {
        header: view.published && describe(view.published),
        published: view.published,
        note: view.published
          ? undefined
          : 'Шапку ещё не публиковали: на сайте её нет. Её настраивают в админке, «Шапка и подвал»',
        // Черновик возвращаем по схеме Header: вычисленные подписи и href помешали бы сохранить его
        draft: view.draft,
        learnMenuAvailable: Boolean(view.learnMenu),
        unpublishedDraft: view.unpublished,
        // Версии черновиков шапки и подвала — их передают в save_header_draft и save_footer_draft
        version: view.version,
        footer: footer.published && describeFooter(footer.published),
        // Как и draft шапки: без подписей, чтобы вернуть его в save_footer_draft
        footerDraft: footer.draft,
        unpublishedFooterDraft: footer.unpublished,
        footerVersion: footer.version,
      }
    },
    getFooter: async ({ siteId }: SiteRef) => {
      const param = { siteId: await siteOf(siteId) }
      return SiteFooterView.parse(await unwrap(() => sites[':siteId'].footer.$get({ param })))
    },
    // Версия — в адресе (?version=): старая установка её пропустит и сохранит без сверки, а
    // новая не даст затереть черновик, который изменили после чтения
    saveThemeDraft: async ({ siteId, theme, version }: z.output<typeof SaveThemeDraftInput>) => {
      const param = { siteId: await siteOf(siteId) }
      const endpoint = sites[':siteId'].theme
      const read = () => unwrap(() => endpoint.$get({ param }))
      const base = await baseVersion(
        version,
        async () => versionOf.parse(field('version')(await read())),
        'get_theme',
      )
      return SiteThemeView.parse(
        await unwrap(() => endpoint.$put({ param, query: { version: base }, json: theme }), {
          read: 'get_theme',
          saved: sameDraft(read, field('draft'), theme),
        }),
      )
    },
    saveHeaderDraft: async ({ siteId, header, version }: z.output<typeof SaveHeaderDraftInput>) => {
      const param = { siteId: await siteOf(siteId) }
      const endpoint = sites[':siteId'].header
      const read = () => unwrap(() => endpoint.$get({ param }))
      const base = await baseVersion(
        version,
        async () => versionOf.parse(field('version')(await read())),
        'get_header',
      )
      return SiteHeaderView.parse(
        await unwrap(() => endpoint.$put({ param, query: { version: base }, json: header }), {
          read: 'get_header',
          saved: sameDraft(read, field('draft'), header),
        }),
      )
    },
    saveFooterDraft: async ({ siteId, footer, version }: z.output<typeof SaveFooterDraftInput>) => {
      const param = { siteId: await siteOf(siteId) }
      const endpoint = sites[':siteId'].footer
      const read = () => unwrap(() => endpoint.$get({ param }))
      const base = await baseVersion(
        version,
        async () => versionOf.parse(field('version')(await read())),
        'get_footer',
      )
      return SiteFooterView.parse(
        await unwrap(() => endpoint.$put({ param, query: { version: base }, json: footer }), {
          read: 'get_footer',
          saved: sameDraft(read, field('draft'), footer),
        }),
      )
    },
    /**
     * Свои блоки сайта с определениями: поля, шаблон, CSS, пример. Токен с правом на черновики видит
     * и черновики, без права — только опубликованное. Вместе с инструкцией, как писать блок
     */
    listCustomBlocks: async () => {
      const param = { siteId: await siteOf(undefined) }
      const body = CustomBlockViews.parse(await unwrap(() => customBlocksApi.$get({ param })))
      return {
        rules: customBlockRules,
        blocks: body.blocks.map((view) => {
          const draft = CustomBlockDraft.safeParse(view.draft)
          const published = CustomBlockDraft.safeParse(view.published)
          const definition = draft.success ? draft.data : published.success ? published.data : null
          return {
            key: view.key,
            state: !published.success
              ? 'только черновик: на сайте блока нет'
              : view.unpublished
                ? 'опубликован, черновик новее: на сайте прежняя версия'
                : 'опубликован',
            published: published.success,
            hasUnpublishedChanges: view.unpublished,
            version: view.version,
            definition,
            note:
              definition === null
                ? 'Определение не читается этой версией MCP: обновите MCP или откройте блок в админке'
                : undefined,
          }
        }),
        who: WHO_PUBLISHES,
      }
    },

    /** Один блок: черновик, опубликованное, замечания к черновику и страницы, где блок стоит */
    getCustomBlock: async ({ key }: CustomBlockRef) => {
      const param = { siteId: await siteOf(undefined), key }
      const detail = CustomBlockDetail.parse(
        await unwrap(() => customBlocksApi[':key'].$get({ param })),
      )
      return {
        key,
        draft: detail.draft,
        published: detail.published,
        hasUnpublishedChanges: detail.unpublished,
        version: detail.version,
        problems: detail.problems,
        usage: detail.usage,
        who: WHO_PUBLISHES,
      }
    },

    /**
     * Черновик определения: нет такого ключа — блок создаётся. Опубликованное не меняется. Ответ —
     * замечания к черновику: ошибки шаблона, CSS и примера сохранению не мешают (код пишут по частям)
     */
    saveCustomBlockDraft: async ({ definition, version }: SaveCustomBlockInput) => {
      const siteId = await siteOf(undefined)
      const param = { siteId, key: definition.key }
      const put = (base?: string) =>
        customBlocksApi[':key'].$put({ param, query: { version: base }, json: definition })
      const create = () =>
        customBlocksApi.$post({
          param: { siteId },
          json: { key: definition.key, title: definition.title, placement: definition.placement },
        })
      let created = false
      let base = version ?? undefined
      if (version === null) {
        // Новый блок: заготовка — отдельным запросом, занятый ключ не перезапишется вслепую
        const res = await create().catch((cause: unknown) => {
          throw requestFailed(local, cause)
        })
        if (res.status === 409) {
          throw new Error(
            `Свой блок «${definition.key}» уже есть. Прочитай его через get_custom_block, перенеси свои правки на его черновик и сохрани с его version`,
          )
        }
        base = versionOf.parse(field('version')(await unwrap(async () => res))) ?? undefined
        created = true
      } else if (version === undefined) {
        // Вызов из кода без версии: поверх текущего черновика, а нет такого ключа — создаём блок и
        // сохраняем поверх заготовки. API без версии от токена черновик не пишет
        const current = await customBlocksApi[':key'].$get({ param }).catch((cause: unknown) => {
          throw requestFailed(local, cause)
        })
        const source = current.status === 404 ? create : async () => current
        base = versionOf.parse(field('version')(await unwrap(source))) ?? undefined
        created = current.status === 404
      }
      const res = await put(base).catch((cause: unknown) => {
        throw requestFailed(local, cause)
      })
      const read = () => unwrap(() => customBlocksApi[':key'].$get({ param }))
      const saved = CustomBlockDetail.parse(
        await unwrap(async () => res, {
          read: 'get_custom_block',
          saved: sameDraft(read, field('draft'), definition),
        }),
      )
      return {
        created,
        // Без версии прежний черновик (мог быть и от человека) заменён целиком, истории нет
        note: created || version ? undefined : DRAFT_REPLACED_NOTE,
        version: saved.version,
        problems: saved.problems,
        hasUnpublishedChanges: saved.unpublished,
        who: WHO_PUBLISHES,
      }
    },

    /**
     * Проверка без публикации: замечания по частям (шаблон, CSS, пример) и HTML, каким его увидит
     * сайт, на примере или на своих данных. По ключу берётся сохранённый черновик
     */
    checkCustomBlock: async ({ key, definition, data }: CheckCustomBlockInput) => {
      const siteId = await siteOf(undefined)
      let checked = definition
      if (key !== undefined) {
        const detail = CustomBlockDetail.parse(
          await unwrap(() => customBlocksApi[':key'].$get({ param: { siteId, key } })),
        )
        const draft = CustomBlockDraft.safeParse(detail.draft)
        if (!draft.success) throw new Error(`У блока «${key}» нет читаемого черновика`)
        checked = draft.data
      }
      if (!checked) throw new Error('Нужно одно из двух: key или definition')
      const result = CheckResult.parse(
        await unwrap(() =>
          customBlocksApi.check.$post({
            param: { siteId },
            json: { definition: checked, ...(data !== undefined && { data }) },
          }),
        ),
      )
      const errors = result.problems.filter((problem) => problem.level === 'error').length
      return {
        verdict:
          errors === 0
            ? 'Ошибок нет: блок можно отдавать человеку на публикацию'
            : `Ошибок: ${errors}. Исправь их и сохрани черновик снова`,
        ...result,
      }
    },

    /** Скрипт сайта: черновик, что на сайте, замечания к черновику */
    getSiteScript: async () => {
      const param = { siteId: await siteOf(undefined) }
      const state = SiteScriptState.parse(
        await unwrap(() => sites[':siteId'].script.$get({ param })),
      )
      return {
        draft: state.draft,
        published: state.published,
        hasUnpublishedChanges: state.unpublished,
        version: state.version,
        problems: state.problems,
        who: WHO_PUBLISHES_SCRIPT,
      }
    },

    /** Черновик скрипта сайта целиком: код и домены. На сайт не попадает до публикации человеком */
    saveSiteScriptDraft: async ({ script, version }: SaveSiteScriptInput) => {
      const param = { siteId: await siteOf(undefined) }
      const endpoint = sites[':siteId'].script
      const read = () => unwrap(() => endpoint.$get({ param }))
      const base = await baseVersion(
        version,
        async () => versionOf.parse(field('version')(await read())),
        'get_site_script',
      )
      const state = SiteScriptState.parse(
        await unwrap(() => endpoint.$put({ param, query: { version: base }, json: script }), {
          read: 'get_site_script',
          saved: sameDraft(read, field('draft'), script),
        }),
      )
      return {
        // Без версии от агента (вызов из кода или старая установка) прежний черновик заменён целиком
        note: version
          ? undefined
          : DRAFT_REPLACED_NOTE.replace('(list_custom_blocks)', '(get_site_script)'),
        version: state.version,
        problems: state.problems,
        hasUnpublishedChanges: state.unpublished,
        who: WHO_PUBLISHES_SCRIPT,
      }
    },

    listMailTemplates: async () => {
      const param = { siteId: await siteOf(undefined) }
      return unwrap(() => sites[':siteId']['mail-templates'].$get({ param }))
    },
    saveMailTemplateDraft: async ({
      template,
      version,
      ...text
    }: z.infer<typeof SaveMailTemplateInput>) => {
      const param = { siteId: await siteOf(undefined), template }
      const endpoint = sites[':siteId']['mail-templates']
      // Черновик письма — в списке шаблонов: другого чтения у одного письма нет
      const read = async () => {
        const list = await unwrap(() => endpoint.$get({ param: { siteId: param.siteId } }))
        return Array.isArray(list) ? list.find((item) => field('id')(item) === template) : undefined
      }
      const base = await baseVersion(
        version,
        async () => versionOf.parse(field('version')(await read())),
        'list_mail_templates',
      )
      const saved = await unwrap(
        () =>
          endpoint[':template'].draft.$put({
            param,
            query: { version: base },
            json: text,
          }),
        { read: 'list_mail_templates', saved: sameDraft(read, field('draft'), text) },
      )
      return {
        result: 'Черновик сохранён',
        version: versionOf.parse(field('version')(saved)),
        who: 'Проверьте и опубликуйте письмо в админке: Уведомления → Письма. Публикует человек.',
      }
    },
    previewMailTemplate: async ({ template, ...text }: z.infer<typeof MailTemplateInput>) => {
      const param = { siteId: await siteOf(undefined), template }
      return unwrap(() =>
        sites[':siteId']['mail-templates'][':template'].preview.$post({ param, json: text }),
      )
    },
    /** Публикация того черновика, который агент сохранил или прочитал сам (updatedAt) */
    publishPage: async ({ siteId, slug, updatedAt }: PublishPageInput) => {
      const param = { siteId: await siteOf(siteId), slug: pageSlugParam(slug) }
      return unwrap(() => page.publish.$post({ param, json: { updatedAt } }), {
        read: 'get_page',
      })
    },
  }
}

// Список писем зависит от установки (обучение, версия) — его отдаёт list_mail_templates, а
// неизвестный id отклонит API. Здесь только форма: id уходит в адрес запроса
export const MailTemplateInput = MailTemplateText.extend({
  template: z
    .string()
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'id письма из list_mail_templates: латиница, цифры и дефисы')
    .describe('id письма из list_mail_templates'),
})
const SaveMailTemplateInput = MailTemplateInput.extend({ version: optionalVersion })
const SaveMailTemplateTool = MailTemplateInput.extend({
  version: versionField('list_mail_templates (у этого письма)'),
})

const asText = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
})

export function registerTools(server: McpServer, api: Api | undefined) {
  const tools = cmsTools(api)
  server.registerTool(
    'learn_audio_status',
    {
      title: 'Состояние озвучки курсов',
      description: 'Покрытие опубликованных курсов, число фраз в очереди, голос и скорость Kokoro.',
      inputSchema: SiteRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.learnAudioStatus(args)),
  )
  server.registerTool(
    'list_courses',
    {
      title: 'Список курсов',
      description:
        'Адреса, названия, описания, категории, обложки (coverMediaId) и наборы упражнений курсов сайта токена. Курсы доступны, когда включён Averra Learn.',
      inputSchema: SiteRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.listCourses(args)),
  )
  server.registerTool(
    'get_course',
    {
      title: 'Оглавление курса',
      description:
        'Курс по slug: настройки черновика, включая категорию и обложку (coverMediaId), юниты и уроки по порядку, ключи и признак публикации.',
      inputSchema: LearnCourseRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.getCourse(args)),
  )
  server.registerTool(
    'get_lesson',
    {
      title: 'Урок курса',
      description:
        'Черновик, опубликованная версия и revision (версия черновика) одного урока по slug курса и lessonId. Для правок используй draft и передай revision в save_lesson_draft.',
      inputSchema: LearnLessonRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.getLesson(args)),
  )
  server.registerTool(
    'get_placement',
    {
      title: 'Банк вопросов теста уровня',
      description: [
        'Возвращает черновик (draft), опубликованный банк (published, null до публикации) и version — версию черновика.',
        'Для правок используй draft и передай version в save_placement_draft.',
        placementRules,
      ].join(' '),
      inputSchema: PlacementRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.getPlacement(args)),
  )
  server.registerTool(
    'list_reference_articles',
    {
      title: 'Статьи справочника',
      description: 'Список статей курса по slug. Возвращает ключ, уровень, название и статус.',
      inputSchema: LearnCourseRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.listReferenceArticles(args)),
  )
  server.registerTool(
    'get_reference_article',
    {
      title: 'Статья справочника',
      description:
        'Читает черновик, опубликованную версию статьи и version — версию черновика. Для правок используй draft и передай version в save_reference_article_draft.',
      inputSchema: ReferenceArticleRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.getReferenceArticle(args)),
  )
  server.registerTool(
    'create_reference_article_draft',
    {
      title: 'Создать черновик статьи',
      description:
        'Добавляет черновик статьи к курсу. Ключ входит в публичный адрес и должен быть уникальным на сайте.',
      inputSchema: ReferenceArticleDraftInput,
      annotations: { destructiveHint: false },
    },
    async (args) => asText(await tools.createReferenceArticleDraft(args)),
  )
  server.registerTool(
    'save_reference_article_draft',
    {
      title: 'Сохранить черновик статьи',
      description:
        'Заменяет черновик статьи целиком. Сначала прочитай get_reference_article. Передай version из чтения: черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки. Публикует человек в админке.',
      inputSchema: SaveReferenceArticleTool,
      annotations: { idempotentHint: true },
    },
    async (args) => asText(await tools.saveReferenceArticleDraft(args)),
  )
  server.registerTool(
    'save_placement_draft',
    {
      title: 'Сохранить черновик теста уровня',
      description: [
        'Заменяет черновик банка целиком. Сначала прочитай get_placement. Передай version из чтения: черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки.',
        'Сохрани ключи и вопросы вне задания. Пустой список очищает черновик.',
        'Публикует человек вместе с курсом.',
        placementRules,
        `Пример одного вопроса в запросе — ${placementExample}`,
      ].join(' '),
      inputSchema: SavePlacementDraftTool,
      annotations: { idempotentHint: true },
    },
    async (args) => asText(await tools.savePlacementDraft(args)),
  )
  server.registerTool(
    'list_lesson_blocks',
    {
      title: 'Блоки и упражнения урока',
      description:
        'Названия, назначение, наборы упражнений и JSON Schema полей. Каталог доступен без токена.',
      annotations: { readOnlyHint: true },
    },
    async () => asText(tools.listLessonBlocks()),
  )
  server.registerTool(
    'save_lesson_draft',
    {
      title: 'Сохранить черновик урока',
      description:
        'Заменяет черновик урока целиком. Перечитай draft (get_lesson), сохрани ключи блоков и упражнений и исправь ошибки по путям полей. Передай revision из get_lesson или ответа прошлого сохранения: черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки. Публикует человек.',
      inputSchema: SaveLessonDraftTool,
      annotations: { idempotentHint: true },
    },
    async (args) => asText(await tools.saveLessonDraft(args)),
  )
  server.registerTool(
    'create_lesson_draft',
    {
      title: 'Создать черновик урока',
      description:
        'Добавляет урок в конец юнита. Передай slug курса, unitId и новый id урока, уникальный во всём курсе. Урок наследует доступ юнита.',
      inputSchema: CreateLessonDraftInput,
      annotations: { destructiveHint: false },
    },
    async (args) => asText(await tools.createLessonDraft(args)),
  )
  server.registerTool(
    'create_unit_draft',
    {
      title: 'Создать черновик юнита',
      description:
        'Добавляет закрытый юнит в конец курса по slug. id юнита должен быть новым в курсе. Для группировки укажи существующий moduleId.',
      inputSchema: CreateUnitDraftInput,
      annotations: { destructiveHint: false },
    },
    async (args) => asText(await tools.createUnitDraft(args)),
  )
  server.registerTool(
    'list_pages',
    {
      title: 'Список страниц',
      description:
        'Страницы сайта токена без блоков: slug, заголовок, состояние и даты. q — поиск по заголовку и адресу; state: draft — без публикации, published — есть на сайте, unpublished — есть неопубликованные изменения (включая новые черновики). limit: 1–100, по умолчанию 20; offset: от 0. Право site.read.',
      inputSchema: ListPagesInput,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.listPages(args)),
  )
  server.registerTool(
    'upload_image',
    {
      title: 'Загрузить картинку',
      description:
        'Картинка в медиатеку сайта токена: ровно один источник — локальный path или base64 data вместе с fileName. JPEG, PNG, WebP, AVIF до 10 МиБ; SVG до 256 КиБ (только логотипы и иконка). Лимит API может быть ниже. URL не принимается: скачайте файл сами и передайте путь. Право media.upload есть у любого токена. Ответ: mediaId, размеры, тип и способ ссылки. Alt задаётся в блоке.',
      inputSchema: UploadImageInput,
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    async (args) => asText(await tools.uploadImage(args)),
  )
  server.registerTool(
    'list_mail_templates',
    {
      title: 'Шаблоны писем сайта',
      description:
        'Переменные, блоки, стандартный текст, черновик, его версия (version) и опубликованный текст писем сайта. Публикует человек в админке (Уведомления → Письма). Данных заявок нет. Перед правкой прочитай актуальный черновик: сохранение заменяет его целиком.',
      annotations: { readOnlyHint: true },
    },
    async () => asText(await tools.listMailTemplates()),
  )
  server.registerTool(
    'save_mail_template_draft',
    {
      title: 'Сохранить черновик письма',
      description:
        'Сохраняет черновик темы, строки-превью и текста письма сайта. Подстановки {имя}; пустая строка — абзац, > в начале — примечание, # в начале — заголовок, абзац [Текст](https://…) — кнопка, адрес https://… в тексте — ссылка. Обязательные блоки вставляй отдельным абзацем. HTML нет. Черновик заменяется целиком. Передай version из чтения: черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки. Публикует человек в админке.',
      inputSchema: SaveMailTemplateTool,
      annotations: { idempotentHint: true },
    },
    async (args) => asText(await tools.saveMailTemplateDraft(args)),
  )
  server.registerTool(
    'preview_mail_template',
    {
      title: 'Предпросмотр письма',
      description:
        'Собирает письмо сайта только на примерных данных шаблона: реальные заявки и персональные данные недоступны. Возвращает тему, HTML и текст, ничего не сохраняет. Публикует человек в админке.',
      inputSchema: MailTemplateInput,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.previewMailTemplate(args)),
  )

  server.registerTool(
    'list_blocks',
    {
      title: 'Каталог блоков',
      description:
        'Какие блоки можно ставить на страницу и какие у них поля: встроенные и свои блоки этого сайта (custom). Вызови перед тем, как собирать страницу.',
      annotations: { readOnlyHint: true },
    },
    async () => asText(await tools.listBlocks()),
  )

  server.registerTool(
    'list_sites',
    {
      title: 'Сайты',
      description:
        'Сайт, на который выпущен токен MCP: id и название. В установке сайт один, и остальным инструментам id не нужен.',
      annotations: { readOnlyHint: true },
    },
    async () => asText(await tools.listSites()),
  )

  server.registerTool(
    'get_page',
    {
      title: 'Страница',
      description:
        'Черновик и опубликованная версия страницы: SEO — в draft.seo и published.seo; советы по SEO черновика — в seoChecks. updatedAt — версия черновика: передай её в save_draft и publish_page.',
      inputSchema: PageRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.getPage(args)),
  )

  server.registerTool(
    'save_draft',
    {
      title: 'Сохранить черновик',
      description:
        'Сохраняет черновик страницы целиком: заголовок, все блоки и SEO (content.seo; в ответе get_page оно в draft.seo). У блока hidden: true скрывает его на сайте без удаления, false или отсутствие показывает. Опубликованная версия не меняется до publish_page. Передай updatedAt из get_page (null — только для новой страницы): черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки. Возвращает новый updatedAt и советы по SEO (seoChecks).',
      inputSchema: SaveDraftTool,
      annotations: { idempotentHint: true },
    },
    async (args) => {
      const { updatedAt, seoChecks, note } = await tools.saveDraft(args)
      return asText({
        result: `Черновик сохранён: ${args.content.blocks.length} блоков`,
        updatedAt,
        note,
        seoChecks,
        next: 'Изменения ещё не на сайте. Если токену разрешено публиковать — вызови publish_page с этим updatedAt, иначе скажи человеку, что черновик готов: его публикуют в админке',
      })
    },
  )

  server.registerTool(
    'list_record_types',
    {
      title: 'Типы записей',
      description:
        'Типы записей сайта — услуги, портфолио и свои: поля, раздел, сколько записей и схема значений (values). pagesLive — страницы записей открываются на сайте. rules — как заполнять записи. Вызови перед list_records и save_record_draft. Типы и их поля меняет человек в админке.',
      inputSchema: SiteRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.listRecordTypes(args)),
  )

  server.registerTool(
    'list_records',
    {
      title: 'Записи типа',
      description:
        'Записи одного типа в порядке сайта: id, название, адрес, значения полей карточки и состояние (draft — на сайте нет, unpublished — есть неопубликованные изменения, published). related — названия записей, на которые ведут связи. Значения остальных полей — в get_record.',
      inputSchema: RecordTypeRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.listRecords(args)),
  )

  server.registerTool(
    'get_record',
    {
      title: 'Запись',
      description:
        'Черновик записи (title, content) и опубликованная версия (published). updatedAt — версия черновика: передай её в save_record_draft. pageGaps — чего не хватает, чтобы страница записи открылась на сайте: record — запись не опубликована, section — раздел, template — шаблон; null — своих страниц у типа нет.',
      inputSchema: RecordRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.getRecord(args)),
  )

  server.registerTool(
    'save_record_draft',
    {
      title: 'Сохранить черновик записи',
      description:
        'Сохраняет черновик записи целиком: название, значения всех полей (content.values) и SEO (content.seo). Правка — id и updatedAt из get_record: черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки. Новая запись — type и slug вместо id. Поле, которого нет в values, станет пустым. На сайте ничего не меняется: публикует, меняет адрес и порядок человек в админке.',
      inputSchema: SaveRecordDraftInput,
      annotations: { destructiveHint: false },
    },
    async (args) => {
      const { created, ...saved } = await tools.saveRecordDraft(args)
      return asText({
        result: created ? 'Запись создана, черновик сохранён' : 'Черновик записи сохранён',
        ...saved,
        next: 'Изменения ещё не на сайте: скажи человеку, что запись готова, её публикуют в админке',
      })
    },
  )

  server.registerTool(
    'get_theme',
    {
      title: 'Тема сайта',
      description:
        'Цвета, шрифты и скругления: опубликованная тема (published и theme) и актуальный черновик (draft). Перед save_theme_draft прочитай draft и version: сохранение заменит черновик целиком. Публикует и откатывает человек в админке.',
      inputSchema: SiteRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.getTheme(args)),
  )

  server.registerTool(
    'get_header',
    {
      title: 'Шапка и меню сайта',
      description:
        'Шапка сайта, меню и подвал: раскладка, пункты меню (страница и блок, внешняя ссылка или learn), вычисленный href, новая вкладка, кнопка, логотип, поиск по сайту (search: лупа в шапке и страница /search), вид и черновики. learnMenuAvailable сообщает, доступен ли кабинет обучения. У сохранённых пунктов learn без кабинета нет href и они скрыты на сайте. Разделы подвала берут пункты из меню шапки. Свой вид — custom (ключ блока и поля; null — стандартный). Перед save_header_draft прочитай draft и version: сохраняется вся шапка. Черновик подвала и его версия (footerVersion) — тоже здесь, а отдельно — get_footer. Публикует и откатывает человек в админке.',
      inputSchema: SiteRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.getHeader(args)),
  )

  server.registerTool(
    'get_footer',
    {
      title: 'Подвал сайта',
      description:
        'Актуальный черновик (draft), опубликованный подвал (published; null — ещё не публиковали), наличие изменений (unpublished) и версия черновика (version). Контакты организации не возвращаются. Перед save_footer_draft прочитай draft: сохранение заменит его целиком.',
      inputSchema: SiteRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.getFooter(args)),
  )

  server.registerTool(
    'save_theme_draft',
    {
      title: 'Сохранить черновик темы',
      description:
        'Сохраняет только черновик темы целиком. Перед правкой прочитай draft через get_theme, чтобы сохранить правки человека. Передай version из чтения: черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки. На сайт изменения уходят после публикации человеком в админке; снимает с сайта и возвращает из истории тоже человек. Нужно право токена «Черновики темы, шапки и подвала»: владелец включает его в Разработка → Доступ для ИИ или token:grant --design-draft on. Ошибки API с путями полей возвращаются по-русски.',
      inputSchema: SaveThemeDraftTool,
      annotations: { idempotentHint: true },
    },
    async (args) => asText(await tools.saveThemeDraft(args)),
  )

  server.registerTool(
    'save_header_draft',
    {
      title: 'Сохранить черновик шапки вместе с меню',
      description:
        'Сохраняет весь черновик шапки вместе с меню. search: true — поиск по сайту (лупа в шапке и страница /search); адрес /search должен быть свободен. Не передашь search — поиск выключится. У пункта обучения укажи learn: home (кабинет), courses (каталог) или reference (справочник) вместо page, block и url. Кабинет доступен, если get_header вернул learnMenuAvailable. Перед правкой прочитай draft через get_header. Передай version из чтения: черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки. Публикует, снимает с сайта и возвращает из истории человек в админке. Нужно право токена «Черновики темы, шапки и подвала»: Разработка → Доступ для ИИ или token:grant --design-draft on. Ошибки API с путями полей возвращаются по-русски.',
      inputSchema: SaveHeaderDraftTool,
      annotations: { idempotentHint: true },
    },
    async (args) => asText(await tools.saveHeaderDraft(args)),
  )

  server.registerTool(
    'save_footer_draft',
    {
      title: 'Сохранить черновик подвала',
      description:
        'Сохраняет только черновик подвала целиком. Перед правкой прочитай draft через get_footer, чтобы сохранить правки человека. Передай version из чтения: черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки. На сайт изменения уходят после публикации человеком в админке; снимает с сайта и возвращает из истории тоже человек. Нужно право токена «Черновики темы, шапки и подвала»: владелец включает его в Разработка → Доступ для ИИ или token:grant --design-draft on. Ошибки API с путями полей возвращаются по-русски.',
      inputSchema: SaveFooterDraftTool,
      annotations: { idempotentHint: true },
    },
    async (args) => asText(await tools.saveFooterDraft(args)),
  )

  server.registerTool(
    'list_custom_blocks',
    {
      title: 'Свои блоки: определения',
      description:
        'Свои блоки этого сайта с определениями (поля, шаблон Liquid, CSS, пример) и инструкция rules — как писать свой блок: работает без JavaScript (скрипт — только улучшение), на переменных темы, доступно, на телефоне 375 px. Черновики видны, если владелец включил токену право на черновики блоков (в админке: Разработка → Доступ для ИИ); иначе — только опубликованное. Вызови перед save_custom_block_draft.',
      annotations: { readOnlyHint: true },
    },
    async () => asText(await tools.listCustomBlocks()),
  )

  server.registerTool(
    'get_custom_block',
    {
      title: 'Свой блок',
      description:
        'Черновик и опубликованная версия одного своего блока, версия черновика (version), замечания к черновику и страницы, где блок стоит. Нужно право токена на черновики блоков.',
      inputSchema: CustomBlockRef,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.getCustomBlock(args)),
  )

  server.registerTool(
    'save_custom_block_draft',
    {
      title: 'Сохранить черновик своего блока',
      description:
        'Сохраняет ЧЕРНОВИК определения своего блока целиком (создаёт блок, если ключа ещё нет): ключ, название, описание, поля, шаблон Liquid, CSS, скрипт (необязательно) и пример данных. Черновик заменяется ЦЕЛИКОМ, истории черновиков нет. Поэтому перед сохранением существующего блока прочитай актуальный черновик и его version (get_custom_block или list_custom_blocks), вноси правку в него и передай version: черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки. Для нового блока version: null. Опубликованное не меняется и на сайт не попадает: публикует блок только человек в админке. Ошибки шаблона и CSS сохранению не мешают, они вернутся в problems — исправь и сохрани снова, затем check_custom_block. Правила — list_custom_blocks.rules. Нужно право токена на черновики блоков.',
      inputSchema: SaveCustomBlockTool,
      annotations: { idempotentHint: true },
    },
    async (args) => {
      const saved = await tools.saveCustomBlockDraft(args)
      const errors = saved.problems.filter(
        (problem) => (problem as { level?: unknown }).level === 'error',
      ).length
      return asText({
        result: saved.created ? 'Блок создан, черновик сохранён' : 'Черновик сохранён',
        version: saved.version,
        note: saved.note,
        errors,
        problems: saved.problems,
        next:
          errors > 0
            ? 'Исправь ошибки и сохрани снова. Проверка с HTML — check_custom_block'
            : 'Проверь вид — check_custom_block, затем попроси человека опубликовать блок в админке',
        who: saved.who,
      })
    },
  )

  server.registerTool(
    'check_custom_block',
    {
      title: 'Проверить свой блок',
      description:
        'Проверяет шаблон, CSS и пример своего блока и показывает HTML и CSS, как их увидит сайт: на примере блока или на своих данных (data). Либо key — сохранённый черновик, либо definition — определение целиком, без сохранения. Возвращает problems: часть (template, css, example, fields, script), уровень (error блокирует публикацию, warning — совет), строка и понятный текст — исправляй по ним сам. Ничего не сохраняет и не публикует. Нужно право токена на черновики блоков.',
      inputSchema: CheckCustomBlockInput,
      annotations: { readOnlyHint: true },
    },
    async (args) => asText(await tools.checkCustomBlock(args)),
  )

  server.registerTool(
    'get_site_script',
    {
      title: 'Скрипт сайта',
      description:
        'Свой JS на всех страницах сайта и домены, которые ему разрешены в CSP: черновик, его версия (version), опубликованная версия и замечания. Нужно право токена на черновики своих блоков.',
      annotations: { readOnlyHint: true },
    },
    async () => asText(await tools.getSiteScript()),
  )

  server.registerTool(
    'save_site_script_draft',
    {
      title: 'Сохранить черновик скрипта сайта',
      description:
        'Сохраняет ЧЕРНОВИК скрипта сайта целиком: script — тело async-функции (выполняется на каждой странице после загрузки, без import), origins — домены https://…, с которых скрипт грузит код, стили, картинки, фреймы и запросы (попадут в CSP сайта). Черновик заменяется целиком — сначала прочитай его (get_site_script). Передай version из чтения: черновик, который изменили после твоего чтения, API не затрёт и ответит ошибкой — тогда перечитай и перенеси правки. На сайт не попадает: публикует человек в админке. Скрипт — улучшение поверх рабочего HTML: контент, ссылки и формы обязаны работать без него. Правила — list_custom_blocks.rules (раздел про скрипт). Нужно право токена на черновики своих блоков.',
      inputSchema: SaveSiteScriptTool,
      annotations: { idempotentHint: true },
    },
    async (args) => asText(await tools.saveSiteScriptDraft(args)),
  )

  server.registerTool(
    'publish_page',
    {
      title: 'Опубликовать страницу',
      description:
        'Публикует черновик: он заменит то, что сейчас на сайте. Передай updatedAt из ответа save_draft (или get_page): если человек сохранил черновик после этого, публикация откажет, и на сайт не уйдёт то, чего ты не видел. Токен «только черновики» публиковать не может — тогда скажи человеку, что черновик готов и его публикуют в админке.',
      inputSchema: PublishPageTool,
      annotations: { destructiveHint: true, idempotentHint: true },
    },
    async (args) => {
      await tools.publishPage(args)
      return asText({
        result: 'Опубликовано',
        next:
          api && isLocalApi(api)
            ? 'При запущенном pnpm dev правки видны на http://localhost:4321 после обновления страницы; статику пересобирает pnpm build'
            : 'Сайт пересобирается: правки появятся на нём после обновления страницы',
      })
    },
  )
}
