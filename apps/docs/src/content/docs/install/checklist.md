---
title: Чек-лист живой проверки
description: "Что проверить руками на тестовом VPS: установка, SSL, публикация, бэкапы, обновление, откат."
sidebar:
  order: 10
---

Для студии перед первым клиентом и после крупных изменений в установке, обновлении или бэкапах.
Docker, Caddy, PostgreSQL и настоящий VPS на машине разработки не проверить — тесты подделывают
внешние команды. Пройдя этот список на тестовом сервере, вы убедитесь, что всё работает
по-настоящему.

**Нужно:** два тестовых VPS на Ubuntu 24.04 с 1–2 ГБ памяти, по два DNS-имени, бакет в Yandex
Object Storage и два релиза подряд (например, `0.2.0` и `0.2.1` с новой совместимой миграцией).
Итог и найденное запишите в задачу или заметки релиза.

## Образы

1. Релиз прошёл, в GHCR есть `averra-api` и `averra-web` нужной версии для amd64 и arm64. Образ API
   разумного размера (ориентир — меньше 600 МБ). Пакеты публичные: после `docker logout ghcr.io`
   команда `docker pull ghcr.io/midhey/averra-api:<версия>` проходит без входа.
2. В образе нет dev-зависимостей: `docker run --rm --entrypoint sh ghcr.io/midhey/averra-api:<версия>
   -c 'ls /app/node_modules/.pnpm | grep -E "^(vitest|drizzle-kit|typescript|@biomejs)@"'` — пусто.
   tsx и esbuild там есть: их приносят vite и astro для сборщика сайта.
3. Не root: `docker run --rm ghcr.io/midhey/averra-api:<версия> id` — `uid=1000(node)`;
   `docker run --rm --entrypoint id ghcr.io/midhey/averra-web:<версия>` — `uid=1000(caddy)`.
4. sharp на месте: `docker run --rm --entrypoint node ghcr.io/midhey/averra-api:<версия> -e
   "require('sharp')"` из `/app/apps/api` — без ошибок.

## Установка

5. `bash install.sh … --dry-run` без sudo — в списке проблем «нет прав… запустите через sudo».
6. Установка по [инструкции](/averra-cms/install/server/) без `--ghcr-user`: пароль спрашивается
   скрыто, в `history` его нет, в конце — адрес админки. `ls -l /opt/averra/.env` — `-rw-------` root.
7. Повторный запуск с теми же флагами на работающей установке — отказ «Averra уже установлена» с
   подсказками (`averra.sh update`, `--env-only`), `compose.yaml`, `averra.sh` и `.env` не
   изменились (`sha256sum`), вход в админку не слетел. С `--env-only --learn-domain …` — в `.env`
   новый домен, секреты прежние, `compose.yaml` и `averra.sh` те же; `docker compose up -d` — домен
   отвечает. С `--env-only --version <другая>` — отказ с командой `averra.sh update`. Во время
   `averra.sh backup` в соседнем окне `--env-only` — отказ «замок .averra.lock». Ubuntu 22.04 без
   Docker, `--install-docker` — ставятся `docker.io` и `docker-compose-v2` (из `jammy-updates`),
   `docker compose version` работает.
8. Без терминала: `read -rs AVERRA_OWNER_PASSWORD; export AVERRA_OWNER_PASSWORD; sudo -E bash
   install.sh … --yes </dev/null` на чистой папке — владелец создан, `ps aux` во время прогона
   пароля не показывает.
9. Прерванный прогон (Ctrl+C на записи `/opt/averra`) не оставляет файлов `.env.*`.
10. Проверки установщика: nginx на 80 — отказ «порты заняты»; домен не туда — отказ с адресами;
    AAAA-запись на чужой IPv6 при верной A — отказ с подсказкой про AAAA. `--dry-run` показывает
    все проблемы сразу.

## SSL, заголовки, процессы

11. Оба домена по https с сертификатом Let's Encrypt, http → https; `curl -I https://admin…` — HSTS
    и `X-Frame-Options`.
12. `docker compose exec caddy id` — `uid=1000(caddy)`. PID 1 в контейнере API — `docker-init`.
13. Кеш админки: `/` и `/pages` — `no-cache`, `/assets/<файл>` — `immutable`,
    `/assets/nope.js` — 404.
14. Учебного режима нет: `NODE_ENV` в контейнере API — `production`, в логе нет «Учебный режим»,
    демо-сайта нет. В логе первого запуска — «Создан сайт установки «<название>»», в
    `/data/sites` — ссылка `main` на папку этого сайта.

## Админка и публикация

15. Вход владельцем: cookie `Secure` и `HttpOnly`, без ошибок CORS. Сразу обзор сайта, без
    выбора сайта; в панели — название и домен сайта. Выход и вход снова.
16. Лендинг с картинкой и формой → «Опубликовать»: «Собирается…», потом «собран». Сайт по https,
    картинки с `/media/…` — `immutable`, HTML — `no-cache`.
17. Во время публикации `while true; do curl -s -o /dev/null -w '%{http_code}\n' https://сайт/;
    done` — только 200.
18. Сбой сборки не ломает сайт: `docker compose exec api sh -c 'chmod -w
    /data/sites/<id>/releases'`, «Опубликовать» — «Последняя сборка упала» с причиной, сайт
    прежний. Вернуть права, «Собрать заново» — новая версия.
19. Код рендерера только для чтения: `touch` в `/app/apps/renderer/src`, `scripts`, `node_modules`
    — «Permission denied»; `/app/apps/renderer/.astro` — ссылка в `/data/sites/.cache`.
20. Семь публикаций — в `releases` пять папок, `current` на последней.
21. «Опубликовать» и сразу `docker compose restart api` — после старта сборка прошла заново.
22. Пик памяти сборки (`docker stats`) на VPS 1 ГБ — без OOM, в логе API строка «собран за N с, пик
    памяти M МБ». Запишите цифру.

## Формы и почта

23. Заявка с сайта без JS — «Спасибо» на той же странице, заявка в админке. Шесть подряд с одного
    IP — 429 на шестой, с другого IP — проходит.
24. SMTP на странице «Почта», «Проверить подключение», заявка → письмо. Telegram на настоящем VPS:
    бот в «Уведомлениях» (с российского VPS — через прокси), «Проверить» — сообщение пришло,
    привязка чата ссылкой, заявка → сообщение в чат.
25. Неверный адрес отправителя («Сохранить без проверки») и 15 минут — в «Состоянии» «Письма не
    уходят», в `pnpm fleet status` — «с ошибкой 1». Исправить — проблема уходит.

## Бэкапы

26. `systemctl list-timers averra-backup.timer` — следующий запуск около 03:30;
    `systemctl start averra-backup.service` — бэкап прошёл.
27. `averra.sh backup` — в папке `db.dump`, `media.tar.gz`, `SHA256SUMS`, `manifest.json`, права
    600, папка 700; базы `averra_verify` после нет.
28. Испорченный дамп (`truncate -s 100 …/db.dump`) — `verify` отказывает. Остановленный Postgres —
    бэкап неудачный, в админке «Последний бэкап не удался». Остановленный API — бэкап удачный.
29. `BACKUP_KEEP=3` и пять бэкапов — осталось три. `BACKUP_KEEP=2` и папка с именем трёхдневной
    давности — после бэкапа её нет.
30. Внешнее хранилище: имена файлов в бакете зашифрованы, в `ps aux` во время выгрузки нет ключей.
    Неверный ключ — бэкап удачный, в админке «копия не выгрузилась». Ключ без права удаления —
    «старые копии не удалились».
31. Во время `restore` создать `/data/media/.averra-before-restore/x` — следующий бэкап её не берёт,
    а `restore` при ней отказывает.

## Восстановление

32. На месте: страница, заявка и картинка после бэкапа → `restore` — их нет, сайт пересобран
    («собран», а не «ошибка»), вход работает, «Подменяю медиатеку» в выводе — до запуска API. После
    успеха — база `averra_before_restore_<время>` и папка `.averra-before-restore-<время>` в томе
    медиатеки, «Состояние» показывает базу; команды из [«Вернуть прежние
    данные»](/averra-cms/install/backups/#вернуть-прежние-данные) возвращают страницу, заявку и
    картинку. Через `BACKUP_KEEP` дней (или с `BACKUP_KEEP=1` назавтра) ночной бэкап удаляет и базу,
    и папку.
    Ctrl+C во время «Подменяю медиатеку» (или закрыть окно SSH) — прежние база и медиатека на
    месте, API работает, в «Состоянии» «не удалось: прервано», после обрыва SSH вывод — в
    `/opt/averra/restore.log`. `kill -9` там же — API остановлен, `averra.sh status` —
    «оборвалось» и `averra.sh restore --rollback`; он возвращает прежнее и поднимает API.
33. На новом сервере: установка с тем же доменом, прежние `BACKUP_PASSPHRASE` и `BACKUP_S3_*`,
    `restore --from-s3 … --yes`. Сайт, страницы, заявки и картинки прежние, первая сборка «собран»,
    `.env` не менялся, вход прежним паролем. С новым `MAIL_ENCRYPTION_KEY` — «введите пароль SMTP
    заново» и «введите токен бота заново» в «Уведомлениях»; с прежним — почта и Telegram работают
    сразу.
    Пока восстановление оборвано, `averra.sh backup`, `update` и `voice on` отказывают и называют
    команду, прежние бэкапы на месте.
34. При существующей `averra_before_restore` (без времени, от прежних версий) — отказ, ни одна
    база не тронута.
35. Восстановление на образе, который не стартует, — «прежние база и медиатека на месте», в
    «Состоянии» `averra_failed_restore_…`, после `BACKUP_KEEP` дней её нет.

## Обновление и откат

36. `averra.sh update --version 0.2.1` под циклом `curl` — только 200. Версия новая,
    `compose.yaml.prev` рядом (файлов `compose.yaml.next` и `averra.sh.new` нет), бэкап
    `…-pre-update`, итог `updated`. Отдельно — обновление с
    версии, где ещё не было ссылки `main` (до «одна установка — один сайт»): сайт доступен сразу
    после обновления. Новый Caddy может ответить раньше, чем API поставит ссылку, — запишите,
    сколько секунд был 404, если он был.
37. Образ, у которого API не стартует, без миграций — код 1, «работает прежняя версия», база не
    восстанавливалась.
38. Образ с миграцией, который падает после неё — «восстанавливаю базу», миграций снова N,
    `averra_rolled_back_…` с N+1 миграцией в «Состоянии».
39. Образ `web` с ошибкой в Caddyfile — код 1, сайт отдаётся, итог `rolled-back`.
40. Форма в цикле во время обновления — 502 только пока идёт бэкап и старт; после отката с
    восстановлением заявки новой версии — в `averra_rolled_back_…`.
41. `averra.sh backup` во время `update` — отказ про замок; `update` во время бэкапа — отказ,
    `update.log` не обнулился.
42. Обрыв SSH через 10 секунд после старта обновления — служба `averra-update-*` идёт, лог доходит
    до «Готово», итог не `in-progress`. Повтор во время — показывает лог; после — «Уже версия».
43. `reboot` после «Запускаю 0.2.1» — после старта сервера служба `averra-update-resume` сама
    доводит или откатывает: `journalctl -u averra-update-resume`, в `update.log` —
    «==== … update-resume», админка снова открывается, `.update-run` нет. То же с `reboot` во время
    бэкапа: поднимается прежняя версия, итог «не начато». Без отметки служба при загрузке не
    запускается (`systemctl status averra-update-resume` — condition failed).
44. Без systemd (Docker внутри контейнера) — обновление идёт через `setsid` и переживает закрытие
    SSH.

## Обновление из админки

45. После `install.sh`: `ls -ld /opt/averra/requests` — `drwx------` владелец uid 1000;
    `systemctl status averra-update-request.path` — active (waiting); в «Состоянии» — время
    последней проверки новых версий (или «Проверка новых версий не удалась» с причиной, если GitHub
    недоступен).
46. Установка версии, за которой уже вышла следующая: «Установлена A · доступна B», заметки текстом.
    Установка, отставшая на два релиза, — заголовок «Что нового после A (до C)», заметки обоих.
    `docker compose exec api id` — uid 1000; `docker inspect averra-api-1` — среди монтирований нет
    `docker.sock`, из папок хоста на запись — только `/data/requests`.
47. «Обновить до B» → подтверждение → «Заявка отправлена», за секунды — «Идёт обновление», шаги
    бэкап → запуск → проверка; страницу не трогать: пока API стоит — «ждёт, пока API
    перезапустится», в конце — «Обновлено до B» и «Обновить страницу». `update.log` — строка «Заявка
    из админки от …», `journalctl -u averra-update-request` — без ошибок, `requests/` пуст.
48. После обновления `systemctl cat averra-update-request.path` — юниты новой версии
    (install-units нового `averra.sh`), «Состояние» — «это последняя версия».
49. Кривая заявка руками — от имени самого API и атомарно (иначе path-юнит увидит ещё пустой файл):
    `docker compose --project-directory /opt/averra exec -T api sh -c 'printf мусор > /data/requests/.t && mv /data/requests/.t /data/requests/update.json'`
    — обновления нет, в «Состоянии» «Сервер отклонил заявку на обновление» — «Заявка не по
    формату», в `update.log` — `---- … отклонена`, файла заявки нет, `systemctl is-failed
    averra-update-request` — не failed.
50. Администратор сайта и редактор кнопки не видят, `POST /api/status/update` с токеном API — 403.
51. `ADMIN_UPDATE=off` и `averra.sh install-units` — path-юнит disabled, в админке «выключено на
    сервере». Вернуть, затем `systemctl disable averra-update-request.path` и
    `averra.sh check-update` — в админке «некому забирать», кнопки нет; `averra.sh install-units` —
    кнопка вернулась. Сразу после выхода релиза (образы ещё собираются) `averra.sh check-update` —
    «образы версии … в реестре не найдены…», кнопки на неё нет; после сборки — есть.

## Студия

52. `pnpm fleet status` с двумя серверами — таблица; выключенный сервер — строка «SSH: …», код 1;
    сервер не из `known_hosts` — отказ.
53. `pnpm fleet update --version 0.2.1` — по очереди; недоступный первый — стоп, второй не тронут.
54. Без `~/.config/averra/servers.txt` — отказ с полным путём; `--file ./my.txt` из корня
    репозитория находит файл.

## Выгрузка и прочее

55. «Скачать сайт архивом» открывается локально (`python -m http.server`) так же, как сайт;
    «Выгрузить все данные» — `site.json` с заявками и оригиналы картинок.
56. Место на диске в «Состоянии» близко к `df -h /var/lib/docker /opt/averra`.
57. `docker compose restart postgres` — API переживает, `averra.sh status` снова зелёный. `reboot` —
    всё поднимается само. Снаружи `curl -s -o /dev/null -w '%{http_code}' https://admin…/api/health/ready`
    — 404: готовность базы видна только изнутри сервера.

## SEO и адреса без страницы

58. Новая установка: `curl -s https://сайт/robots.txt` — `Disallow: /`, на главной
    `noindex, nofollow`, на обзоре админки — «Сайт скрыт от поисковиков». Снять флажок в «SEO» —
    после сборки `robots.txt` со строкой `Sitemap: https://сайт/sitemap.xml`, карта открывается.
59. `curl -I https://сайт/nope` — `404`, тело — страница 404 сайта в его оформлении (своя после
    публикации страницы `/404`). Сайт ещё не собран — «Страница не найдена» от API.
60. Редирект `/old → /` в «SEO»: `curl -I https://сайт/old` и `/old/` — `301`, `location: /`,
    без пересборки. Редирект с адреса существующей страницы админка не сохраняет. Метки не
    теряются: `curl -I "https://сайт/old?utm_source=ya"` — `location: /?utm_source=ya`.
    Закодированный `?` остаётся частью пути: `curl -I "https://сайт/old%3Fb?utm=1"` — `404`, а
    не `301` на `/?b`.
61. Иконка в «SEO» — после сборки `https://сайт/favicon.ico` и `/apple-touch-icon.png` отдаются,
    вкладка браузера с иконкой. Остановленный API — страницы сайта открываются, `/nope` — 502.

## Cookie и согласие

62. Метрика в «SEO и аналитика», режим «Согласие до аналитики»: в браузере с чистыми cookie на
    сайте — карточка уведомления, во вкладке «Сеть» нет запросов к `mc.yandex.ru`. «Принять все» —
    запрос к `mc.yandex.ru/metrika/tag.js`, после перезагрузки уведомления нет, счётчик грузится
    сразу. «Настройки cookie» внизу страницы → выключить аналитику → «Сохранить выбор» —
    страница перезагрузилась, cookie `_ym_*` нет, запросов к Метрике нет. На iPhone с iOS 15.3 и
    ниже (без `<dialog>`) окно настроек открывается, Esc и «Закрыть» работают.
63. «Создать из шаблона» политики — черновик `/privacy` с реквизитами из «Организации»; после
    публикации ссылка на неё в уведомлении и внизу страниц.

## Видео

64. Страница с тремя блоками «Видео» — YouTube, Rutube и VK (один ролик VK — по адресу из кода
    вставки с `hash`) — из обычной сети: до клика во вкладке «Сеть» нет запросов к площадкам, по
    клику плеер встаёт и запускает ролик (на iPhone может понадобиться второе нажатие), под ним —
    ссылка «Ролик не запускается?». В консоли нет ошибок песочницы (`sandbox`, `Blocked`).
    Плеер, которому не хватило прав, — расширить `PLAYER_SANDBOX` (`player-dom.ts`) точечно.

## Свой JS и CSP

65. `curl -I https://сайт/` и `curl -I https://сайт/nope` — заголовок `content-security-policy`,
    в `script-src` нет `unsafe-inline` и `unsafe-eval`. Строка совпадает с
    `https://сайт/_averra/csp.txt`. После публикации скрипта сайта с доменом
    `https://widget.example.ru` домен в заголовке — без перезапуска Caddy.
66. С Метрикой (оба режима cookie), шапкой, видео и формой — в консоли браузера нет ошибок
    «Content Security Policy», счётчик шлёт запросы, меню телефона открывается, плеер встаёт, форма
    отправляется. Скрипт своего блока — `/_scripts/block-…js` с `cache-control: … immutable`.
67. «Выполнять скрипт» в предпросмотре своего блока: скрипт с `document.cookie`, `localStorage` и
    `fetch('/api/auth/get-session')` получает SecurityError и отказ, админка остаётся на месте.

## Внешняя база

Тесты подделывают Docker и PostgreSQL: настоящий Compose, libpq и PostgreSQL 18 в режиме
[`--external-db`](/averra-cms/install/server/#внешняя-база) проверяются только здесь. «Внешняя»
база — третий VPS (или контейнер на нём) с `postgres:18` и TLS: сертификат на имя хоста
(`db.example.test` в `/etc/hosts` сервера установки), свой CA, `hostssl` в `pg_hba.conf` только для
IP сервера установки, пользователь по SQL со страницы
[Требования](/averra-cms/install/requirements/) — без `CREATEDB` и суперпользователя.

68. Пароль пользователя базы с `@ $ # % :` (в адресе — percent-encoded, кроме `$`).
    `AVERRA_DATABASE_URL=… install.sh --external-db --db-ca-file ca.pem --dry-run` — план и
    проверка «PostgreSQL 18, вход по TLS…». Настоящая установка: в `.env` строка
    `DATABASE_URL='…'` в одинарных кавычках, права 600; `docker compose config` показывает адрес
    с `$` как есть; контейнера `postgres` нет (`docker ps`), API поднялся, «Состояние» — «База:
    внешняя». Образ `postgres:18.6-alpine3.24` уже скачан (`docker images`).
69. Без `--db-ca-file` с самоподписанным CA — понятный отказ про сертификат; с адресом
    `sslmode=require` — отказ до Docker. С CA из публичных (если есть провайдер) — без
    `--db-ca-file`: проверяет и API (корни Node), и `pg_dump` (`sslrootcert=system` в alpine).
70. Отнять `CREATE` на базе (`REVOKE CREATE ON DATABASE …`) — `install.sh --env-only` объясняет,
    что выдать. Вернуть права.
71. `averra.sh backup` — во время `pg_dump` в соседнем терминале `ps auxww | grep -E 'pg_dump|docker'`:
    ни адреса, ни пароля. После бэкапа `docker ps -a --filter label=averra.verify=1` пуст и
    `docker volume ls -qf dangling=true` пуст — временный контейнер проверки и его том с копией
    базы удалены. То же после `averra.sh verify <бэкап>`.
72. `averra.sh restore <бэкап> --yes` — база из бэкапа, страховочный дамп остался (удалится через
    `BACKUP_KEEP` дней), «Состояние» —
    «восстановлено». Таблица, созданная руками в `public` после бэкапа, после восстановления
    исчезла.
73. `kill -9` процесса `averra.sh` посреди загрузки восстановления (большая база или `pg_sleep` в
    дампе) — база не пустая (прежняя), `averra.sh status` — «оборвалось во время загрузки» и
    команда `restore-dump`. `restore-dump <дамп> --yes` — база прежняя, API работает. Повторить
    обрыв и закрыть `averra.sh restore-dump --dismiss` — API поднят, в «Состоянии» неудача
    «оставлено как есть».
74. Обновление на релиз с миграцией, который не проходит проверку (как в «Обновление и откат»), —
    откат в ту же базу, `rolled-back-*.dump` с правами 600 (`ls -l /opt/averra/backups`), в
    «Состоянии» — данные после бэкапа в страховочном дампе.
75. Остановить внешнюю базу — `averra.sh status` без API: «База: внешняя, НЕ отвечает»; ночной
    бэкап — неудача с причиной, а не зависание.

## Дополнительные домены

76. Установка с `--redirect-domain www.<домен> --redirect-domain old.<домен2>` (DNS обоих — на
    сервер): Caddy поднялся без ошибок разбора Caddyfile (`docker compose logs caddy`), сертификаты
    выпущены на оба имени.
77. `curl -sI "https://www.<домен>/price?utm_source=ya"` — `301` и
    `location: https://<домен>/price?utm_source=ya`; то же для старого адреса; `http://` ведёт на
    `https://` и затем на сайт. `https://www.<домен>/api/forms/x` и админка с этих доменов не
    открываются, а редирект.
78. Повторный запуск без `--redirect-domain` список не меняет; с одним новым флагом — заменяет (старый
    домен больше не отвечает редиректом); `--no-redirect-domains` — список пуст, Caddy стартует с
    заглушкой `redirect-none.invalid` без ошибок.

## SSH и панель хостера

Тесты подделывают sshd и systemd: настоящий OpenSSH на Ubuntu 22.04 и 24.04 и qemu-guest-agent
проверяются только здесь ([SSH и панель хостера](/averra-cms/install/server/#ssh-и-панель-хостера)).
Нужен свежий VPS хостера с cloud-init и включённым в панели агентом.

79. До установки: `sshd -T | grep -E '^(passwordauthentication|permitrootlogin)'` — `yes` и `yes`.
    Вход root по ключу, установка — шаг «Закрываю вход по SSH паролем (ключей у root — N)».
    `ls -l /etc/ssh/sshd_config.d/00-averra-hardening.conf` — `-rw-r--r--` root; `sshd -T | grep -E
    '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin)'` — `no`, `no`,
    `without-password`. Открытая сессия жива. С машины студии
    `ssh -o PubkeyAuthentication=no -o PreferredAuthentications=password,keyboard-interactive root@<сервер>`
    — `Permission denied (publickey)`, по ключу — входит.
80. Свежий VPS, вход по паролю, `authorized_keys` пуст: `install.sh … --dry-run` — проблема «нет
    ни одного ключа SSH» с подсказкой `--keep-ssh-password`; настоящий прогон отказывает до
    `/opt/averra`, файла `00-averra-hardening.conf` нет, вход по паролю работает. С
    `--keep-ssh-password` установка идёт, файла нет.
81. Через `sudo`: вход пользователем `ubuntu` по ключу, `sudo bash install.sh …` — считаются
    ключи `ubuntu`; root по паролю после этого — отказ.
82. Работающая установка, закрытая раньше вручную тем же `00-averra-hardening.conf`:
    `averra.sh harden-ssh` — «Записал», в `/etc/ssh/sshd_config.d` один наш файл и файл хостера.
    Ещё раз — «уже на месте», в `journalctl -u ssh` нет ошибок. Через час
    `journalctl -u ssh --since -1h | grep -c 'Failed password'` — 0: ботам больше нечего
    перебирать.
83. Ubuntu 24.04 с socket activation (`systemctl status ssh.socket` — active): после
    `harden-ssh` новый вход по паролю — отказ, хотя `ssh.service` мог и не работать до шага.
84. `averra.sh disable-qemu-agent` (или установка с `--disable-qemu-agent`), в том числе на
    сервере, где агент уже замаскирован руками, — без ошибок:
    `systemctl is-enabled qemu-guest-agent` — `masked`, `is-active` — `inactive`; после `reboot` —
    так же. «Сбросить пароль» в панели хостера не срабатывает — так и ожидается. `systemctl unmask
    qemu-guest-agent && systemctl start qemu-guest-agent` — агент снова `active`, сброс пароля из
    панели работает.
