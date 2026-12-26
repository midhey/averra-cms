import {
  CustomBlockKey,
  ExistingPageSlug,
  LeadStatus,
  LearnKey,
  LearnOverviewQuery,
  LearnStudentListQuery,
  MAIN_PAGE_SLUG,
  RecordTypeKey,
  recordTemplateKey,
  Uuid,
} from '@averra/schema'
import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  notFound,
  Outlet,
  redirect,
} from '@tanstack/react-router'
import { publishedDefinitions } from './custom-blocks/custom-block-format'
import { ApiRequestError } from './errors'
import { lazyRouteComponent } from './lazy-route'
import { audioComputersQuery, learnAudioQuery } from './learn/audio-api'
import {
  courseQuery,
  coursesQuery,
  learnSettingsQuery,
  lessonQuery,
  placementQuery,
  referenceQuery,
} from './learn/learn-api'
import { studentQuery, studentsQuery } from './learn/students-api'
import { legacySiteTarget } from './legacy-paths'
import {
  canDefineRecordTypes,
  canInvite,
  canManageChannels,
  canSeeLeads,
  canSharePreview,
  safeRedirect,
} from './permissions'
import {
  buildQuery,
  cabinetQuery,
  customBlockQuery,
  customBlocksQuery,
  footerQuery,
  headerQuery,
  invitationsQuery,
  leadQuery,
  leadSettingsQuery,
  leadsQuery,
  mailOutboxQuery,
  mailQuery,
  mailSmtpQuery,
  mailTemplatesQuery,
  mediaQuery,
  membersQuery,
  meQuery,
  notificationOutboxQuery,
  notificationsQuery,
  pageQuery,
  pagesQuery,
  passwordResetQuery,
  previewLinksQuery,
  recentLeadsQuery,
  recordQuery,
  recordsQuery,
  recordTypeQuery,
  recordTypesQuery,
  sessionsQuery,
  siteIdOf,
  siteNotificationsQuery,
  siteQuery,
  siteScriptQuery,
  siteSettingsQuery,
  statusQuery,
  themeQuery,
  tokensQuery,
} from './queries'
import { LoginScreen } from './screens/LoginScreen'
import { OverviewScreen } from './screens/OverviewScreen'
import {
  EditorPendingScreen,
  ErrorScreen,
  LearnPendingScreen,
  NotFoundScreen,
  PendingScreen,
} from './screens/StatusScreens'
import { seoHashRoutes } from './seo/seo-routes'
import { AdminLayout } from './shell/AdminLayout'

// Маршруты описаны в коде, без генератора: всё дерево видно здесь.
// Данные загружаются в кеш TanStack Query, роутер только ждёт их перед показом экрана

type RouterContext = { queryClient: QueryClient }

const LOGIN_PATH = '/login'

/**
 * Экраны без входа: вход, «Забыли пароль?», новый пароль и приглашение по ссылке из письма.
 * У человека по ссылке входа ещё нет (или он его забыл)
 */
const PUBLIC_PATHS = new Set([LOGIN_PATH, '/forgot-password', '/reset-password', '/invite'])

/**
 * Витрина компонентов — только в разработке (`vite`, e2e): в `vite build` маршрута и кода нет.
 * Данных API она не берёт, поэтому открывается без входа и со своей оболочкой
 */
const DEV_UI_PATH = '/dev/ui'
const DEV_CONTROLS_PATH = '/dev/controls'

const CookiesScreen = lazyRouteComponent(() => import('./screens/CookiesScreen'), 'CookiesScreen')
const CustomBlockScreen = lazyRouteComponent(
  () => import('./screens/CustomBlockScreen'),
  'CustomBlockScreen',
)
const CustomBlocksScreen = lazyRouteComponent(
  () => import('./screens/CustomBlocksScreen'),
  'CustomBlocksScreen',
)
const EditorScreen = lazyRouteComponent(() => import('./screens/EditorScreen'), 'EditorScreen')
const ForgotPasswordScreen = lazyRouteComponent(
  () => import('./screens/ForgotPasswordScreen'),
  'ForgotPasswordScreen',
)
const HeaderScreen = lazyRouteComponent(() => import('./screens/HeaderScreen'), 'HeaderScreen')
const InstallationScreen = lazyRouteComponent(
  () => import('./screens/InstallationScreen'),
  'InstallationScreen',
)
const InviteScreen = lazyRouteComponent(() => import('./screens/InviteScreen'), 'InviteScreen')
const LeadError = lazyRouteComponent(() => import('./screens/LeadScreen'), 'LeadError')
const LeadNotFound = lazyRouteComponent(() => import('./screens/LeadScreen'), 'LeadNotFound')
const LeadScreen = lazyRouteComponent(() => import('./screens/LeadScreen'), 'LeadScreen')
const NoLeadSelected = lazyRouteComponent(() => import('./screens/LeadScreen'), 'NoLeadSelected')
const LeadsScreen = lazyRouteComponent(() => import('./screens/LeadsScreen'), 'LeadsScreen')
const MailScreen = lazyRouteComponent(() => import('./screens/MailScreen'), 'MailScreen')
const MediaScreen = lazyRouteComponent(() => import('./screens/MediaScreen'), 'MediaScreen')
const NotificationsScreen = lazyRouteComponent(
  () => import('./screens/NotificationsScreen'),
  'NotificationsScreen',
)
const RecordScreen = lazyRouteComponent(() => import('./screens/RecordScreen'), 'RecordScreen')
const RecordsScreen = lazyRouteComponent(() => import('./screens/RecordsScreen'), 'RecordsScreen')
const RecordTypeScreen = lazyRouteComponent(
  () => import('./screens/RecordTypeScreen'),
  'RecordTypeScreen',
)
const RecordTypesScreen = lazyRouteComponent(
  () => import('./screens/RecordTypesScreen'),
  'RecordTypesScreen',
)
const PagesScreen = lazyRouteComponent(() => import('./screens/PagesScreen'), 'PagesScreen')
const ProfileScreen = lazyRouteComponent(() => import('./screens/ProfileScreen'), 'ProfileScreen')
const ResetPasswordScreen = lazyRouteComponent(
  () => import('./screens/ResetPasswordScreen'),
  'ResetPasswordScreen',
)
const SeoScreen = lazyRouteComponent(() => import('./screens/SeoScreen'), 'SeoScreen')
const SeoSearchMarkupScreen = lazyRouteComponent(
  () => import('./screens/SeoScreen'),
  'SeoSearchMarkupScreen',
)
const SeoAnalyticsScreen = lazyRouteComponent(
  () => import('./screens/SeoScreen'),
  'SeoAnalyticsScreen',
)
const SeoOrganizationScreen = lazyRouteComponent(
  () => import('./screens/SeoScreen'),
  'SeoOrganizationScreen',
)
const SeoRedirectsScreen = lazyRouteComponent(
  () => import('./screens/SeoScreen'),
  'SeoRedirectsScreen',
)
const CabinetScreen = lazyRouteComponent(() => import('./screens/CabinetScreen'), 'CabinetScreen')
const SiteScriptScreen = lazyRouteComponent(
  () => import('./screens/SiteScriptScreen'),
  'SiteScriptScreen',
)
const SiteSettingsScreen = lazyRouteComponent(
  () => import('./screens/SiteSettingsScreen'),
  'SiteSettingsScreen',
)
const StudentsScreen = lazyRouteComponent(() => import('./learn/StudentsScreen'), 'StudentsScreen')
const LearnOverviewScreen = lazyRouteComponent(
  () => import('./learn/OverviewScreen'),
  'LearnOverviewScreen',
)
const AchievementsScreen = lazyRouteComponent(
  () => import('./learn/AchievementsScreen'),
  'AchievementsScreen',
)
const AudioScreen = lazyRouteComponent(() => import('./learn/AudioScreen'), 'AudioScreen')
const ProductsScreen = lazyRouteComponent(() => import('./learn/ProductsScreen'), 'ProductsScreen')
const SalesScreen = lazyRouteComponent(() => import('./learn/SalesScreen'), 'SalesScreen')
const CoursesScreen = lazyRouteComponent(() => import('./learn/CoursesScreen'), 'CoursesScreen')
const CourseScreen = lazyRouteComponent(() => import('./learn/CoursesScreen'), 'CourseScreen')
const LessonEditorScreen = lazyRouteComponent(
  () => import('./learn/LessonEditor'),
  'LessonEditorScreen',
)
const PlacementScreen = lazyRouteComponent(
  () => import('./learn/PlacementScreen'),
  'PlacementScreen',
)
const ReferenceScreen = lazyRouteComponent(
  () => import('./learn/ReferenceScreen'),
  'ReferenceScreen',
)
const ThemeScreen = lazyRouteComponent(() => import('./screens/ThemeScreen'), 'ThemeScreen')
const TokensScreen = lazyRouteComponent(() => import('./screens/TokensScreen'), 'TokensScreen')

if (import.meta.env.DEV) {
  PUBLIC_PATHS.add(DEV_UI_PATH)
  PUBLIC_PATHS.add(DEV_CONTROLS_PATH)
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  // Вся админка, кроме входа, — только после входа. Кто вошёл, спрашиваем у API один раз
  // и держим в кеше; любой 401 потом сбрасывает это и ведёт на вход (main.tsx)
  beforeLoad: async ({ context: { queryClient }, location }) => {
    if (PUBLIC_PATHS.has(location.pathname)) return
    const me = await queryClient.ensureQueryData(meQuery())
    if (!me) throw redirect({ to: LOGIN_PATH, search: { redirect: location.href } })
  },
  component: Outlet,
  notFoundComponent: NotFoundScreen,
})

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: LOGIN_PATH,
  // Куда вернуть после входа. Проверяет safeRedirect: только адрес внутри админки
  validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
    typeof search.redirect === 'string' ? { redirect: search.redirect } : {},
  // Уже вошёл (например, открыл /login из истории) — сразу туда, куда шёл
  beforeLoad: async ({ context: { queryClient }, search }) => {
    if (await queryClient.ensureQueryData(meQuery())) {
      throw redirect({ href: safeRedirect(search.redirect), replace: true })
    }
  },
  component: LoginScreen,
})

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/forgot-password',
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(passwordResetQuery()),
  component: ForgotPasswordScreen,
})

// Токен в обоих — во фрагменте адреса (#token=…): его читает сам экран
const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  component: ResetPasswordScreen,
})

const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invite',
  component: InviteScreen,
})

/**
 * Старые адреса /sites/<id>/… — на те же экраны без id: одна установка — один сайт, а закладки
 * и ссылки из старых писем должны работать (legacy-paths.ts). Без входа корень сначала ведёт
 * на вход, а после него человек вернётся сюда и попадёт на новый адрес
 */
const legacySitesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sites/$',
  beforeLoad: ({ location }) => {
    const target = legacySiteTarget(location.pathname, location.searchStr, location.hash)
    throw redirect({ href: target ?? '/', replace: true })
  },
})

/**
 * Кривой адрес страницы в ссылке — это «не найдено», а не «данные не прошли проверку» от API.
 * Проверяем той же схемой, что API: страницы со старыми адресами открываются
 */
function checkSlug(slug: string) {
  if (!ExistingPageSlug.safeParse(slug).success) throw notFound({ data: 'Страница не найдена' })
}

/**
 * Оболочка закрытых экранов: боковая панель и экран (AdminLayout). Её загрузчик берёт то, что
 * панель показывает сразу: кто вошёл, сайт установки (название, домен), роль на нём (разделы,
 * счётчик заявок) и типы записей (пункты меню). Их сбой (участник без доступа к сайту) не прячет
 * оболочку (allSettled): экран
 * покажет ошибку своим загрузчиком, а «Выйти» в панели останется. Почта и состояние установки —
 * только владельцу и второстепенные. Редактор в оболочку не входит: у него своя раскладка
 */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_app',
  loader: async ({ context: { queryClient } }) => {
    const me = await queryClient.ensureQueryData(meQuery())
    await Promise.all([
      Promise.allSettled([
        siteIdOf(queryClient).then((siteId) =>
          Promise.all([
            queryClient.ensureQueryData(siteQuery(siteId)),
            queryClient.ensureQueryData(recordTypesQuery(siteId)),
          ]),
        ),
      ]),
      me?.role === 'owner' &&
        Promise.allSettled([
          queryClient.ensureQueryData(mailQuery()),
          queryClient.ensureQueryData(statusQuery()),
        ]),
    ])
  },
  component: AdminLayout,
})

/** Сайт установки и роль на нём: от роли зависит, что ещё грузить экрану */
const loadSite = async (queryClient: QueryClient) => {
  const siteId = await siteIdOf(queryClient)
  return { siteId, site: await queryClient.ensureQueryData(siteQuery(siteId)) }
}

// Обзор сайта — первый экран админки: состояние публикации и сборки, карточки, страницы и
// последние заявки. Сборка и заявки — второстепенное: их сбой виден в своей карточке (allSettled)
const overviewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  loader: async ({ context: { queryClient } }) => {
    const siteId = await siteIdOf(queryClient)
    const [site] = await Promise.all([
      queryClient.ensureQueryData(siteQuery(siteId)),
      queryClient.ensureQueryData(pagesQuery(siteId)),
      Promise.allSettled([
        queryClient.ensureQueryData(buildQuery(siteId)),
        queryClient.ensureQueryData(recordTypesQuery(siteId)),
      ]),
    ])
    if (canSeeLeads(site.access) && site.newLeads !== null) {
      await Promise.allSettled([queryClient.ensureQueryData(recentLeadsQuery(siteId))])
    }
  },
  component: OverviewScreen,
})

const pagesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/pages',
  loader: async ({ context: { queryClient } }) => {
    const { siteId } = await loadSite(queryClient)
    await Promise.all([
      queryClient.ensureQueryData(pagesQuery(siteId)),
      queryClient.ensureQueryData(recordTypesQuery(siteId)),
    ])
  },
  component: PagesScreen,
})

// Тема сайта — владельцу (остальным пункта в панели нет, а экран у них только для
// чтения). Главное — тема и список страниц для предпросмотра; черновик главной и медиатека для
// предпросмотра — второстепенное (allSettled): без них экран покажет пример лендинга
const themeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/theme',
  pendingComponent: EditorPendingScreen,
  loader: async ({ context: { queryClient } }) => {
    const { siteId } = await loadSite(queryClient)
    await Promise.all([
      queryClient.ensureQueryData(themeQuery(siteId)),
      queryClient.ensureQueryData(pagesQuery(siteId)),
      Promise.allSettled([
        queryClient.ensureQueryData(pageQuery(siteId, MAIN_PAGE_SLUG)),
        queryClient.ensureQueryData(mediaQuery(siteId)),
        queryClient.ensureQueryData(customBlocksQuery(siteId)),
        queryClient.ensureQueryData(recordTypesQuery(siteId)),
      ]),
    ])
  },
  component: ThemeScreen,
})

// Шапка, меню и подвал — владельцу и редактору, как тема. Главное — шапка с целями меню и подвал;
// черновик главной и медиатека для предпросмотра и логотипа — второстепенное (allSettled): без них
// предпросмотр покажет пример лендинга
const headerRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/header',
  pendingComponent: EditorPendingScreen,
  loader: async ({ context: { queryClient } }) => {
    const { siteId } = await loadSite(queryClient)
    await Promise.all([
      queryClient.ensureQueryData(headerQuery(siteId)),
      queryClient.ensureQueryData(footerQuery(siteId)),
      Promise.allSettled([
        queryClient.ensureQueryData(pageQuery(siteId, MAIN_PAGE_SLUG)),
        queryClient.ensureQueryData(mediaQuery(siteId)),
        // Свои блоки главной: без их определений предпросмотр писал бы «блока нет на сайте»
        queryClient.ensureQueryData(customBlocksQuery(siteId)),
      ]),
    ])
  },
  component: HeaderScreen,
})

/** Записи: список типа. Ключ в адресе — по той же схеме, что в API */
function checkRecordType(key: string) {
  if (!RecordTypeKey.safeParse(key).success) throw notFound({ data: 'Такого типа записей нет' })
}

/** «Не найдено» от API — экран «не найдено» со своими словами, а не сообщение об ошибке */
const orNotFound = (text: string) => (error: unknown) => {
  if (error instanceof ApiRequestError && error.status === 404) throw notFound({ data: text })
  throw error
}

const recordsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/records/$type',
  beforeLoad: ({ params }) => checkRecordType(params.type),
  loader: async ({ context: { queryClient }, params: { type } }) => {
    const { siteId } = await loadSite(queryClient)
    await Promise.all([
      queryClient.ensureQueryData(recordTypeQuery(siteId, type)),
      queryClient.ensureQueryData(recordsQuery(siteId, type)),
    ]).catch(orNotFound('Такого типа записей нет'))
  },
  component: RecordsScreen,
})

// Запись и тип — всегда свежие: экран берёт их в форму один раз, и сохранение поверх устаревшей
// версии кончилось бы конфликтом
const recordRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/records/$type/$id',
  beforeLoad: ({ params }) => {
    checkRecordType(params.type)
    if (!Uuid().safeParse(params.id).success) throw notFound({ data: 'Запись не найдена' })
  },
  loader: async ({ context: { queryClient }, params: { type, id } }) => {
    const { siteId } = await loadSite(queryClient)
    const [, record] = await Promise.all([
      queryClient.fetchQuery(recordTypeQuery(siteId, type)),
      queryClient.fetchQuery(recordQuery(siteId, id)),
      Promise.allSettled([queryClient.ensureQueryData(mediaQuery(siteId))]),
    ]).catch(orNotFound('Запись не найдена'))
    // Запись другого типа: поля не её
    if (record.type !== type) throw notFound({ data: 'Запись не найдена' })
  },
  gcTime: 0,
  component: RecordScreen,
})

/**
 * Типы читают все роли (по ним стоят пункты меню), а меняет владелец. API откажет только при
 * сохранении, поэтому экраны типов закрываем здесь: иначе редактор заполнил бы форму впустую
 */
async function loadSiteForRecordTypes(queryClient: QueryClient) {
  const { siteId, site } = await loadSite(queryClient)
  if (!canDefineRecordTypes(site.access)) {
    throw new ApiRequestError(403, 'Типы записей настраивает владелец', [], 'forbidden')
  }
  return siteId
}

const recordTypesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/record-types',
  loader: async ({ context: { queryClient } }) => {
    const siteId = await loadSiteForRecordTypes(queryClient)
    await Promise.all([
      queryClient.ensureQueryData(recordTypesQuery(siteId)),
      queryClient.ensureQueryData(pagesQuery(siteId)),
    ])
  },
  component: RecordTypesScreen,
})

const recordTypeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/record-types/$key',
  beforeLoad: ({ params }) => checkRecordType(params.key),
  loader: async ({ context: { queryClient }, params: { key } }) => {
    const siteId = await loadSiteForRecordTypes(queryClient)
    await Promise.all([
      queryClient.fetchQuery(recordTypeQuery(siteId, key)),
      queryClient.ensureQueryData(recordTypesQuery(siteId)),
      queryClient.ensureQueryData(pagesQuery(siteId)),
    ]).catch(orNotFound('Такого типа записей нет'))
  },
  gcTime: 0,
  component: RecordTypeScreen,
})

// Свои блоки — владельцу: участнику API отдаст только опубликованные определения, а экран
// скажет, что создаёт их владелец. Медиатека — для картинок примера и предпросмотра
const customBlocksRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/blocks',
  loader: async ({ context: { queryClient } }) => {
    const { siteId } = await loadSite(queryClient)
    await queryClient.ensureQueryData(customBlocksQuery(siteId))
  },
  component: CustomBlocksScreen,
})

// Свой блок — свежий из API, как страница в редакторе: экран берёт черновик в своё состояние
const customBlockRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/blocks/$key',
  beforeLoad: ({ params }) => {
    if (!CustomBlockKey.safeParse(params.key).success) throw notFound({ data: 'Блок не найден' })
  },
  loader: async ({ context: { queryClient }, params: { key } }) => {
    const { siteId } = await loadSite(queryClient)
    await Promise.all([
      queryClient.fetchQuery(customBlockQuery(siteId, key)),
      Promise.allSettled([queryClient.ensureQueryData(mediaQuery(siteId))]),
    ])
  },
  gcTime: 0,
  component: CustomBlockScreen,
})

// Скрипт сайта — владельцу (как свои блоки). Главная и свои блоки — для предпросмотра со скриптами
const siteScriptRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/script',
  loader: async ({ context: { queryClient } }) => {
    const { siteId } = await loadSite(queryClient)
    await Promise.all([
      queryClient.fetchQuery(siteScriptQuery(siteId)),
      Promise.allSettled([
        queryClient.ensureQueryData(mediaQuery(siteId)),
        queryClient.ensureQueryData(customBlocksQuery(siteId)),
      ]),
    ])
  },
  gcTime: 0,
  component: SiteScriptScreen,
})

const mediaRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/media',
  loader: async ({ context: { queryClient } }) => {
    const { siteId } = await loadSite(queryClient)
    // Свежий список, не из кеша: «где стоит» меняется с каждой правкой страниц и шапки, а кеш
    // медиатеки живёт, пока открыт редактор
    await queryClient.fetchQuery({ ...mediaQuery(siteId), staleTime: 0 })
  },
  component: MediaScreen,
})

// Заявки — владельцу и администратору сайта. Редактору API ответит 403, и экран ошибки скажет
// почему. Список — родитель, карточка заявки — ребёнок: при переходе между заявками и вкладками
// список не пересоздаётся, и фокус остаётся там, где был
const leadsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/leads',
  // ?status=new | processed — вкладка списка; без него — все заявки
  validateSearch: (search: Record<string, unknown>): { status?: LeadStatus } => {
    const status = LeadStatus.safeParse(search.status)
    return status.success ? { status: status.data } : {}
  },
  loaderDeps: ({ search }) => ({ status: search.status }),
  loader: async ({ context: { queryClient }, deps: { status } }) => {
    const { siteId } = await loadSite(queryClient)
    await Promise.all([
      queryClient.ensureQueryData(leadsQuery(siteId, status)),
      queryClient.ensureQueryData(leadSettingsQuery(siteId)),
      // Заголовки страниц — подписать, откуда заявка («Главная · форма «Замер»»)
      queryClient.ensureQueryData(pagesQuery(siteId)),
    ])
  },
  component: LeadsScreen,
})

// Личный кабинет сайта: переключатели — настройки сайта, люди — персональные данные. Владельцу и
// администратору сайта, остальным API ответит 403
const cabinetRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/cabinet',
  loader: async ({ context: { queryClient } }) => {
    const siteId = await siteIdOf(queryClient)
    await Promise.all([
      queryClient.ensureQueryData(siteSettingsQuery(siteId)),
      queryClient.ensureQueryData(cabinetQuery(siteId)),
    ])
  },
  component: CabinetScreen,
})

const leadsIndexRoute = createRoute({
  getParentRoute: () => leadsRoute,
  path: '/',
  component: NoLeadSelected,
})

const leadRoute = createRoute({
  getParentRoute: () => leadsRoute,
  path: '$leadId',
  beforeLoad: ({ params }) => {
    if (!Uuid().safeParse(params.leadId).success) throw notFound({ data: 'Заявка не найдена' })
  },
  loader: async ({ context: { queryClient }, params: { leadId } }) =>
    queryClient.ensureQueryData(leadQuery(await siteIdOf(queryClient), leadId)),
  component: LeadScreen,
  // Ошибка заявки — внутри колонки карточки, список рядом остаётся
  errorComponent: LeadError,
  notFoundComponent: LeadNotFound,
})

const learnOverviewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/learn/overview',
  validateSearch: (input: Record<string, unknown>): Partial<LearnOverviewQuery> =>
    LearnOverviewQuery.safeParse(input).data ?? {},
  component: () => (
    <LearnOverviewScreen search={LearnOverviewQuery.parse(learnOverviewRoute.useSearch())} />
  ),
})

const coursesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/courses',
  pendingComponent: LearnPendingScreen,
  loader: async ({ context: { queryClient } }) =>
    queryClient.fetchQuery(coursesQuery(await siteIdOf(queryClient))),
  component: CoursesScreen,
})

const learnAchievementsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/learn/achievements',
  pendingComponent: LearnPendingScreen,
  loader: async ({ context: { queryClient } }) =>
    queryClient.fetchQuery(learnSettingsQuery(await siteIdOf(queryClient))),
  component: AchievementsScreen,
})

const learnAudioRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/learn/audio',
  pendingComponent: LearnPendingScreen,
  loader: async ({ context: { queryClient } }) => {
    const siteId = await siteIdOf(queryClient)
    await Promise.all([
      queryClient.fetchQuery(learnAudioQuery(siteId)),
      queryClient.fetchQuery(audioComputersQuery(siteId)),
    ])
  },
  component: AudioScreen,
})

const courseRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/courses/$slug',
  pendingComponent: LearnPendingScreen,
  beforeLoad: ({ params: { slug } }) => {
    if (!LearnKey.safeParse(slug).success) throw notFound({ data: 'Курс не найден' })
  },
  loader: async ({ context: { queryClient }, params: { slug } }) =>
    queryClient.fetchQuery(courseQuery(await siteIdOf(queryClient), slug)),
  component: () => {
    const { slug } = courseRoute.useParams()
    return <CourseScreen key={slug} slug={slug} />
  },
})

const lessonEditorRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/courses/$slug/lessons/$lessonId',
  pendingComponent: EditorPendingScreen,
  beforeLoad: ({ params: { slug, lessonId } }) => {
    if (!LearnKey.safeParse(slug).success || !LearnKey.safeParse(lessonId).success)
      throw notFound({ data: 'Урок не найден' })
  },
  loader: async ({ context: { queryClient }, params: { slug, lessonId } }) => {
    const siteId = await siteIdOf(queryClient)
    await Promise.all([
      queryClient.fetchQuery(courseQuery(siteId, slug)),
      queryClient.fetchQuery(lessonQuery(siteId, slug, lessonId)),
    ])
  },
  component: () => {
    const { slug, lessonId } = lessonEditorRoute.useParams()
    return <LessonEditorScreen key={`${slug}/${lessonId}`} slug={slug} id={lessonId} />
  },
})

const placementRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/courses/$slug/placement',
  pendingComponent: LearnPendingScreen,
  beforeLoad: ({ params: { slug } }) => {
    if (!LearnKey.safeParse(slug).success) throw notFound({ data: 'Курс не найден' })
  },
  loader: async ({ context: { queryClient }, params: { slug } }) => {
    const siteId = await siteIdOf(queryClient)
    await Promise.all([
      queryClient.fetchQuery(courseQuery(siteId, slug)),
      queryClient.fetchQuery(placementQuery(siteId, slug)),
    ])
  },
  component: () => {
    const { slug } = placementRoute.useParams()
    return <PlacementScreen key={slug} slug={slug} />
  },
})

const referenceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/courses/$slug/reference',
  pendingComponent: LearnPendingScreen,
  beforeLoad: ({ params: { slug } }) => {
    if (!LearnKey.safeParse(slug).success) throw notFound({ data: 'Курс не найден' })
  },
  validateSearch: (input: Record<string, unknown>): { article?: string; create?: true } => {
    const article = LearnKey.safeParse(input.article)
    return article.success
      ? { article: article.data }
      : input.create === true
        ? { create: true }
        : {}
  },
  loader: async ({ context: { queryClient }, params: { slug } }) => {
    const siteId = await siteIdOf(queryClient)
    await Promise.all([
      queryClient.fetchQuery(courseQuery(siteId, slug)),
      queryClient.fetchQuery(referenceQuery(siteId, slug)),
    ])
  },
  component: () => {
    const { slug } = referenceRoute.useParams()
    const { article, create } = referenceRoute.useSearch()
    return (
      <ReferenceScreen key={slug} slug={slug} selection={article ?? (create ? null : undefined)} />
    )
  },
})

function studentsSearch(input: Record<string, unknown>): Partial<LearnStudentListQuery> {
  const result = LearnStudentListQuery.safeParse(input)
  return result.success ? result.data : {}
}

const studentsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/students',
  pendingComponent: LearnPendingScreen,
  validateSearch: studentsSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) =>
    queryClient.fetchQuery(studentsQuery(await siteIdOf(queryClient), deps)),
  component: () => {
    const search = studentsRoute.useSearch()
    return <StudentsScreen key={JSON.stringify(search)} search={search} />
  },
})

const studentRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/students/$studentId',
  pendingComponent: LearnPendingScreen,
  validateSearch: studentsSearch,
  beforeLoad: ({ params }) => {
    if (!Uuid().safeParse(params.studentId).success) throw notFound({ data: 'Ученик не найден' })
  },
  loader: async ({ context: { queryClient }, params: { studentId } }) =>
    queryClient.fetchQuery(studentQuery(await siteIdOf(queryClient), studentId)),
  component: () => (
    <StudentsScreen
      studentId={studentRoute.useParams().studentId}
      search={studentRoute.useSearch()}
    />
  ),
})

const productsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/products',
  component: ProductsScreen,
})
const salesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/sales',
  validateSearch: ({ paymentId }: Record<string, unknown>): { paymentId?: string } => ({
    paymentId: Uuid().safeParse(paymentId).data,
  }),
  component: () => <SalesScreen paymentId={salesRoute.useSearch().paymentId} />,
})

// Уведомления: получатели заявок (владелец и администратор сайта) — главное содержимое, их сбой —
// экран ошибки. Грузятся у любой роли, как заявки: редактору, открывшему адрес напрямую, API
// ответит 403, и экран ошибки скажет почему, а не покажет пустой экран с одним заголовком. Каналы и
// служебные события — владельцу. Последние сообщения — второстепенное (allSettled)
const notificationsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/notifications',
  loader: async ({ context: { queryClient } }) => {
    const { siteId, site } = await loadSite(queryClient)
    await Promise.all([
      queryClient.ensureQueryData(siteNotificationsQuery(siteId)),
      Promise.allSettled([queryClient.fetchQuery(mailTemplatesQuery(siteId))]),
      canManageChannels(site.access) && queryClient.ensureQueryData(notificationsQuery()),
      canManageChannels(site.access) &&
        Promise.allSettled([queryClient.ensureQueryData(notificationOutboxQuery())]),
    ])
  },
  component: NotificationsScreen,
})

// Настройки сайта: заявки, участники и ссылка на черновики (владелец и администратор сайта), сайт
// на сервере, выгрузка.
// Настройки заявок — главное содержимое своего раздела: их сбой — экран ошибки. Остальное —
// второстепенное (allSettled): сбой показывается внутри своего раздела
const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  loader: async ({ context: { queryClient } }) => {
    const { siteId, site } = await loadSite(queryClient)
    await Promise.all([
      canSeeLeads(site.access) && queryClient.ensureQueryData(leadSettingsQuery(siteId)),
      Promise.allSettled([queryClient.ensureQueryData(buildQuery(siteId))]),
      canInvite(site.access) &&
        Promise.allSettled([
          queryClient.fetchQuery(membersQuery(siteId)),
          queryClient.ensureQueryData(invitationsQuery(siteId)),
          site.access === 'owner' && queryClient.ensureQueryData(mailQuery()),
        ]),
      canSharePreview(site.access) &&
        Promise.allSettled([queryClient.ensureQueryData(previewLinksQuery(siteId))]),
    ])
  },
  component: SiteSettingsScreen,
})

// SEO и настройки сайта — владельцу и администратору сайта: остальным API ответит 403, и экран
// ошибки скажет почему. Медиатека — для выбора иконки и картинок, страницы — для карточки
// «Страница 404». Подэкраны грузят то же: данные общие и уже в кеше после первого
const seoLoader = async ({
  context: { queryClient },
}: {
  context: { queryClient: QueryClient }
}) => {
  const siteId = await siteIdOf(queryClient)
  await Promise.all([
    queryClient.ensureQueryData(siteSettingsQuery(siteId)),
    queryClient.ensureQueryData(pagesQuery(siteId)),
    queryClient.ensureQueryData(mediaQuery(siteId)),
  ])
}

const seoRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/seo',
  // Старые ссылки на карточки (/seo#organization) — на подэкран, куда карточка переехала
  beforeLoad: ({ location }) => {
    const to = seoHashRoutes[location.hash]
    if (to) throw redirect({ to, replace: true })
  },
  loader: seoLoader,
  component: SeoScreen,
})

const seoAnalyticsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/seo/analytics',
  loader: seoLoader,
  component: SeoAnalyticsScreen,
})

const seoSearchMarkupRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/seo/markup',
  loader: seoLoader,
  component: SeoSearchMarkupScreen,
})

const seoOrganizationRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/seo/organization',
  loader: seoLoader,
  component: SeoOrganizationScreen,
})

const seoRedirectsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/seo/redirects',
  loader: seoLoader,
  component: SeoRedirectsScreen,
})

// «SEO и аналитика» → «Cookie и согласие»: тоже только владельцу. Страницы — для выбора страницы
// политики и шаблонов документов, сайт — тема для предпросмотра
const cookiesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/seo/cookies',
  loader: async ({ context: { queryClient } }) => {
    const siteId = await siteIdOf(queryClient)
    await Promise.all([
      queryClient.ensureQueryData(siteSettingsQuery(siteId)),
      queryClient.ensureQueryData(pagesQuery(siteId)),
      queryClient.ensureQueryData(siteQuery(siteId)),
      queryClient.ensureQueryData(footerQuery(siteId)),
    ])
  },
  component: CookiesScreen,
})

// Почта — только владельцу: участнику API ответит 403, и экран ошибки скажет почему
const mailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/mail',
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(mailQuery()),
      queryClient.ensureQueryData(mailSmtpQuery()),
      Promise.allSettled([queryClient.fetchQuery(mailTemplatesQuery())]),
      queryClient.ensureQueryData(mailOutboxQuery()),
    ]),
  component: MailScreen,
})

// Состояние установки — только владельцу. Здесь оно главное содержимое: сбой — экран ошибки.
// Всегда свежее: в панели оно могло загрузиться давно
const statusRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/status',
  loader: ({ context: { queryClient } }) => queryClient.fetchQuery(statusQuery()),
  component: InstallationScreen,
})

// Доступ для ИИ (токены MCP) — только владельцу: участнику API ответит 403, и экран ошибки скажет
// почему. Список свежий при входе на экран, а дальше его обновляет сам tokensQuery (при возврате
// на вкладку и раз в полминуты): «последний раз пользовались» меняется без админки
const tokensRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/tokens',
  loader: ({ context: { queryClient } }) => queryClient.fetchQuery(tokensQuery()),
  component: TokensScreen,
})

// Свой профиль — у каждого, кто вошёл. Число других входов — второстепенное (allSettled)
const profileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/profile',
  loader: ({ context: { queryClient } }) =>
    Promise.allSettled([queryClient.fetchQuery(sessionsQuery())]),
  component: ProfileScreen,
})

// Редактор — вне оболочки: в концепте у него своя полноэкранная раскладка
const editorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pages/$slug',
  pendingComponent: EditorPendingScreen,
  beforeLoad: ({ params }) => checkSlug(params.slug),
  // Страница — всегда свежая из API, не из кеша: редактор берёт её в своё состояние один раз,
  // и устаревший черновик (например, после правки через MCP) при сохранении затёр бы новый
  loader: async ({ context: { queryClient }, params: { slug } }) => {
    const siteId = await siteIdOf(queryClient)
    // Шаблон страницы записи правит тот же, кто настраивает тип: остальным API откажет в сохранении
    if (recordTemplateKey(slug) !== undefined) {
      const { access } = await queryClient.ensureQueryData(siteQuery(siteId))
      if (!canDefineRecordTypes(access)) {
        throw new ApiRequestError(403, 'Шаблон страницы записи правит владелец', [], 'forbidden')
      }
    }
    // Типы записей нужны блокам записей; их сбой обычной странице не помеха: prefetch его не бросает
    void queryClient.prefetchQuery(recordTypesQuery(siteId))
    // Свои блоки — свежие, как страница: определение могли опубликовать заново
    const [site, page, custom] = await Promise.all([
      queryClient.ensureQueryData(siteQuery(siteId)),
      queryClient.fetchQuery(pageQuery(siteId, slug)),
      queryClient.fetchQuery(customBlocksQuery(siteId)),
    ])
    return { site, page, customBlocks: publishedDefinitions(custom.blocks) }
  },
  // Без этого роутер при повторном заходе сначала показал бы прошлые данные, а свежие
  // загрузил бы фоном — а редактор их уже не подхватит
  gcTime: 0,
  component: EditorScreen,
})

const devRoutes = import.meta.env.DEV
  ? [
      createRoute({
        getParentRoute: () => rootRoute,
        path: DEV_UI_PATH,
        component: lazyRouteComponent(() => import('./dev/UiShowcase'), 'UiShowcase'),
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: DEV_CONTROLS_PATH,
        component: lazyRouteComponent(() => import('./dev/ControlsShowcase'), 'ControlsShowcase'),
      }),
    ]
  : []

const routeTree = rootRoute.addChildren([
  loginRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  inviteRoute,
  legacySitesRoute,
  appRoute.addChildren([
    overviewRoute,
    pagesRoute,
    recordsRoute,
    recordRoute,
    recordTypesRoute,
    recordTypeRoute,
    themeRoute,
    headerRoute,
    customBlocksRoute,
    siteScriptRoute,
    customBlockRoute,
    mediaRoute,
    leadsRoute.addChildren([leadsIndexRoute, leadRoute]),
    cabinetRoute,
    learnOverviewRoute,
    coursesRoute,
    learnAchievementsRoute,
    learnAudioRoute,
    courseRoute,
    lessonEditorRoute,
    placementRoute,
    referenceRoute,
    studentsRoute,
    productsRoute,
    salesRoute,
    studentRoute,
    notificationsRoute,
    seoRoute,
    seoSearchMarkupRoute,
    seoAnalyticsRoute,
    seoOrganizationRoute,
    seoRedirectsRoute,
    cookiesRoute,
    settingsRoute,
    mailRoute,
    tokensRoute,
    statusRoute,
    profileRoute,
  ]),
  editorRoute,
  ...devRoutes,
])

export function createAdminRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPendingComponent: PendingScreen,
    defaultErrorComponent: ErrorScreen,
    // Предзагрузки по наведению нет (defaultPreload не задан). Если её включат, пусть и она
    // не держит свой кеш: свежесть данных решает TanStack Query, ensureQueryData сама берёт
    // кеш или идёт в API. Загрузчик на каждом переходе роутер зовёт и так (staleTime: 0)
    defaultPreloadStaleTime: 0,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAdminRouter>
  }
}
