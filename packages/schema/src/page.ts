import { z } from 'zod'
import { hero } from './blocks'
import { PageBlock } from './custom-blocks'
import { Uuid } from './id'
import { MediaId } from './media'
import { SEARCH_SLUG } from './search'
import { HTTPS_URL, isInternalPath } from './url'

/** Сколько блоков может быть на странице: редактор пишет «3 из 50» и не даёт добавить больше */
export const PAGE_MAX_BLOCKS = 50

/** Описание для поисковиков и соцсетей (страницы и сайта). Поисковик покажет около 160 символов */
export const SEO_DESCRIPTION_MAX = 300
export const SEO_DESCRIPTION_RECOMMENDED = 160

/** SEO-заголовок страницы: тот же предел, что у заголовка страницы */
export const SEO_TITLE_MAX = 120

/** Описание картинки для соцсетей (og:image:alt): коротко, что на ней */
export const SHARE_IMAGE_ALT_MAX = 200

/** Ширина окна: узкое — форма, среднее — форма с текстом, широкое — свои блоки, таблица */
export const WindowWidth = z.enum(['narrow', 'medium', 'wide'])
export type WindowWidth = z.infer<typeof WindowWidth>
export const windowWidthTitles: Record<WindowWidth, string> = {
  narrow: 'Узкое',
  medium: 'Среднее',
  wide: 'Широкое',
}

/** Фон окна — роль темы: контраст текста на ней тема уже проверила */
export const WindowSurface = z.enum(['background', 'surface'])
export type WindowSurface = z.infer<typeof WindowSurface>
export const windowSurfaceTitles: Record<WindowSurface, string> = {
  background: 'Фон',
  surface: 'Поверхность',
}

/** Заголовок окна: короткий, как подпись кнопки */
export const WINDOW_TITLE_MAX = 80

/**
 * Страница-окно: её блоки открываются поверх другой страницы, когда кнопка или ссылка туда стоит
 * с «Открывать в окне». Сама страница остаётся страницей: без JS, Ctrl-кликом и по прямому адресу
 * её открывают как обычно — поэтому форма в окне и на странице одна. Решение — «Решения → Окна и
 * поведения»
 */
export const PageWindow = z.strictObject({
  title: z
    .string()
    .trim()
    .max(WINDOW_TITLE_MAX)
    .default('')
    .meta({ title: 'Заголовок окна', description: 'Над содержимым окна; пусто — без заголовка' }),
  width: WindowWidth.default('medium').meta({
    title: 'Ширина окна',
    'x-enum-titles': windowWidthTitles,
  }),
  surface: WindowSurface.default('background').meta({
    title: 'Фон окна',
    'x-enum-titles': windowSurfaceTitles,
  }),
  // Esc и кнопка «Закрыть» закрывают окно всегда: так требует доступность. Клик мимо окна — по
  // выбору: в длинной форме его делают нечаянно и теряют введённое
  closeOnBackdrop: z.boolean().default(true).meta({
    title: 'Закрывать кликом мимо окна',
    description: 'Esc и кнопка «Закрыть» закрывают окно всегда',
  }),
})
export type PageWindow = z.infer<typeof PageWindow>

/**
 * Canonical страницы: путь на этом сайте (/ceny/) или ссылка https:// — по тем же правилам, что
 * «куда» у редиректов. Пусто — свой адрес страницы. Кавычки, < > и управляющие символы на выходе
 * экранируются, но адрес с ними — всё равно кривой: поисковик его не поймёт. Поэтому их нет и в
 * ссылке https, где правило домена хвост не проверяет
 */
export const PageCanonical = z
  .string()
  .trim()
  .max(2000)
  .refine(
    (href) =>
      href === '' ||
      ((isInternalPath(href) || HTTPS_URL.test(href)) && !/[\s#"<>\\\p{Cc}]/u.test(href)),
    'Путь на этом сайте (/ceny/) или ссылка https://, без пробелов, кавычек, <, > и #',
  )

/**
 * Поиск и соцсети на уровне страницы. Необязательно целиком и по полям: чего нет — берётся у сайта
 * (раздел «SEO») или из самой страницы. Живёт в содержимом страницы, поэтому версионируется вместе
 * с блоками: правка попадает на сайт только с публикацией и остаётся в истории.
 *
 * Картинка — { mediaId }, как у блоков: по ключу mediaId её находят проверка медиатеки, защита от
 * удаления, справочник картинок сборки и «где используется». Описания (alt) у неё нет — картинку
 * для соцсетей показывают превью ссылки
 */
export const PageSeo = z.strictObject({
  title: z
    .string()
    .trim()
    .max(SEO_TITLE_MAX)
    .optional()
    .meta({ title: 'SEO-заголовок', description: 'Целиком, шаблон сайта не добавляется' }),
  description: z
    .string()
    .trim()
    .max(SEO_DESCRIPTION_MAX)
    .optional()
    .meta({ title: 'Описание для поисковиков и соцсетей' }),
  image: z
    .strictObject({ mediaId: MediaId.meta({ title: 'Картинка' }) })
    .optional()
    .meta({ title: 'Картинка для соцсетей' }),
  // Превью ссылки в мессенджерах и соцсетях бывает другим, чем строка в поиске: короче, живее, с
  // призывом. Пусто — SEO-заголовок и описание
  shareTitle: z
    .string()
    .trim()
    .max(SEO_TITLE_MAX)
    .optional()
    .meta({ title: 'Заголовок для соцсетей', description: 'og:title; пусто — SEO-заголовок' }),
  shareDescription: z
    .string()
    .trim()
    .max(SEO_DESCRIPTION_MAX)
    .optional()
    .meta({ title: 'Описание для соцсетей', description: 'og:description; пусто — описание' }),
  imageAlt: z.string().trim().max(SHARE_IMAGE_ALT_MAX).optional().meta({
    title: 'Что на картинке для соцсетей',
    description: 'og:image:alt — для незрячих в соцсетях; у карточки из заголовка — заголовок',
  }),
  canonical: PageCanonical.optional().meta({ title: 'Канонический адрес (canonical)' }),
  noindex: z.boolean().optional().meta({ title: 'Скрыть страницу от поисковиков' }),
})
export type PageSeo = z.infer<typeof PageSeo>

export const PageContent = z
  .strictObject({
    // Встроенные и свои блоки. Поля своих проверяет applyCustomBlocks по опубликованным
    // определениям: их нет в коде, они в базе установки
    blocks: z.array(PageBlock).max(PAGE_MAX_BLOCKS),
    seo: PageSeo.optional(),
    // Скрыть шапку сайта на этой странице (промо-лендинг): часть черновика, на сайт — с публикацией
    hideHeader: z.boolean().optional().meta({
      title: 'Скрыть шапку сайта',
      description: 'Для промо-страницы: на ней не будет шапки и меню сайта',
    }),
    // Короткая шапка: логотип и «← На главную» вместо меню и кнопки — для служебных страниц
    // («Спасибо», документы, своя 404). Служебную страницу по адресу не узнать, решает автор.
    // Скрытая шапка (hideHeader) главнее
    shortHeader: z.boolean().optional().meta({
      title: 'Короткая шапка',
      description: 'Для служебной страницы: логотип и ссылка «← На главную» без меню и кнопки',
    }),
    // Страница может открываться окном поверх других (форма заявки): настройки окна. Нет — обычная
    // страница, и ссылки «Открывать в окне» на неё ведут переходом
    window: PageWindow.optional().meta({ title: 'Окно' }),
    // Скрыть подвал сайта на этой странице: остаётся только строка с политикой и cookie
    hideFooter: z.boolean().optional().meta({
      title: 'Скрыть подвал сайта',
      description:
        'Для промо-страницы: внизу останутся только ссылки на политику и настройки cookie',
    }),
  })
  .refine((page) => new Set(page.blocks.map((block) => block.id)).size === page.blocks.length, {
    error: 'Id блоков на странице должны быть уникальными',
    path: ['blocks'],
  })

/** Страница после проверки: значения по умолчанию уже подставлены */
export type PageContent = z.infer<typeof PageContent>
/** Что можно прислать в API: поля со значениями по умолчанию необязательны */
export type PageContentInput = z.input<typeof PageContent>

/** Заголовок страницы (тег title). Одна схема для API и для поля в редакторе */
export const PageTitle = z.string().trim().min(1).max(120)

/** Адрес главной страницы сайта: она открывается по корню, и удалить её нельзя */
export const MAIN_PAGE_SLUG = 'index'

/**
 * Служебный адрес страницы 404: её показывают по любому адресу, где страницы нет. Это обычная
 * страница из блоков; нет своей — на сайте стандартная. Она всегда скрыта от поисковиков
 */
export const NOT_FOUND_PAGE_SLUG = '404'

/**
 * Адреса, которые заняты не страницами. /api/ — приём форм на домене сайта, он закрыт в
 * robots.txt, и страница там попала бы в карту сайта вопреки ему. 500 Astro собирает в 500.html,
 * а не в 500/index.html: на сервере по /500/ такой страницы нет. Уже созданные страницы с этими
 * адресами (ExistingPageSlug их пускает) не индексируются — см. isServicePageSlug; search — только
 * пока поиск включён (isIndexable рендерера).
 * account — личный кабинет, search — поиск по сайту: их отдаёт API, страница сайта по такому адресу
 * не открылась бы
 */
export const ACCOUNT_SLUG = 'account'
export const RESERVED_PAGE_SLUGS = ['api', '500', ACCOUNT_SLUG, SEARCH_SLUG] as const

/**
 * Скрыта ли страница от поисковиков своим флажком: noindex у страницы или страница-окно без явного
 * «индексировать» (noindex: false). Окно с формой заявки в выдаче — мусор, а поставить флажок
 * легко забыть, поэтому окно вне индекса и карты сайта по умолчанию; редкое исключение — снятый
 * флажок, он хранится как noindex: false. Скрытый сайт, 404 и служебные адреса — в isIndexable
 * рендерера
 */
export const pageNoindex = (content: {
  seo?: { noindex?: boolean | undefined } | undefined
  window?: unknown
}) =>
  content.seo?.noindex === true ||
  (content.window !== undefined && content.window !== null && content.seo?.noindex !== false)

/**
 * Адрес занят служебной частью сайта: новой странице его не дать. Занят первый сегмент:
 * /api/что-угодно до страницы тоже не дошло бы
 */
export const isServicePageSlug = (slug: string) =>
  (RESERVED_PAGE_SLUGS as readonly string[]).includes(slug.split('/', 1)[0] ?? slug)

/** Сколько разделов и страниц может быть в адресе: /o-studii/vakansii/plitka/uchenik/ — предел */
export const PAGE_DEPTH_MAX = 4
/** Длина одной части адреса между косыми чертами */
export const PAGE_SEGMENT_MAX = 64
/** Длина всего адреса без крайних косых черт */
export const PAGE_PATH_MAX = 200

const SEGMENT_RULE = 'Только латиница в нижнем регистре, цифры и дефис между ними, например o-nas'

/** Страницы с этими адресами стоят отдельно: они не разделы, не переносятся и не вкладываются */
export const isStandalonePageSlug = (slug: string) =>
  slug === MAIN_PAGE_SLUG || slug === NOT_FOUND_PAGE_SLUG

/**
 * Одна часть адреса — та, что человек набирает в поле «Адрес». Латиница в нижнем регистре и цифры,
 * дефис только между ними: такой адрес не надо кодировать в ссылке
 */
export const PageSegment = z
  .string()
  // Пустой или длинный адрес — одна понятная ошибка, а не ещё и «не та латиница»
  .min(1, { abort: true })
  .max(PAGE_SEGMENT_MAX, { abort: true })
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, SEGMENT_RULE)

/** Что не так с адресом, составленным из верных частей, или undefined */
function pagePathIssue(slug: string) {
  const segments = slug.split('/')
  if (segments.length > PAGE_DEPTH_MAX) {
    return `Слишком глубоко: в адресе /${slug}/ больше ${PAGE_DEPTH_MAX} частей`
  }
  const long = segments.find((segment) => segment.length > PAGE_SEGMENT_MAX)
  if (long) return `Часть адреса «${long}» длиннее ${PAGE_SEGMENT_MAX} символов`
  if (isServicePageSlug(slug)) {
    return `Адрес /${slug}/ занят служебной частью сайта: выберите другой`
  }
  const standalone = segments.length > 1 && segments.find(isStandalonePageSlug)
  if (standalone) {
    return `Адрес «${standalone}» занят служебной страницей сайта: внутри раздела его не бывает`
  }
  return undefined
}

/**
 * Адрес страницы — полный путь на сайте без крайних косых черт: o-studii/vakansii/plitka. Раздел
 * страницы — страница, чей адрес равен пути без последней части; отдельного поля «родитель» нет.
 * Что раздел существует, проверяет API: схема видит один адрес
 */
export const PageSlug = z
  .string()
  .min(1, { abort: true })
  .max(PAGE_PATH_MAX, { abort: true })
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*$/, {
    error: SEGMENT_RULE,
    abort: true,
  })
  .superRefine((slug, ctx) => {
    const message = pagePathIssue(slug)
    if (message) ctx.addIssue({ code: 'custom', message })
  })

/**
 * Адрес уже существующей страницы — мягче, чем PageSlug. До строгой схемы адресов API принимал
 * любые латинские буквы, цифры и дефисы (например, «a-» или «--a»), и такие страницы могут
 * лежать в базе. Их можно открыть, сохранить, опубликовать и удалить; новая страница — только
 * по PageSlug
 */
export const ExistingPageSlug = z
  .string()
  .max(PAGE_PATH_MAX)
  .regex(
    /^[a-z0-9-]{1,64}(\/[a-z0-9-]{1,64}){0,3}$/,
    'Только латиница в нижнем регистре, цифры и дефис',
  )

/** С чего начинается новая страница: пустая или с первым экраном из каталога блоков */
export const PageTemplate = z.enum(['empty', 'hero'])
export type PageTemplate = z.infer<typeof PageTemplate>

/** Что присылают в API, чтобы создать страницу */
export const NewPage = z.strictObject({
  slug: PageSlug,
  title: PageTitle,
  template: PageTemplate.default('empty'),
})
export type NewPage = z.infer<typeof NewPage>

/**
 * Версия черновика страницы — её updatedAt, как его отдал API. Редактор присылает её при
 * сохранении и публикации, и API сверяет: черновик с тех пор не меняли (другая вкладка, коллега,
 * токен MCP) и страницу не удалили. Без версии (MCP, скрипты) — запись как раньше, без сверки
 */
export const PageDraftVersion = z.iso.datetime({ offset: true })

/**
 * Id страницы, которую видел человек. Одной версии мало: на адрес открытой страницы могла встать
 * другая (ту удалили, и вложенная поднялась на её место), а время правки у страниц одного импорта
 * общее и перенос его не меняет. Без id (вкладка прежней админки, MCP) сверяется только версия
 */
const SeenPage = Uuid().optional()

/** Сохранение черновика страницы */
export const PageDraftSave = z.strictObject({
  title: PageTitle,
  content: PageContent,
  updatedAt: PageDraftVersion.optional(),
  page: SeenPage,
})
export type PageDraftSave = z.infer<typeof PageDraftSave>

/** Публикация страницы: версия черновика, который видел человек. Тело можно не присылать */
export const PagePublish = z.strictObject({
  updatedAt: PageDraftVersion.optional(),
  page: SeenPage,
})

/**
 * Возврат версии из истории: версия черновика, на котором открыт редактор. Без неё — возврат как
 * раньше; с ней черновик, который за это время сохранили в другом месте, не затирается (409).
 * Страницу здесь не называют: версия из истории сама знает свою
 */
export const PageRestore = z.strictObject({ updatedAt: PageDraftVersion.optional() })

/** Содержимое новой страницы по шаблону. Проходит через схему, поэтому не разойдётся с ней */
export function pageTemplateContent(template: PageTemplate): PageContent {
  const blocks = template === 'hero' ? [{ id: 'hero', type: 'hero', props: hero.example }] : []
  return PageContent.parse({ blocks })
}

/** Заголовок стандартной страницы 404: она на сайте, пока своей страницы с адресом 404 нет */
export const NOT_FOUND_PAGE_TITLE = 'Страница не найдена'

/**
 * Стандартная страница 404 — первый экран в теме сайта с кнопкой на главную. Проходит через
 * схему, как и страницы из редактора. `shortHeader` — для новой своей 404 из «SEO → Страница
 * 404»: служебная страница с логотипом и «← На главную». Стандартная (её рисует рендерер, когда
 * своей нет) остаётся с полной шапкой: у существующих установок вид не меняется
 */
export function defaultNotFoundContent(options: { shortHeader?: boolean } = {}): PageContent {
  return PageContent.parse({
    blocks: [
      {
        id: 'not-found',
        type: 'hero',
        props: {
          title: NOT_FOUND_PAGE_TITLE,
          subtitle: 'Возможно, её удалили или в адресе опечатка.',
          button: { label: 'На главную', href: '/' },
        },
      },
    ],
    seo: { noindex: true },
    ...(options.shortHeader && { shortHeader: true }),
  })
}
