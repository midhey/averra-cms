---
title: API
description: "Все маршруты API Averra: вход, права, форматы ошибок и что отвечает каждый маршрут."
sidebar:
  order: 7
---

Для разработчика админки, MCP или своей интеграции. После страницы вы найдёте нужный маршрут,
будете знать, кто его может вызвать и какие ошибки ждать.

API — Hono, все маршруты под `/api`. Типы API (`AppType`) читают админка и MCP: они ходят в него
типизированным клиентом Hono, и опечатка в пути не скомпилируется.

## Вход и права

- **Cookie сессии** Better Auth (httpOnly, `SameSite=Lax`, в проде `Secure`) — для людей из админки.
  Изменяющие запросы с cookie принимаются только с `Origin` админки (`ADMIN_URL`).
- **`Authorization: Bearer <токен>`** — токен API, редактор на одном сайте, но публикация, удаление
  и черновики своих блоков — только по правам токена (`tokenGrants` в `src/auth/access.ts`,
  [Токены](/averra-cms/mcp/tokens/)). Origin не проверяется: браузер сам токен не подставит.
- **Закрыто по умолчанию.** Без входа открыты только маршруты с пометкой «открыт» ниже и
  `/api/auth/*` — там решает Better Auth. Остальное без входа — 401.
- **Права сайта** решает одна таблица действий (`src/auth/access.ts`): маршрут объявляет действие
  (`requireSite(db, 'page.publish')`), а не проверяет роль сам. Кто что может —
  [Роли](/averra-cms/admin/).
- **Персональные данные** (заявки, полная выгрузка) токену запрещены всегда — 403.

## Ссылки на черновики

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/preview-links` | Активные ссылки без токена и хеша. `preview.share`: владелец и администратор сайта, токену API запрещено |
| `POST /api/sites/:siteId/preview-links` | `{ name, days?: 1 | 3 | 7 }`, по умолчанию 3 дня. 201: id, подпись, даты, `token` и `url` на домене админки; секрет только в этом ответе |
| `DELETE /api/sites/:siteId/preview-links/:id` | Отзыв ссылки этого сайта, 204; неизвестная или чужая — 404 |
| `GET /api/preview/:token/*` | **Открыт по секрету ссылки**, без сессии: текущая страница черновика, тема, шапка, подвал, определения используемых своих блоков без скриптов, картинки и цели навигации. Пустой путь — главная. Истёкшая, отозванная или неверная ссылка и отсутствующая страница — 404 с `ApiError` |

Управление требует `preview.share` через `requireSite`; выпуск, список и отзыв недоступны редактору
и любому токену API. Срок и отзыв проверяются на каждый запрос снимка. Ответы — `Cache-Control:
no-store`, `Referrer-Policy: no-referrer`, публичный снимок также `X-Robots-Tag: noindex, nofollow`.
Документ `/preview/<токен>/<путь>` — отдельный вход админки, а не маршрут API; он загружает снимок с
`credentials: omit`. Логи API исключают запросы с токеном в пути.

## Ошибки

Один формат, по-русски, включая 404 неизвестного маршрута, 500 и ответы Better Auth:

```json
{ "error": { "code": "conflict", "message": "Такой адрес уже есть", "issues": [{ "path": "slug", "message": "…" }] } }
```

| Код | Когда |
|---|---|
| 400 `validation` | вход не прошёл схему; `issues` — путь до каждого кривого поля |
| 401 | не вошёл, сессия кончилась или токен недействителен |
| 403 | роль на сайте есть, но действие ей не разрешено |
| 404 | нет сайта или страницы — **или сайт чужой**: снаружи это неразличимо |
| 409 `conflict` | запрос верный, но спорит с базой (адрес занят, картинка используется) |
| 410 | ссылка из письма была, но больше не действует (приглашение принято, отозвано, истекло) |
| 413, 415 | файл или тело слишком большие; тип файла не тот |
| 429 `rate_limited` | лимит попыток |
| 503 `mail_disabled` | действию нужна почта, а её нет |

Создание отвечает 201 с созданным, удаление — 204 без тела.

## Служебные

| Запрос | Что делает |
|---|---|
| `GET /api/health` | API жив. **Открыт** |
| `GET /api/health/ready` | API и база готовы; база не отвечает — 503. Открыт в API, версии в ответе нет. На сервере **только изнутри**: Caddy отвечает на него снаружи 404, спрашивают его healthcheck образа, `install.sh` и `averra.sh` |
| `GET /api/status` | состояние установки — только владелец, `Cache-Control: no-store`. См. [Состояние](/averra-cms/install/status/) |
| `POST /api/status/update` | «Обновить до X»: вход `{ version }` (`UpdateRequestInput`), кладёт файл-заявку для хоста — 202 `{ version, requestedAt }`. Только владелец (`installation.update`): администратору сайта, редактору и токену API — 403. 409 `conflict` — заявка уже лежит или идёт обновление, версия не та, что доступна; 409 `update_unavailable` — обновлять из админки нельзя (нет хостовой части, выключено, некому забирать заявки, нет папки заявок, ломающий релиз, неудачный откат, обновление до этой версии уже откатилось). См. [Обновление](/averra-cms/install/updates/) |

| `POST /api/status/check-update` | Владелец запрашивает проверку релизов (`installation.update`, токену отказ). 202 — заявка или уже ожидающая заявка с requestedAt; 200 с requestedAt: null — проверка недавно была или хост недоступен. Не чаще раза в 5 минут. |

## Вход, пароль, кто я

| Запрос | Что делает |
|---|---|
| `POST /api/auth/sign-in/email` | вход `{ email, password }`, ставит cookie. Не больше 3 попыток за 10 секунд с IP |
| `/api/auth/*` | остальное Better Auth: `sign-out`, `get-session` и т. п. **Открыт** — решает Better Auth |
| `POST /api/auth/verify-password` | закрыт (404): через уведённую сессию по нему подбирали бы пароль мимо лимита |
| `POST /api/auth/change-password` | `{ currentPassword, newPassword }` → новая cookie, остальные входы завершаются. Неверный пароль — 403 `invalid_password`; не больше 5 неудач за 15 минут на пользователя (общий счётчик с паролем у настроек SMTP) |
| `GET /api/password-reset` | работает ли сброс по почте: `{ available }`. **Открыт** |
| `POST /api/auth/request-password-reset` | «Забыли пароль?»: `{ email }`. Ответ всегда `200 { status: "sent" }` и не раньше 300 мс. 5 запросов за 15 минут с IP, 3 — на адрес. Нет почты — 503 |
| `POST /api/auth/reset-password` | новый пароль по ссылке `{ token, newPassword }`; ссылка негодная — 400 `invalid_token`. Все сессии завершаются |
| `GET /api/auth/reset-password/:token` | закрыт (404): токен в пути попал бы в лог |
| `GET /api/me` | кто вошёл: `{ kind: "user", user }` или `{ kind: "token", token: { id, siteId, rights } }` |
| `PATCH /api/me` | своё имя `{ name }` (`ProfileUpdate`: одна строка, до 80) → `{ kind: "user", user }`. Токену — 403 |
| `GET /api/me/sessions` | сколько ещё действующих входов, кроме этого: `{ others }`. Токену — 403 |
| `POST /api/me/sessions/revoke-others` | «Выйти на других устройствах»: все сессии, кроме этой, удаляются → `{ revoked }`. Токену — 403 |

Вход отключённого участника — 403 `account_disabled` («Доступ к админке отключён»).

## Сайты и страницы

Одна установка — один сайт ([почему](/averra-cms/decisions/single-site/)). Его создаёт API при
первом запуске, создания сайтов в API нет. Маршруты с `:siteId` остаются: это задел под мультисайт,
и по ним ходят админка, MCP и сборщик, узнав id из `GET /api/site`.

| Запрос | Что делает |
|---|---|
| `GET /api/site` | сайт, с которым работает пришедший: человеку — сайт установки (нет доступа — 403 `no_site_access`: админка предлагает выйти), токену — его сайт. `{ id, name, url, otherSites }`: `url` — `SITE_URL` или `null`, `otherSites` — сколько ещё сайтов в базе (только владельцу, иначе `null`) |
| `GET /api/site/snapshot` | снимок сайта установки, как `…/:siteId/snapshot`: рендереру без `CMS_SITE_ID`. **Открыт** |
| `GET /api/site/fallback/<путь>` | адрес домена сайта, где нет файла (Caddy, `handle_errors 404`): редирект из настроек — 301 с `Location` (строка запроса исходного адреса переходит в «куда» без своей), иначе 404 со страницей `404.html` текущей версии сайта (без сборки — короткая страница API). `no-cache`. **Открыт** |
| `GET /api/sites` | для совместимости (`list_sites` в MCP): владельцу — все сайты базы, участнику — свои, токену — его сайт |
| `GET /api/sites/:siteId` | сайт: название, тема, роль вошедшего (`access`), `newLeads` (или `null`, если роли заявки не видны), `hiddenFromSearch`, `seo` — что нужно SEO страницы (`SiteSeo`: шаблон заголовка, описание и картинка по умолчанию, адрес сайта, скрыт ли; людям ещё `organization` — название, телефон, почта и улица из «SEO → Организация» для сверки с «Контактами»: всем ролям, и редактору, хотя саму «SEO → Организация» читают и правят только владелец и администратор сайта (`site.settings`) — редактор правит «Контакты» и должен видеть, с чем их сверяют). Всем, кто видит сайт, и токену (без `organization`: телефон ИП — персональные данные) |
| `GET /api/sites/:siteId/snapshot` | всё для рендерера: сайт (`name`, `theme`, `url` — адрес из настроек или `SITE_URL`, `settings` — настройки SEO; организация — только при опубликованной главной), опубликованные страницы с `publishedAt` и справочник `media` (картинки страниц и настроек). **Открыт** |
| `GET /api/sites/:siteId/pages` | массив страниц без блоков: `slug`, `title`, `updatedAt`, `publishedAt`, `hasUnpublishedChanges`. Без параметров — полный список для совместимости. С любым параметром `q` (поиск по заголовку и адресу без учёта регистра, до 200 символов, `%` и `_` буквальны), `state` (`draft` — без публикации, `published` — есть опубликованная версия, `unpublished` — черновик отличается от сайта, включая новые страницы), `limit` (1–100, по умолчанию 20), `offset` (0–2147483647, по умолчанию 0) — порция того же массива и заголовок `X-Total-Count` с общим числом после фильтров, до пагинации. Порядок: главная первой, остальные по адресу. Право `site.read` |
| `POST /api/sites/:siteId/pages` | создать `{ slug, title, template: "empty" \| "hero" }`; адрес занят — 409 |
| `GET /api/sites/:siteId/pages/:slug` | страница с черновиком и опубликованной версией |
| `PUT /api/sites/:siteId/pages/:slug` | сохранить черновик `{ title, content: { blocks, seo?, hideHeader?, shortHeader?, hideFooter? } }`; `hideHeader: true` — шапки сайта на этой странице нет (промо), `shortHeader: true` — короткая шапка (логотип и «← На главную»), `hideFooter: true` — подвала нет, внизу только ссылки на документы; `seo` — `{ title?, description?, image?: { mediaId }, canonical?, noindex? }` (`PageSeo`). Нет страницы — создаёт. Картинка не из медиатеки сайта или SVG (в блоке или `seo.image`: SVG — только логотип и иконка) — 409 с путём до поля |
| `POST /api/sites/:siteId/pages/:slug/publish` | опубликовать черновик с заголовком; пишет версию в историю и ставит сборку |
| `DELETE /api/sites/:siteId/pages/:slug` | удалить вместе с историей; главную — 409; страницу, на которую ведёт пункт меню или кнопка шапки (на сайте или в черновике), — 409 с тем, что на неё ведёт |

## Тема сайта

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/theme` | `{ draft, published, unpublished }`: черновик темы, тема на сайте и есть ли между ними разница. Всем, кто видит сайт, и токену |
| `PUT /api/sites/:siteId/theme` | сохранить черновик (`ThemeInput`: схема `Theme` и контраст блокирующих пар). Плохой контраст, цвет не `#RRGGBB`, шрифт не из каталога — 400 с путём до поля. Сайт не меняется. Право `theme.draft`: владельцу и токену с `designDraft`; остальным ролям и токену без права — 403 с подсказкой `--design-draft on` |
| `POST /api/sites/:siteId/theme/publish` | черновик — на сайт: `theme_published`, проекция в `theme`, сборка в очередь. Черновик с плохим контрастом (тема до редактора тем) — 400. Только владелец (`theme.edit`); токену всегда 403 |

`GET /api/sites/:siteId` и снимок отдают тему на сайте в новом формате. Как пользоваться —
[Тема сайта](/averra-cms/admin/theme/), почему так —
[решение](/averra-cms/decisions/theme-contrast/).

## Шапка сайта и меню

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/header` | `{ draft, published, unpublished, targets, contacts }`: черновик шапки, шапка на сайте (`null` — её не публиковали, на сайте шапки нет), цели меню — страницы с блоками черновика и сайта (`published`, `hideHeader`, `hideFooter`, `overlay`), телефон и адрес из «SEO → Организация» для предпросмотра (токену — `null`: персональные данные; людям — `null`, пока главная не опубликована, как в снимке). Всем, кто видит сайт, и токену |
| `PUT /api/sites/:siteId/header` | сохранить черновик (схема `Header`: раскладка, до 8 пунктов `{ label, mobileLabel?, page?, block?, url?, newTab? }` — страница или внешняя ссылка `https://`, `tel:`, `mailto:`, логотип `brand`/`logoMark`/`logoText`, вид `look`, сборка только у липкой — иначе 400 с путём, например `menu.0.url`). Страницы или блока пункта нет нигде, логотипа нет в медиатеке, своего вида `custom.key` нет (ни опубликованного, ни черновика) или он не шапка, поля `custom.props` ему не подходят или картинки из `custom.props` нет в медиатеке сайта — 409 с путём до поля (`menu.2.block`, `logo`, `custom.key`, `custom.props.tagline`, `custom.props.….mediaId`). Сайт не меняется. Право `header.draft`: владельцу, администратору сайта и токену с `designDraft`; редактору и токену без права — 403. Вид (`layout`, `sticky`, `condense`, `overlay`, `look`, ключ своего вида `custom.key`) меняет среди людей только владелец (`header.look`): правка администратора сайта, которая его меняет, — 403 с кодом `look_locked` до остальных проверок; сверка ещё раз в самом сохранении, под блокировкой строки сайта (`FOR UPDATE`), поэтому вид, который владелец поменял между чтением и записью, тоже отклоняется. Админка по коду подтягивает новый вид и оставляет тексты Токен с `designDraft` меняет и вид черновика: человек проверит его до публикации. |
| `POST /api/sites/:siteId/header/publish` | черновик — на сайт (`header_published`), сборка в очередь. Пункт или кнопка ведут на неопубликованную страницу или блок, которого нет на опубликованной странице, свой вид не опубликован или его поля не подходят — 409 «Шапку не опубликовать. …» с путями. Владелец и администратор сайта (`header.edit`); токену всегда 403 |
| `DELETE /api/sites/:siteId/header` | убрать шапку с сайта: `header_published` — `NULL`, настройки остаются черновиком; сборка, если шапка была на сайте. Владелец и администратор сайта (`header.edit`); токену всегда 403 |

Снимок для сборки отдаёт `site.header` — опубликованную шапку или `null`, логотип шапки — в
справочнике `media`. Как пользоваться — [Шапка и меню](/averra-cms/admin/header/), почему так —
[решение](/averra-cms/decisions/site-header/).

## Свои блоки

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/custom-blocks` | `{ blocks }`: владельцу и токену с правом на черновики — все с черновиком (`draft`), опубликованным (`published`), `unpublished` и временем; администратору сайта, редактору и токену без права — только опубликованные (`draft: null`) |
| `POST /api/sites/:siteId/custom-blocks` | создать: `{ key, title, placement? }` → заготовка (заголовок и текст; у `placement: header` или `footer` — своя шапка или подвал), 201. Ключ занят — 409. Владельцу (`blocks.define`) и токену с правом на черновики (`blocks.draft`) |
| `GET /api/sites/:siteId/custom-blocks/:key` | блок с замечаниями (`problems`: часть, уровень, строка, текст) и страницами, где он стоит (`usage`). Владельцу и токену с правом на черновики |
| `POST /api/sites/:siteId/custom-blocks/check` | проверка без сохранения: `{ definition, data? }` → `{ problems, html, css }`. `html` — как блок выйдет на сайте на примере или на `data` (картинки — из медиатеки сайта). Ошибки шаблона, CSS и данных — в `problems`, а не 400. Права — `blocks.draft` |
| `PUT /api/sites/:siteId/custom-blocks/:key` | сохранить черновик (`CustomBlockDraft`, ключ и место `placement` те же — иначе 400). Структура полей — 400 с путём (`fields.1.name`), ошибки шаблона, CSS и примера — в `problems`, сохранению не мешают |
| `POST /api/sites/:siteId/custom-blocks/:key/publish` | тело `{ draft }` — черновик, который видел человек (`CustomBlockPublish`): черновик в базе с тех пор поменялся (его пишет и токен MCP) — 409 «Черновик изменили…», ничего не публикуется. Опубликовать: с ошибками — 400 (`path` — `template`, `css`, `example.…`, в тексте — строка); иначе версия в историю, сборка в очередь, `affected` — опубликованные страницы, чьи данные не подходят под новое определение, и `places` — опубликованные шапка или подвал с этим видом, чьи поля больше не подходят (`{ place, field?, message }`: `field` — поле своего вида, которое не подошло) |
| `GET /api/sites/:siteId/custom-blocks/:key/revisions` | версии, новые сверху |
| `POST /api/sites/:siteId/custom-blocks/:key/revisions/:revisionId/restore` | версия — в черновик |
| `DELETE /api/sites/:siteId/custom-blocks/:key` | удалить, 204. Блок на страницах (черновик или сайт) или выбран своим видом шапки или подвала — 409 со списком |
| `GET /api/sites/:siteId/custom-blocks/export` | файл `averra.custom-blocks` версии 1 с черновиками всех блоков (`content-disposition: attachment`) |
| `POST /api/sites/:siteId/custom-blocks/import` | `{ blocks, resolutions }`: блоки из файла — черновиками. Занятый ключ без решения — 409 (`resolutions.<ключ>`), ничего не записано; решение — `replace`, `skip` или `{ rename }` |
| `GET /api/sites/:siteId/script` | скрипт сайта: `{ draft, published, unpublished, problems }`, `draft` и `published` — `{ script, origins }`. Права — `blocks.draft` (владелец, токен с правом на черновики) |
| `PUT /api/sites/:siteId/script` | сохранить черновик (`SiteScript`). Домен с путём, пробелом, кавычкой или `;` — 400 у `origins.N`; ошибка разбора кода — в `problems`, сохранению не мешает. `blocks.draft` |
| `DELETE /api/sites/:siteId/script` | отменить черновик — снова как на сайте. `blocks.draft` |
| `POST /api/sites/:siteId/script/publish` | тело `{ draft }` — черновик, который видел человек: поменялся — 409; ошибка разбора — 400 (`path: script`); иначе на сайт и сборка в очередь. Только владелец (`blocks.define`), токену — никогда |

Сохранение черновика страницы проверяет поля своих блоков по опубликованным определениям (400 с
путём `content.blocks.N.props.…`), публикация страницы — ещё раз (409, если определение с тех пор
поменялось). Снимок для сборки отдаёт `customBlocks` — опубликованные определения по ключу (со
скриптом блока `script`) — и `site.script`: опубликованный скрипт сайта и домены для CSP.
Подробно — [Свои блоки](/averra-cms/dev/custom-blocks/).

## Подвал сайта

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/footer` | `{ draft, published, unpublished, policy, consent, cookieSettings, contacts }`: черновик подвала, подвал на сайте (`null` — его не публиковали, внизу прежняя полоса с документами), страница политики из «Cookie и согласие» (`{ slug, published }`), страница согласия (`{ slug: 'consent', published }`) для флажка «Ссылка на согласие», будет ли «Настройки cookie» (счётчики и режим согласия), реквизиты, контакты и соцсети из «SEO → Организация» для предпросмотра (токену — `null`; людям — `null`, пока главная не опубликована). Всем, кто видит сайт, и токену |
| `PUT /api/sites/:siteId/footer` | сохранить черновик (схема `Footer`: вид, фон `background`/`surface`/`accent`, линия, «О компании» до 200 символов, разделы, свой текст до 300 и его шрифт, «© и год», ссылка на согласие, логотип шапки, тексты формы; иначе 400). Сайт не меняется. Право `header.draft`: владельцу, администратору сайта и токену с `designDraft`; редактору и токену без права — 403. Вид (`layout`, `tone`, `divider`, `textFont`, ключ своего вида `custom.key`) — среди людей только владелец (`header.look`), как у шапки (403 с кодом `look_locked`). Своего вида нет, он не подвал, поля не подходят или картинки из `custom.props` нет в медиатеке — 409 с путём (`custom.key`, `custom.props.…`). Токен с `designDraft` меняет и вид черновика: человек проверит его до публикации. |
| `POST /api/sites/:siteId/footer/publish` | черновик — на сайт (`footer_published`), сборка в очередь. Большой подвал без опубликованной политики — 409 «Подвал не опубликовать: …» с путём `layout`; свой вид не опубликован или его поля не подходят — 409 с путём `custom.…`. Владелец и администратор сайта (`header.edit`); токену всегда 403 |
| `DELETE /api/sites/:siteId/footer` | убрать подвал с сайта: `footer_published` — `NULL` (снова прежняя полоса), настройки остаются черновиком; сборка, если подвал был на сайте. Владелец и администратор сайта (`header.edit`); токену всегда 403 |

Снимок для сборки отдаёт `site.footer` — опубликованный подвал или `null`. Как пользоваться —
[Подвал](/averra-cms/admin/footer/), почему так —
[решение](/averra-cms/decisions/site-footer/).

## SEO и настройки сайта (владелец и администратор сайта)

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/settings` | `{ settings, installationUrl, url }`: настройки (`SiteSettings`), адрес установки (`SITE_URL`) и адрес сайта, который из них выходит |
| `PATCH /api/sites/:siteId/settings` | сохранить присланные поля верхнего уровня (`SiteSettingsPatch`), остальные не меняются; группы (`verification`, `analytics`, `organization`, `redirects`, `cookies`) — целиком. Ставит сборку. Картинка не из медиатеки, SVG в `ogImage`, SVG в `icon`, из которого не собрался набор иконок (набор растеризуется до сохранения), редирект с адреса страницы и страница политики (`cookies.policyPage`), которой нет на сайте, — 409 с путём до поля |
| `POST /api/sites/:siteId/settings/legal-pages` | `{ document: 'privacy' \| 'consent', replaceDraft?: boolean }` — черновик страницы `/privacy` или `/consent` из шаблона (`legalPageContent`) с реквизитами организации и включёнными сервисами; 201 со страницей. Адрес занят — 409, страница не перезаписывается; с `replaceDraft: true` заменяется только черновик существующей страницы (200), опубликованная версия остаётся |

Владельцу и администратору сайта (`site.settings`); редактору и токену API — 403. Подробно —
[SEO](/averra-cms/admin/seo/), [Cookie и согласие](/averra-cms/admin/cookies/) и [решение](/averra-cms/decisions/seo-settings/).

## Иконки и карточки для соцсетей

Картинки, которые API рисует из настроек и страниц. Права у каждой — свои, в строке: собранный
сайт берёт иконки и карточки без входа, а предпросмотр черновика — только тем, кто видит сайт.

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/icons/:file` | иконка сайта из картинки настроек: `favicon.ico`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`; иконки нет — 404. Кеш в памяти, `no-cache`. **Открыт**: их берёт рендерер |
| `GET /api/sites/:siteId/og/:slug` | карточка опубликованной страницы для соцсетей: PNG 1200 × 630 из опубликованного заголовка ([решение](/averra-cms/decisions/og-card/)); страница не опубликована — 404. Кеш в памяти, `no-cache`. **Открыт**: её берёт рендерер |
| `GET /api/sites/:siteId/og-card?title=…` | та же карточка для заголовка черновика — предпросмотр в редакторе. `site.read`, `private, max-age=300`. Свой кеш, очередь не длиннее четырёх: сверх того — 429 |

## История

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/pages/:slug/revisions` | публикации, новые сверху, последние 100: `id`, `version`, `title`, `publishedAt`, `author` |
| `GET /api/sites/:siteId/pages/:slug/revisions/:revisionId` | версия с `content` |
| `POST /api/sites/:siteId/pages/:slug/revisions/:revisionId/restore` | вернуть версию в черновик; отвечает страницей. Не проходит нынешние схемы или в ней удалённая картинка — 409 |

## Медиатека

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/media` | `{ items, maxBytes }`: картинки с вариантами и предел размера файла; у каждой — `usage`, где она стоит: страницы (`kind: 'page'`, `state` — `draft`, `published` или `both`), логотип шапки (`header`), настройки SEO (`seo`, `roles`), свои блоки (`block`). Один проход по данным сайта на все картинки (`mediaUsage`) |
| `POST /api/sites/:siteId/media` | загрузить: multipart, поле `file` → 201. JPEG, PNG, WebP, AVIF — с вариантами; SVG — очищается (`sanitizeSvg`) и хранится одним файлом `image.svg`, до 256 КБ (`MAX_SVG_BYTES`). Не тот тип, битый SVG, DOCTYPE с сущностями, не UTF-8, без размеров (`viewBox`), слишком глубокий или со вложенной картинкой не того формата — 415 с причиной; слишком большой — 413 (тело сверх лимита обрывается, не дочитанным) |
| `DELETE /api/sites/:siteId/media/:mediaId` | удалить с файлами; стоит на странице, в настройках SEO (иконка, картинка для соцсетей, логотип), как логотип шапки или в своём блоке — 409 с тем, где стоит (черновики своих блоков названы только тому, кто их видит) |
| `GET /api/media/:mediaId/:file` | файл варианта (`480.avif`, `960.webp`…) или `image.svg` (`image/svg+xml` с `Content-Security-Policy: default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox` — `SVG_CSP`), `immutable`, `nosniff`. **Открыт** |

## Участники

| Запрос | Что делает |
|---|---|
Действие `members.invite`: владелец и администратор сайта, редактору и токену — 403. Кого можно
трогать — `assignableRoles` (`src/auth/access.ts`): администратору сайта — только редакторов,
иначе 403. `client` — администратор сайта.

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/members` | участники: владельцы, участники сайта и отключённые — `{ id, name, email, role, status: "active" \| "disabled", disabledAt, disabledRole, since, self }`; у отключённого `role: null`, а `disabledRole` — роль до отключения |
| `PATCH /api/sites/:siteId/members/:userId` | сменить роль `{ role: "owner" \| "client" \| "editor" }`; себе — 409; отключённому — 409; последний владелец — 409 |
| `POST /api/sites/:siteId/members/:userId/disable` | отключить: роль и доступ снимаются, все сессии удаляются, вход не пускает. Себя — 409, последнего владельца — 409 |
| `POST /api/sites/:siteId/members/:userId/restore` | вернуть доступ `{ role }`; доступ и так есть — 409; администратору сайта — только бывшему редактору (по `disabledRole`), иначе 403 |
| `POST /api/sites/:siteId/members/:userId/transfer` | передать владение (только владелец): он — `owner`, вошедший — `client`, одной транзакцией. Уже владелец, себе, отключённому — 409 |

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/invitations` | приглашения сайта, последние 100, без токенов |
| `POST /api/sites/:siteId/invitations` | пригласить `{ email, role: "editor" \| "client" }` → 201, письмо в очередь. Владелец, участник или отключённый — 409; нет почты — 503; лимит — 429 |
| `POST /api/sites/:siteId/invitations/:invitationId/resend` | «Повторить»: ждущее или истёкшее — новое приглашение с той же ролью и письмо, прежняя ссылка гаснет → 201. Принятое, отозванное — 409 |
| `DELETE /api/sites/:siteId/invitations/:invitationId` | отозвать: 204 (и повторно); принятое — 409 |
| `POST /api/invitations/lookup` | что за приглашение по токену: сайт, роль, кто пригласил, есть ли вход у адреса. **Открыт** |
| `POST /api/invitations/register` | принять новым пользователем `{ token, name, password }` → 201. **Открыт**. У адреса уже есть вход — 409 `user_exists` |
| `POST /api/invitations/accept` | принять под текущим входом `{ token }`; другой адрес или токен API — 403 |

Ошибки ссылки: 404 `invitation_not_found`, 410 `invitation_used` / `invitation_revoked` /
`invitation_expired`. Токен всегда в теле, не в пути: путь пишется в лог.

## Почта (только владелец)

| Запрос | Что делает |
|---|---|
| `GET /api/mail` | состояние почты (провайдер без пароля или причина), `maxAttempts`, `retentionDays`, `linkWarning`, список шаблонов |
| `GET /api/mail/smtp` | настройки SMTP без пароля: откуда (`env`, `database`, `none`), можно ли править и почему нет, состояние пароля |
| `POST /api/mail/smtp/check` | проверить ещё не сохранённые настройки по шагам → `{ ok, steps, checkToken }`. Только порты 465 и 587, 10 проверок за 15 минут |
| `PUT /api/mail/smtp` | сохранить: настройки, `currentPassword` и `checkToken` или `skipCheck: true`. Неверный пароль — 403, проверка устарела — 409 `check_stale`, правка недоступна — 409 `mail_settings_locked` |
| `DELETE /api/mail/smtp` | удалить настройки `{ currentPassword }` |
| `GET /api/mail/outbox` | последние 100 писем очереди со статусом и ошибкой, без данных писем |
| `POST /api/mail/outbox/:id/retry` | вернуть письмо в очередь; отправленное или с истёкшей ссылкой — 409 |
| `GET /api/mail/templates/:template/preview` | шаблон на примерных данных: `subject`, `html`, `text` |

## Токены API (только владелец)

Раздел «Доступ для ИИ». Действие `tokens.manage`: администратору сайта и редактору — 403, токену —
403 всегда. Права — `{ blocksDraft, designDraft, publish, delete }` (`TokenRights` в `@averra/schema`).

| Запрос | Что делает |
|---|---|
| `GET /api/tokens` | токены, новые сверху: `id`, `name`, `rights`, `createdBy` (имя), `createdAt`, `lastUsedAt`, `revokedAt`. Без самих токенов и хешей |
| `POST /api/tokens` | выпустить на сайт установки: `{ name, rights? }` (`NewToken`; не названные права — «только черновики»: `blocksDraft: true`, `designDraft: true`, остальные `false`) → 201, то же, что в списке, и `token` — единственный раз |
| `PATCH /api/tokens/:id` | поменять названные права (`TokenRightsPatch`, хотя бы одно) → токен. Действует сразу. Отозванный — 409, нет такого — 404 |
| `DELETE /api/tokens/:id` | отозвать → 204, повторный — тоже 204. Нет такого — 404 |

## Заявки (владелец и администратор сайта, токену — 403)

| Запрос | Что делает |
|---|---|
| `POST /api/forms/:siteId/:slug/:blockId` | приём заявки с формы сайта: `application/x-www-form-urlencoded`, до ~227 КБ. Успех — 303 на страницу с `?sent=<id блока>#<id блока>-sent` (адрес «спасибо» для целей аналитики); ошибки — HTML-страница (400, 404, 413, 415, 429, 500); с `Accept` без `text/html` — JSON с `Access-Control-Allow-Origin: *` (так шлёт заявку форма в окне сайта; cookie запрос не несёт). Форма подвала — `~footer` вместо id блока, `:slug` — страница, где её отправили: принимается, только если подвал опубликован и большой, страница опубликована и подвал на ней не скрыт, политика опубликована (иначе 404); заявка — с `source: "footer"`. **Открыт** |
| `GET /api/sites/:siteId/leads` | заявки, новые сверху, до 500; `?status=new\|processed`; состояние уведомлений. У заявки `source` — `block` (форма на странице) или `footer` (форма подвала); `attribution` — пять UTM-меток, `pageUrl` без запроса и фрагмента, `referrerDomain` (в старых заявках пустой объект) |
| `GET /api/sites/:siteId/leads/recent` | последние для обзора, `?limit=1…20` (по умолчанию 3), без согласия |
| `GET /api/sites/:siteId/leads/summary` | сводка за `?days=7\|30\|90` (по умолчанию 30): `total`, `sources`, `pages`, `forms`; все статусы, только сохранённые заявки. Право `leads.read`, API-токену — 403 |
| `GET /api/sites/:siteId/leads/:leadId` | заявка целиком |
| `PATCH /api/sites/:siteId/leads/:leadId` | `{ status: "processed" \| "new" }` |
| `DELETE /api/sites/:siteId/leads/:leadId` | удалить: 204 |
| `GET /api/sites/:siteId/leads/export` | все заявки в CSV потоком: `;`, UTF-8 с BOM, формулы обезврежены |
| `GET /api/sites/:siteId/leads/settings` | срок хранения, подтверждение посетителю |
| `PUT /api/sites/:siteId/leads/settings` | сохранить: срок 7–1825 дней, подтверждение |

## Уведомления

Получатели заявок — владелец и администратор сайта (`leads.settings`, токену — 403):

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/notifications` | получатели заявок, готовность каналов и `details` — что канал говорит о себе клиенту (у Telegram — имя бота), куда уведомления уходят сейчас и `warning`, если сообщения канала ждут дольше 15 минут. Редактору — 403 |
| `PUT /api/sites/:siteId/notifications/email` | `{ addresses }` — до 10 адресов почты; сменились получатели — уведомление владельцам и прежним получателям. Не чаще 10 раз за 15 минут на человека и сайт, иначе 429 |
| `DELETE /api/sites/:siteId/notifications/recipients/:id` | отвязать получателя: 204, ждущие ему сообщения удаляются |
| `POST /api/sites/:siteId/notifications/telegram/link` | одноразовый код привязки чата → 201 `{ id, code, expiresAt, links }`; Telegram не готов — 409 |
| `GET /api/sites/:siteId/notifications/telegram/link/:id` | что с кодом: `waiting`, `bound` (и получатель) или `expired`; `problem` — почему опрос Telegram сейчас не идёт (webhook у бота — 409, нет сети) |
| `POST /api/sites/:siteId/notifications/test` | тестовое уведомление получателям через очередь → `{ queued, fallback }`; получателей нет — владельцам письмом (`fallback: true`); 10 за 15 минут |

Каналы и служебные события — только владелец:

| Запрос | Что делает |
|---|---|
| `GET /api/notifications` | каналы: готовность, `details` из `describe` адаптера без секретов (у Telegram — бот, прокси без пароля, «токен задан»), `warning` — сообщения ждут дольше 15 минут; служебные события и получатели |
| `PUT /api/notifications/channels/:kind` | `{ enabled }` — включить или выключить канал |
| `PUT /api/notifications/telegram` | `{ token, proxy?, currentPassword }`: токен (пусто — прежний) проверяется `getMe`, нет `proxy` — прежний прокси. Неверный пароль — 403, не принят токен или прокси — 400 у поля, нет `MAIL_ENCRYPTION_KEY` — 409 |
| `DELETE /api/notifications/telegram` | удалить бота `{ currentPassword }`, чаты отвязываются в той же транзакции, ждущие им сообщения удаляются |
| `POST /api/notifications/channels/:kind/check` | «Проверить» канал — `check` его адаптера → `{ ok, steps }`: Telegram — `getMe` и сообщение в каждый чат сразу, почта — письмо себе через очередь; 10 за 15 минут. Прошла — пауза канала после сбоя снимается, его сообщения уходят сразу |
| `PUT /api/notifications/service/email` | `{ recipients: [{ address, events }] }` — адреса почты служебных |
| `PUT /api/notifications/service/monitoring` | `{ enabled }` — включить или выключить публичные HTTPS-проверки сайта и сертификатов; текущий флажок — `monitoringEnabled` в `GET /api/notifications` |
| `PATCH /api/notifications/service/recipients/:id` | `{ events }` — события получателя |
| `DELETE /api/notifications/service/recipients/:id` | отвязать: 204 |
| `POST /api/notifications/service/telegram/link`, `GET …/link/:id` | привязка чата к служебным, как у заявок |
| `POST /api/notifications/service/test` | тестовое уведомление служебным получателям |
| `GET /api/notifications/outbox` | последние 50 сообщений очереди уведомлений без данных, с подписью события (`title`) |

## Оформление кабинета ученика

`GET /api/learn/app/theme.js` отдаёт публичный сценарий с опубликованной темой сайта. Браузер
выполняет его до запуска кабинета и ревалидирует по `ETag`. Сценарий и `GET /api/learn/app/theme`
передают `achievementIcons` со значками, выбранными в админке.

`GET /api/sites/:siteId/learn/settings` читает настройки кабинета, `PUT` по тому же адресу
сохраняет `{ achievementIcons }`. Оба маршрута требуют `learn.manage`. Сохранение заменяет
весь словарь переопределений. Чтобы вернуть исходный значок, уберите из словаря ключ достижения.

`GET /api/learn/app/courses` и `GET /api/learn/app/courses/:slug` возвращают в оглавлении
`hasVocabulary` и `hasPlacement`. Первый признак означает, что в опубликованной программе есть
уроки со словами, второй — что опубликован банк теста уровня. Оглавление содержит только
признаки и подписи. При открытии урока API проверяет доступ к закрытым материалам.

## Вход и аккаунт ученика

| Запрос | Что делает |
|---|---|
| `POST /api/learn/app/auth/request` | `{ email }` → `{ ok: true }`. Ставит письмо с кодом в очередь. Ответ одинаковый для новых и зарегистрированных адресов |
| `POST /api/learn/app/auth/verify` | `{ email, code, intent }`, где `intent` — `login` или `register`. После проверки существующий ученик получает профиль и cookie сессии, новый адрес — `{ status: "registration_required", confirmation, policyUrl, name? }` без сессии |
| `POST /api/learn/app/auth/register` | `{ email, intent, confirmation, name?, consent: true }` → профиль и cookie сессии. Подтверждение действует пять минут и применяется один раз |
| `GET /api/learn/app/me/access` | Опубликованные курсы со сведениями о бесплатных уроках и сроках действующих выдач текущего ученика |

Изменяющие запросы проверяют точный `Origin` кабинета. Для `/me/access` нужна ученическая сессия.
Если старый кабинет отправляет `{ email, code, name?, consent? }` в `/auth/verify`, ответ остаётся
прежним: профиль и cookie при входе либо ошибка поля `consent` для нового адреса без согласия.
[Хранение и лимиты](/averra-cms/dev/security/#вход-и-доступ-учеников-learn).

## Продажи курсов

| Запрос | Что делает |
|---|---|
| `GET /api/learn/app/courses/:slug/products` | Видимые товары опубликованного курса, ссылка на оферту и `test` (режим оплаты: `true`, `false` или `null`, если режим неизвестен или покупка недоступна). `?unit=<ключ>` оставляет товары для указанного юнита. Чтение доступно без входа |
| `POST /api/learn/app/payments` | `{ productId }` → собственный платёж ученика, статус и адрес страницы оплаты. Требует ученической сессии, `Origin` кабинета и настроенной оферты |
| `GET /api/learn/app/payments/:paymentId` | Статус своего платежа и срок доступа. Ожидающий платёж сверяется с провайдером не чаще раза в пять секунд |
| `GET /api/learn/app/payments/:paymentId/page` | HTML-страница собственного платежа. На домене кабинета Caddy направляет сюда `/pay/:paymentId` |
| `POST /api/learn/app/payments/notify/yookassa` | Уведомление без входа. API проверяет объект у провайдера. Неизвестная операция получает 200, временная ошибка — 500 для повтора |
| `GET`, `PUT /api/sites/:siteId/learn/sales/settings` | Статус подключения, данные магазина и адрес уведомлений. `PUT` сохраняет путь к оферте и режим чеков |
| `GET`, `POST /api/sites/:siteId/learn/sales/products` | Список товаров с опубликованными целями и создание товара |
| `PUT`, `DELETE /api/sites/:siteId/learn/sales/products/:productId` | Правка и снятие товара с продажи |
| `GET /api/sites/:siteId/learn/sales/payments` | Сводка по реальным операциям и список по периоду с поиском, статусом и фильтром по отсутствию чека. `?showTest=true` добавляет тестовые операции в список |
| `GET /api/sites/:siteId/learn/sales/payments/:paymentId` | Карточка платежа |
| `PUT /api/sites/:siteId/learn/sales/payments/:paymentId/receipt` | Отметка чека с необязательной ссылкой |
| `POST /api/sites/:siteId/learn/sales/payments/:paymentId/refund` | Полный возврат или повторная проверка ранее запрошенного возврата |

Маршруты под `/sales` требуют `learn.sales`. Без ключей платёжного провайдера доступно только
чтение состояния подключения. [Подключение и работа с оплатой](/averra-cms/learn/payments/).

## Сборка и выгрузка

| Запрос | Что делает |
|---|---|
| `GET /api/sites/:siteId/build` | сборка на сервере: `enabled`, последняя (`latest`) и та, что на сайте (`live`) |
| `POST /api/sites/:siteId/build` | «Собрать заново» (все роли, токен — с правом «Публикация страниц») → 202; без `PUBLISH_DIR` — 409 `publish_disabled` |
| `GET /api/sites/:siteId/export/static` | ZIP текущей версии сайта потоком; токену — 403. Без сборки — 409 `not_built`, больше 3,5 ГБ — 413 |
| `GET /api/sites/:siteId/export/data` | ZIP с `site.json`, оригиналами картинок и `README.txt` — владелец и администратор сайта |

## Открытые маршруты

Ровно эти и `/api/auth/*`: `GET /api/health`, `GET /api/health/ready`,
`GET /api/sites/:siteId/snapshot`, `GET /api/site/snapshot`, `GET /api/site/fallback/*`,
`GET /api/sites/:siteId/icons/:file`, `GET /api/media/:mediaId/:file`, `GET /api/password-reset`,
`POST /api/invitations/lookup`, `POST /api/invitations/register`,
`POST /api/forms/:siteId/:slug/:blockId`. Список живёт в `src/auth/middleware.ts`: открыть новый
маршрут — значит осознанно вписать его туда ([Доступ и секреты](/averra-cms/dev/security/)).


## Редактор писем

| Маршрут | Что |
|---|---|
| `GET /api/sites/:siteId/mail-templates` | Два шаблона сайта: описание, vars и blocks с подписями, defaultText, draft и published с авторами и временем |
| `PUT /api/sites/:siteId/mail-templates/:template/draft` | Сохранить черновик (`MailTemplateText`) |
| `DELETE /api/sites/:siteId/mail-templates/:template/draft` | Отменить черновик |
| `POST /api/sites/:siteId/mail-templates/:template/publish` | Опубликовать переданный текст и стереть черновик, только человек |
| `DELETE /api/sites/:siteId/mail-templates/:template` | Вернуть стандартный текст, только человек |
| `POST /api/sites/:siteId/mail-templates/:template/preview` | `{ subject, html, text }` только на example, с названием сайта |
| `GET /api/mail/templates` | Шесть служебных шаблонов, только владелец |
| `PUT /api/mail/templates/:template/draft` | Сохранить служебный черновик, только владелец |
| `DELETE /api/mail/templates/:template/draft` | Отменить служебный черновик, только владелец |
| `POST /api/mail/templates/:template/publish` | Опубликовать служебный текст, только владелец |
| `DELETE /api/mail/templates/:template` | Вернуть стандартный служебный текст, только владелец |
| `POST /api/mail/templates/:template/preview` | Предпросмотр переданного служебного текста на example, только владелец |

Тела PUT/POST — `{ subject, preheader, body }` (`MailTemplateText` из `@averra/schema`). Тема и
превью — одна строка до 200 символов, текст — до 5000; конкретные переменные и обязательные блоки
проверяет API. Ошибки — 400 с путём поля. Шаблон не того уровня или неизвестный — 404.
`mail.templates.draft` — владельцу и администратору сайта, а токену открыто независимо от роли;
`mail.templates` (публикация и сброс) — тем же людям, токену отказ. Служебные — requireOwner.
Прежний GET предпросмотра показывает опубликованный текст установки или первого сайта.

## История общих настроек

Каждая публикация шапки с меню, подвала, темы или скрипта сохраняет снимок в `site_revisions`
в той же транзакции. Последние 50 версий на сущность; список — новые сверху, без содержимого:
`id`, `version`, `publishedAt`, `author` (имя пользователя или NULL), `current`.
Снятая с публикации шапка или подвал не имеют текущей версии. История до обновления не создаётся.

| Маршрут | Действие и доступ |
|---|---|
| `GET /api/sites/:siteId/header/revisions` | История шапки с меню, `site.read`, в том числе токен |
| `POST /api/sites/:siteId/header/revisions/:revisionId/restore` | Вернуть в черновик, `header.edit`; смена вида требует `header.look` |
| `GET /api/sites/:siteId/footer/revisions` | История подвала, `site.read`, в том числе токен |
| `POST /api/sites/:siteId/footer/revisions/:revisionId/restore` | Вернуть в черновик, `header.edit`; смена вида требует `header.look` |
| `GET /api/sites/:siteId/theme/revisions` | История темы, `site.read`, в том числе токен |
| `POST /api/sites/:siteId/theme/revisions/:revisionId/restore` | Вернуть в черновик, `theme.edit` |
| `GET /api/sites/:siteId/script/revisions` | История скрипта и доменов CSP, `blocks.draft`, токену — с правом черновиков |
| `POST /api/sites/:siteId/script/revisions/:revisionId/restore` | Вернуть в черновик, `blocks.define` |

Все возвраты токену запрещены через `tokenDenied`. Чужая сущность, сайт или удалённая версия —
404. Несовместимый с нынешней схемой снимок — 409; затем применяются те же проверки и ответы,
что при сохранении черновика (контраст, CSS, ссылки, картинки, поля своего вида). Успех — 200 с
состоянием сущности, как после сохранения черновика. Возврат не публикует, не ставит сборку и не
пишет новую версию; публикация остаётся отдельным действием человека.
