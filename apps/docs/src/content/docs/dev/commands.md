---
title: Команды
description: "Все команды pnpm и команды терминала API: разработка, проверки, пользователи, токены, почта."
sidebar:
  order: 1
---

Справочник для разработчика и студии. После страницы вы найдёте нужную команду и будете знать,
как она называется на сервере.

Команды — скрипты корневого `package.json`, он работает вместо Makefile. pnpm стоит в проекте и
как dev-зависимость, поэтому скрипты вызывают его сами.

## Разработка и проверки

| Команда | Что делает |
|---|---|
| `pnpm dev` | API, админка и рендерер вместе (документация — отдельно) |
| `pnpm check:quick` | быстрая проверка по изменённым файлам относительно точки ответвления от `origin/master`: линтер, typecheck изменённых пакетов и всех зависимых, тесты рядом с правкой, стилевые проверки `@averra/ui` при правке стилей, документация — если менялась `apps/docs`. Флаги `--dry` (только план), `--deep` (тесты и зависимых), `--full` (полный набор при правке lockfile), `--typecheck-only`. Локальная проверка перед коммитом — [Тесты](/averra-cms/dev/testing/) |
| `pnpm check` | линтер, типы, все тесты, тесты скриптов корня и сборка документации с проверкой ссылок — полный набор, его гоняет CI |
| `pnpm e2e` | сквозные тесты в браузере (Playwright), весь набор — в CI шардами; локально — файл или `--grep @smoke` — [Тесты](/averra-cms/dev/testing/) |
| `pnpm format` | Biome и stylelint с исправлением |
| `pnpm lint` | Biome для кода и stylelint для `*.scss` и CSS блоков, без исправлений |
| `pnpm lint:styles` | только stylelint для `*.scss` и CSS блоков, без исправлений (часть `pnpm lint`) |
| `pnpm typecheck` | типы во всех пакетах |
| `pnpm test` | тесты во всех пакетах (Vitest) |
| `pnpm test:local` | то же по одному пакету: каждый Vitest берёт все ядра, и пакеты не делят процессор. На машине разработчика — вместо `pnpm test`. [Тесты](/averra-cms/dev/testing/) |
| `pnpm test:scripts` | тесты скриптов корня (`scripts/*.test.mjs`, `node --test`): выбор проверок check:quick |
| `pnpm build` | сборка всего: API в `apps/api/dist/server`, админка, рендерер, документация. Рендереру нужен запущенный API: он собирает сайт установки |
| `pnpm docs:dev` | сайт документации на `http://localhost:4330/averra-cms/` |
| `pnpm docs:build` | сборка документации в `apps/docs/dist` с проверкой ссылок |
| `pnpm --filter @averra/docs preview` | собранная документация (после `docs:build`) на `http://localhost:4330/averra-cms/` — с поиском, которого в `docs:dev` нет |
| `pnpm --filter @averra/ui build:learn-css` | пересобрать CSS серверных страниц: справочника (`apps/api/src/modules/learn/reference-kit-css.ts`), ответа на форму, личного кабинета, поиска (`apps/api/src/modules/{leads,cabinet,search}/page-css.ts`) и оплаты (`apps/api/src/modules/learn/payment-page-css.ts`) после правки их `.scss`, CSS кнопки, крошек и ссылки блоков (их берёт поиск), токенов, темы кабинета или миксинов `@averra/ui`. [Стили](/averra-cms/dev/styles/) |
| `pnpm db:generate` | миграция по изменениям в таблицах (`apps/api/src/db/schema/`) |
| `pnpm learn:import --from <папка> [--format <формат>] [--course <роль>=<слаг>]` | импорт курсов из выгрузки другого приложения в сайт установки (формат по умолчанию — `englishbook`). На сервере — `node dist/server/learn-import.js --from <папка>`. [Импорт курсов](/averra-cms/learn/import/) |

Свой пакет — `pnpm --filter <пакет> <скрипт>`, например `pnpm --filter @averra/api test`.

## Пользователи, сайты, токены, почта

Локально команды открывают базу напрямую: со встроенной базой сначала остановите `pnpm dev`. На
сервере — та же команда собранным файлом в контейнере API:
`docker compose exec api node dist/server/<файл>.js …` из `/opt/averra`.

| Команда | На сервере | Что делает |
|---|---|---|
| `pnpm user:create --email … --name … [--role owner\|member] [--if-missing]` | `user-create.js` | пользователь админки, по умолчанию владелец. `--if-missing` — такой уже есть: выйти без ошибки и не спрашивать пароль |
| `pnpm user:password --email …` | `user-password.js` | новый пароль, все входы пользователя завершаются, ссылки сброса сгорают. Путь вернуть доступ без почты |
| `pnpm member:add --email … --role editor\|client [--site <id>]` | `member-add.js` | доступ к сайту уже заведённому пользователю; повторный вызов меняет роль. `client` — администратор сайта. То же в админке: «Настройки сайта → Участники» |
| `pnpm member:invite --email … --role editor\|client [--by <почта владельца>] [--site <id>]` | `member-invite.js` | приглашение письмом, как «Пригласить» в админке. Без `--by` — единственный владелец |
| `pnpm token:create --name … [--publish] [--delete] [--blocks-draft] [--design-draft on\|off] [--by <почта>] [--site <id>]` | `token-create.js` | токен API для MCP «только черновики», как в админке. Дополнительные права включаются флагами. Показывается один раз |
| `pnpm token:grant --id <id> [--blocks-draft on\|off] [--design-draft on\|off] [--publish on\|off] [--delete on\|off]` | `token-grant.js` | поменять названные права токена, как «Права» в админке |
| `pnpm token:list` | `token-list.js` | токены без самих токенов: сайт, кто выпустил, когда пользовались, отозван ли, права |
| `pnpm token:revoke --id <id>` | `token-revoke.js` | отозвать токен |
| `pnpm mail:test --to <адрес>` | `mail-test.js` | проверочное письмо напрямую, по шагам. Проверяет только SMTP из окружения |
| `pnpm --filter @averra/api status [--json]` | `status.js` | состояние установки. На сервере его зовёт `averra.sh status` |
| — | `release-info.js --format github [--current X]` | разбор ответа источника релизов (списка релизов) со stdin в одну строку JSON: последний релиз, заметки и признак «ломающий» за все версии новее `--current`. Только для `averra.sh check-update`: тот запускает его в образе без сети |
| — | `voice-check.js [--timeout <секунд>]` | записать пробную фразу и проверить, что контейнер вернул читаемый Ogg Opus ненулевой длительности. При ошибке — код 1. Вызывается при `averra.sh voice on` и после обновления с включённой озвучкой |

Пароль команды спрашивают скрыто или берут из переменной `CMS_USER_PASSWORD` — не аргументом: он
не печатается и не попадает в историю и логи.

`member:invite` ссылку не печатает, но говорит, на какой адрес админки (`ADMIN_URL`) она ведёт.
Ссылку на localhost при почте через SMTP она не ставит вовсе. SMTP из админки, пароль которого API
не расшифрует, почтой не считает и отказывает с той же причиной, что показывает API.

## Установка и студия

| Команда | Где | Что делает |
|---|---|---|
| `bash install.sh …` | сервер | новая установка и доведение оборванной; на работающей — только `--env-only` (правка `.env`), иначе отказ — [Установка](/averra-cms/install/server/#повторный-запуск) |
| `averra.sh backup [--kind manual\|scheduled]` | сервер | бэкап с проверкой — [Бэкапы](/averra-cms/install/backups/) |
| `averra.sh backups` | сервер | список бэкапов |
| `averra.sh verify <бэкап>` | сервер | проверить бэкап ещё раз |
| `averra.sh restore [--from-s3] <бэкап> [--yes]` | сервер | восстановить; прежние база и медиатека хранятся ещё `BACKUP_KEEP` дней — [Бэкапы](/averra-cms/install/backups/#вернуть-прежние-данные) |
| `averra.sh restore --rollback` | сервер | своя база: восстановление оборвалось (kill -9, перезагрузка) — вернуть прежние базу и медиатеку и поднять API — [Бэкапы](/averra-cms/install/backups/#если-восстановление-оборвалось) |
| `averra.sh rebuild-sites` | сервер | собранные сайты не очистились после восстановления — остановить API, очистить их и собрать заново — [Бэкапы](/averra-cms/install/backups/#восстановление-на-месте) |
| `averra.sh restore-dump <файл.dump> [--yes]` | сервер | внешняя база: вернуть страховочный дамп прерванного восстановления (вместе с прежней медиатекой) или отката — [Бэкапы](/averra-cms/install/backups/#внешняя-база) |
| `averra.sh restore-dump --dismiss` | сервер | внешняя база: оборванное восстановление — оставить базу как есть, поднять API и закрыть итог; прежняя медиатека удаляется, если подмена дошла до конца |
| `averra.sh update --version X [--yes]` | сервер | обновить с откатом — [Обновления](/averra-cms/install/updates/) |
| `averra.sh status [--json]` | сервер | состояние установки |
| `averra.sh check-update` | сервер | есть ли новая версия: итог — в «Состоянии» ([Обновления](/averra-cms/install/updates/#обновить-из-админки)) |
| `averra.sh install-units` | сервер | поставить или обновить службы systemd и папки: бэкап с проверкой версии, заявки из админки. Записывает id сайта установки, если его ещё нет |
| `averra.sh harden-ssh [--check]` | сервер | вход по SSH только по ключу: пишет `/etc/ssh/sshd_config.d/00-averra-hardening.conf`, проверяет `sshd -t` и перезагружает sshd. Без ключа SSH у того, кто запускает, — отказ. `--check` — только проверить ключ (так его зовёт `install.sh --dry-run`) — [SSH и панель хостера](/averra-cms/install/server/#ssh-и-панель-хостера) |
| `averra.sh disable-qemu-agent` | сервер | выключить и замаскировать qemu-guest-agent — канал панели хостера внутрь сервера; «сбросить пароль» и «добавить ключ» в панели перестанут работать |
| `averra.sh voice on\|off` | сервер | голос уроков на этом сервере: `on` проверяет память и место, скачивает образ, включает контейнер и проверяет пробную запись (при ошибке — код 1, после `update` та же проверка даёт предупреждение), `off` убирает — [Озвучка](/averra-cms/learn/voice/#озвучка-на-сервере) |
| `averra.sh update-request` | сервер | служебная: разобрать заявку из админки и запустить обновление (её зовёт `averra-update-request.service`) |
| `averra.sh update-resume` | сервер | служебная: довести обновление, прерванное перезагрузкой, — закончить или откатить, нового не начинать (её зовёт `averra-update-resume.service` при старте сервера) |
| `averra.sh ensure-dirs` | сервер | служебная: папки, которые монтирует `compose.yaml` этой версии (её зовёт прежний `averra.sh` перед запуском новой версии; договор между версиями) |
| `pnpm fleet status [--file <список>]` | машина студии | состояние всех установок — [Несколько установок](/averra-cms/install/fleet/) |
| `pnpm fleet update --version X [--only имя,…] [--file <список>]` | машина студии | обновить все по очереди |

## Сквозные тесты

```bash
pnpm --filter @averra/e2e exec playwright install chromium   # один раз
pnpm e2e                        # все
pnpm e2e --shuffle              # в случайном порядке
pnpm e2e tests/editor.spec.ts   # один файл
pnpm e2e --headed               # с окном браузера
```


### Проверка версий из админки

`averra.sh check-update` ограничивает обращения к источнику релизов интервалом 5 минут и держит
отдельный замок `.check-update.lock`. `averra.sh install-units` также ставит
`averra-check-update.path` → `averra-check-update.service`: `requests/check-update.json` запускает
`averra.sh check-update`, `ExecStopPost` удаляет заявку. Новые юниты ставятся и обновлением из
нового образа. API не выполняет команд хоста: владелец через `POST /api/status/check-update`
пишет только заявку `{ requestedAt, requestedBy }`; токену отказ (`installation.update`).


## Шаблоны сайта

| Команда | На сервере | Что делает |
|---|---|---|
| `pnpm site:template --out <файл.zip>` | `node dist/server/site-template.js --out <файл.zip>` | ZIP с контентом и оформлением без данных установки; существующий файл не заменяет |
| `pnpm site:import-template --file <файл.zip>` | `node dist/server/site-import-template.js --file <файл.zip>` | импорт только на пустой сайт; `--file -` — stdin; при `PUBLISH_DIR` ставит сборку в очередь работающего API и ждёт её итог |

Новая установка: `deploy/install.sh --template <архив>` вместе с обычными флагами.
Формат, ограничения, отказ при наличии контента и порядок запуска — [Сайт из шаблона](/averra-cms/install/template/).
