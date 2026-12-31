import {
  INVALID_PASSWORD_CODE,
  type LeadStatus,
  type MailTemplateText,
  pageSlugParam,
} from '@averra/schema'
import { MutationCache, type Query, type QueryClient, queryOptions } from '@tanstack/react-query'
import { api } from './api'
import { ApiRequestError, apiRequestError } from './errors'

// Ключи идут от общего к частному: сброс ['sites', id, 'pages'] после мутации
// заодно сбрасывает и каждую страницу этого сайта
export const queryKeys = {
  me: ['me'] as const,
  currentSite: ['current-site'] as const,
  site: (siteId: string) => ['sites', siteId] as const,
  pages: (siteId: string) => ['sites', siteId, 'pages'] as const,
  page: (siteId: string, slug: string) => ['sites', siteId, 'pages', slug] as const,
  revisions: (siteId: string, slug: string) =>
    ['sites', siteId, 'pages', slug, 'revisions'] as const,
  revision: (siteId: string, slug: string, revisionId: string) =>
    ['sites', siteId, 'pages', slug, 'revisions', revisionId] as const,
  media: (siteId: string) => ['sites', siteId, 'media'] as const,
  build: (siteId: string) => ['sites', siteId, 'build'] as const,
  invitations: (siteId: string) => ['sites', siteId, 'invitations'] as const,
  members: (siteId: string) => ['sites', siteId, 'members'] as const,
  sessions: ['me', 'sessions'] as const,
  leads: (siteId: string) => ['sites', siteId, 'leads'] as const,
  leadList: (siteId: string, status: LeadStatus | undefined) =>
    ['sites', siteId, 'leads', 'list', status ?? 'all'] as const,
  recentLeads: (siteId: string) => ['sites', siteId, 'leads', 'recent'] as const,
  lead: (siteId: string, leadId: string) => ['sites', siteId, 'leads', 'item', leadId] as const,
  leadSettings: (siteId: string) => ['sites', siteId, 'leads', 'settings'] as const,
  siteSettings: (siteId: string) => ['sites', siteId, 'settings'] as const,
  cabinet: (siteId: string) => ['sites', siteId, 'cabinet'] as const,
  theme: (siteId: string) => ['sites', siteId, 'theme'] as const,
  siteRevisions: (siteId: string, entity: SiteRevisionEntity) =>
    ['sites', siteId, entity, 'revisions'] as const,
  header: (siteId: string) => ['sites', siteId, 'header'] as const,
  footer: (siteId: string) => ['sites', siteId, 'footer'] as const,
  customBlocks: (siteId: string) => ['sites', siteId, 'custom-blocks'] as const,
  siteScript: (siteId: string) => ['sites', siteId, 'script'] as const,
  customBlock: (siteId: string, key: string) => ['sites', siteId, 'custom-blocks', key] as const,
  customBlockRevisions: (siteId: string, key: string) =>
    ['sites', siteId, 'custom-blocks', key, 'revisions'] as const,
  passwordReset: ['password-reset'] as const,
  invitation: (token: string) => ['invitation', token] as const,
  notifications: ['notifications'] as const,
  notificationOutbox: ['notifications', 'outbox'] as const,
  siteNotifications: (siteId: string) => ['sites', siteId, 'notifications'] as const,
  linkState: (siteId: string | null, id: string) =>
    ['notifications', 'link', siteId ?? 'service', id] as const,
  mail: ['mail'] as const,
  mailOutbox: ['mail', 'outbox'] as const,
  mailSmtp: ['mail', 'smtp'] as const,
  mailPreview: (template: string) => ['mail', 'templates', template] as const,
  status: ['status'] as const,
  tokens: ['tokens'] as const,
  recordTypes: (siteId: string) => ['sites', siteId, 'record-types'] as const,
  recordType: (siteId: string, key: string) => ['sites', siteId, 'record-types', key] as const,
  records: (siteId: string) => ['sites', siteId, 'records'] as const,
  recordList: (siteId: string, key: string) => ['sites', siteId, 'records', 'list', key] as const,
  recordPreview: (siteId: string, keys: readonly string[]) =>
    ['sites', siteId, 'records', 'preview', keys.join(',')] as const,
  record: (siteId: string, id: string) => ['sites', siteId, 'records', 'item', id] as const,
  previewLinks: (siteId: string) => ['sites', siteId, 'preview-links'] as const,
}

export const previewLinksQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.previewLinks(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId']['preview-links'].$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

export type SiteRevisionEntity = 'header' | 'footer' | 'theme' | 'script'

export const siteRevisionsQuery = (siteId: string, entity: SiteRevisionEntity) =>
  queryOptions({
    queryKey: queryKeys.siteRevisions(siteId, entity),
    queryFn: async () => {
      const res = await api.sites[':siteId'][entity].revisions.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Сайт установки: одна установка — один сайт, и в адресах админки id сайта нет. Отсюда админка
 * узнаёт id, а дальше ходит в /api/sites/:siteId/… как раньше. Ещё здесь название и адрес
 * сайта для боковой панели. Не устаревает сам: сайт у установки не меняется, а при смене
 * пользователя кеш сбрасывает switchUser
 */
export const currentSiteQuery = () =>
  queryOptions({
    queryKey: queryKeys.currentSite,
    queryFn: async () => {
      const res = await api.site.$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    staleTime: Number.POSITIVE_INFINITY,
  })

/** Id сайта установки для загрузчиков маршрутов: из кеша или одним запросом */
export const siteIdOf = async (queryClient: QueryClient) =>
  (await queryClient.ensureQueryData(currentSiteQuery())).id

export const siteQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.site(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId'].$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Свои блоки сайта. Владельцу — все с черновиками (раздел «Свои блоки»), остальным — только
 * опубликованные определения: ими редактор заполняет страницы и рисует предпросмотр
 */
export const customBlocksQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.customBlocks(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId']['custom-blocks'].$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Скрипт сайта: черновик, что на сайте, замечания к черновику */
export const siteScriptQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.siteScript(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId'].script.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Свой блок для экрана определения: черновик, опубликованное, замечания и где стоит */
export const customBlockQuery = (siteId: string, key: string) =>
  queryOptions({
    queryKey: queryKeys.customBlock(siteId, key),
    queryFn: async () => {
      const res = await api.sites[':siteId']['custom-blocks'][':key'].$get({
        param: { siteId, key },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** История публикаций своего блока */
export const customBlockRevisionsQuery = (siteId: string, key: string) =>
  queryOptions({
    queryKey: queryKeys.customBlockRevisions(siteId, key),
    queryFn: async () => {
      const res = await api.sites[':siteId']['custom-blocks'][':key'].revisions.$get({
        param: { siteId, key },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Тема сайта: черновик с экрана «Тема», опубликованная и есть ли разница между ними */
export const themeQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.theme(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId'].theme.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Шапка сайта и меню: черновик, что на сайте, цели меню (страницы с блоками) и телефон с адресом
 * организации для предпросмотра
 */
export const headerQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.header(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId'].header.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Подвал сайта: черновик, что на сайте, страница политики, есть ли «Настройки cookie» и контакты
 * «Организации» для предпросмотра
 */
export const footerQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.footer(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId'].footer.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

export const pagesQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.pages(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId'].pages.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

export const pageQuery = (siteId: string, slug: string) =>
  queryOptions({
    queryKey: queryKeys.page(siteId, slug),
    queryFn: async () => {
      const res = await api.sites[':siteId'].pages[':slug'].$get({
        param: { siteId, slug: pageSlugParam(slug) },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** История публикаций страницы, новые сверху. Публикация сбрасывает её вместе со списком страниц */
export const revisionsQuery = (siteId: string, slug: string) =>
  queryOptions({
    queryKey: queryKeys.revisions(siteId, slug),
    queryFn: async () => {
      const res = await api.sites[':siteId'].pages[':slug'].revisions.$get({
        param: { siteId, slug: pageSlugParam(slug) },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Версия с содержимым. Снимок в истории не меняется никогда, поэтому и не устаревает */
export const revisionQuery = (siteId: string, slug: string, revisionId: string) =>
  queryOptions({
    queryKey: queryKeys.revision(siteId, slug, revisionId),
    queryFn: async () => {
      const res = await api.sites[':siteId'].pages[':slug'].revisions[':revisionId'].$get({
        param: { siteId, slug: pageSlugParam(slug), revisionId },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    staleTime: Number.POSITIVE_INFINITY,
  })

/** Типы записей в порядке меню: из них — пункты панели, раздел и поля каждого типа */
export const recordTypesQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.recordTypes(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId']['record-types'].$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Тип записей для экрана настроек: поля, раздел, шаблон */
export const recordTypeQuery = (siteId: string, key: string) =>
  queryOptions({
    queryKey: queryKeys.recordType(siteId, key),
    queryFn: async () => {
      const res = await api.sites[':siteId']['record-types'][':key'].$get({
        param: { siteId, key },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Записи типа по порядку на сайте: значения полей карточки и названия связанных записей */
export const recordsQuery = (siteId: string, key: string) =>
  queryOptions({
    queryKey: queryKeys.recordList(siteId, key),
    queryFn: async () => {
      const res = await api.sites[':siteId']['record-types'][':key'].records.$get({
        param: { siteId, key },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Запись с черновиком и тем, что на сайте */
export const recordQuery = (siteId: string, id: string) =>
  queryOptions({
    queryKey: queryKeys.record(siteId, id),
    queryFn: async () => {
      const res = await api.sites[':siteId'].records[':id'].$get({
        param: { siteId, id },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Записи-черновики этих типов и связанных с ними — для предпросмотра страниц и шаблонов */
export const recordPreviewQuery = (siteId: string, keys: readonly string[]) =>
  queryOptions({
    queryKey: queryKeys.recordPreview(siteId, keys),
    queryFn: async () => {
      const res = await api.sites[':siteId']['record-types'].preview.$get({
        param: { siteId },
        query: { types: keys.join(',') },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Медиатека сайта, новые сверху. Её же берёт предпросмотр редактора, чтобы показать картинки */
export const mediaQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.media(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId'].media.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    // Список с подсчётом «где стоит» читает JSON всех страниц: не перезапрашиваем его на каждый
    // возврат во вкладку. Загрузка и удаление сбрасывают кеш сами, экран «Медиатека» берёт свежий
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })

/**
 * Сборка сайта на сервере после публикации: последняя сборка и версия на сайте. Без PUBLISH_DIR
 * (разработка) — enabled: false, и ни обзор, ни «Настройки сайта» сборку не показывают
 */
export const buildQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.build(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId'].build.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Участники сайта: владельцы, администраторы сайта, редакторы и отключённые */
export const membersQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.members(siteId),
    meta: personalData,
    queryFn: async () => {
      const res = await api.sites[':siteId'].members.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Сколько ещё входов, кроме этого: экран «Профиль» */
export const sessionsQuery = () =>
  queryOptions({
    queryKey: queryKeys.sessions,
    queryFn: async () => {
      const res = await api.me.sessions.$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Приглашения на сайт, новые сверху. У владельца и администратора сайта: редактору API ответит
 * 403
 */
export const invitationsQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.invitations(siteId),
    meta: personalData,
    queryFn: async () => {
      const res = await api.sites[':siteId'].invitations.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Заявки сайта, новые сверху (только новые или только обработанные — status), и уходят ли
 * уведомления о них. Видят владелец и администратор сайта, редактору API ответит 403
 */
export const leadsQuery = (siteId: string, status?: LeadStatus) =>
  queryOptions({
    queryKey: queryKeys.leadList(siteId, status),
    meta: personalData,
    queryFn: async () => {
      const res = await api.sites[':siteId'].leads.$get({
        param: { siteId },
        query: status ? { status } : {},
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

export const leadSummaryQuery = (siteId: string, days: '7' | '30' | '90') =>
  queryOptions({
    queryKey: [...queryKeys.leads(siteId), 'summary', days],
    queryFn: async () => {
      const res = await api.sites[':siteId'].leads.summary.$get({
        param: { siteId },
        query: { days },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Последние заявки для обзора сайта: три штуки и только поля карточки (откуда, кто, что, когда).
 * Полный список с персональными данными обзору не нужен. Ключ — под queryKeys.leads: обработка
 * заявки и настройки обновляют и его
 */
export const recentLeadsQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.recentLeads(siteId),
    meta: personalData,
    queryFn: async () => {
      const res = await api.sites[':siteId'].leads.recent.$get({ param: { siteId }, query: {} })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Заявка целиком: поля, согласие, статус */
export const leadQuery = (siteId: string, leadId: string) =>
  queryOptions({
    queryKey: queryKeys.lead(siteId, leadId),
    meta: personalData,
    queryFn: async () => {
      const res = await api.sites[':siteId'].leads[':leadId'].$get({ param: { siteId, leadId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Настройки заявок сайта: адреса уведомлений, срок хранения, подтверждение посетителю */
export const leadSettingsQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.leadSettings(siteId),
    meta: personalData,
    queryFn: async () => {
      const res = await api.sites[':siteId'].leads.settings.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * SEO и настройки сайта (раздел «SEO»): настройки, адрес установки и адрес сайта, который из них
 * выходит. Только владельцу: остальным API ответит 403
 */
export const siteSettingsQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.siteSettings(siteId),
    queryFn: async () => {
      const res = await api.sites[':siteId'].settings.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Личный кабинет сайта: готов ли вход и кто зарегистрирован. Владельцу и администратору сайта */
export const cabinetQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.cabinet(siteId),
    meta: personalData,
    queryFn: async () => {
      const res = await api.sites[':siteId'].cabinet.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Работает ли сброс пароля по почте. Открыт без входа: его спрашивает «Забыли пароль?» */
export const passwordResetQuery = () =>
  queryOptions({
    queryKey: queryKeys.passwordReset,
    queryFn: async () => {
      const res = await api['password-reset'].$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Приглашение по токену из ссылки: сайт, роль, кто пригласил и есть ли уже вход у адреса.
 * Не кешируется надолго: после принятия та же ссылка уже не работает
 */
export const invitationQuery = (token: string) =>
  queryOptions({
    queryKey: queryKeys.invitation(token),
    queryFn: async () => {
      const res = await api.invitations.lookup.$post({ json: { token } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    gcTime: 0,
  })

/** Почта: включена ли, провайдер без секретов, настройки очереди и список шаблонов */
export const mailQuery = () =>
  queryOptions({
    queryKey: queryKeys.mail,
    queryFn: async () => {
      const res = await api.mail.$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Настройки SMTP: откуда они (окружение, админка или нигде), можно ли менять и почему нет.
 * Пароля в ответе нет — только «задан» или «не читается»
 */
export const mailSmtpQuery = () =>
  queryOptions({
    queryKey: queryKeys.mailSmtp,
    queryFn: async () => {
      const res = await api.mail.smtp.$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Состояние установки: версия, бэкапы, обновление, сборки, почта, диск и список проблем.
 * Только владельцу: остальным API ответит 403
 */
export const statusQuery = () =>
  queryOptions({
    queryKey: queryKeys.status,
    queryFn: async () => {
      const res = await api.status.$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Токены API для MCP (раздел «Доступ для ИИ»), только владельцу: права, кто и когда выпустил,
 * когда пользовались. Самого токена в списке нет — его показывает только ответ на выпуск.
 * «Последний раз» меняется без админки (программа ходит со своим токеном), поэтому список
 * перечитывается при возврате на вкладку и раз в полминуты, пока вкладка на виду
 */
export const tokensQuery = () =>
  queryOptions({
    queryKey: queryKeys.tokens,
    meta: personalData,
    queryFn: async () => {
      const res = await api.tokens.$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    refetchOnWindowFocus: 'always',
    refetchInterval: 30_000,
  })

/**
 * Уведомления установки: каналы (без секретов — у Telegram только «токен задан»), служебные
 * события и их получатели. Только владельцу: остальным API ответит 403
 */
export const notificationsQuery = () =>
  queryOptions({
    queryKey: queryKeys.notifications,
    meta: personalData,
    queryFn: async () => {
      const res = await api.notifications.$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Последние сообщения очереди уведомлений (Telegram), новые сверху. Только владельцу */
export const notificationOutboxQuery = () =>
  queryOptions({
    queryKey: queryKeys.notificationOutbox,
    meta: personalData,
    queryFn: async () => {
      const res = await api.notifications.outbox.$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Получатели уведомлений о заявках сайта, готовность каналов (имя бота для привязки) и куда
 * уведомления уходят сейчас. Владельцу и администратору сайта, редактору API ответит 403
 */
export const siteNotificationsQuery = (siteId: string) =>
  queryOptions({
    queryKey: queryKeys.siteNotifications(siteId),
    meta: personalData,
    queryFn: async () => {
      const res = await api.sites[':siteId'].notifications.$get({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Последние письма очереди, новые сверху */
export const mailOutboxQuery = () =>
  queryOptions({
    queryKey: queryKeys.mailOutbox,
    queryFn: async () => {
      const res = await api.mail.outbox.$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/** Id шаблона письма — тот же список, что у API */
export type MailTemplateId = Parameters<
  (typeof api.mail.templates)[':template']['preview']['$get']
>[0]['param']['template']

/** Опубликованный шаблон на примерных данных */
export const mailPreviewQuery = (template: MailTemplateId) =>
  queryOptions({
    queryKey: queryKeys.mailPreview(template),
    queryFn: async () => {
      const res = await api.mail.templates[':template'].preview.$get({
        param: { template },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

/**
 * Кто вошёл. null — сессии нет (ответ 401): это не ошибка, а повод показать вход.
 * Не устаревает сам: сбрасывается при входе, выходе и любом 401
 */
export const meQuery = () =>
  queryOptions({
    queryKey: queryKeys.me,
    queryFn: async () => {
      const res = await api.me.$get()
      if (res.status === 401) return null
      if (res.status !== 200) throw await apiRequestError(res)
      const me = await res.json()
      return me.kind === 'user' ? me.user : null
    },
    staleTime: Number.POSITIVE_INFINITY,
  })

/**
 * Сменился пользователь (вход или выход): всё, что загружено до этого, — уже не про него.
 * Запрос «кто вошёл» не удаляем, а обновляем на месте: боковая панель подписана на него,
 * и удалённый запрос она бы так и показывала (clear() оставил бы в панели прошлого пользователя)
 */
export async function switchUser(queryClient: QueryClient, signedIn: boolean) {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== queryKeys.me[0] })
  if (signedIn) await queryClient.resetQueries({ queryKey: queryKeys.me })
  else queryClient.setQueryData(queryKeys.me, null)
}

/**
 * Доступ закрыли (403): загруженное раньше больше не показываем, экран скажет «Нет доступа». Без этого
 * при отказе в фоновом запросе на экране остались бы прежние данные из кеша
 */
export function forgetForbidden(error: unknown, query: Query<unknown, unknown, unknown>) {
  if (error instanceof ApiRequestError && error.status === 403) query.setState({ data: undefined })
}

/**
 * Пометка запросов с персональными данными (заявки, люди, оплаты). После смены роли открытый экран
 * не показывает их, пока сервер не ответит заново: связь могла пропасть, и отказа долго не будет
 */
export const personalData = { personal: true }

// Не ждём ответа о новых правах: он тоже может задержаться. resetQueries отменяет
// начатые со старыми правами чтения и заново запрашивает только открытые данные.
function resetAccess(client: QueryClient) {
  void client.resetQueries({
    predicate: ({ meta, queryKey }) =>
      meta === personalData || queryKey[0] === 'mail' || queryKey[0] === 'status',
  })
  void client.resetQueries({ queryKey: queryKeys.me, exact: true })
}

export function adminMutations(onError: (error: unknown) => void) {
  return new MutationCache({
    onError(error, _variables, _result, _mutation, { client }) {
      onError(error)
      if (!(error instanceof ApiRequestError) || error.status !== 403) return
      // Неверный пароль — тоже 403, но права прежние. Запрос «кто вошёл» читают экраны: сброс
      // на миг прятал форму, и поле пароля с ошибкой теряло фокус
      if (error.code === INVALID_PASSWORD_CODE) return
      resetAccess(client)
      void client.invalidateQueries({
        predicate: ({ queryKey }) => queryKey[0] === 'sites' && queryKey.length === 2,
      })
    },
  })
}

/**
 * Роль на сайте сменилась: загруженное с прежними правами — не для новой. Открытый экран
 * перечитывается, остальное загрузится заново, когда понадобится
 */
export async function switchSiteRole(queryClient: QueryClient, siteId: string) {
  const queryKey = queryKeys.site(siteId)
  queryClient.removeQueries({ queryKey, type: 'inactive' })
  resetAccess(queryClient)
  await queryClient.invalidateQueries({ queryKey, predicate: ({ meta }) => meta !== personalData })
}

export const mailTemplatesQuery = (siteId?: string) =>
  queryOptions({
    queryKey: siteId ? ['sites', siteId, 'mail-templates'] : ['mail', 'editable-templates'],
    queryFn: async () => {
      const res = siteId
        ? await api.sites[':siteId']['mail-templates'].$get({ param: { siteId } })
        : await api.mail.templates.$get()
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })
export type EditableMailTemplate = import('hono/client').InferResponseType<
  typeof api.mail.templates.$get,
  200
>[number]

/**
 * Действие с текстом письма. version — версия текста, на котором открыт редактор: сохранение,
 * публикация, отмена и сброс не затрут то, что за это время сохранил другой человек или токен
 * (409). Ответ — предпросмотр или новая версия текста
 */
export async function changeMailTemplate(
  siteId: string | undefined,
  template: string,
  action: 'draft' | 'publish' | 'discard' | 'reset' | 'preview',
  text: MailTemplateText,
  version?: string,
) {
  const endpoint = siteId
    ? api.sites[':siteId']['mail-templates'][':template']
    : api.mail.templates[':template']
  const input = { param: { siteId: siteId ?? '', template }, json: text }
  if (action === 'preview') {
    const res = await endpoint.preview.$post(input)
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  }
  const versioned = { ...input, query: { version } }
  if (action === 'discard') {
    const res = await endpoint.draft.$delete(versioned)
    if (res.status !== 200) throw await apiRequestError(res)
    return res.json()
  }
  const res =
    action === 'draft'
      ? await endpoint.draft.$put(versioned)
      : action === 'publish'
        ? await endpoint.publish.$post(versioned)
        : await endpoint.$delete(versioned)
  if (res.status !== 200) throw await apiRequestError(res)
  return { version: (await res.json()).version }
}
