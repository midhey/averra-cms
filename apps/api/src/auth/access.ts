import type { TokenRights } from '@averra/schema'
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { siteMembers, sites } from '../db/schema'

export type UserRole = 'owner' | 'member'
export type MemberRole = 'editor' | 'client'
/**
 * Роль на конкретном сайте: владелец — на любом, участник — по site_members, токен — editor.
 * client в базе — «Администратор сайта» в админке: ключ прежний, чтобы прошлая версия после
 * отката читала базу (Разработчику → Безопасность, «Роли»)
 */
export type SiteRole = 'owner' | MemberRole

/**
 * Какие роли выдаёт роль на сайте: при приглашении, смене роли и возврате доступа. Владелец —
 * любые, в том числе второго владельца. Администратор сайта — только редакторов: свои права или
 * права студии он не раздаёт. Редактор доступ не раздаёт. Чью роль можно менять и чьи приглашения
 * отзывать — то же правило (manageable)
 */
export const assignableRoles: Record<SiteRole, readonly SiteRole[]> = {
  owner: ['owner', 'client', 'editor'],
  client: ['editor'],
  editor: [],
}

export const canAssign = (actor: SiteRole, role: SiteRole) => assignableRoles[actor].includes(role)

export type SessionUser = { id: string; name: string; email: string; role: UserRole }

/** Кто делает запрос: человек из админки (cookie) или программа с токеном (MCP) */
export type Actor =
  | { kind: 'user'; user: SessionUser }
  | {
      kind: 'token'
      tokenId: string
      siteId: string
      /**
       * Права токена сверх черновиков страниц (api_tokens): без права действие из tokenGrants
       * закрыто, как бы ни решала таблица ролей
       */
      rights: TokenRights
      learnAudio?: true
    }

/**
 * Что можно делать на сайте. Одна таблица на все маршруты: маршрут объявляет действие,
 * а решает эта таблица. Токен MCP получает права редактора на своём сайте, но публикация,
 * удаление и черновики блоков и оформления — только по своим правам (tokenGrants)
 */
const permissions = {
  'preview.share': ['owner', 'client'],
  'site.read': ['owner', 'editor', 'client'],
  // Страницы и картинки — у всех, кто работает с сайтом. Администратор сайта (client) — человек
  // заказчика: свой контент он ведёт сам, без студии, поэтому создаёт, публикует и удаляет
  // страницы. Редактор пишет контент (на будущее — блоги): тоже страницы и картинки целиком
  'page.edit': ['owner', 'editor', 'client'],
  'page.create': ['owner', 'editor', 'client'],
  'page.publish': ['owner', 'editor', 'client'],
  'page.delete': ['owner', 'editor', 'client'],
  // Перенос страницы в другой раздел: адрес меняется на сайте сразу, без «Опубликовать», поэтому
  // право то же, что у публикации
  'page.move': ['owner', 'editor', 'client'],
  'media.upload': ['owner', 'editor', 'client'],
  'media.delete': ['owner', 'editor', 'client'],
  // Участники: владелец — всех, администратор сайта — только редакторов (кого именно, решает
  // assignableRoles ниже). Редактор доступ к сайту не раздаёт
  'members.invite': ['owner', 'client'],
  // Заявки с форм — персональные данные посетителей. Их видит и обрабатывает администратор сайта:
  // это его бизнес и его заявки (оператор персональных данных), и владелец установки. Редактору,
  // который пишет контент, они не нужны. Токену API (MCP) — никогда, см. personalData
  'leads.read': ['owner', 'client'],
  // «Обработана», удаление (в том числе по просьбе посетителя)
  'leads.manage': ['owner', 'client'],
  // Сколько хранить заявки, подтверждать ли посетителю и куда уходят уведомления о заявках
  // (адреса почты и чаты Telegram в разделе «Уведомления»): в уведомлениях — те же персональные
  // данные, и решает о них тот же, кто их видит. Служебные уведомления и каналы — только владелец
  'leads.settings': ['owner', 'client'],
  'mail.templates': ['owner', 'client'],
  'mail.templates.draft': ['owner', 'client'],
  // Полный экспорт данных сайта (принцип 8 «клиент не заложник»): в нём заявки, поэтому — тем же,
  // кто видит заявки. Администратор сайта забирает свои данные сам, без студии
  'site.export': ['owner', 'client'],
  // SEO и настройки сайта (раздел «SEO»): индексация, адрес, редиректы, счётчики, иконка,
  // «Организация» (контакты и реквизиты), cookie. Это сайт заказчика: сменился телефон или нужен
  // счётчик — администратор сайта делает это сам. Редактору, который пишет контент, — нет
  'site.settings': ['owner', 'client'],
  // Тема сайта (экран «Тема»): цвета и шрифты на весь сайт сразу. Это фирменный стиль, который
  // делает студия: одна правка меняет каждую страницу, а проверка контраста не ловит «некрасиво».
  // Администратор сайта и редактор видят тему только для чтения
  'theme.edit': ['owner'],
  // Черновик можно доверить токену: результат проверит человек до публикации
  'theme.draft': ['owner'],
  // Шапка сайта, меню и подвал: тексты, пункты, кнопка, логотип — контакты и навигация заказчика,
  // их меняет администратор сайта. Публикация пересобирает весь сайт; редактору (контент) — нет
  'header.edit': ['owner', 'client'],
  'header.draft': ['owner', 'client'],
  // История курсов: просмотр версий и возврат урока в черновик. Возврат курса и юнита меняет и
  // доступ, поэтому он под learn.manage
  'learn.history': ['owner', 'client', 'editor'],
  'learn.edit': ['owner', 'client', 'editor'],
  'learn.manage': ['owner', 'client'],
  'learn.audio.status': ['owner', 'client'],
  'learn.audio': [],
  'learn.unit.create': ['owner', 'client'],
  'learn.publish': ['owner', 'client'],
  'learn.lesson.publish': ['owner', 'client', 'editor'],
  'learn.delete': ['owner', 'client'],
  'learn.students': ['owner', 'client'],
  'learn.sales': ['owner', 'client'],
  // Вид шапки и подвала: раскладка, липкость, линия, форма и наведение кнопки, меню на телефоне,
  // фон подвала, шрифт его текста. Это фирменный стиль, как тема: одна правка меняет каждую
  // страницу, а проверка контраста не ловит «некрасиво». Тексты, ссылки и логотип (header.edit)
  // администратор сайта меняет сам, вид — владелец, который делал сайт. Маршрут проверяет его
  // только у правки, которая вид меняет (headerLookOf, footerLookOf)
  'header.look': ['owner'],
  // Свои блоки (раздел «Свои блоки»): поля, шаблон Liquid и CSS — это код, который выводится на
  // каждой странице с блоком. Пишет его разработчик студии, который ставит установку и владеет ею,
  // и он же отвечает за то, что блок не ломает сайт. Остальные роли только заполняют свои блоки
  // на страницах (page.edit) и видят опубликованные определения (site.read). Токену API — нет
  // (tokenDenied): читать опубликованные он может, а менять — по отдельному праву токена.
  // Скрипт сайта (свой JS на каждой странице и домены для CSP) — тот же код, то же право:
  // публикует его только владелец
  'blocks.define': ['owner'],
  // Черновики своих блоков: читать их, создавать блок, сохранять черновик, проверять шаблон. Людям —
  // только владелец, как blocks.define. Токену API (MCP) — только с правом токена (tokenGrants):
  // роль «редактор» у него ничего не решает. Публикует и удаляет определение по-прежнему человек.
  // Черновик скрипта сайта — то же право
  'blocks.draft': ['owner'],
  // Обновить установку до новой версии кнопкой в «Состоянии установки» (POST /api/status/update).
  // Действие не с сайтом, а с сервером: обновление останавливает админку и приём заявок, меняет код
  // всей установки и, если не встанет, откатывает базу из бэкапа. За сервер отвечает студия —
  // владелец установки. Остальные роли о сервере не решают, токену API — никогда (tokenDenied).
  // Проверяет его requireInstallation, а не requireSite: в адресе нет сайта
  'installation.update': ['owner'],
  // Токены API (раздел «Доступ для ИИ»): выпустить, посмотреть, поменять права, отозвать. Токен —
  // ключ к сайту в чужой программе; кому его дать, решает студия, которая отвечает за установку.
  // Токену — никогда (tokenDenied): иначе программа выдала бы себе права или новый токен
  'tokens.manage': ['owner'],
} as const satisfies Record<string, readonly SiteRole[]>

export type Permission = keyof typeof permissions

/**
 * Действия с персональными данными посетителей. Токену API в них отказано при любой таблице выше:
 * токен живёт в конфиге программы (MCP, нейронка), и через него персональные данные не уходят
 */
export const personalData: ReadonlySet<Permission> = new Set([
  'learn.students',
  'learn.sales',
  'leads.read',
  'leads.manage',
  'leads.settings',
  'site.export',
])

/** Публикация шапки или подвала с изменённым видом без права header.look */
export const LOOK_PUBLISH_LOCKED =
  'В черновике изменён вид шапки или подвала (раскладка, кнопка, меню на телефоне, фон). Опубликовать его может владелец установки. Тексты, ссылки и логотип можно публиковать, когда вид совпадает с сайтом'

export const TOKEN_PERSONAL_DATA_MESSAGE =
  'Токену API заявки недоступны: в них персональные данные посетителей. Смотрите их в админке'

/** У токена есть доступ к черновикам, даже если роль редактора не даёт этого человеку */
export const tokenOpen: ReadonlySet<Permission> = new Set([
  'mail.templates.draft',
  'learn.unit.create',
  'learn.audio.status',
])

/** У ключа коннектора нет даже базового доступа к черновикам и медиатеке. */
export function isLearnAudioRequest(method: string, path: string) {
  return (
    (method === 'GET' && /^\/api\/sites\/[^/]+\/learn\/audio\/queue$/.test(path)) ||
    (method === 'PUT' && /^\/api\/sites\/[^/]+\/learn\/audio\/[^/]+$/.test(path)) ||
    (method === 'POST' && /^\/api\/sites\/[^/]+\/learn\/audio\/[^/]+\/failure$/.test(path))
  )
}

export const LEARN_AUDIO_TOKEN_MESSAGE =
  'Токен компьютера даёт доступ только к очереди и загрузке озвучки'

/** Публикация, снятие с сайта и история меняют весь сайт: их решает человек в админке */
export const tokenDenied: Partial<Record<Permission, string>> = {
  'learn.history': 'Историю курсов смотрит и возвращает человек в админке',
  'learn.manage': 'Настройки обучения и порядок уроков меняют в админке',
  'learn.publish': 'Курсы и юниты публикует человек в админке',
  'learn.lesson.publish': 'Уроки и статьи справочника публикует человек в админке',
  'learn.delete': 'Юниты и уроки удаляет человек в админке',
  'preview.share': 'Ссылки на черновики выпускает и отзывает человек в админке',
  'mail.templates': 'Письма публикует человек в админке: токену API доступны только черновики',
  'theme.edit':
    'Публикует и откатывает тему человек в админке: токену API доступны только черновики',
  // Шапка — на каждой странице, меню — навигация всего сайта: нейронка не видит, как шапка ляжет
  // на телефоне, а ошибка в ней видна на каждой странице
  'header.edit':
    'Публикует, снимает с сайта и откатывает шапку, меню и подвал человек в админке: токену API доступны только черновики',
  'header.look':
    'Публикует, снимает с сайта и откатывает шапку, меню и подвал человек в админке: токену API доступны только черновики',
  // Нейронка не решает, когда остановить сервер ради новой версии: это решение человека
  'installation.update': 'Обновлять установку токену API нельзя: это делает владелец в админке',
  // Блок — код на каждой странице с ним. Токен с правом на черновики (blocks.draft) пишет
  // черновик, а что уйдёт на сайт, решает человек, прочитав код
  'blocks.define':
    'Публикует, удаляет и откатывает свои блоки и скрипт сайта только владелец в админке: токену API доступны черновики, если владелец их разрешил',
  'tokens.manage': 'Токены API выпускает и отзывает владелец в админке: токену это недоступно',
  // SEO и настройки: адрес, редиректы, счётчики, контакты и реквизиты. Закрыто отдельно от таблицы
  // ролей: даже если когда-нибудь редактору дадут SEO, токен (он «редактор») его не получит
  'site.settings': 'SEO и настройки сайта меняют в админке: токену API они недоступны',
}

/** Где владелец включает право токена: одна подсказка для всех отказов по праву */
const GRANT_HINT =
  'Владелец включает его в админке (Разработка → Доступ для ИИ) или командой token:grant (pnpm token:grant, на сервере — node dist/server/token-grant.js)'

/**
 * Действия, которые токен получает не по роли, а по отдельному праву, выданному владельцем
 * (колонки api_tokens). Роль «редактор» у токена их не открывает, а без права — 403 с подсказкой.
 * При выпуске эти права включаются только по явному выбору владельца.
 */
export const tokenGrants: Partial<
  Record<Permission, { grant: keyof TokenRights; message: string }>
> = {
  'theme.draft': {
    grant: 'designDraft',
    message: `Черновики темы этому токену не разрешены. ${GRANT_HINT}: право «Черновики темы, шапки и подвала», в команде --design-draft on`,
  },
  'header.draft': {
    grant: 'designDraft',
    message: `Черновики шапки, меню и подвала этому токену не разрешены. ${GRANT_HINT}: право «Черновики темы, шапки и подвала», в команде --design-draft on`,
  },
  'blocks.draft': {
    grant: 'blocksDraft',
    message: `Черновики своих блоков и скрипта сайта этому токену не разрешены. ${GRANT_HINT}: право «Черновики своих блоков», в команде --blocks-draft on`,
  },
  // Публикация уводит черновик на сайт к посетителям, «Собрать заново» — тоже публикация
  'page.publish': {
    grant: 'publish',
    message: `Публиковать этому токену не разрешено: он сохраняет только черновики, а публикует человек в админке. ${GRANT_HINT}: право «Публикация страниц», в команде --publish on`,
  },
  'page.move': {
    grant: 'publish',
    message: `Переносить страницы этому токену не разрешено: адрес на сайте меняется сразу. ${GRANT_HINT}: право «Публикация страниц», в команде --publish on`,
  },
  // Удалённую страницу и картинку не вернуть: удаление — отдельное право
  'page.delete': {
    grant: 'delete',
    message: `Удалять страницы этому токену не разрешено. ${GRANT_HINT}: право «Удаление страниц и картинок», в команде --delete on`,
  },
  'media.delete': {
    grant: 'delete',
    message: `Удалять картинки этому токену не разрешено. ${GRANT_HINT}: право «Удаление страниц и картинок», в команде --delete on`,
  },
}

export function can(role: SiteRole, permission: Permission) {
  return (permissions[permission] as readonly SiteRole[]).includes(role)
}

/** Что не разрешено, человеческим языком — для 403 */
export const forbiddenMessages: Record<Permission, string> = {
  'preview.share': 'Делиться черновиками могут владелец и администратор сайта',
  'site.read': 'Нет доступа к сайту',
  'page.edit': 'Править страницы этого сайта нельзя',
  'learn.history': 'История курсов доступна участникам сайта',
  'learn.edit': 'Править курсы этого сайта нельзя',
  'learn.manage': 'Настройки обучения и порядок уроков меняют владелец и администратор сайта',
  'learn.audio.status': 'Озвучка доступна владельцу и администратору сайта',
  'learn.audio': 'Подключите компьютер в разделе «Обучение → Озвучка»',
  'learn.unit.create': 'Юниты создают владелец и администратор сайта',
  'learn.publish': 'Курсы и юниты публикуют владелец и администратор сайта',
  'learn.lesson.publish': 'Уроки и статьи справочника публикуют участники сайта',
  'learn.delete': 'Юниты и уроки удаляют владелец и администратор сайта',
  'learn.students': 'Данные учеников доступны владельцу и администратору сайта',
  'learn.sales': 'Продажи доступны владельцу и администратору сайта',
  'page.create': 'Создавать страницы этого сайта нельзя',
  'page.publish': 'Публиковать на этом сайте нельзя',
  'page.delete': 'Удалять страницы этого сайта нельзя',
  'page.move': 'Переносить страницы этого сайта нельзя',
  'media.upload': 'Загружать картинки на этот сайт нельзя',
  'media.delete': 'Удалять картинки этого сайта нельзя',
  'members.invite': 'Участников приглашают владелец и администратор сайта',
  'leads.read': 'Заявки видят владелец и администратор сайта',
  'leads.manage': 'Обрабатывать заявки могут владелец и администратор сайта',
  'mail.templates': 'Письма меняют владелец и администратор сайта',
  'mail.templates.draft': 'Черновики писем меняют владелец и администратор сайта',
  'leads.settings': 'Настройки заявок меняют владелец и администратор сайта',
  'site.export': 'Выгрузить все данные сайта могут владелец и администратор сайта: в них заявки',
  'site.settings': 'SEO и настройки сайта меняют владелец и администратор сайта',
  'theme.draft': 'Черновик темы сайта меняет владелец установки',
  'header.draft': 'Черновики шапки, меню и подвала меняют владелец и администратор сайта',
  'theme.edit': 'Тему сайта меняет владелец установки',
  'header.edit': 'Шапку, меню и подвал сайта меняют владелец и администратор сайта',
  'header.look':
    'Вид шапки и подвала (раскладку, линию, кнопку, меню на телефоне, фон) меняет владелец установки. Тексты, ссылки и логотип можно менять',
  'blocks.define': 'Свои блоки и скрипт сайта создаёт и меняет только владелец установки',
  'blocks.draft': 'Черновики своих блоков и скрипта сайта меняет владелец установки',
  'installation.update': 'Обновить установку может только владелец',
  'tokens.manage': 'Токены API выпускает и отзывает только владелец',
}

/**
 * Почему действие на сайте не разрешено, или undefined. Порядок для токена: ключ озвучки →
 * персональные данные → запреты токену → его отдельные права → таблица ролей. Спрашивают requireSite
 * и маршрут, где одно действие тянет за собой другое (удаление раздела переносит вложенные)
 */
export function refusalOf(actor: Actor, role: SiteRole, permission: Permission) {
  if (actor.kind === 'token') {
    if (actor.learnAudio) {
      return permission === 'learn.audio' ? undefined : LEARN_AUDIO_TOKEN_MESSAGE
    }
    if (personalData.has(permission)) {
      return permission === 'learn.students' || permission === 'learn.sales'
        ? forbiddenMessages[permission]
        : TOKEN_PERSONAL_DATA_MESSAGE
    }
    const denied = tokenDenied[permission]
    if (denied) return denied
    // Право выдано токену отдельно от роли: есть — пускаем, нет — подсказка, как его включить
    const grant = tokenGrants[permission]
    if (grant) return actor.rights[grant.grant] ? undefined : grant.message
    if (tokenOpen.has(permission)) return undefined
  }
  return can(role, permission) ? undefined : forbiddenMessages[permission]
}

/** Роль на сайте или undefined, если сайта нет или он чужой — снаружи это неразличимо */
export async function siteRoleOf(
  db: Db,
  actor: Actor,
  siteId: string,
): Promise<SiteRole | undefined> {
  if (actor.kind === 'token') return actor.siteId === siteId ? 'editor' : undefined

  if (actor.user.role === 'owner') {
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId))
    return site ? 'owner' : undefined
  }

  const [member] = await db
    .select({ role: siteMembers.role })
    .from(siteMembers)
    .where(and(eq(siteMembers.siteId, siteId), eq(siteMembers.userId, actor.user.id)))
  return member?.role
}

/**
 * Роли на установке для действия без сайта в адресе (installation.*): владелец установки — owner,
 * участник — его роли на сайтах установки, токен — editor (как на своём сайте)
 */
export async function installationRolesOf(db: Db, actor: Actor): Promise<SiteRole[]> {
  if (actor.kind === 'token') return ['editor']
  if (actor.user.role === 'owner') return ['owner']
  const rows = await db
    .select({ role: siteMembers.role })
    .from(siteMembers)
    .where(eq(siteMembers.userId, actor.user.id))
  return rows.map((row) => row.role)
}
