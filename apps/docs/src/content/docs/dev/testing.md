---
title: Тесты и проверки
description: "Что запускать перед коммитом, как устроены тесты API, установщика и сквозные тесты."
sidebar:
  order: 9
---

Для разработчика. После страницы вы будете знать, что обязательно прогнать перед коммитом, где
писать тест на своё изменение и как не сделать тесты зависимыми друг от друга.

## Перед коммитом

| Команда | Что | Когда |
|---|---|---|
| `pnpm format` | Biome и stylelint с исправлением | всегда |
| `pnpm check:quick` | линтер; typecheck изменённых пакетов и **всех** зависящих от них; тесты рядом с правкой; сборка документации — если менялась `apps/docs`. Что именно — по таблице ниже | всегда |
| `pnpm --filter @averra/e2e exec playwright test tests/<файл>` | сценарии затронутой области | если менялся код админки, API или рендерера (не только стили) |
| `pnpm --filter @averra/e2e exec playwright test --grep @smoke` | сквозные сценарии с тегом `@smoke` | там же |

Локально гоняем только нужное, полный набор — на GitHub. Полный `pnpm check` (линтер, типы, все
тесты, тесты скриптов корня, сборка документации с проверкой ссылок) и весь e2e идут в CI
(`.github/workflows/ci.yml`, Linux) на каждый push в master и pull request, а `pnpm check` — ещё и
перед выпуском образов. На pull request release-please CI не запускается: его открывает
`GITHUB_TOKEN`, а такие события не запускают workflow. Поэтому перед релизом — зелёный `ci` на
последнем коммите master. Полный `pnpm check` и `pnpm e2e` локально можно запустить, когда нужно, но
не обязательно.

Ручной typecheck одного пакета — только с зависимыми, с тремя точками:
`pnpm --filter "...@averra/api" typecheck`. Без них не проверяются пакеты, которые импортируют
изменённый: так однажды в CI упал typecheck `@averra/e2e` после правки маршрута API.

### Что запускает check:quick

`pnpm check:quick` (`scripts/check-quick.mjs`) берёт изменённые файлы относительно точки ответвления
от `origin/master` (`git merge-base`; другая основа — переменная `CHECK_BASE`): коммиты ветки,
правки в рабочем дереве и новые, ещё не добавленные в git файлы. Сначала печатает план — что
проверяет, что оставляет CI, — потом выполняет. Если изменений нет — сразу завершается. Если
`git fetch` не было больше недели (по времени `.git/FETCH_HEAD`), советует его сделать.

Выбор по путям — чистая функция `planFor` в `scripts/check-quick-plan.mjs`, таблица ниже проверяется
её тестом (`pnpm test:scripts`). Линтер (Biome и stylelint по всему репозиторию) идёт всегда.
Typecheck изменённого пакета идёт всегда вместе со всеми зависимыми (по `dependencies` и
`devDependencies`), тесты — только рядом с правкой.

| Что поменял | check:quick запускает сам | Руками | Остаётся CI |
|---|---|---|---|
| только стили: `*.scss`, `*.css` | стилевые проверки `@averra/ui` (компиляция `.scss` ui и админки, сырые цвета, объявленные `var()`) и тесты, которые читают текст CSS (ниже) | глазами на стенде 1440 и 390, светлая и тёмная тема; e2e не нужен | typecheck, тесты, весь e2e |
| CSS блоков `packages/blocks/src/<папка>/*.css` | как выше; тесты блоков `src/<папка>/` (`base.css` — все тесты блоков) и `apps/renderer/src/lib/theme-roles.test.ts` | как выше | всё |
| `apps/admin/src/theme/*.scss` | как выше; `src/theme/site-theme.test.ts` админки | как выше | всё |
| исходники CSS справочника: `packages/ui/src/learn.scss`, `learn-server.scss`, `foundation/{_index.scss,config,tokens,tools}`, `foundation/base/_global.scss`, `foundation/utilities/_accessibility.scss`, `themes/_learn.scss`, `components/`, `packages/blocks/src/ui/LogoText.module.css` | как выше и подсказку `pnpm --filter @averra/ui build:learn-css` (входы — `packages/ui/tools/learn-css.ts`) | глазами: админка и кабинет | всё |
| `packages/schema` | typecheck схемы и всех зависимых; тесты схемы и `deploy/tests/fleet.test.ts` | e2e области, если менялся контракт API | тесты зависимых, e2e |
| `packages/tokens`, `packages/blocks`, `packages/ui` (TS) | typecheck пакета и зависимых; все тесты пакета | глазами | тесты зависимых, e2e |
| `apps/api/src/modules/<модуль>` | typecheck API и зависимых (админка, MCP, рендерер, e2e, пример); тесты `src/modules/<модуль>/` | e2e области и `@smoke` | всё |
| остальное в `apps/api`: `src/*.ts` (`app.ts`, `testing.ts`, `config.ts`…), `src/auth`, `src/db`, `src/mail`, `src/publish`, `src/notifications` и другие папки, `package.json` | то же; все тесты API | e2e области и `@smoke` | всё |
| миграции: `apps/api/drizzle`, `apps/api/src/db/schema.ts` | typecheck API и зависимых; тесты `src/db/` | — | всё |
| `apps/admin/src/<раздел>/…` из таблицы `adminSections` | typecheck админки; тесты раздела и папок, чьи тесты его импортируют (`leads` — `src/leads/` и `src/screens/`) | глазами; e2e области и `@smoke` | всё |
| общие папки админки (`ui`, `test`, `forms`, `format`, `editor`, `media`, `seo`, `styles`, `theme` и любая новая), `apps/admin/src/*.ts(x)` (`api.ts`, `main.tsx`, `router.tsx`) | typecheck админки; все её тесты | глазами; e2e области и `@smoke` | всё |
| `apps/renderer`, `apps/mcp`, `examples/*` | typecheck (`astro check` у рендерера); все тесты пакета | рендерер — e2e и глазами | всё |
| только тесты `*.test.ts(x)` | typecheck пакета; только эти файлы | — | всё |
| `e2e/` | typecheck e2e; список изменённых сценариев | `playwright test <файлы>`; помощники и фикстуры — `@smoke` | весь e2e тремя шардами |
| `apps/docs` | `astro check` и сборка документации со ссылками | — | всё |
| `deploy/` | typecheck deploy; тесты по файлу — таблица ниже | — | все deploy-тесты на Linux |
| `scripts/`, корневой `package.json` | тесты скриптов: `node --test` | — | всё |
| корневые `tsconfig*.json` | typecheck всех пакетов, без тестов | — | всё |
| `biome.json`, настройки stylelint, `README.md`, `AGENTS.md`, файлы `.md` в пакетах | только линтер | — | всё |
| `.github/` | только линтер и напоминание | — | сам workflow на pull request |
| `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc` | typecheck всех пакетов и выбор по остальным файлам; полный набор тестов — только с `--full` | — | всё |

Флаги пишутся после команды, например `pnpm check:quick --dry`:

| Флаг | Что |
|---|---|
| `--dry` | показать план и выйти |
| `--deep` | тесты и всех зависимых пакетов, как раньше (deploy и тогда — по файлам). Для рискованных правок |
| `--full` | полный набор, когда менялись зависимости: это `pnpm check`, 30+ минут на Windows |
| `--typecheck-only` | только линтер и typecheck, например для хука `pre-push` |

Тесты админки CSS не видят: Vitest заменяет стили пустыми, поэтому при правке только стилей их нет
в плане. Исключение — тесты, которые читают файл стилей с диска как текст: тесты блоков сверяют свой
CSS, `theme-roles.test.ts` рендерера — переменные темы во всех блоках, `site-theme.test.ts` админки —
список имён в `_site-theme.scss`. Они идут и в режиме «только стили».

Раздел API — только модуль `src/modules/<модуль>/`: остальные папки (`mail`, `auth`, `db`,
`publish`, `notifications`…) нужны всем модулям, и правка в них запускает все тесты API. В админке
разделы перечислены в `adminSections` (`scripts/check-quick-plan.mjs`) вместе с папками тестов,
которые их импортируют; тест скриптов сверяет таблицу с настоящими импортами. Папка не из таблицы —
общая, и её правка запускает все тесты админки. Typecheck кэшируется в `node_modules/.cache/tsc` каждого пакета (`incremental` в
`tsconfig.base.json`): повторный проверяет только изменённое.

Тесты `deploy/` гоняют настоящий bash и на Windows идут десятки минут, поэтому check:quick выбирает
их по изменённым файлам, а весь набор идёт в CI.

| Что менялось | Какие тесты deploy |
|---|---|
| `install.sh` | `install.test.ts` и `averra-external-db.test.ts` (установка с `--external-db`) |
| `Dockerfile`, `Caddyfile`, `compose*.yaml` | `install.test.ts` |
| `averra.sh` | `averra-*.test.ts` и `install.test.ts`: установщик ставит службы самим `averra.sh` и сверяет с ним общий кусок текста |
| `src/`, `servers.example.txt`, код `packages/schema` | `fleet.test.ts`: от схемы deploy зависит только через `fleet.ts` |
| файл теста `tests/*.test.ts` | он сам |
| помощники тестов (`fake-docker.sh`, `bash.ts`, `averra-server.ts`), `package.json` и настройки пакета | все |
| `pnpm-lock.yaml`, `pnpm-workspace.yaml` с `--full` | все |

Отдельный файл deploy-тестов можно запустить и руками:
`pnpm --filter @averra/deploy exec vitest run tests/<файл>`.

В CI job `e2e` гоняет весь набор Playwright тремя шардами (`--shard=i/3`, matrix). Каждый шард
поднимает свои API, админку и рендерер на чистой базе PGlite, внешних сервисов не нужно. Chromium
устанавливается командой `pnpm --filter @averra/e2e exec playwright install --with-deps chromium`.
При падении трасса и HTML-отчёт шарда сохраняются артефактом `e2e-traces-<номер>` из
`e2e/test-results` и `e2e/playwright-report`. Сценарии с тегом `@smoke` — вход, правка и
публикация страницы, отправка формы и просмотр заявки, предпросмотр по ссылке и тема — входят в
полный набор и удобны локально как быстрая проверка.

Тест пишем вместе с кодом, а не «потом».

## Юнит и интеграционные (Vitest)

- **API** тестируется через `app.request()` без запуска сервера, с PGlite в памяти:
  `createTestApi()` из `apps/api/src/testing.ts`. Медиатека — своя временная папка у каждого
  экземпляра, её удаляет `close()`. Картинки для тестов рисует sharp прямо в тесте: бинарных файлов
  в репозитории нет.
- **Тесты ходят в API, как настоящие клиенты:** `loginAs('owner' | 'editor' | 'client')` (`client` —
  администратор сайта) даёт заголовки сессии с `Origin` админки, `createToken(siteId)` — токен.
  Права в обход проверок не отключаем.
- **Лимит попыток входа общий на процесс.** Тест, который входит через HTTP, ставит себе свой
  `X-Forwarded-For`; помощники входят серверным вызовом и лимит не тратят.
- **Без общего состояния:** каждый тест создаёт свой экземпляр (фабрикой или в `beforeEach`).
  Проверка — `vitest run --sequence.shuffle` и запуск одного теста через `-t`.
- **Время — параметр** (`now`), а не `now()` базы: тесты двигают часы, а не ждут.
- **SMTP** — настоящий `smtp-server` на свободном порту с сертификатом от тестового CA
  (`src/mail/testing/`), без писем наружу.
- **Драйверы базы** расходятся в сырых запросах, типах и транзакциях. Это проверяет
  `src/db/postgres.test.ts` на настоящем node-postgres через сервер протокола Postgres поверх
  PGlite (`@electric-sql/pglite-socket`) на порту 0. Закрывать по порядку: API (пул), дождаться,
  пока сервер разберёт закрытые соединения, сервер, потом PGlite — иначе его обработчик упадёт
  после тестов.
- **Миграции** — `src/db/migrations-compat.test.ts`: только совместимые вперёд
  ([правила](/averra-cms/dev/conventions/)).
- **Рендерер** — чистые функции HTML сайта (`apps/renderer/src/lib/seo.ts`: `<head>`, robots.txt,
  sitemap.xml, манифест, JSON-LD, счётчики) тестируются без Astro. Сам `page.astro` и эндпоинты —
  сборкой в e2e.
- **Скрипт сайта** (cookie-уведомление, `packages/blocks/src/cookie/`) — логика без DOM в
  `consent.test.ts`, привязка к разметке — в happy-dom (`// @vitest-environment happy-dom`). E2e
  гоняется только в Chromium, поэтому старые браузеры имитирует сам тест: убирает
  `HTMLDialogElement`, `showModal` и `close`.

## Скрипты сервера

- `deploy/install.sh` и `deploy/averra.sh` тестируются **настоящим bash** (на Windows — Git Bash) с
  подделками внешних команд (`docker`, `ss`, `getent`, `flock`, `systemctl`…) первыми в PATH:
  подделки пишут, с чем их позвали. PATH ставится внутри bash, а не через окружение Node: Git Bash
  ставит `/usr/bin` вперёд унаследованного.
- Подделка docker (`tests/fake-docker.sh`) ведёт маленький «сервер» — базы как файлы с числом
  миграций, запущенная версия, здоровье, — и тест проверяет решения скрипта по шагам.
- Права `.env` проверяются на всех системах по вызову `chmod 600`, а на Linux — ещё и по режиму
  файла.
- `pnpm fleet` получает исполнителя команд параметром — тесты подменяют ssh.

Docker, Caddy, PostgreSQL и настоящий VPS так не проверить — для них [чек-лист живой
проверки](/averra-cms/install/checklist/).

## Сквозные тесты (Playwright)

Пакет `e2e/` гоняет сценарии в настоящем Chromium: обзор сайта и страницы → редактор → предпросмотр
→ сохранение → публикация → сайт. Браузер ставится один раз: `pnpm --filter @averra/e2e exec
playwright install chromium`.

Playwright сам поднимает свои API, админку и рендерер и гасит их в конце:

| Что | Адрес в e2e |
|---|---|
| API | `http://localhost:4100` |
| Админка | `http://localhost:5273` |
| Рендерер | `http://localhost:4421` |
| Тестовый SMTP | 127.0.0.1:2587 (только на время `smtp-settings.spec.ts`) |

- **Рядом с `pnpm dev`.** Порты, база, картинки и файловый ящик e2e свои (`e2e/.data`, стирается
  перед каждым прогоном), рендерер идёт с `astro dev --ignore-lock`. Занят порт — прогон сразу
  падает, а не идёт по чужому серверу.
- **Вход.** API e2e создаёт владельца из `e2eOwner` (`e2e/urls.ts`), проект `setup` входит один раз
  и сохраняет cookie; остальные тесты стартуют вошедшими. Тест, которому нужен вход как таковой или
  другой пользователь, берёт пустой `storageState` и свой `X-Forwarded-For`. Общую сессию «Выйти»
  не завершает.
- **Независимость.** Фикстура (`tests/fixtures.ts`) перед каждым тестом возвращает демо-сайт к
  исходному: главная — демо, других страниц нет. Сайт у установки один — демо-сайт, и рендерер e2e
  показывает его без `CMS_SITE_ID`. Проверка —
  `pnpm e2e --shuffle`.
- **Локаторы — по ролям и подписям** (`getByRole`, `getByLabel`), как видит человек с экранным
  диктором. Нет подписи — сначала чиним доступность. Живых областей `role="status"` бывает
  несколько — ищем статус внутри своего раздела.
- **Посетитель сайта** — свой контекст браузера без входа, с выключенным JavaScript и своим
  `X-Forwarded-For`.
  Сценарии окон и эффектов включают JavaScript и до взаимодействия ждут
  `html[data-av-behaviors-ready]`: скрипт ставит метку после установки обработчиков, в том числе
  при уменьшенном движении. Проверки без JavaScript этой метки не ждут.
- **Публикация.** API e2e запущен с `PUBLISH_DIR`, каждая публикация собирает демо-сайт настоящим
  Astro (`server-build.spec.ts`). Что получил собранный сайт из раздела «SEO» (теги, robots.txt,
  sitemap.xml, иконки, 404) — `seo.spec.ts` читает файлы версии на диске. Фикстура возвращает и
  настройки SEO: демо-сайт, как новый, скрыт от поисковиков. Cookie-уведомление проверяется в
  браузере на собранной версии: `cookies.spec.ts` отдаёт папку релиза своим статическим сервером на
  свободном порту, запросы к счётчикам перехватывает и отвечает пустым скриптом — наружу тест не
  ходит.
- **Почта.** Письма — из файлового ящика e2e (`tests/mailbox.ts`). Участника заводит приглашение, а
  не команда: команды не открывают базу, пока запущен API e2e. Тест, который меняет SMTP, удаляет
  настройки в `finally`; к тестовому SMTP API e2e подключается через `DEV_SMTP_CONNECT_PORT` и
  доверяет его CA через `NODE_EXTRA_CA_CERTS`.
- **Что админка прячет от роли** — подменой роли в ответах API (`page.route`), а сами права —
  тестами API.
- **Перетаскивание** — `dragWithMouse` (по шагам, как человек); первую стрелку после подъёма с
  клавиатуры — `firstArrow`: dnd-kit начинает слушать стрелки через тик.

Упавший тест оставляет трассу в `e2e/test-results`, отчёт — `pnpm --filter @averra/e2e exec
playwright show-report`. Строка `[API] … Command failed` в конце прогона на Windows — так
Playwright гасит сервер, это не ошибка.
