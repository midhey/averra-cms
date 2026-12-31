#!/usr/bin/env bash
# Управление установкой Averra на сервере: бэкапы, восстановление, обновление, состояние.
# Ставит его install.sh в папку установки (/opt/averra/averra.sh), запускается от root:
#
#   sudo /opt/averra/averra.sh backup               бэкап базы и медиа с проверкой восстановлением
#   sudo /opt/averra/averra.sh backups              список бэкапов
#   sudo /opt/averra/averra.sh verify <бэкап>       проверить бэкап ещё раз
#   sudo /opt/averra/averra.sh restore <бэкап>      восстановить (--from-s3 — из внешнего хранилища)
#   sudo /opt/averra/averra.sh restore --rollback   своя база: вернуть прежние базу и медиатеку
#                                                   оборванного восстановления
#   sudo /opt/averra/averra.sh restore-dump <файл>  внешняя база: вернуть страховочный дамп
#   sudo /opt/averra/averra.sh restore-dump --dismiss  внешняя база: оставить базу после
#                                                   оборванного восстановления как есть
#   sudo /opt/averra/averra.sh rebuild-sites        собрать опубликованные сайты заново
#   sudo /opt/averra/averra.sh update --version X   обновить: бэкап → образ → миграции → проверка
#                                                   (не прошла — откат)
#   sudo /opt/averra/averra.sh status [--json]      состояние установки (так его берёт pnpm fleet)
#   sudo /opt/averra/averra.sh voice on|off         голос уроков на этом сервере
#   sudo /opt/averra/averra.sh check-update         проверить, есть ли новая версия
#   sudo /opt/averra/averra.sh harden-ssh           закрыть вход по SSH паролем (нужен ключ)
#   sudo /opt/averra/averra.sh disable-qemu-agent   выключить канал панели хостера внутрь VPS
#
# Бэкап и проверку новой версии по расписанию запускает таймер systemd averra-backup.timer,
# заявку на обновление из админки забирает averra-update-request.path, прерванное перезагрузкой
# обновление доводит averra-update-resume при старте сервера. Их ставит install-units
# (его зовут install.sh и обновление).
# Подробно — документация: https://midhey.github.io/averra-cms/install/

set -euo pipefail

AVERRA_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$AVERRA_DIR/.env"
BACKUP_DIR="$AVERRA_DIR/backups"
# Итоги бэкапов и обновлений для API (в контейнере — /data/state только на чтение). Имена файлов —
# те же, что в apps/api/src/status/host.ts
STATE_DIR="$AVERRA_DIR/state"
LOCK_FILE="$AVERRA_DIR/.averra.lock"
# Обновление: отметка незавершённого обновления (ход по шагам), лог, номер процесса и его итог
UPDATE_RUN="$AVERRA_DIR/.update-run"
UPDATE_LOG="$AVERRA_DIR/update.log"
UPDATE_PID="$AVERRA_DIR/.update-pid"
UPDATE_EXIT="$AVERRA_DIR/.update-exit"
# Внешнее хранилище — rclone в контейнере: на хосте ставить нечего. Версия точная
RCLONE_IMAGE='rclone/rclone:1.75.2'
# Сколько ждать /api/health/ready после запуска API, секунд
READY_TIMEOUT="${AVERRA_READY_TIMEOUT:-180}"
# Сколько откат ждёт ответа базы, секунд: после перезагрузки Postgres доигрывает журнал, а у внешней
# базы связь пропадает на минуты. Без ответа откат всё равно не продолжить
DB_TIMEOUT="${AVERRA_DB_TIMEOUT:-900}"
# Заявки из админки: API (в контейнере — /data/requests) кладёт сюда файл-заявку на обновление.
# Это единственная папка, куда API пишет на хосте: владелец — пользователь node образа API (uid
# 1000), права 700. Хост забирает заявку себе и решает сам (cmd_update_request)
REQUESTS_DIR="$AVERRA_DIR/requests"
REQUEST_FILE="$REQUESTS_DIR/update.json"
CHECK_REQUEST_FILE="$REQUESTS_DIR/check-update.json"
API_UID=1000
# Юниты systemd (install-units). Свою папку задают только тесты
SYSTEMD_DIR="${AVERRA_SYSTEMD_DIR:-/etc/systemd/system}"
# Настройки sshd (harden-ssh). Свою папку задают только тесты
SSHD_CONFIG_DIR="${AVERRA_SSHD_DIR:-/etc/ssh/sshd_config.d}"
SSHD_DROPIN="$SSHD_CONFIG_DIR/00-averra-hardening.conf"
# Откуда узнавать о новых версиях, если в .env нет UPDATE_SOURCE
DEFAULT_UPDATE_SOURCE='github:midhey/averra-cms'

usage() {
  cat <<'EOF'
Управление установкой Averra.

  averra.sh backup [--kind manual|scheduled]   бэкап базы и медиа, проверка восстановлением,
                                               копия во внешнее хранилище (если задано в .env)
  averra.sh backups                            список бэкапов
  averra.sh verify <бэкап>                     проверить бэкап: контрольные суммы и восстановление
                                               дампа во временную базу (внешняя база — во
                                               временный контейнер PostgreSQL)
  averra.sh restore <бэкап> [--yes]            восстановить базу и медиа из бэкапа
  averra.sh restore --from-s3 <бэкап> [--yes]  то же из внешнего хранилища. Прежние база и
                                               медиатека хранятся ещё BACKUP_KEEP дней
  averra.sh restore --rollback                 своя база: восстановление оборвалось (kill -9,
                                               перезагрузка) — вернуть прежние базу и медиатеку
                                               и поднять API
  averra.sh restore-dump <файл.dump> [--yes]   внешняя база: вернуть страховочный дамп
                                               прерванного восстановления или отката
  averra.sh restore-dump --dismiss             внешняя база: оборванное восстановление —
                                               оставить базу как есть и поднять API
  averra.sh rebuild-sites                      удалить собранные сайты и собрать их заново из базы
                                               (после восстановления, если сайты не очистились).
                                               Админка перезапустится, сайт закрыт до конца сборки
  averra.sh update --version <версия> [--yes]  обновить: бэкап → новая версия → миграции →
                                               проверка → при сбое откат
  averra.sh status [--json]                    состояние установки
  averra.sh check-update                       есть ли новая версия: спросить источник релизов
                                               (UPDATE_SOURCE в .env) и записать итог для админки
  averra.sh voice on|off                       голос уроков (Kokoro) на этом сервере: on проверяет
                                               память и место, скачивает образ (около 1 ГБ) и
                                               включает контейнер, off убирает контейнер и образ
  averra.sh install-units                      поставить или обновить службы systemd и папки
                                               (бэкап по расписанию, заявки из админки)
  averra.sh harden-ssh [--check]               вход по SSH только по ключу: пароль выключен,
                                               root — только по ключу (файл /etc/ssh/
                                               sshd_config.d/00-averra-hardening.conf). Если у
                                               того, кто запускает (под sudo — SUDO_USER), нет
                                               ключа SSH, — отказ. --check — только проверить,
                                               ничего не меняя
  averra.sh disable-qemu-agent                 выключить и замаскировать qemu-guest-agent — канал
                                               панели хостера внутрь сервера. Цена: перестанут
                                               работать «сбросить пароль» и «добавить ключ SSH» в
                                               панели и заморозка ФС для снимков (снимок станет как
                                               после выключения питания). Вернуть: systemctl unmask
                                               qemu-guest-agent && systemctl start qemu-guest-agent
  averra.sh help                               эта справка

Обновление из админки: владелец нажимает «Обновить», API кладёт заявку в папку requests, служба
averra-update-request забирает её и запускает тот же update (заявку разбирает update-request).
Выключить — ADMIN_UPDATE=off в .env и averra.sh install-units. Источник релизов — UPDATE_SOURCE
(по умолчанию github:midhey/averra-cms), off — не проверять.

Обновление идёт в фоне на сервере, отвязанным от SSH: обрыв связи его не прервёт, лог — update.log
рядом. Если процесс всё же оборвался (перезагрузка), прерванное доводит до конца служба
averra-update-resume при старте сервера — закончит обновление или откатит; без systemd — повторите
ту же команду update.

Настройки бэкапов — в .env рядом: BACKUP_KEEP (по умолчанию 7: столько последних бэкапов и не
старше стольких дней), внешнее хранилище — BACKUP_S3_ENDPOINT, BACKUP_S3_REGION, BACKUP_S3_BUCKET,
BACKUP_S3_PREFIX, BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY. Копия шифруется паролем
BACKUP_PASSPHRASE. Сколько ждать готовности API при update и restore — переменная окружения
AVERRA_READY_TIMEOUT (секунды, по умолчанию 180): sudo AVERRA_READY_TIMEOUT=300 averra.sh update …
Предел для дампа и загрузки — AVERRA_DB_TRANSFER_TIMEOUT (секунды, по умолчанию 3600).
Сколько откат обновления ждёт ответа базы — AVERRA_DB_TIMEOUT (по умолчанию 900), сколько voice on
и update ждут пробную фразу — AVERRA_VOICE_TIMEOUT (по умолчанию 300).
EOF
}

say() { printf '%s\n' "$*"; }
step() { printf '\n==> %s\n' "$*"; }
fail() {
  printf 'Ошибка: %s\n' "$*" >&2
  exit 1
}

# ── .env и отметка обновления: «ключ=значение», чтение без выполнения, запись с правами 600 ─

kv_get() {
  local file="$1" key="$2" line
  [[ -f "$file" ]] || return 0
  line="$(grep -E "^${key}=" "$file" | tail -n 1 || true)"
  line="${line#*=}"
  # Значение в одинарных кавычках (адрес внешней базы) Compose берёт буквально — и мы так же
  if [[ ${#line} -ge 2 && "$line" == \'*\' ]]; then line="${line:1:${#line}-2}"; fi
  printf '%s' "$line"
}

kv_set() {
  # Одно значение: остальные строки как есть, файл с секретами не бывает доступен другим ни на миг
  local file="$1" key="$2" value="$3" tmp
  tmp="$(umask 077 && mktemp "$file.XXXXXX")" || return 1
  # Коды проверяются явно: в if и || set -e не действует, и при полном диске обрезанный файл встал
  # бы на место целого. grep: 1 — других строк нет, 2 — не прочиталось или не записалось
  if {
    [[ ! -f "$file" ]] || grep -vE "^${key}=" "$file" || [[ $? -eq 1 ]]
  } >"$tmp" && printf '%s=%s\n' "$key" "$value" >>"$tmp" && mv -f "$tmp" "$file"; then
    return 0
  fi
  rm -f "$tmp"
  printf 'Ошибка: %s не записался (есть ли место на диске?), оставлен прежним\n' "$file" >&2
  return 1
}

env_get() { kv_get "$ENV_FILE" "$1"; }
env_set() { kv_set "$ENV_FILE" "$1" "$2"; }

compose() { docker compose --project-directory "$AVERRA_DIR" "$@"; }

now_iso() { date -u +%Y-%m-%dT%H:%M:%SZ; }
stamp() { date -u +%Y%m%d-%H%M%S; }

# Имя бэкапа: время UTC и вид. Его же проверяет схема BackupRun в API
BACKUP_NAME_RE='^[0-9]{8}-[0-9]{6}-(scheduled|manual|pre-update)$'
VERSION_RE='^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$'
# База, отложенная при откате обновления: в ней данные, принятые после бэкапа. Её же имя
# проверяет схема UpdateRun в API
ROLLED_BACK_PREFIX='averra_rolled_back_'
# База, на которой не поднялся API при восстановлении: в ней данные бэкапа
FAILED_RESTORE_PREFIX='averra_failed_restore_'
# Прежняя рабочая база после восстановления: не удаляется сразу, чтобы ошибку в выборе бэкапа можно
# было исправить, а живёт срок хранения бэкапов. Её же имя проверяет схема RestoreRun в API
BEFORE_RESTORE_PREFIX='averra_before_restore_'
# Служебные базы с копиями данных и временем в имени: их удаляет срок хранения бэкапов (152-ФЗ)
SERVICE_DB_RE='^averra_(rolled_back|failed_restore|before_restore)_[0-9]{8}_[0-9]{6}$'

# Граница срока хранения: всё, что старше keep дней, удаляется (152-ФЗ). В формате имени бэкапа,
# поэтому сравнивается строкой
cutoff_stamp() { date -u -d "-$1 days" +%Y%m%d-%H%M%S; }

# Один замок на бэкап, восстановление и обновление: ночной бэкап посреди обновления не пойдёт
take_lock() {
  exec 9>"$LOCK_FILE"
  flock -n 9 || fail 'уже идёт бэкап, восстановление или обновление (замок .averra.lock). Подождите'
}

# ── Файлы состояния для API ────────────────────────────────────────────────────────────────
# Значения — свои: имена, времена, числа и фиксированные причины. Вывод команд сюда не попадает:
# в нём бывают параметры подключения

json_str() {
  local value="${1//\\/\\\\}"
  printf '"%s"' "${value//\"/\\\"}"
}
json_or_null() { if [[ -n "$1" ]]; then json_str "$1"; else printf 'null'; fi; }
num_or_null() { if [[ "$1" =~ ^[0-9]+$ ]]; then printf '%s' "$1"; else printf 'null'; fi; }

write_state() {
  local file="$1" content="$2" tmp
  mkdir -p "$STATE_DIR"
  # Место кончилось — прежний файл остаётся целым: по restore-last.json решается, можно ли делать
  # бэкап, и пустой файл значил бы «незаконченного восстановления нет»
  tmp="$(mktemp "$STATE_DIR/.state.XXXXXX")" || return 1
  # API в контейнере читает файл не от root
  if ! printf '%s\n' "$content" >"$tmp" || ! chmod 644 "$tmp" || ! mv -f "$tmp" "$STATE_DIR/$file"; then
    rm -f "$tmp"
    return 1
  fi
}

# ── База ───────────────────────────────────────────────────────────────────────────────────

# Сколько секунд может идти проверочный запрос. Пусто — без предела (обычные команды). Ставит его
# probe: соединение, зависшее после подключения, и запрос, который ждёт чужую блокировку, сами не
# кончаются — PGCONNECT_TIMEOUT относится только к подключению, а предел запроса в PostgreSQL по
# умолчанию выключен
DB_PROBE_SECONDS=''
# Обычный запрос проверки отвечает за доли секунды: полминуты хватит и нагруженной базе
DB_PROBE_LIMIT=30
if [[ "$DB_TIMEOUT" =~ ^[1-9][0-9]?$ ]] && ((DB_TIMEOUT < DB_PROBE_LIMIT)); then
  DB_PROBE_LIMIT=$DB_TIMEOUT
fi
# Большой дамп может идти дольше, чем проверочный запрос.
DB_TRANSFER_TIMEOUT="${AVERRA_DB_TRANSFER_TIMEOUT:-3600}"
[[ "$DB_TRANSFER_TIMEOUT" =~ ^[1-9][0-9]*$ ]] || { echo 'AVERRA_DB_TRANSFER_TIMEOUT задаётся в секундах' >&2; exit 1; }

# probe <секунд> <команда> — команда с проверочным запросом, не дольше стольких секунд
probe() { DB_PROBE_SECONDS="$1" "${@:2}"; }

psql_value() {
  # psql_value <база> <запрос> — одно значение без пробелов. Внешняя база — одна (рабочая): имя
  # базы там не выбирается
  if [[ -n "$DB_PROBE_SECONDS" ]]; then
    # Предел — и у базы (иначе брошенный запрос остался бы в ней), и у клиента (база могла пропасть
    # вместе с ответом). set local — на один этот запрос: за внешней базой бывает пул соединений, и
    # обычный set достался бы и запросам API
    local limit="$DB_PROBE_SECONDS" query
    query="set local statement_timeout = '${limit}s'; set local lock_timeout = '${limit}s'; $2"
    if db_external; then
      pg_client psql -X -qtAc "$query" </dev/null | tr -d '[:space:]'
      return
    fi
    timeout -k 5 "$((limit + 2))" docker compose --project-directory "$AVERRA_DIR" \
      exec -T postgres psql -U averra -d "$1" -qtAc "$query" </dev/null | tr -d '[:space:]'
    return
  fi
  if db_external; then
    pg_client psql -X -tAc "$2" </dev/null | tr -d '[:space:]'
    return
  fi
  compose exec -T postgres psql -U averra -d "$1" -tAc "$2" | tr -d '[:space:]'
}

count_migrations() { psql_value "$1" 'select count(*) from drizzle.__drizzle_migrations'; }
# Есть ли база с таким именем: 1 или 0. Имя — только наше (латиница, цифры, _), не ввод человека
db_exists() { psql_value postgres "select count(*) from pg_database where datname = '$1'"; }
count_tables() {
  psql_value "$1" "select count(*) from information_schema.tables where table_schema = 'public'"
}

# База отвечает прямо сейчас (одна попытка)
db_answers() { [[ "$(probe "$DB_PROBE_LIMIT" db_exists averra 2>/dev/null || true)" =~ ^[0-9]+$ ]]; }

# wait_db_number <команда и аргументы> — число, которое она прочитала из базы. Молчащая база — не
# ответ: команда повторяется, пока не выйдет DB_TIMEOUT. Тогда код 1 и пусто. Каждая попытка
# ограничена остатком этого времени (и не меньше 5 с, чтобы живая база успела ответить): зависший
# запрос иначе держал бы откат с остановленным API и занятым замком без конца
wait_db_number() {
  local value until=$((SECONDS + DB_TIMEOUT)) started=0 limit
  while :; do
    limit=$((until - SECONDS))
    ((limit <= DB_PROBE_LIMIT)) || limit=$DB_PROBE_LIMIT
    ((limit >= 5)) || limit=5
    value="$(probe "$limit" "$@" 2>/dev/null || true)"
    if [[ "$value" =~ ^[0-9]+$ ]]; then
      printf '%s' "$value"
      return 0
    fi
    ((SECONDS < until)) || return 1
    if [[ $started -eq 0 ]]; then
      started=1
      printf 'База не отвечает, жду до %s с\n' "$DB_TIMEOUT" >&2
      # Контейнер своей базы мог и не запуститься после перезагрузки
      db_external || compose up -d postgres >/dev/null 2>&1 || true
    fi
    sleep 2
  done
}

# id сайта установки: он создаётся один раз и не меняется ни обновлением, ни сменой адреса базы. По
# нему install.sh --env-only проверяет, что новый адрес ведёт в базу этой установки. На сервере он
# лежит отдельно от базы. Правило «какой сайт» — то же, что в API (sites/repo.ts, installationSite)
INSTALLATION_FILE="$AVERRA_DIR/.installation-id"
INSTALLATION_SQL='select id from sites order by created_at, id limit 1'
INSTALLATION_ID_RE='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

# remember_installation [again] — записать его, если ещё не записан; again — заново: после
# восстановления сайт может быть другим. Прежний id помешал бы следующему бэкапу
remember_installation() {
  local id
  # До создания владельца только установщик знает, кто запустил API на пустой базе.
  if [[ -z "$(env_get OWNER_EMAIL)" ]] && grep -q '^pending ' "$INSTALLATION_FILE" 2>/dev/null; then
    return 0
  fi
  if [[ "${1:-}" != again ]] && grep -qE "$INSTALLATION_ID_RE" "$INSTALLATION_FILE" 2>/dev/null; then
    return 0
  fi
  id="$(probe "$DB_PROBE_LIMIT" psql_value averra "$INSTALLATION_SQL" 2>/dev/null || true)"
  if [[ "${1:-}" == again && ! "$id" =~ $INSTALLATION_ID_RE ]]; then
    id="$RESTORE_INCOMING"
  fi
  [[ "$id" =~ $INSTALLATION_ID_RE ]] || return 0
  if ! { (umask 077 && printf '%s\n' "$id" >"$INSTALLATION_FILE.tmp") &&
    mv -f "$INSTALLATION_FILE.tmp" "$INSTALLATION_FILE"; }; then
    rm -f "$INSTALLATION_FILE.tmp"
  fi
}

# При переносе сайт в дампе может отличаться от рабочего. После обрыва допускаем
# также сайт проверенного дампа, записанный перед загрузкой.
# Код 1 — сайт не подтверждён, код 2 — нет ответа базы.
SITE_PROBLEM='не удалось подтвердить сайт установки во внешней базе'
check_external_site() {
  local saved id restore incoming
  db_external && [[ -e "$INSTALLATION_FILE" || -L "$INSTALLATION_FILE" ]] || return 0
  saved="$(cat "$INSTALLATION_FILE" 2>/dev/null)" || saved=''
  if [[ "$saved" =~ $INSTALLATION_ID_RE ]]; then
    id="$(probe "$DB_PROBE_LIMIT" psql_value averra "$INSTALLATION_SQL" 2>/dev/null)" || {
      printf 'Внешняя база не ответила при сверке сайта установки.\n' >&2
      return 2
    }
    [[ "$id" != "$saved" ]] || return 0
    restore="$(cat "$STATE_DIR/restore-last.json" 2>/dev/null || true)"
    if restore_left_unfinished "$restore"; then
      incoming="$(json_field "$restore" incomingSite)"
      [[ ! "$incoming" =~ $INSTALLATION_ID_RE || "$id" != "$incoming" ]] || return 0
    fi
  fi
  printf 'Не удалось подтвердить сайт установки во внешней базе. Проверьте подключение и .installation-id на сервере.\n' >&2
  return 1
}

# ── Внешняя база (install.sh --external-db) ─────────────────────────────────────────────────
# База на другом сервере: своего контейнера postgres нет, CREATEDB и суперпользователя — тоже.
# Клиент PostgreSQL — контейнер образа AVERRA_PG_IMAGE (той же мажорной версии, что сервер, её
# узнаёт install.sh). Адрес из DATABASE_URL разбирается в переменные libpq, и в контейнер они
# уходят через -e без значения: ни адреса, ни пароля нет в аргументах docker и списке процессов.
# Проверка бэкапа — во временном локальном контейнере postgres, восстановление и откат — в ту же
# базу одной транзакцией (решение: https://midhey.github.io/averra-cms/decisions/external-db/)

db_external() { [[ "$(env_get AVERRA_DB_MODE)" == external ]]; }

# Где CA провайдера внутри контейнеров: папка db-tls установки (install.sh --db-ca-file)
DB_CA_MOUNT='/run/averra-db'

# ── Общее у install.sh и averra.sh: тест сверяет, что текст одинаковый ──
# Образ клиента PostgreSQL той же мажорной версии, что сервер: pg_dump не бывает старше сервера.
# Теги точные, как у своей базы в compose.yaml
pg_image_for_major() {
  case "$1" in
    16) printf 'postgres:16.15-alpine3.24' ;;
    17) printf 'postgres:17.11-alpine3.24' ;;
    18) printf 'postgres:18.6-alpine3.24' ;;
    *) return 1 ;;
  esac
}

# Раскодировать percent-encoding. Обратной косой черты в адресе нет (db_url_parse не пускает),
# поэтому printf %b видит только наши \xHH
pct_decode() { printf '%b' "${1//%/\\x}"; }

# Разбор адреса postgres://пользователь:пароль@хост:порт/база?параметры. Итог — в DBU_* (USER и
# PASSWORD раскодированы), адрес в каноническом виде — DBU_URL (sslmode=verify-full, sslrootcert —
# имя CA из второго аргумента, если он не 0). Код 1 и DBU_ERROR — что не так, по-русски. Сам адрес в
# сообщения не попадает: в нём пароль
db_url_parse() {
  local url="$1" ca="${2:-0}" rest authority after userinfo hostport path query param key value
  local user pass sslmode='' encoded extra host_in_url
  local params=() kept=()
  local LC_ALL=C
  local hint='знаки @ : / # ? % пробел и кавычки в пароле и имени пользователя записывают percent-encoded: @ → %40, : → %3A, / → %2F, # → %23, ? → %3F, % → %25'
  DBU_CA=''
  DBU_ERROR=''
  if [[ ! "$url" =~ ^postgres(ql)?:// ]]; then
    DBU_ERROR='адрес базы должен начинаться с postgres:// (вид postgres://пользователь:пароль@хост:5432/база)'
    return 1
  fi
  if [[ "$url" == *[[:space:]\'\"\\\#]* ]]; then
    DBU_ERROR="в адресе базы пробел, кавычка, \\ или #: $hint"
    return 1
  fi
  if [[ "$url" =~ %($|[^0-9A-Fa-f]|[0-9A-Fa-f]($|[^0-9A-Fa-f])) ]]; then
    DBU_ERROR="в адресе базы % не перед двумя шестнадцатеричными цифрами: $hint"
    return 1
  fi
  # %00 — нулевой байт: bash его отбросит, а API (decodeURIComponent) оставит, и пароль у клиента
  # бэкапов и у API разошёлся бы
  if [[ "$url" == *%00* ]]; then
    DBU_ERROR="в адресе базы %00 (нулевой байт): такой пароль или имя не передать клиенту PostgreSQL"
    return 1
  fi
  rest="${url#*://}"
  authority="${rest%%/*}"
  after="${rest:${#authority}}"
  if [[ "$authority" != *@* ]]; then
    DBU_ERROR="в адресе базы нет «пользователь:пароль@» (или в пароле / без кодирования): $hint"
    return 1
  fi
  userinfo="${authority%@*}"
  hostport="${authority##*@}"
  user="${userinfo%%:*}"
  pass=''
  [[ "$userinfo" != *:* ]] || pass="${userinfo#*:}"
  encoded='^([A-Za-z0-9._~!$&()*+,;=-]|%[0-9A-Fa-f]{2})+$'
  if [[ ! "$user" =~ $encoded || ! "$pass" =~ $encoded ]]; then
    DBU_ERROR="в адресе базы не разобрать пользователя и пароль (нужны оба): $hint"
    return 1
  fi
  if [[ "$hostport" =~ ^\[([0-9A-Fa-f:.]+)\](:([0-9]+))?$ ]]; then
    DBU_HOST="${BASH_REMATCH[1]}"
    DBU_PORT="${BASH_REMATCH[3]}"
  elif [[ "$hostport" =~ ^([A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?)(:([0-9]+))?$ ]]; then
    DBU_HOST="${BASH_REMATCH[1]}"
    DBU_PORT="${BASH_REMATCH[4]}"
  else
    DBU_ERROR='в адресе базы не разобрать хост и порт: нужен вид хост:5432 (один хост, без запятых)'
    return 1
  fi
  [[ -n "$DBU_PORT" ]] || DBU_PORT=5432
  if [[ ! "$DBU_PORT" =~ ^[0-9]{1,5}$ ]] || ((10#$DBU_PORT < 1 || 10#$DBU_PORT > 65535)); then
    DBU_ERROR="порт базы $DBU_PORT — не порт (1–65535)"
    return 1
  fi
  path="${after%%\?*}"
  query=''
  [[ "$after" != *\?* ]] || query="${after#*\?}"
  DBU_NAME="${path#/}"
  if [[ "$path" != /* || ! "$DBU_NAME" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,62}$ ]]; then
    DBU_ERROR='в адресе базы нет имени базы после хоста (…@хост:5432/база): латиница, цифры, _ . -'
    return 1
  fi
  [[ -z "$query" ]] || IFS='&' read -r -a params <<<"$query"
  for param in "${params[@]}"; do
    [[ -n "$param" ]] || continue
    key="${param%%=*}"
    value="${param#*=}"
    case "$key" in
      sslmode) sslmode="$value" ;;
      # Свой CA задаёт --db-ca-file: путь внутри контейнеров знает только установка
      sslrootcert)
        if [[ ! "$value" =~ ^"$DB_CA_MOUNT"/ca(-[0-9a-f]{64})?\.pem$ ]]; then
          DBU_ERROR='sslrootcert в адресе базы не задают: корневой сертификат провайдера передайте флагом --db-ca-file <файл>'
          return 1
        fi
        DBU_CA="${value##*/}"
        ;;
      connect_timeout | application_name)
        if [[ ! "$value" =~ ^[A-Za-z0-9_.-]{1,64}$ ]]; then
          DBU_ERROR="параметр $key в адресе базы: латиница, цифры, _ . -"
          return 1
        fi
        kept+=("$key=$value")
        ;;
      *)
        DBU_ERROR="параметр «$key» в адресе базы не поддерживается: годятся sslmode, connect_timeout, application_name"
        return 1
        ;;
    esac
  done
  case "$sslmode" in
    '' | verify-full) ;;
    disable | allow | prefer)
      DBU_ERROR="sslmode=$sslmode — соединение без обязательного TLS: пароль и персональные данные пошли бы по сети открыто. Уберите sslmode (установщик поставит verify-full) или задайте sslmode=verify-full"
      return 1
      ;;
    require | verify-ca)
      DBU_ERROR="sslmode=$sslmode не проверяет имя сервера в сертификате: нужен verify-full. Сертификат провайдера не из публичных — передайте его корневой сертификат флагом --db-ca-file"
      return 1
      ;;
    *)
      DBU_ERROR="sslmode=$sslmode — непонятное значение: нужен verify-full"
      return 1
      ;;
  esac
  DBU_USER="$(pct_decode "$user")"
  DBU_PASSWORD="$(pct_decode "$pass")"
  if [[ -z "$DBU_USER" || -z "$DBU_PASSWORD" || "$DBU_USER$DBU_PASSWORD" == *[$'\n\r']* ]]; then
    DBU_ERROR='в адресе базы пустые или многострочные пользователь или пароль'
    return 1
  fi
  # Раскодированные имя и пароль — текст UTF-8: иначе (%FF и т. п.) клиент бэкапов войдёт, а API
  # (decodeURIComponent) адрес не разберёт и не поднимется — с непонятной причиной уже после записи
  for value in "$DBU_USER" "$DBU_PASSWORD"; do
    if ! printf '%s' "$value" | iconv -f UTF-8 -t UTF-8 >/dev/null 2>&1; then
      DBU_ERROR='в адресе базы пользователь или пароль после раскодирования %XX — не текст UTF-8 (например, %FF): API такой адрес не разберёт. Знак не из латиницы кодируют всеми байтами UTF-8 (я → %D1%8F), а проще — пароль из латиницы и цифр'
      return 1
    fi
  done
  host_in_url="$DBU_HOST"
  [[ "$DBU_HOST" != *:* ]] || host_in_url="[$DBU_HOST]"
  DBU_URL="postgres://$user:$pass@$host_in_url:$DBU_PORT/$DBU_NAME?sslmode=verify-full"
  [[ "$ca" == 0 ]] || DBU_URL+="&sslrootcert=$DB_CA_MOUNT/$ca"
  for extra in "${kept[@]}"; do DBU_URL+="&$extra"; done
}
# ── Конец общего у install.sh и averra.sh ──

# Переменные libpq из DATABASE_URL — в окружение текущего (под)процесса. Код 1 — адрес или образ
# в .env не годятся
db_client_env() {
  db_url_parse "$(env_get DATABASE_URL)" 0 || return 1
  PG_IMAGE="$(env_get AVERRA_PG_IMAGE)"
  [[ "$PG_IMAGE" =~ ^postgres:[0-9]+\.[0-9]+-alpine[0-9.]+$ ]] || return 1
  export PGHOST="$DBU_HOST" PGPORT="$DBU_PORT" PGUSER="$DBU_USER" PGPASSWORD="$DBU_PASSWORD"
  export PGDATABASE="$DBU_NAME" PGSSLMODE=verify-full PGCONNECT_TIMEOUT=15 PGSSLROOTCERT=system
  [[ -z "$DBU_CA" ]] || PGSSLROOTCERT="$DB_CA_MOUNT/$DBU_CA"
}

# pg_client <команда клиента PostgreSQL и аргументы>: во внешней базе, в контейнере клиента.
# Переменные — только в подпроцессе: остальным командам скрипта пароль не достаётся
pg_client() {
  (
    if ! db_client_env; then
      printf 'Адрес внешней базы (DATABASE_URL) или образ клиента (AVERRA_PG_IMAGE) в .env не годятся: поправьте их — sudo bash install.sh --dir %s --env-only --external-db\n' "$AVERRA_DIR" >&2
      exit 97
    fi
    # Проверочный запрос (probe) — с пределом времени. С --init сигнал timeout доходит до psql, и
    # контейнер не остаётся висеть: сам psql номером 1 в контейнере этот сигнал пропустил бы
    local limit=() init=()
    if [[ -n "$DB_PROBE_SECONDS" ]]; then
      limit=(timeout -k 5 "$((DB_PROBE_SECONDS + 2))")
      init=(--init)
    fi
    "${limit[@]}" docker run --rm -i --cap-drop ALL --security-opt no-new-privileges:true \
      -v "$AVERRA_DIR/db-tls:$DB_CA_MOUNT:ro" "${init[@]}" \
      -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE -e PGSSLROOTCERT \
      -e PGCONNECT_TIMEOUT "$PG_IMAGE" "$@"
  )
}

# Внешняя база отвечает: 0 — да
external_db_up() { [[ "$(probe "$DB_PROBE_LIMIT" psql_value averra 'select 1' 2>/dev/null)" == 1 ]]; }

safety_dump_path() {
  local prefix="$1" seconds file
  seconds="$(date -u +%s)"
  while :; do
    file="$BACKUP_DIR/$prefix-$(date -u -d "@$seconds" +%Y%m%d-%H%M%S).dump"
    # В одну секунду могут попасть восстановление и возврат его страховочного дампа.
    # Имя остаётся совместимым со сроком хранения, а прежний дамп никогда не перезаписывается.
    if [[ ! -e "$file" && ! -L "$file" && ! -e "$file.tmp" && ! -L "$file.tmp" ]]; then
      printf '%s' "$file"
      return
    fi
    seconds=$((seconds + 1))
  done
}

# Сколько секунд страховочный дамп и загрузка ждут таблицу, занятую другим сеансом. База при этом
# отвечает, и без предела незакрытая чужая транзакция держала бы их вечно — с остановленным API и
# занятым замком
DB_LOCK_LIMIT=60
# 1 — последний дамп или загрузка не прошли из-за такой таблицы
DB_LOCKED=0

# check_locked <файл с ошибками клиента> <примета отказа по блокировке>
check_locked() {
  grep -q "$2" "$1" || return 0
  DB_LOCKED=1
  say "Таблицу базы держит другой сеанс PostgreSQL: за $DB_LOCK_LIMIT с она не освободилась"
}

# Страховочный дамп текущей базы перед восстановлением или откатом: во временный файл, потом на
# место — оборванный дамп не выдаёт себя за целый. Код 1 — не снялся (база не тронута)
save_safety_dump() {
  local file="$1" err DB_PROBE_SECONDS="$DB_TRANSFER_TIMEOUT"
  DB_LOCKED=0
  (umask 077 && mkdir -p "$BACKUP_DIR")
  err="$(mktemp)" || return 1
  if (umask 077 && pg_client pg_dump -Fc --lock-wait-timeout="${DB_LOCK_LIMIT}s" </dev/null \
    >"$file.tmp" 2>"$err") && [[ -s "$file.tmp" ]] && mv -f "$file.tmp" "$file"; then
    rm -f "$err"
    write_kept_dumps
    return 0
  fi
  # Своего предела на запросы у pg_dump нет: он ставит его, только пока берёт блокировки таблиц
  check_locked "$err" 'statement timeout'
  rm -f "$err" "$file.tmp"
  return 1
}

# Загрузка дампа в ту же базу ОДНОЙ транзакцией: сначала схема drizzle и объекты public удаляются
# (таблицы новой версии, которых нет в дампе, тоже — pg_restore --clean их бы оставил; здесь же
# берутся все блокировки прежних таблиц, поэтому и предел их ожидания — в этой части), потом SQL
# из дампа. Сбой или обрыв посередине — транзакция откатывается, база остаётся прежней. Владельцы и
# права из дампа не переносятся: на внешнем сервере всё принадлежит пользователю установки
LOAD_DUMP_SCRIPT="$(
  cat <<'SCRIPT'
set -e
cat >/tmp/averra.dump
pg_restore --no-owner --no-privileges -f /tmp/averra.sql /tmp/averra.dump
printf "SET LOCAL lock_timeout = '%ss';\n" "$LOCK_LIMIT" >/tmp/averra-clean.sql
cat >>/tmp/averra-clean.sql <<'SQL'
DROP SCHEMA IF EXISTS drizzle CASCADE;
DO $clean$
DECLARE
  item record;
BEGIN
  FOR item IN
    SELECT format('%I.%I', n.nspname, c.relname) AS name, c.relkind
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'f', 'v', 'm', 'S')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
      -- Последовательность столбца serial (a) или IDENTITY (i) уходит вместе с таблицей, а свой
      -- DROP у IDENTITY падает («column … requires it») — и откатывал бы всю загрузку
      AND NOT (c.relkind = 'S' AND EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid
          AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')))
    ORDER BY c.relkind = 'S', c.oid
  LOOP
    EXECUTE format('DROP %s IF EXISTS %s CASCADE',
      CASE item.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW'
        WHEN 'S' THEN 'SEQUENCE' WHEN 'f' THEN 'FOREIGN TABLE' ELSE 'TABLE' END,
      item.name);
  END LOOP;
  FOR item IN
    SELECT format('%I.%I', n.nspname, t.typname) AS name
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typtype IN ('e', 'd', 'r', 'c')
      AND (t.typrelid = 0 OR (SELECT c.relkind FROM pg_class c WHERE c.oid = t.typrelid) = 'c')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = t.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('DROP TYPE IF EXISTS %s CASCADE', item.name);
  END LOOP;
  FOR item IN
    SELECT p.oid::regprocedure::text AS name
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('DROP ROUTINE IF EXISTS %s CASCADE', item.name);
  END LOOP;
END
$clean$;
SQL
exec psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose --single-transaction -f /tmp/averra-clean.sql -f /tmp/averra.sql
SCRIPT
)"

# Сбой загрузки — строки ошибок клиента в вывод (не в состояние): проверка во временном контейнере
# идёт от суперпользователя, а загрузка — от пользователя установки, и «там прошло, тут нет» (права,
# расширения провайдера) без причины не разобрать. Только строки ERROR/FATAL: в CONTEXT и LINE
# бывают строки данных
load_dump() {
  local err code=0 DB_PROBE_SECONDS="$DB_TRANSFER_TIMEOUT"
  DB_LOCKED=0
  err="$(mktemp)"
  pg_client sh -c "LOCK_LIMIT=$DB_LOCK_LIMIT
$LOAD_DUMP_SCRIPT" <"$1" >/dev/null 2>"$err" || code=$?
  if [[ $code -ne 0 ]]; then
    printf 'Загрузка дампа не прошла. Ответ клиента PostgreSQL:
' >&2
    grep -E '(ERROR|FATAL|error):' "$err" | tail -n 10 | cut -c1-300 >&2 || true
    check_locked "$err" 55P03
  fi
  rm -f "$err"
  return $code
}

# Только код 3 psql с ON_ERROR_STOP подтверждает ошибку выполнения SQL. При потере
# соединения сервер мог уже зафиксировать транзакцию. Оставляем отметку и обе копии.
check_load_failure() {
  [[ "$1" == 3 ]] && return 0
  printf 'Итог загрузки базы неизвестен. API остановлен. Проверьте связь и верните прежние данные: %s/averra.sh restore-dump %s --yes\n' "$AVERRA_DIR" "$2" >&2
  exit 3
}

# Мажорная версия сервера внешней базы новее клиента бэкапов (провайдер обновил сервер): pg_dump
# старее сервера отказывает. Печатает причину для состояния; пусто — не в этом дело или версию не
# узнать
external_version_problem() {
  local num server client
  num="$(probe "$DB_PROBE_LIMIT" pg_client psql -X -tAc 'show server_version_num' </dev/null 2>/dev/null | tr -d '[:space:]' || true)"
  [[ "$num" =~ ^[0-9]+$ ]] || return 0
  server=$((10#$num / 10000))
  client="$(env_get AVERRA_PG_IMAGE)"
  client="${client#postgres:}"
  client="${client%%.*}"
  [[ "$client" =~ ^[0-9]+$ ]] && ((server > 10#$client)) || return 0
  # Установка уже работает: полный install.sh на ней отказывает, клиента версии сервера ставит
  # install.sh --env-only (проверит базу и запишет AVERRA_PG_IMAGE). Клиента такой версии эта версия
  # Averra не знает — поможет только обновление
  if pg_image_for_major "$server" >/dev/null; then
    printf 'pg_dump не прошёл: сервер базы — PostgreSQL %s, а клиент бэкапов — %s. Запустите install.sh --env-only --dir %s: он проверит базу и возьмёт клиент версии сервера' "$server" "$client" "$AVERRA_DIR"
  else
    printf 'pg_dump не прошёл: сервер базы — PostgreSQL %s, а клиент бэкапов — %s; клиента PostgreSQL %s эта версия Averra не знает (поддерживаются 16–18): нужна версия Averra с его поддержкой (averra.sh update)' "$server" "$client" "$server"
  fi
}

# Временный контейнер проверки: метка, по которой убираются и брошенные (kill -9 посреди проверки).
# Удаляется всегда с -v: образ postgres объявляет VOLUME, и под данные создаётся анонимный том с
# полной копией рабочей базы (персональные данные). --rm удаляет его, только если контейнер
# остановился сам; docker rm -f без -v (наш trap успевает раньше) оставил бы том навсегда
VERIFY_LABEL='averra.verify=1'

drop_verify_containers() {
  local ids
  ids="$(docker ps -aq --filter "label=$VERIFY_LABEL" 2>/dev/null || true)"
  [[ -z "$ids" ]] || docker rm -fv $ids >/dev/null 2>&1 || true
}

# Проверка дампа внешней базы без CREATEDB на её сервере: восстановить во временный локальный
# контейнер postgres той же версии (без сети) и сверить число миграций и таблиц. Ожидаемые числа
# пусты — проверяется только, что дамп восстанавливается. Контейнер удаляется в любом исходе вместе
# с анонимным томом данных (docker rm -fv), брошенный обрывом — в начале следующей проверки
verify_dump_local() {
  local dump="$1" migrations="$2" tables="$3" files_to="${4:-}" image name ok=0 i ready=0
  image="$(env_get AVERRA_PG_IMAGE)"
  [[ "$image" =~ ^postgres:[0-9]+\.[0-9]+-alpine[0-9.]+$ ]] || return 1
  drop_verify_containers
  name="averra-verify-$(stamp)-$$"
  RESTORE_INCOMING="$(
    trap 'docker rm -fv "$name" >/dev/null 2>&1 || true' EXIT
    docker run -d --rm --name "$name" --label "$VERIFY_LABEL" --network none \
      -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=averra_verify "$image" \
      postgres -c fsync=off -c shared_buffers=32MB -c max_connections=10 >/dev/null 2>&1 || exit 1
    # Готов — когда слушает TCP: на время initdb образ поднимает сервер только на сокете
    for ((i = 0; i < 60; i++)); do
      if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres -d averra_verify >/dev/null 2>&1; then
        ready=1
        break
      fi
      sleep 1
    done
    [[ $ready -eq 1 ]] || exit 1
    docker exec -i "$name" pg_restore -h 127.0.0.1 -U postgres -d averra_verify --no-owner \
      --no-privileges --exit-on-error <"$dump" >/dev/null 2>&1 || exit 1
    local value
    value="$(docker exec "$name" psql -X -h 127.0.0.1 -U postgres -d averra_verify -tAc 'select count(*) from drizzle.__drizzle_migrations' 2>/dev/null | tr -d '[:space:]')"
    [[ -z "$migrations" || "$value" == "$migrations" ]] || exit 1
    value="$(docker exec "$name" psql -X -h 127.0.0.1 -U postgres -d averra_verify -tAc "select count(*) from information_schema.tables where table_schema = 'public'" 2>/dev/null | tr -d '[:space:]')"
    [[ -z "$tables" || "$value" == "$tables" ]] || exit 1
    [[ -z "$files_to" ]] ||
      required_files "$files_to" timeout -k 5 "$DB_TIMEOUT" docker exec "$name" psql -X -h 127.0.0.1 -U postgres -d averra_verify || exit 1
    if [[ -n "$RESTORE_KIND" ]]; then
      timeout -k 5 "$DB_PROBE_LIMIT" docker exec "$name" psql -X -h 127.0.0.1 -U postgres \
        -d averra_verify -tAc "$INSTALLATION_SQL" 2>/dev/null | tr -d '[:space:]' || true
    fi
  )" && ok=1
  [[ "$RESTORE_INCOMING" =~ $INSTALLATION_ID_RE ]] || RESTORE_INCOMING=''
  [[ $ok -eq 1 ]]
}

# Страховочные дампы (before-restore-*, rolled-back-*): копии данных вне рабочей базы, как
# служебные базы у своей. Их имена — в состояние: «Состояние» напомнит разобрать, а срок хранения
# бэкапов их удалит
KEPT_DUMP_RE='^(before-restore|rolled-back)-[0-9]{8}-[0-9]{6}\.dump$'

kept_dumps() {
  find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type f -name '*.dump' -printf '%f\n' 2>/dev/null |
    grep -E "$KEPT_DUMP_RE" | sort || true
}

write_kept_dumps() {
  local name list=''
  while read -r name; do
    [[ -n "$name" ]] || continue
    [[ -z "$list" ]] || list+=','
    list+="$(json_str "$name")"
  done < <(kept_dumps)
  write_state kept-dumps.json "{\"files\":[$list]}" || true
}

# Готовность API спрашивает и базу: с зависшей базой ответа не будет, поэтому у запроса — предел, а
# у ожидания — общий срок, а не только число попыток
wait_ready() {
  local tries=$((READY_TIMEOUT / 2)) i until=$((SECONDS + READY_TIMEOUT))
  [[ $tries -ge 1 ]] || tries=1
  for ((i = 0; i < tries; i++)); do
    if compose exec -T api node -e "fetch('http://127.0.0.1:4000/api/health/ready', { signal: AbortSignal.timeout(10000) }).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" >/dev/null 2>&1; then
      return 0
    fi
    ((SECONDS < until)) || return 1
    sleep 2
  done
  return 1
}

# API и Caddy запущены. Caddy с ошибкой в Caddyfile или битым образом перезапускается по кругу:
# поэтому смотрим дважды с паузой — оба раза он должен быть в running
services_running() {
  local running i
  for i in 1 2; do
    running="$(compose ps --status running --services 2>/dev/null)" || return 1
    grep -qx api <<<"$running" && grep -qx caddy <<<"$running" || return 1
    [[ $i -eq 2 ]] || sleep 5
  done
}

# Файлы, без которых база из дампа неполна: оригинал и варианты каждой картинки и записи озвучки —
# путями, как в архиве медиатеки. Из чего складывается путь, знает API (src/media/storage.ts); что
# запросы с ним совпадают, проверяет его тест (src/db/backup-sql.test.ts)
MEDIA_FILES_SQL="select 'media/' || m.site_id || '/' || m.id || '/' || f.name from media m cross join lateral (select m.original_file as name union select v->>'file' from jsonb_array_elements(m.variants) v) f"
AUDIO_FILES_SQL="select 'media/' || file from learn_audio"

# required_files <куда> <psql с базой…> — список в файл. Таблицы может не быть (бэкап прежней
# версии) — тогда и файлов от неё нет. Код 1 — запрос не прошёл
required_files() {
  local out="$1" table has sql DB_PROBE_SECONDS="$DB_TIMEOUT"
  local prefix="set local lock_timeout = '${DB_PROBE_LIMIT}s';"
  shift
  : >"$out" || return 1
  for table in media learn_audio; do
    has="$("$@" -qtAc "$prefix select to_regclass('public.$table') is not null" </dev/null 2>/dev/null | tr -d '[:space:]')"
    case "$has" in
      t) ;;
      f) continue ;;
      *) return 1 ;;
    esac
    sql="$MEDIA_FILES_SQL"
    [[ "$table" == media ]] || sql="$AUDIO_FILES_SQL"
    "$@" -qtAc "$prefix $sql" </dev/null >>"$out" 2>/dev/null || return 1
  done
}

# Дамп восстанавливается во временную базу — так проверяется, что из него можно подняться,
# а не только что он записан. Совпасть должны число миграций и таблиц. Четвёртый аргумент — файл,
# куда записать список файлов медиатеки, которых эта база требует
verify_dump() {
  local dump="$1" migrations="$2" tables="$3" files_to="${4:-}" ok=0
  # Внешняя база: CREATEDB на её сервере нет — проверка во временном локальном контейнере
  if db_external; then
    verify_dump_local "$dump" "$migrations" "$tables" "$files_to"
    return
  fi
  compose exec -T postgres dropdb -U averra --if-exists averra_verify >/dev/null 2>&1 || return 1
  compose exec -T postgres createdb -U averra averra_verify >/dev/null 2>&1 || return 1
  if compose exec -T postgres pg_restore -U averra -d averra_verify --no-owner --exit-on-error \
    <"$dump" >/dev/null 2>&1; then
    [[ "$(count_migrations averra_verify 2>/dev/null)" == "$migrations" ]] &&
      [[ "$(count_tables averra_verify 2>/dev/null)" == "$tables" ]] && ok=1
    if [[ $ok -eq 1 && -n "$files_to" ]]; then
      required_files "$files_to" timeout -k 5 "$DB_TIMEOUT" docker compose --project-directory "$AVERRA_DIR" exec -T postgres psql -U averra -d averra_verify || ok=0
    fi
  fi
  compose exec -T postgres dropdb -U averra --if-exists averra_verify >/dev/null 2>&1 || true
  [[ $ok -eq 1 ]]
}

# Архив медиатеки читается целиком. Второй аргумент — куда записать список его файлов
verify_media() { gzip -t "$1" 2>/dev/null && tar -tzf "$1" >"${2:-/dev/null}" 2>/dev/null; }

# Чего из первого списка нет во втором: файлы со строками-путями, оба упорядочиваются на месте. Код
# не 0 — список не прочитался или не записался: пустой ответ тогда не значит «всё есть»
lines_missing() {
  LC_ALL=C sort -u -o "$1" "$1" && LC_ALL=C sort -u -o "$2" "$2" && LC_ALL=C comm -23 "$1" "$2"
}

# ── Внешнее хранилище (rclone, crypt поверх s3) ────────────────────────────────────────────

remote_enabled() { [[ -n "$(env_get BACKUP_S3_BUCKET)" ]]; }

# Секреты — переменными окружения: в контейнер rclone они уходят через -e VAR без значения,
# поэтому их нет ни в аргументах docker, ни в списке процессов
prepare_remote() {
  local bucket prefix passphrase
  bucket="$(env_get BACKUP_S3_BUCKET)"
  prefix="$(env_get BACKUP_S3_PREFIX)"
  [[ -n "$prefix" ]] || prefix="averra/$(env_get SITE_DOMAIN)"
  passphrase="$(env_get BACKUP_PASSPHRASE)"
  [[ -n "$passphrase" ]] || return 1
  [[ -n "$(env_get BACKUP_S3_ACCESS_KEY_ID)" && -n "$(env_get BACKUP_S3_SECRET_ACCESS_KEY)" ]] ||
    return 1
  export RCLONE_CONFIG_AVERRAS3_ACCESS_KEY_ID RCLONE_CONFIG_AVERRAS3_SECRET_ACCESS_KEY
  RCLONE_CONFIG_AVERRAS3_ACCESS_KEY_ID="$(env_get BACKUP_S3_ACCESS_KEY_ID)"
  RCLONE_CONFIG_AVERRAS3_SECRET_ACCESS_KEY="$(env_get BACKUP_S3_SECRET_ACCESS_KEY)"
  # Пароль crypt rclone принимает только «затемнённым» (rclone obscure); сам пароль — через stdin
  export RCLONE_CONFIG_AVERRA_PASSWORD
  RCLONE_CONFIG_AVERRA_PASSWORD="$(printf '%s\n' "$passphrase" |
    docker run --rm -i --cap-drop ALL "$RCLONE_IMAGE" obscure -)" || return 1
  [[ -n "$RCLONE_CONFIG_AVERRA_PASSWORD" ]] || return 1
  REMOTE_TARGET="averras3:$bucket/$prefix"
  REMOTE_ENDPOINT="$(env_get BACKUP_S3_ENDPOINT)"
  [[ -n "$REMOTE_ENDPOINT" ]] || REMOTE_ENDPOINT='https://storage.yandexcloud.net'
  REMOTE_REGION="$(env_get BACKUP_S3_REGION)"
  [[ -n "$REMOTE_REGION" ]] || REMOTE_REGION='ru-central1'
}

rclone_run() {
  # rclone_run [-v том] -- <аргументы rclone>
  local mounts=()
  while [[ $# -gt 0 && "$1" != '--' ]]; do
    mounts+=("$1")
    shift
  done
  shift
  docker run --rm --cap-drop ALL --security-opt no-new-privileges:true "${mounts[@]}" \
    -e RCLONE_CONFIG_AVERRAS3_TYPE=s3 \
    -e RCLONE_CONFIG_AVERRAS3_PROVIDER=Other \
    -e "RCLONE_CONFIG_AVERRAS3_ENDPOINT=$REMOTE_ENDPOINT" \
    -e "RCLONE_CONFIG_AVERRAS3_REGION=$REMOTE_REGION" \
    -e RCLONE_CONFIG_AVERRAS3_NO_CHECK_BUCKET=true \
    -e RCLONE_CONFIG_AVERRAS3_ACCESS_KEY_ID \
    -e RCLONE_CONFIG_AVERRAS3_SECRET_ACCESS_KEY \
    -e RCLONE_CONFIG_AVERRA_TYPE=crypt \
    -e "RCLONE_CONFIG_AVERRA_REMOTE=$REMOTE_TARGET" \
    -e RCLONE_CONFIG_AVERRA_PASSWORD \
    "$RCLONE_IMAGE" --config '' "$@"
}

# Копия бэкапа в хранилище. Последним выгружается признак конца — файл COMPLETE (те же суммы, что в
# SHA256SUMS): выгрузка, оборванная посередине, остаётся без него и за бэкап не считается. Имя
# выгруженной копии запоминается отдельно от локального бэкапа (state/remote-last.json): локальные
# бэкапы могут удаваться неделями, пока в хранилище ничего не пишется. Код 1 — не выгрузилась
upload_backup() {
  # Начало пишем отдельно, иначе четыре объекта без COMPLETE неотличимы от старого формата.
  rclone_run -v "$BACKUP_DIR/$1:/backup:ro" -- copyto /backup/SHA256SUMS "averra:$1/FORMAT-2" || return 1
  rclone_run -v "$BACKUP_DIR/$1:/backup:ro" -- copy /backup "averra:$1" || return 1
  rclone_run -v "$BACKUP_DIR/$1:/backup:ro" -- copyto /backup/SHA256SUMS "averra:$1/COMPLETE" || return 1
  # Не записалось — не беда: самую свежую полную копию чистка бережёт и без этой записи
  write_state remote-last.json \
    "$(printf '{"name":%s,"uploadedAt":%s}' "$(json_str "$1")" "$(json_str "$(now_iso)")")" || true
}

# Имя последней копии, выгрузка которой дошла до конца. Не было — пусто
remote_confirmed() {
  json_field "$(cat "$STATE_DIR/remote-last.json" 2>/dev/null || true)" name
}

# Список файлов хранилища (stdin: <бэкап>/<файл>) → строки «<бэкап> complete|partial». Целая копия —
# все четыре файла на месте, а с FORMAT-2 нужен и COMPLETE. missing — бэкап с пропусками
remote_kinds() {
  awk -F/ 'NF == 2 && $2 ~ /^[A-Za-z0-9.-]+$/ { files[$1] = files[$1] " " $2 " " }
    END {
      for (name in files) {
        list = files[name]
        whole = (list !~ / FORMAT-2 / || list ~ / COMPLETE /) && (list ~ / db\.dump / && list ~ / media\.tar\.gz / && list ~ / manifest\.json / && list ~ / SHA256SUMS /)
        print name, (!whole ? "partial" : (list ~ / missing-files\.txt / ? "missing" : "complete"))
      }
    }'
}

# Чистка хранилища: столько же и не дольше, чем локально — keep последних и не старше keep дней.
# Считаются только целые копии: недописанные не занимают их места. Последняя целая (и последняя
# подтверждённая — remote-last.json) не удаляется никогда, как и последний удачный бэкап на сервере:
# иначе бакет, в который нельзя писать, но можно удалять, за keep дней остался бы пустым.
# Недописанная хранится одна, самая свежая, и только пока новее её нет целой: в ней может быть хотя
# бы дамп. Код 1 — список или удаление не прошли: старые копии с персональными данными остались, это
# должно быть видно в состоянии, а не теряться
cleanup_remote() {
  local keep="$1" files name kind complete='' partial='' total cutoff newest confirmed last failed=0
  local full=''
  files="$(rclone_run -- lsf -R --files-only averra:)" || return 1
  cutoff="$(cutoff_stamp "$keep")" || return 1
  while read -r name kind; do
    [[ "$name" =~ $BACKUP_NAME_RE ]] || continue
    [[ "$kind" != complete ]] || full="$name"
    if [[ "$kind" != partial ]]; then complete+="$name"$'\n'; else partial+="$name"$'\n'; fi
  done < <(remote_kinds <<<"$files" | sort)
  complete="${complete%$'\n'}"
  partial="${partial%$'\n'}"
  total="$(printf '%s\n' "$complete" | grep -c . || true)"
  newest="$(tail -n 1 <<<"$complete")"
  last="$(tail -n 1 <<<"$partial")"
  confirmed="$(remote_confirmed)"
  while read -r name; do
    [[ -n "$name" && "$name" != "$newest" && "$name" != "$confirmed" && "$name" != "$full" ]] || continue
    rclone_run -- purge "averra:$name" || failed=1
  done < <(expired_names "$complete" "$total" "$keep" "$cutoff")
  while read -r name; do
    [[ -n "$name" && "$name" != "$confirmed" ]] || continue
    if [[ "$name" == "$last" ]]; then
      [[ -n "$newest" ]] || continue
      [[ "$name" < "$newest" || "$name" < "$cutoff" ]] || continue
    fi
    rclone_run -- purge "averra:$name" || failed=1
  done <<<"$partial"
  return $failed
}

# Что удалить из отсортированного списка бэкапов: лишние сверх keep (самые старые) и все старше
# границы срока. По одному разу, по порядку
expired_names() {
  local list="$1" total="$2" keep="$3" cutoff="$4"
  {
    [[ $total -le $keep ]] || printf '%s\n' "$list" | head -n $((total - keep))
    printf '%s\n' "$list" | awk -v cutoff="$cutoff" '$0 != "" && $0 < cutoff'
  } | sort -u
}

# ── Бэкап ──────────────────────────────────────────────────────────────────────────────────

backup_keep() {
  local keep
  keep="$(env_get BACKUP_KEEP)"
  [[ -n "$keep" ]] || keep=7
  [[ "$keep" =~ ^[0-9]+$ && $keep -ge 1 && $keep -le 365 ]] ||
    fail "BACKUP_KEEP=$keep в .env — число от 1 до 365"
  printf '%s' "$keep"
}

# Срок хранения (152-ФЗ). Локально — keep последних удачных и ни одного старше keep дней, брошенные
# временные папки; служебные базы (откат обновления, неудачное восстановление, прежняя база после
# восстановления) и прежняя медиатека восстановлений старше keep дней.
# Идёт после каждого бэкапа — и удачного, и нет: если бэкапы падают неделями, старые копии всё равно
# уходят по сроку. Бэкап protect (только что сделанный или, при неудаче, последний удачный) не
# удаляется никогда. Пока обновление не
# доведено (есть отметка .update-run), не удаляются и его бэкап, и отложенная им база: из них повтор
# update откатывает (ночной бэкап после перезагрузки посреди обновления их не тронет)
rotate_backups() {
  local keep="$1" protect="$2" all total name cutoff db pending='' pending_db='' others="$1"
  cutoff="$(cutoff_stamp "$keep")" || return 1
  if [[ -f "$UPDATE_RUN" ]]; then
    pending="$(run_get BACKUP)"
    pending_db="$(run_get KEPT)"
  fi
  all="$(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null |
    grep -E "$BACKUP_NAME_RE" | sort || true)"
  # Копия с пропусками годится для базы, но не заменяет последнюю со всеми файлами.
  local full=''
  if [[ -n "$protect" && -e "$BACKUP_DIR/$protect/missing-files.txt" ]]; then
    while read -r name; do
      [[ -n "$name" && ! -e "$BACKUP_DIR/$name/missing-files.txt" ]] || continue
      full="$name"
    done <<<"$all"
  fi
  # Только что сделанный бэкап занимает одно место из keep и в список на удаление не идёт. Считать
  # его по месту в сортировке нельзя: два бэкапа в одну секунду сортируются по виду (manual раньше
  # scheduled), и самым свежим оказался бы не он
  if [[ -n "$protect" ]] && grep -qxF -- "$protect" <<<"$all"; then
    all="$(grep -vxF -- "$protect" <<<"$all" || true)"
    others=$((keep - 1))
  fi
  total="$(printf '%s\n' "$all" | grep -c . || true)"
  while read -r name; do
    [[ -n "$name" && "$name" != "$protect" && "$name" != "$pending" && "$name" != "$full" ]] || continue
    rm -rf "${BACKUP_DIR:?}/$name"
  done < <(expired_names "$all" "$total" "$others" "$cutoff")
  find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '.tmp-*' -exec rm -rf {} + 2>/dev/null || true
  # Страховочные дампы внешней базы (восстановление, откат): копии данных — тот же срок. Дамп
  # незавершённого обновления не трогаем: из него повтор отката
  local dump pending_dump='' restore='' safety='' pair=''
  if [[ -e "$STATE_DIR/restore-last.json" ]]; then
    restore="$(cat "$STATE_DIR/restore-last.json")" || return 1
    if restore_left_unfinished "$restore" || [[ "$restore" == *'"returning":true'* ]]; then
      safety="$(json_field "$restore" safetyDump)"
      pair="$(restore_media_dump_of "$restore")"
    fi
  fi
  [[ ! -f "$UPDATE_RUN" ]] || pending_dump="$(run_get KEPT_DUMP)"
  while read -r dump; do
    [[ -n "$dump" && "$dump" != "$pending_dump" && "$dump" != "$safety" && "$dump" != "$pair" ]] || continue
    name="${dump%.dump}"
    name="${name: -15}"
    if [[ "$name" < "$cutoff" ]]; then
      rm -f "${BACKUP_DIR:?}/$dump"
      say "Удалён страховочный дамп $dump: срок хранения ($keep дн.) вышел"
    fi
  done < <(kept_dumps)
  rm -f "$BACKUP_DIR"/*.dump.tmp 2>/dev/null || true
  rotate_kept_media "$keep" "$cutoff"
  # Служебных баз у внешней базы нет: создавать базы на её сервере установке нельзя
  if db_external; then
    write_kept_dumps
    return 0
  fi
  # Базы averra нет — рабочие данные, возможно, лежат под служебным именем: откат обновления
  # оборвался между переименованиями и кончился rollback-failed, отметки .update-run уже нет.
  # Тогда служебные базы по сроку не удаляются, пока человек не вернёт рабочую на место: удалить
  # единственную копию рабочих данных хуже, чем подержать копию дольше срока
  if [[ "$(db_exists averra 2>/dev/null || true)" == 0 ]]; then
    say 'Базы averra нет: служебные базы (averra_rolled_back_*, averra_failed_restore_*, averra_before_restore_*) по сроку не удаляются — в одной из них могут быть рабочие данные. Верните рабочую базу на место (averra.sh status, update-last.json)'
    return 0
  fi
  # Восстановление оборвалось (kill -9, перезагрузка) и не разобрано: его прежняя база — путь назад
  # для averra.sh restore --rollback, срок хранения её не трогает
  local pending_restore_db=''
  [[ "$restore" != *'"result":"in-progress"'* ]] ||
    pending_restore_db="$(json_field "$restore" keptDatabase)"
  # Служебные базы с копиями данных (откат обновления, неудачное восстановление, прежняя база после
  # восстановления): имя несёт время. База не ответила — в следующий раз
  while read -r db; do
    db="${db//[[:space:]]/}"
    [[ "$db" =~ $SERVICE_DB_RE && "$db" != "$pending_db" && "$db" != "$pending_restore_db" ]] ||
      continue
    # Время — последние 15 знаков имени: ГГГГММДД_ЧЧММСС
    name="${db: -15}"
    [[ "${name/_/-}" < "$cutoff" ]] || continue
    if compose exec -T postgres dropdb -U averra --if-exists "$db" >/dev/null 2>&1; then
      say "Удалена база $db: срок хранения ($keep дн.) вышел"
    fi
  done < <(compose exec -T postgres psql -U averra -d postgres -tAc \
    "select datname from pg_database where datname ~ '^averra_(rolled_back|failed_restore|before_restore)_'" 2>/dev/null || true)
}

backup_state() {
  # backup_state <имя> <вид> <начало> <ok> <проверен> <байт базы> <байт медиа> <копия> <причина>
  # [<сколько файлов медиатеки потеряно ещё до бэкапа>]
  local missing="${10:-0}"
  printf '{"name":%s,"kind":%s,"startedAt":%s,"finishedAt":%s,"ok":%s,"verified":%s,"dbBytes":%s,"mediaBytes":%s,"remote":%s,"missingFiles":%s,"error":%s}' \
    "$(json_str "$1")" "$(json_str "$2")" "$(json_str "$3")" "$(json_str "$(now_iso)")" \
    "$4" "$5" "$(num_or_null "$6")" "$(num_or_null "$7")" "$(json_str "$8")" "$(num_or_null "$missing")" \
    "$(json_or_null "$9")"
}

# Последний удачный бэкап: его срок хранения не удаляет никогда. Если бэкапы падают дольше
# BACKUP_KEEP дней (кончилось место, не отвечает база), чистка по возрасту иначе убрала бы все копии,
# и восстанавливаться стало бы не из чего. Имя — из backup-last-ok.json; итога нет — самый свежий
# бэкап в папке (неполные там не хранятся)
last_ok_backup() {
  local state name
  state="$(cat "$STATE_DIR/backup-last-ok.json" 2>/dev/null || true)"
  name="$(json_field "$state" name)"
  if [[ "$name" =~ $BACKUP_NAME_RE && -d "$BACKUP_DIR/$name" ]]; then
    printf '%s' "$name"
    return 0
  fi
  find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null |
    grep -E "$BACKUP_NAME_RE" | sort | tail -n 1 || true
}

# Чистка внешнего хранилища, когда новой копии нет (бэкап не удался): срок хранения соблюдается
# и так. Печатает итог для состояния: off или cleanup-failed
cleanup_remote_only() {
  local keep="$1"
  if ! remote_enabled; then
    printf 'off'
  elif prepare_remote && cleanup_remote "$keep" >/dev/null 2>&1; then
    printf 'off'
  else
    printf 'cleanup-failed'
  fi
}

# Дамп рабочей базы в формате pg_dump -Fc — в stdout
dump_db() {
  if db_external; then
    probe "$DB_TRANSFER_TIMEOUT" pg_client pg_dump -Fc </dev/null
  else
    timeout -k 5 "$DB_TRANSFER_TIMEOUT" docker compose --project-directory "$AVERRA_DIR" exec -T postgres pg_dump -U averra -d averra -Fc
  fi
}

# ── Свободное место ────────────────────────────────────────────────────────────────────────
# Бэкап, обновление и восстановление на время работы держат вторые копии данных: дамп и архив
# медиатеки, проверочную копию базы, образы новой версии, базу и медиатеку из бэкапа рядом с
# прежними. Кончится место посреди — откат тоже не поместится, и останется «нужен человек на
# сервере». Поэтому место проверяется до первого изменения

# Свободно на файловой системе папки, КБ (df -P). Не прочиталось — пусто
free_kb() { df -Pk -- "$1" 2>/dev/null | awk 'NR == 2 { print $4 }'; }

# Число из итога бэкапа по ключу ("dbBytes":123). Нет — пусто
json_num() {
  local re="\"$2\":([0-9]+)"
  [[ "$1" =~ $re ]] && printf '%s' "${BASH_REMATCH[1]}"
  return 0
}

# need_space_kb <backup|update|restore> — сколько нужно, КБ, по размерам последнего удачного бэкапа:
# dbBytes — сжатый дамп (развёрнутая база в несколько раз больше), mediaBytes — архив медиатеки.
# Итога нет — пусто: оценить нечем
need_space_kb() {
  local state db media extra voice=0
  state="$(cat "$STATE_DIR/backup-last-ok.json" 2>/dev/null || true)"
  db="$(json_num "$state" dbBytes)"
  media="$(json_num "$state" mediaBytes)"
  [[ -n "$db" && -n "$media" ]] || return 0
  case "$1" in
    # Дамп и архив + проверочная копия базы (×4 от дампа) + запас 512 МБ
    backup) extra=524288; printf '%s' $(((db * 5 + media) / 1024 + extra)) ;;
    # То же + образы новой версии (~1 ГБ) и ещё ~1 ГБ, если на сервере стоит озвучка
    update)
      ! voice_enabled || voice=1048576
      extra=$((1572864 + voice))
      printf '%s' $(((db * 5 + media) / 1024 + extra))
      ;;
    # База бэкапа рядом с прежней, распакованная медиатека рядом с прежней, запас 1 ГБ
    restore) extra=1048576; printf '%s' $(((db * 8 + media * 2) / 1024 + extra)) ;;
  esac
}

# ensure_space <backup|update|restore> — код 1 и сообщение, если места меньше нужного на диске
# установки или Docker. Оценить нечем (бэкапов ещё не было, df не ответил) — не мешаем: отказ без
# оснований хуже, чем упасть на нехватке, которую покажет сам шаг
ensure_space() {
  local action="$1" need avail dir root dirs=("$AVERRA_DIR")
  need="$(need_space_kb "$action")"
  if [[ -z "$need" ]]; then
    return 0
  fi
  # Тома и образы Docker — в его корневой папке (обычно /var/lib/docker), часто на том же диске
  root=/var/lib/docker
  [[ ! -d "$root" ]] || dirs+=("$root")
  for dir in "${dirs[@]}"; do
    avail="$(free_kb "$dir")"
    [[ "$avail" =~ ^[0-9]+$ ]] || continue
    if ((avail < need)); then
      SPACE_PROBLEM="на диске с $dir свободно $((avail / 1024)) МБ, а нужно около $((need / 1024)) МБ (по размеру последнего бэкапа). Освободите место: старые бэкапы в $BACKUP_DIR, образы прошлых версий (docker image prune -a)"
      say "Мало места: $SPACE_PROBLEM"
      return 1
    fi
  done
  return 0
}

# Архив медиатеки в stdout. API в это время работает и может писать в неё: тогда tar дописывает
# архив и кончается кодом 1 («файл изменился во время чтения») — это не сбой. Код разбирается внутри
# контейнера: снаружи такой же 1 означает, что не запустился сам docker compose run
MEDIA_ARCHIVE_SCRIPT='tar --exclude="media/.averra-*" -C /data -czf - media; code=$?; [ "$code" -ne 1 ] || code=0; exit "$code"'
# Файлы медиатеки на диске — путями, как в архиве
MEDIA_LIST_SCRIPT='cd /data/ && find media -path "media/.averra-*" -prune -o -type f -print'

# Дамп и архив снимаются по очереди с работающим API, и между ними картинку могут удалить, а чистка
# озвучки — убрать старую запись: в дампе строка есть, файла в архиве уже нет, и после
# восстановления вместо картинки был бы 404. Поэтому список файлов, которых требует база из дампа,
# сверяется с архивом (take_copy), и при расхождении копия снимается заново — столько раз
COPY_ATTEMPTS=3

# take_copy <папка бэкапа> <папка списков> <код сверки сайта> — дамп, архив и их проверка. COPY_ERROR — причина сбоя.
# Чего требует база и нет в архиве — в файле missing папки списков, и делится надвое:
# - база ссылалась на файл ещё до начала копии, а на диске его не было — потерян раньше (сбой диска,
#   удалён руками). Бэкап в этом не виноват, и повтор его не вернёт: копия годна, а сколько таких
#   файлов — видно в «Состоянии». Отказывать из-за них значило бы остаться без бэкапов навсегда;
# - остальное удалили, пока снималась копия, — и то, что лежало на диске, и картинку, которую за это
#   время успели загрузить: код 2, снять заново
COPY_ERROR=''
COPY_MIGRATIONS=''
COPY_TABLES=''

# База не отвечает. Внешняя: частая причина, кроме сети, — провайдер поднял мажорную версию сервера,
# а pg_dump клиента старее сервера и отказывает
copy_db_problem() {
  COPY_ERROR=''
  ! db_external || COPY_ERROR="$(external_version_problem)"
  [[ -n "$COPY_ERROR" ]] || COPY_ERROR='pg_dump не прошёл: база не ответила'
}

take_copy() {
  local tmp="$1" lists="$2" psql=(timeout -k 5 "$DB_TIMEOUT" docker compose --project-directory "$AVERRA_DIR" exec -T postgres psql -U averra -d averra)
  COPY_ERROR=''
  # Список из рабочей базы — раньше списка диска: наоборот загруженная между ними картинка сошла бы
  # за потерянную
  ! db_external || psql=(pg_client psql -X)
  if ! required_files "$lists/before" "${psql[@]}"; then
    copy_db_problem
    return 1
  fi
  # Связь могла вернуться после первой сверки. До выгрузки нужно убедиться, что это наша база.
  if [[ $3 -eq 2 ]]; then
    check_external_site || {
      if [[ $? -eq 2 ]]; then copy_db_problem; else COPY_ERROR="$SITE_PROBLEM"; fi
      return 1
    }
  fi
  if ! compose run --rm --no-deps -T --entrypoint sh api -c "$MEDIA_LIST_SCRIPT" \
    </dev/null >"$lists/disk" 2>/dev/null; then
    COPY_ERROR='том медиатеки не прочитался'
    return 1
  fi
  if ! dump_db >"$tmp/db.dump" 2>/dev/null || [[ ! -s "$tmp/db.dump" ]]; then
    copy_db_problem
    return 1
  fi
  COPY_MIGRATIONS="$(count_migrations averra 2>/dev/null || true)"
  COPY_TABLES="$(count_tables averra 2>/dev/null || true)"
  if [[ ! "$COPY_MIGRATIONS" =~ ^[0-9]+$ || ! "$COPY_TABLES" =~ ^[0-9]+$ ]]; then
    COPY_ERROR='не удалось прочитать число миграций и таблиц базы'
    return 1
  fi
  # Медиатека — отдельным контейнером с тем же томом: бэкап идёт и при остановленном API
  # (обновление останавливает его перед бэкапом, а ещё API может просто лежать). Служебные папки
  # восстановления (media/.averra-*) — не медиатека: в архиве они удвоили бы его
  if ! compose run --rm --no-deps -T --entrypoint sh api -c "$MEDIA_ARCHIVE_SCRIPT" \
    </dev/null >"$tmp/media.tar.gz" 2>/dev/null; then
    COPY_ERROR='архив медиатеки не записался'
    return 1
  fi
  if db_external; then
    say 'Проверяю: дамп восстанавливается во временный контейнер PostgreSQL, архив медиа читается, файлы из базы — в нём'
  else
    say 'Проверяю: дамп восстанавливается во временную базу, архив медиа читается, файлы из базы — в нём'
  fi
  if ! verify_dump "$tmp/db.dump" "$COPY_MIGRATIONS" "$COPY_TABLES" "$lists/required"; then
    COPY_ERROR='дамп не восстановился во временную базу'
    return 1
  fi
  if ! verify_media "$tmp/media.tar.gz" "$lists/archive"; then
    COPY_ERROR='архив медиатеки не читается'
    return 1
  fi
  if ! lines_missing "$lists/required" "$lists/archive" >"$lists/missing" ||
    ! lines_missing "$lists/missing" "$lists/disk" >"$lists/lost" ||
    ! lines_missing "$lists/lost" "$lists/before" >"$lists/brief"; then
    COPY_ERROR='список файлов бэкапа не записался: нет места на диске?'
    return 1
  fi
  # brief — не было ни на диске, ни в рабочей базе: появилось и исчезло, пока снималась копия
  if [[ "$(wc -l <"$lists/missing")" -ne "$(wc -l <"$lists/lost")" || -s "$lists/brief" ]]; then
    COPY_ERROR='файлы медиатеки удаляли, пока снималась копия: в архиве нет файлов, на которые ссылается база'
    return 2
  fi
}

# Первые имена списка — в вывод (все — в файле missing-files.txt бэкапа)
print_missing() {
  head -n 10 "$1" | sed 's/^/  /'
  [[ "$(wc -l <"$1")" -le 10 ]] || say '  …'
}

# Делает бэкап; имя — в BACKUP_NAME. Код 1 — бэкап не удался (состояние записано).
# defer=1 — без внешней копии, ротации и состояния: их делает finish_backup позже (обновление
# выгружает копию, когда сервис снова работает, а не держит его остановленным)
do_backup() {
  local kind="$1" defer="${2:-0}" site="${3:-0}" keep started name tmp error='' lists attempt code missing=0
  local db_bytes='' media_bytes='' state remote
  started="$(now_iso)"
  name="$(stamp)-$kind"
  # Два бэкапа в одну секунду (обновление сразу после ручного) — ждём следующую
  while [[ -e "$BACKUP_DIR/$name" || -e "$BACKUP_DIR/.tmp-$name" ]]; do
    sleep 1
    name="$(stamp)-$kind"
  done
  BACKUP_NAME="$name"
  # do_backup зовут под if и ||, где set -e не действует: каждый сбой проверяется явно.
  # Кривой BACKUP_KEEP — бэкапа нет, и это видно в состоянии сразу, а не через двое суток
  if ! keep="$(backup_keep)"; then
    state="$(backup_state "$name" "$kind" "$started" false false '' '' off 'BACKUP_KEEP в .env неверный: нужно число от 1 до 365')"
    write_state backup-last.json "$state"
    return 1
  fi
  if ! ensure_space backup; then
    state="$(backup_state "$name" "$kind" "$started" false false '' '' off "мало места на диске: $SPACE_PROBLEM")"
    write_state backup-last.json "$state"
    return 1
  fi
  tmp="$BACKUP_DIR/.tmp-$name"
  # Списки файлов для сверки — рядом, а не в самом бэкапе. Имя .tmp-*: брошенные убирает чистка
  lists="$BACKUP_DIR/.tmp-$name.lists"
  (umask 077 && mkdir -p "$BACKUP_DIR" && mkdir "$tmp" "$lists") || {
    say "Не создать папку бэкапа в $BACKUP_DIR"
    return 1
  }

  step "Бэкап $name"
  # Файлы с персональными данными (заявки) — только root
  umask 077
  for ((attempt = 1; attempt <= COPY_ATTEMPTS; attempt++)); do
    code=0
    take_copy "$tmp" "$lists" "$site" || code=$?
    [[ $code -eq 2 ]] || break
    say "Пока снималась копия, из медиатеки удалили файлы, на которые ещё ссылается дамп (попытка $attempt из $COPY_ATTEMPTS):"
    print_missing "$lists/missing"
    rm -f "$tmp/db.dump" "$tmp/media.tar.gz"
  done
  [[ $code -eq 0 ]] || error="$COPY_ERROR"
  [[ $code -ne 2 ]] || error+=". Копия снята $COPY_ATTEMPTS раза подряд — повторите позже"
  if [[ -z "$error" ]]; then
    missing="$(wc -l <"$lists/missing" | tr -d ' ')"
    if [[ "$missing" -gt 0 ]]; then
      say "Внимание: в медиатеке нет файлов, на которые ссылается база ($missing). Их не было на диске и до бэкапа, поэтому бэкап годен, но картинки или записи с ними не откроются. Удалите такие картинки из медиатеки, а нужные загрузите заново; список — missing-files.txt в папке бэкапа. Первые:"
      print_missing "$lists/missing"
      cp "$lists/missing" "$tmp/missing-files.txt" || error='файлы бэкапа не записались: нет места на диске?'
    fi
  fi
  if [[ -z "$error" ]]; then
    db_bytes="$(wc -c <"$tmp/db.dump" | tr -d ' ')"
    media_bytes="$(wc -c <"$tmp/media.tar.gz" | tr -d ' ')"
    if ! (cd "$tmp" && sha256sum db.dump media.tar.gz >SHA256SUMS) ||
      ! printf '{"name":%s,"kind":%s,"version":%s,"createdAt":%s,"migrations":%s,"tables":%s,"dbBytes":%s,"mediaBytes":%s,"missingFiles":%s,"verified":true}\n' \
        "$(json_str "$name")" "$(json_str "$kind")" "$(json_str "$(env_get AVERRA_VERSION)")" \
        "$(json_str "$started")" "$COPY_MIGRATIONS" "$COPY_TABLES" \
        "$db_bytes" "$media_bytes" "$missing" >"$tmp/manifest.json" ||
      ! mv "$tmp" "$BACKUP_DIR/$name"; then
      error='файлы бэкапа не записались: нет места на диске?'
    fi
  fi
  rm -rf "$lists"
  if [[ -n "$error" ]]; then
    # Неполный бэкап не хранится: в нём те же персональные данные, а восстановиться из него нельзя
    rm -rf "$tmp"
    say "Бэкап не удался: $error"
    # Новой копии нет — старые уходят по сроку, но последняя удачная остаётся (last_ok_backup)
    # Пока сайт не подтверждён, прежние копии могут быть единственными данными установки.
    remote=off
    if [[ $site -eq 0 ]]; then
      local last_ok
      last_ok="$(last_ok_backup)"
      rotate_backups "$keep" "$last_ok" || true
      remote="$(cleanup_remote_only "$keep")"
    fi
    state="$(backup_state "$name" "$kind" "$started" false false '' '' "$remote" "$error")"
    write_state backup-last.json "$state"
    return 1
  fi
  say "Бэкап записан и проверен: $BACKUP_DIR/$name"
  BACKUP_DONE=("$name" "$kind" "$started" "$keep" "$db_bytes" "$media_bytes" "$missing")
  [[ "$defer" == 1 ]] || finish_backup
}

# Удачный бэкап (BACKUP_DONE от do_backup): копия во внешнее хранилище, срок хранения, состояние
finish_backup() {
  local name="${BACKUP_DONE[0]}" kind="${BACKUP_DONE[1]}" started="${BACKUP_DONE[2]}"
  local keep="${BACKUP_DONE[3]}" remote='off' state confirmed
  if [[ -s "$BACKUP_DIR/$name/missing-files.txt" ]]; then
    say 'Последнюю копию без пропусков храню сверх срока на сервере и в хранилище. Верните файлы и сделайте новый бэкап.'
  fi
  if remote_enabled; then
    if ! prepare_remote || ! upload_backup "$name"; then
      remote='failed'
      say 'Копия во внешнее хранилище не выгрузилась (локальный бэкап цел). Проверьте BACKUP_S3_* в .env и место в бакете'
      confirmed="$(remote_confirmed)"
      [[ -z "$confirmed" ]] ||
        say "Последняя подтверждённая выгрузка — $confirmed. Проверьте наличие всех файлов в хранилище"
      # Срок хранения старых копий там соблюдается и без новой
      cleanup_remote "$keep" >/dev/null 2>&1 || true
    elif ! cleanup_remote "$keep"; then
      remote='cleanup-failed'
      say 'Зашифрованная копия — во внешнем хранилище, но старые копии там не удалились: проверьте право ключа на удаление'
    else
      remote='uploaded'
      say 'Зашифрованная копия — во внешнем хранилище'
    fi
  fi
  rotate_backups "$keep" "$name" || true
  state="$(backup_state "$name" "$kind" "$started" true true "${BACKUP_DONE[4]}" "${BACKUP_DONE[5]}" "$remote" '' "${BACKUP_DONE[6]:-0}")"
  write_state backup-last.json "$state"
  write_state backup-last-ok.json "$state"
}

# ── Незаконченное восстановление ───────────────────────────────────────────────────────────
# Восстановление меняет базу и медиатеку по очереди. Оборвалось между ними — база уже из бэкапа, а
# прежние картинки лежат в служебной папке, которой в бэкапах нет. Бэкап в эту минуту проверку
# прошёл бы (дамп встаёт, архив читается), но картинок в нём нет, а срок хранения вытеснил бы им
# последнюю пригодную копию — и здесь, и во внешнем хранилище. Обновление и voice подняли бы API
# поверх половины данных. Поэтому, пока человек не разобрал восстановление, они отказывают.
# RESTORE_PROBLEM — причина для «Состояния» (фиксированный текст без путей), RESTORE_HINT — что
# выполнить на сервере
RESTORE_PROBLEM=''
RESTORE_HINT=''

# Код 0 — восстановление не закончено. Том медиатеки не читается, только если итог сам всё говорит:
# «не закончено» или удачное восстановление из бэкапа. После неудачи часть данных могла не
# вернуться, restore-dump мог идти поверх оборванного, а итог, которого нет (обычно
# восстановлений и не было), мог пропасть — тогда судим по служебным папкам. Продолжать можно,
# только когда состояние тома точно безопасно: не прочитался — отказ
restore_unfinished() {
  local restore kept media=none dump lost=0
  RESTORE_PROBLEM=''
  RESTORE_HINT=''
  restore="$(cat "$STATE_DIR/restore-last.json" 2>/dev/null || true)"
  case "$(json_field "$restore" result)" in
    in-progress) ;;
    failed) media="$(media_swap_state)" ;;
    ok)
      [[ "$(json_field "$restore" kind)" == dump ]] || return 1
      media="$(media_swap_state)"
      # Подмена дошла до конца или её не было: картинки в корне целые
      [[ "$media" != none && "$media" != done ]] || return 1
      ;;
    *)
      media="$(media_swap_state)"
      [[ "$media" != none ]] || return 1
      lost=1
      ;;
  esac
  if [[ "$media" == unknown ]]; then
    RESTORE_PROBLEM='том медиатеки не прочитался: не узнать, закончено ли прошлое восстановление'
    RESTORE_HINT='Проверьте Docker (docker info, docker compose logs api) и повторите'
    return 0
  fi
  if [[ $lost -eq 1 ]]; then
    RESTORE_PROBLEM='итог прошлого восстановления пропал, а в медиатеке остались его служебные папки: база и картинки могут быть из разных копий'
    RESTORE_HINT="В томе медиатеки уже есть папка ${MEDIA_BEFORE##*/} — прежние картинки. Как вернуть их и прежнюю базу руками — https://midhey.github.io/averra-cms/install/backups/#если-восстановление-оборвалось. $(drop_before_hint)"
    return 0
  fi
  if db_external; then
    if [[ "$media" == none && "$restore" == *'"result":"failed"'* ]]; then
      # Картинки на месте. База — из бэкапа, только если вернуть прежнюю не вышло: тогда в итоге
      # остался страховочный дамп, из которого её возвращают
      [[ "$restore" == *'"dbRestored":true'* && "$(json_field "$restore" kind)" == backup ]] || return 1
      dump="$(json_field "$restore" safetyDump)"
      [[ -n "$dump" && -f "$BACKUP_DIR/$dump" ]] || return 1
    fi
    RESTORE_PROBLEM='восстановление из бэкапа не закончено, база и картинки могут быть из разных копий: разберите его на сервере (averra.sh restore-dump)'
    # Пара прежней медиатеки — страховочный дамп того же времени (restore_media_dump_of)
    dump="$(restore_media_dump_of "$restore")"
    [[ -n "$dump" ]] || dump="$(json_field "$restore" safetyDump)"
    if [[ -n "$dump" && -f "$BACKUP_DIR/$dump" ]]; then
      RESTORE_HINT="Вернуть прежние базу и медиатеку: $AVERRA_DIR/averra.sh restore-dump $BACKUP_DIR/$dump --yes"
    else
      RESTORE_HINT="Страховочного дампа уже нет: восстановите данные из бэкапа ($AVERRA_DIR/averra.sh restore <бэкап>)"
    fi
    if [[ "$restore" == *'"result":"in-progress"'* ]]; then
      RESTORE_HINT+=". Оставить базу как есть: $AVERRA_DIR/averra.sh restore-dump --dismiss"
    elif [[ "$media" != none ]]; then
      RESTORE_HINT+=". $(drop_before_hint)"
    fi
    return 0
  fi
  if [[ "$restore" == *'"result":"failed"'* && "$media" == none ]]; then
    # Прежняя база ещё отложена — значит, вернуть её не вышло
    kept="$(json_field "$restore" keptDatabase)"
    [[ -n "$kept" && "$(probe "$DB_PROBE_LIMIT" db_exists "$kept" 2>/dev/null || true)" != 0 ]] || return 1
  fi
  RESTORE_PROBLEM='восстановление из бэкапа не закончено, база и картинки могут быть из разных копий: разберите его на сервере (averra.sh restore --rollback)'
  RESTORE_HINT="Вернуть прежние базу и медиатеку: $AVERRA_DIR/averra.sh restore --rollback"
  return 0
}

# Прежние картинки не нужны — человек удаляет их сам, скрипт за него этого не решает
drop_before_hint() {
  printf '%s' "Если прежние картинки точно не нужны, удалите папку: docker compose --project-directory $AVERRA_DIR run --rm --no-deps --entrypoint sh api -c 'rm -rf $MEDIA_BEFORE $MEDIA_STAGE $MEDIA_ASIDE $MEDIA_RETURNING'"
}

# refuse_unfinished_restore <что не началось> — отказ с причиной и командой
refuse_unfinished_restore() {
  if restore_unfinished; then
    fail "$1: $RESTORE_PROBLEM. $RESTORE_HINT"
  fi
}

cmd_backup() {
  local kind='manual' now
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --kind)
        [[ $# -ge 2 && "$2" =~ ^(manual|scheduled)$ ]] || fail '--kind: manual или scheduled'
        kind="$2"
        shift 2
        ;;
      *) fail "непонятный аргумент: $1" ;;
    esac
  done
  take_lock
  # Ни копии, ни чистки по сроку: прежние бэкапы — единственное, из чего можно восстановиться
  if restore_unfinished; then
    now="$(now_iso)"
    write_state backup-last.json \
      "$(backup_state "$(stamp)-$kind" "$kind" "$now" false false '' '' off "$RESTORE_PROBLEM")" || true
    fail "бэкап не сделан, прежние не тронуты: $RESTORE_PROBLEM. $RESTORE_HINT"
  fi
  local site=0
  if ! grep -q '^pending ' "$INSTALLATION_FILE" 2>/dev/null; then
    check_external_site || site=$?
  fi
  if [[ $site -eq 1 ]]; then
    write_state backup-last.json \
      "$(backup_state "$(stamp)-$kind" "$kind" "$(now_iso)" false false '' '' off "$SITE_PROBLEM")" || true
    fail 'бэкап не начат, прежние копии не тронуты'
  fi
  do_backup "$kind" 0 "$site" || exit 1
  # Установки, поставленные прежним install.sh: id сайта записывается с первым удачным бэкапом
  remember_installation
}

cmd_backups() {
  local name manifest
  [[ -d "$BACKUP_DIR" ]] || { say 'Бэкапов нет'; return; }
  find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | grep -E "$BACKUP_NAME_RE" | sort |
    while read -r name; do
      manifest="$BACKUP_DIR/$name/manifest.json"
      if [[ -f "$manifest" ]]; then
        say "$name  версия $(grep -oE '"version":"[^"]*"' "$manifest" | cut -d'"' -f4)  $(du -sh "$BACKUP_DIR/$name" | cut -f1)"
      else
        say "$name  (без манифеста — неполный)"
      fi
    done
}

backup_path() {
  local name="$1"
  [[ "$name" =~ $BACKUP_NAME_RE ]] || fail "«$name» — не имя бэкапа (список: averra.sh backups)"
  [[ -f "$BACKUP_DIR/$name/manifest.json" && -f "$BACKUP_DIR/$name/db.dump" ]] ||
    fail "нет бэкапа $name в $BACKUP_DIR"
  printf '%s' "$BACKUP_DIR/$name"
}

manifest_number() { grep -oE "\"$2\":[0-9]+" "$1/manifest.json" | cut -d: -f2; }

check_sums() { (cd "$1" && sha256sum -c --quiet SHA256SUMS >/dev/null 2>&1); }

cmd_verify() {
  local dir lists
  [[ $# -eq 1 ]] || fail 'нужно имя бэкапа: averra.sh verify <бэкап>'
  dir="$(backup_path "$1")"
  take_lock
  check_sums "$dir" || fail 'контрольные суммы не сошлись: файлы бэкапа повреждены'
  lists="$(mktemp -d)"
  if ! verify_media "$dir/media.tar.gz" "$lists/archive"; then
    rm -rf "$lists"
    fail 'архив медиатеки не читается'
  fi
  if ! verify_dump "$dir/db.dump" "$(manifest_number "$dir" migrations)" "$(manifest_number "$dir" tables)" "$lists/required"; then
    rm -rf "$lists"
    fail 'дамп не восстановился во временную базу'
  fi
  # Бэкапы прежних версий с файлами не сверялись. Восстановиться из такого можно — предупреждение
  if ! lines_missing "$lists/required" "$lists/archive" >"$lists/missing"; then
    rm -rf "$lists"
    fail 'списки файлов не записались: нет места на диске?'
  fi
  if [[ -s "$lists/missing" ]]; then
    say "Внимание: в архиве нет файлов, на которые ссылается база бэкапа ($(wc -l <"$lists/missing" | tr -d ' ')): после восстановления они не откроются. Первые:"
    print_missing "$lists/missing"
    rm -rf "$lists"
    return 0
  fi
  rm -rf "$lists"
  say "Бэкап $1 в порядке: суммы сходятся, дамп восстанавливается, архив медиа читается"
}

# ── Восстановление ─────────────────────────────────────────────────────────────────────────

# База из дампа: сначала в новую базу averra_restore (рабочая не тронута, если дамп не встанет),
# потом API останавливается и базы меняются именами. Прежняя рабочая база отходит под именем aside
# и не удаляется здесь: в ней всё, что изменилось после бэкапа. Если база aside уже есть (прошлое
# восстановление не разобрано) — отказ, молча её не удаляем.
# Код 1 — рабочая база на месте под именем averra (API мог остаться остановленным). Код 2 — базы
# averra нет: прежняя лежит под именем aside, а вернуть её не вышло (что делать — напечатано)
restore_database() {
  local dir="$1" aside="$2" exists
  exists="$(probe "$DB_PROBE_LIMIT" db_exists "$aside" 2>/dev/null || true)"
  if [[ "$exists" != 0 ]]; then
    say "На сервере уже есть база $aside (или Postgres не ответил): в ней могут быть нужные данные прошлого восстановления или отката. Разберитесь и, если она не нужна, удалите (docker compose exec postgres dropdb -U averra $aside), потом повторите"
    return 1
  fi
  compose exec -T postgres dropdb -U averra --if-exists averra_restore >/dev/null 2>&1 || return 1
  compose exec -T postgres createdb -U averra averra_restore >/dev/null 2>&1 || return 1
  if ! compose exec -T postgres pg_restore -U averra -d averra_restore --no-owner --exit-on-error \
    <"$dir/db.dump" >/dev/null 2>&1; then
    compose exec -T postgres dropdb -U averra --if-exists averra_restore >/dev/null 2>&1 || true
    say 'Дамп не восстановился — рабочая база не тронута'
    return 1
  fi
  # Восстановление из бэкапа (restore_begin задал вид; у отката обновления его нет) ведёт итог для
  # «Состояния»: с этой минуты API остановлен, и оборванное (kill -9, перезагрузка) видно по итогу
  # in-progress с именем, под которым отходит прежняя база
  if [[ -n "$RESTORE_KIND" ]] && ! restore_mark in-progress false; then
    compose exec -T postgres dropdb -U averra --if-exists averra_restore >/dev/null 2>&1 || true
    return 1
  fi
  compose stop api || return 1
  psql_value postgres "ALTER DATABASE averra RENAME TO $aside" >/dev/null || return 1
  if ! psql_value postgres 'ALTER DATABASE averra_restore RENAME TO averra' >/dev/null; then
    # Первое переименование прошло, второе нет: без возврата базы averra не было бы вовсе
    if psql_value postgres "ALTER DATABASE $aside RENAME TO averra" >/dev/null; then
      compose exec -T postgres dropdb -U averra --if-exists averra_restore >/dev/null 2>&1 || true
      say 'Восстановленная база не встала на место — рабочая база возвращена, она не тронута'
      return 1
    fi
    say "Рабочей базы averra сейчас нет: прежняя лежит под именем $aside, восстановленная — averra_restore. Верните прежнюю: docker compose --project-directory $AVERRA_DIR exec postgres psql -U averra -d postgres -c 'ALTER DATABASE $aside RENAME TO averra'"
    return 2
  fi
  if [[ -n "$RESTORE_KIND" ]]; then
    RESTORE_DB_RESTORED=true
    restore_state in-progress true
  fi
}

# Пока API принимает записи, ни страховочный дамп, ни подмена данных не безопасны.
stop_for_rollback() {
  if ! compose stop api; then
    printf 'Ошибка: API не остановился. Проверьте Docker и повторите откат: %s/averra.sh %s\n' "$AVERRA_DIR" "$1" >&2
    exit 3
  fi
}

# Не поднялось — вернуть прежнюю базу (aside) на место; неподнявшаяся отходит под именем failed
undo_restore_database() {
  local aside="$1" failed="$2"
  stop_for_rollback "restore --rollback"
  mark_sites_stale || return 1
  psql_value postgres "ALTER DATABASE averra RENAME TO $failed" >/dev/null || return 1
  psql_value postgres "ALTER DATABASE $aside RENAME TO averra" >/dev/null || return 1
}

# Медиатека из бэкапа распаковывается во временную папку на том же томе, пока всё работает, а
# подменяет рабочую, пока API остановлен: после переименования баз и до запуска. API при старте
# сразу собирает опубликованные сайты заново и берёт картинки из медиатеки — к этой минуте она
# уже должна быть восстановленной (на новом сервере она пуста, и сборка без картинок упала бы).
# Прежняя медиатека не удаляется, а отходит в соседнюю папку на том же томе (переименование — без
# копирования и места): API не поднялся — она возвращается на место, поднялся — удаляется
MEDIA_STAGE='/data/media/.averra-restore'
MEDIA_BEFORE='/data/media/.averra-before-restore'

# Код 3 — в томе уже лежит прежняя медиатека от прошлого восстановления, которое не дошло до конца:
# молча её не удаляем, как и базу averra_before_restore
stage_media() {
  compose run --rm --no-deps -T --entrypoint sh api -c \
    "if [ -e $MEDIA_BEFORE ]; then exit 3; fi && rm -rf $MEDIA_STAGE && mkdir $MEDIA_STAGE && tar -C $MEDIA_STAGE -xzf -" <"$1"
}

# Служебные файлы подмены и возврата, рядом с $MEDIA_STAGE и $MEDIA_BEFORE:
# .averra-restore-names — что из корня тома пришло из бэкапа (имена записываются до подмены);
# .averra-before-names — что лежало в корне до подмены. Пишет его averra.sh, который умеет
#   повторяемый возврат: по нему видно, что папка в корне — из бэкапа, а не прежняя;
# .averra-restore-aside — содержимое бэкапа, которое возврат убрал из корня;
# .averra-restore-returning — всё из бэкапа из корня уже убрано, дальше только возврат прежнего:
#   с этой минуты в корне лежат единственные экземпляры прежних файлов, и чистить его нельзя
MEDIA_RESTORED_NAMES='/data/media/.averra-restore-names'
MEDIA_BEFORE_NAMES='/data/media/.averra-before-names'
MEDIA_ASIDE='/data/media/.averra-restore-aside'
MEDIA_RETURNING='/data/media/.averra-restore-returning'

# Распакованный бэкап и отметки подмены больше не нужны. Пока рядом лежит прежняя медиатека
# (.averra-before-restore), по ним решается, что в корне прежнее, — тогда не трогаем ничего
drop_media_stage() {
  compose run --rm --no-deps -T --entrypoint sh api -c \
    "[ -e $MEDIA_BEFORE ] || rm -rf $MEDIA_STAGE $MEDIA_ASIDE $MEDIA_RESTORED_NAMES $MEDIA_BEFORE_NAMES $MEDIA_RETURNING" \
    </dev/null >/dev/null 2>&1 || true
}

# Подмена в две фазы, mv по find с «+»: сбой любого переноса — ненулевой код (с «\;» find его бы
# проглотил). Служебные папки .averra-* (распакованный бэкап, прежняя медиатека прошлых
# восстановлений, которую держит срок хранения) не переезжают: иначе папка прошлого восстановления
# оказалась бы внутри новой, и срок хранения её бы не нашёл.
# 1. Прежнее содержимое тома — в .averra-before-restore. Не переехало целиком (кончилось место,
#    сбой) — уже перенесённое сразу возвращается в корень, в корне ничего не удаляется: код 4.
#    Вернуть не вышло — код 5, прежние картинки частью в корне, частью в .averra-before-restore:
#    распакованный бэкап и отметка возврата остаются, чтобы повтор только вернул остальное.
# 2. Распакованное — на место прежнего. Сбой — код 1: прежняя медиатека целиком в
#    .averra-before-restore, вернёт её unswap_media
SWAP_MEDIA_SCRIPT='cd /data/media || exit 1
[ ! -e .averra-before-restore ] || exit 1
rm -rf .averra-restore-aside .averra-restore-returning || exit 1
if [ -d .averra-restore/media ]; then ls -A .averra-restore/media; fi >.averra-restore-names || exit 1
find . -mindepth 1 -maxdepth 1 ! -name ".averra-*" -printf "%f\n" >.averra-before-names || exit 1
mkdir .averra-before-restore || exit 1
if ! find . -mindepth 1 -maxdepth 1 ! -name ".averra-*" -exec mv -t .averra-before-restore {} +; then
  touch .averra-restore-returning
  find .averra-before-restore -mindepth 1 -maxdepth 1 -exec mv -t . {} + && rmdir .averra-before-restore || exit 5
  rm -rf .averra-restore .averra-restore-names .averra-before-names .averra-restore-returning
  exit 4
fi
if [ -d .averra-restore/media ]; then find .averra-restore/media -mindepth 1 -maxdepth 1 -exec mv -t . {} + || exit 1; fi
rm -rf .averra-restore'

swap_media() {
  compose run --rm --no-deps -T --entrypoint sh api -c "$SWAP_MEDIA_SCRIPT" </dev/null
}

# Вернуть прежнюю медиатеку на место (подмена не прошла или API не поднялся). Возврат может
# оборваться сам (перезагрузка), и его повторяют, поэтому он идёт в две фазы:
# 1. Содержимое бэкапа из корня отходит в .averra-restore-aside — переносом, а не удалением. Папка
#    в корне — из бэкапа, если такая же лежит в .averra-before-restore (прежняя уже там: перенос на
#    одном томе — переименование, в двух местах сразу она не бывает) или если её не было в корне до
#    подмены (.averra-before-names). Всё остальное в корне — прежнее и остаётся: подмену оборвали
#    на первой фазе, или прошлый возврат уже поставил папку на место. Списка .averra-before-names
#    нет (подменял averra.sh прежних версий) — доказательство одно, первое; папка только из бэкапа
#    тогда остаётся в корне лишней, об этом — строка в выводе. Папка уже отложена прошлой попыткой,
#    а в корне есть снова — её создал API после неё: остаётся и складывается с прежней.
#    Конец фазы — отметка .averra-restore-returning на диске (sync): без неё фаза повторяется.
# 2. Прежнее — из .averra-before-restore в корень. Отметка есть — повтор начинает отсюда и корень не
#    чистит: в нём уже лежат возвращённые файлы, других экземпляров у них нет. Такая же папка в
#    корне уже есть (прошлый возврат не дошёл до неё, API работал и принял картинки) — содержимое
#    складывается вместе; один и тот же файл в обеих — код 1, пусть смотрит человек.
# Содержимое бэкапа удаляется последним, когда прежнее целиком на месте (оно есть и в архиве).
# KEEP_ASIDE=<время> — не удалять, а отложить в папку со временем: возврат идёт после того, как API
# уже работал на такой медиатеке, и среди файлов бэкапа могли появиться новые. Сами новые файлы
# возвращаются в корень до второй фазы: на них ссылается рабочая база. Узнаются по времени — они
# новее списка имён, который подмена пишет последним перед переносом, а tar сохраняет время из архива
UNSWAP_MEDIA_SCRIPT='cd /data/media || exit 1
there() { [ -e "$1" ] || [ -L "$1" ]; }
bring_back() {
  ls -A "$1" | while IFS= read -r name; do
    if ! there "$2/$name"; then
      mv -t "$2" "$1/$name" || exit 1
    elif [ -d "$1/$name" ] && [ -d "$2/$name" ]; then
      bring_back "$1/$name" "$2/$name" || exit 1
    else
      echo "Файл $name есть и в медиатеке, и среди прежних картинок: оба на месте" >&2
      exit 1
    fi
  done || return 1
  rmdir "$1"
}
if [ -d .averra-before-restore ]; then
  if [ ! -e .averra-restore-returning ]; then
    mkdir -p .averra-restore-aside || exit 1
    before="$(ls -A .averra-before-restore)" || exit 1
    restored=""
    if [ -f .averra-restore-names ]; then restored="$(cat .averra-restore-names)" || exit 1; fi
    printf "%s\n" "$before" "$restored" | while IFS= read -r name; do
      [ -n "$name" ] && there "./$name" && ! there ".averra-restore-aside/$name" || continue
      if ! there ".averra-before-restore/$name"; then
        ! there ".averra-restore/media/$name" || continue
        if [ ! -f .averra-before-names ]; then
          echo "В томе медиатеки осталась папка $name: она из бэкапа или прежняя — не различить, поэтому не удалена"
          continue
        fi
        grep -Fxq -e "$name" .averra-before-names
        [ $? -eq 1 ] || continue
      fi
      mv -t .averra-restore-aside "./$name" || exit 1
    done || exit 1
    touch .averra-restore-returning || exit 1
    sync
  fi
  if [ -n "$KEEP_ASIDE" ] && [ -d .averra-restore-aside ] && [ -f .averra-restore-names ]; then
    accepted="$(cd .averra-restore-aside && find . -type f -newer ../.averra-restore-names)" || exit 1
    printf "%s\n" "$accepted" | while IFS= read -r file; do
      [ -n "$file" ] && ! there "$file" && ! there ".averra-before-restore/$file" || continue
      mkdir -p "${file%/*}" && mv ".averra-restore-aside/$file" "$file" || exit 1
    done || exit 1
  fi
  bring_back .averra-before-restore . || exit 1
fi
if [ -n "$KEEP_ASIDE" ] && [ -d .averra-restore-aside ]; then
  mv .averra-restore-aside ".averra-before-restore-$KEEP_ASIDE" || exit 1
fi
rm -rf .averra-restore .averra-restore-aside .averra-restore-names .averra-before-names && rm -f .averra-restore-returning'

# unswap_media [<время>] — со временем содержимое бэкапа откладывается, а не удаляется (KEEP_ASIDE);
# его удалит срок хранения бэкапов, как и прежнюю медиатеку удачных восстановлений
unswap_media() {
  local keep="${1:-}"
  if [[ -z "$keep" && "$RESTORE_KEEP_ASIDE" == true ]]; then keep="$(stamp)" || return 1; fi
  [[ -z "$keep" ]] || remember_kept_media "$keep" || return 1
  compose run --rm --no-deps -T --entrypoint sh api -c "KEEP_ASIDE=$keep
$UNSWAP_MEDIA_SCRIPT" </dev/null
}

# Чем кончилась подмена медиатеки: none — прежней медиатеки рядом нет, done — подмена дошла до
# конца (распакованную папку бэкапа она убирает последней), partial — оборвана подмена или уже
# начатый возврат. Том не прочитался — unknown: тогда ничего не удаляем
media_swap_state() {
  local state
  state="$(compose run --rm --no-deps -T --entrypoint sh api -c \
    "if [ ! -e $MEDIA_BEFORE ]; then echo none; elif [ -e $MEDIA_STAGE ] || [ -e $MEDIA_ASIDE ] || [ -e $MEDIA_RETURNING ]; then echo partial; else echo done; fi" \
    </dev/null 2>/dev/null | tail -n 1)" || true
  case "$state" in none | done | partial) printf '%s\n' "$state" ;; *) echo unknown ;; esac
}

drop_media_before() {
  compose run --rm --no-deps -T --entrypoint sh api -c \
    "rm -rf $MEDIA_BEFORE $MEDIA_RESTORED_NAMES $MEDIA_BEFORE_NAMES" </dev/null
}

# Прежняя медиатека после удачного восстановления не удаляется сразу: ошибку в выборе бэкапа можно
# исправить, пока не вышел срок хранения бэкапов (BACKUP_KEEP дней). Она отходит в папку со временем
# в имени (на том же томе — переименование, без копирования) и в бэкапы не попадает (.averra-*).
# Время — в список на хосте: по нему срок хранения находит папки, не запуская контейнер каждую ночь
MEDIA_KEPT_PREFIX='/data/media/.averra-before-restore-'
KEPT_MEDIA_LIST="$BACKUP_DIR/kept-media.list"

# Время — в список раньше, чем папка появится: оборвётся между ними — строка без папки безвредна, а
# папку без строки срок хранения не нашёл бы никогда
remember_kept_media() {
  (umask 077 && mkdir -p "$BACKUP_DIR" && printf '%s\n' "$1" >>"$KEPT_MEDIA_LIST")
}

keep_media_before() {
  local stamp="$1"
  remember_kept_media "$stamp" || return 1
  compose run --rm --no-deps -T --entrypoint sh api -c \
    "if [ -e $MEDIA_BEFORE ]; then mv $MEDIA_BEFORE $MEDIA_KEPT_PREFIX$stamp; fi && rm -f $MEDIA_RESTORED_NAMES $MEDIA_BEFORE_NAMES" \
    </dev/null
}

# Срок хранения прежней медиатеки восстановлений: папки старше keep дней удаляются, их время
# уходит из списка. Не удалилось (том не прочитался) — останутся в списке до следующего раза
rotate_kept_media() {
  local keep="$1" cutoff="$2" stamp rest='' paths='' expired=''
  [[ -s "$KEPT_MEDIA_LIST" ]] || return 0
  while read -r stamp; do
    [[ "$stamp" =~ ^[0-9]{8}-[0-9]{6}$ ]] || continue
    if [[ "$stamp" < "$cutoff" ]]; then
      paths+=" $MEDIA_KEPT_PREFIX$stamp"
      expired+=" $stamp"
    else
      rest+="$stamp"$'\n'
    fi
  done <"$KEPT_MEDIA_LIST"
  [[ -n "$paths" ]] || return 0
  if compose run --rm --no-deps -T --entrypoint sh api -c "rm -rf$paths" </dev/null >/dev/null 2>&1; then
    printf '%s' "$rest" >"$KEPT_MEDIA_LIST.tmp" && mv -f "$KEPT_MEDIA_LIST.tmp" "$KEPT_MEDIA_LIST"
    say "Удалена прежняя медиатека восстановлений от${expired}: срок хранения ($keep дн.) вышел"
  fi
}

# Собранные сайты — производные данные: API при старте соберёт опубликованные сайты без версии на
# диске заново из той базы и медиатеки, на которых поднимется. А сайт, у которого версия есть, он не
# трогает: не очистилось — на домене останется сборка из других данных, хотя админка показывает уже
# нынешние. Поэтому очистка проверяется и повторяется, а отметка .sites-stale рядом с .env лежит,
# пока очистка не прошла: она переживает обрыв, её показывает averra.sh status и снимает
# averra.sh rebuild-sites (или повтор отката)
SITES_STALE="$AVERRA_DIR/.sites-stale"
SITES_STALE_TEXT="Собранные сайты не очищены после восстановления: на домене может быть сайт из других данных. Собрать заново: $AVERRA_DIR/averra.sh rebuild-sites"
# Сайты не очистились — для итога и сообщения; пусто — всё в порядке
SITES_PROBLEM=''

mark_sites_stale() {
  now_iso >"$SITES_STALE" && return 0
  printf 'Не записалась отметка о пересборке сайтов. Проверьте место на диске и повторите команду.\n' >&2
  return 1
}

# Код 1 — не очистились и с третьей попытки
clear_sites() {
  local i
  mark_sites_stale || {
    SITES_PROBLEM='не записалась отметка о пересборке сайтов: averra.sh rebuild-sites'
    return 1
  }
  for i in 1 2 3; do
    if compose run --rm --no-deps -T --entrypoint sh api -c 'find /data/sites -mindepth 1 -maxdepth 1 -exec rm -rf {} +' </dev/null; then
      rm -f "$SITES_STALE"
      SITES_PROBLEM=''
      return 0
    fi
    [[ $i -eq 3 ]] || sleep 5
  done
  SITES_PROBLEM='собранные сайты не очистились: averra.sh rebuild-sites'
  return 1
}

# Хвост сообщения человеку, когда данные уже на месте, а сайты не очистились
sites_note() {
  [[ -z "$SITES_PROBLEM" ]] ||
    printf ' Внимание: собранные сайты не очистились (причина выше), на домене может быть сайт из других данных. Соберите их заново: %s/averra.sh rebuild-sites.' "$AVERRA_DIR"
}

cmd_rebuild_sites() {
  [[ $# -eq 0 ]] || fail "непонятный аргумент: $1"
  take_lock
  [[ ! -f "$UPDATE_RUN" ]] || fail 'обновление не закончено: сначала доведите его (averra.sh status). Сайты не тронуты'
  refuse_unfinished_restore 'сайты не тронуты'
  step 'Останавливаю API и удаляю собранные сайты'
  if ! compose stop api; then
    compose up -d api >/dev/null 2>&1 || true
    fail 'API не остановился: сайты не тронуты'
  fi
  if ! clear_sites; then
    up_after_rollback
    fail 'собранные сайты не удалились (причина выше): устраните её и повторите'
  fi
  step 'Запускаю API: он соберёт опубликованные сайты'
  compose up -d || fail 'сервисы не запустились (причина выше): повторите docker compose up -d'
  wait_ready || fail "API не поднялся. Лог: docker compose --project-directory $AVERRA_DIR logs api"
  say 'Готово: опубликованные сайты собираются заново — итог сборки на экране сайта в админке'
}

# Запуск сервисов на прежних базе и медиатеке после отката восстановления. Не поднялись — откат
# всё равно доходит до сообщения, что где лежит: с set -e выход случился бы раньше него
up_after_rollback() {
  compose up -d ||
    say "Сервисы не запустились (сообщение выше): запустите их руками — docker compose --project-directory $AVERRA_DIR up -d"
}

download_backup() {
  local name="$1" tmp
  [[ "$name" =~ $BACKUP_NAME_RE ]] || fail "«$name» — не имя бэкапа"
  remote_enabled || fail 'внешнее хранилище не задано (BACKUP_S3_BUCKET в .env)'
  prepare_remote || fail 'не хватает настроек хранилища или BACKUP_PASSPHRASE в .env'
  (umask 077 && mkdir -p "$BACKUP_DIR")
  tmp="$(umask 077 && mktemp -d "$BACKUP_DIR/.tmp-download-$name.XXXXXX")"
  step "Скачиваю и расшифровываю $name из хранилища"
  rclone_run -v "$tmp:/restore" -- copy "averra:$name" /restore ||
    { rm -rf "$tmp"; fail 'не скачалось из хранилища'; }
  # Недописанная выгрузка: в папку бэкапов она не попадает, иначе заняла бы место целой
  [[ ( ! -e "$tmp/FORMAT-2" || -s "$tmp/COMPLETE" ) && -s "$tmp/db.dump" && -s "$tmp/media.tar.gz" && -s "$tmp/manifest.json" && -s "$tmp/SHA256SUMS" ]] ||
    { rm -rf "$tmp"; fail "копия $name в хранилище неполная (выгрузка тогда оборвалась): возьмите другую"; }
  # Признак конца выгрузки нужен только в хранилище
  rm -f "$tmp/COMPLETE" "$tmp/FORMAT-2"
  check_sums "$tmp" ||
    { rm -rf "$tmp"; fail 'контрольные суммы скачанного бэкапа не сошлись, локальная копия не менялась'; }
  local saved='' duplicate=0
  if [[ -e "$BACKUP_DIR/$name" || -L "$BACKUP_DIR/$name" ]]; then
    saved="$(mktemp -d "$BACKUP_DIR/.local-$name.XXXXXX")"
    # На месте копии может оказаться ссылка или файл: расшифрованное рядом с ними не оставляем
    if ! mv -T "$BACKUP_DIR/$name" "$saved" 2>/dev/null; then
      rmdir "$saved" 2>/dev/null || true
      rm -rf "$tmp"
      fail "местная копия $name не отошла в сторону (на её месте не папка?): скачанная не записана, ничего не менялось"
    fi
    # Даже одинаковую копию убираем только после успешной публикации скачанной.
    if [[ ! -L "$saved" && -f "$saved/SHA256SUMS" ]] && cmp -s "$tmp/SHA256SUMS" "$saved/SHA256SUMS"; then
      duplicate=1
    else
      say "Локальная копия оставлена в $saved вне ротации. Проверьте её и удалите вручную, когда она больше не нужна"
    fi
  fi
  mv -T "$tmp" "$BACKUP_DIR/$name" ||
    fail "скачанная копия не встала на место: она в $tmp${saved:+, прежняя — в $saved}"
  [[ $duplicate -eq 0 ]] || rm -rf "$saved"
}

cmd_restore() {
  local name='' from_s3=0 yes=0 rollback=0 dir answer code=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --from-s3) from_s3=1; shift ;;
      --yes | -y) yes=1; shift ;;
      --rollback) rollback=1; shift ;;
      -*) fail "непонятный аргумент: $1" ;;
      *) name="$1"; shift ;;
    esac
  done
  if [[ $rollback -eq 1 ]]; then
    [[ -z "$name" && $from_s3 -eq 0 ]] ||
      fail 'restore --rollback — без бэкапа: он возвращает прежние базу и медиатеку оборванного восстановления'
    take_lock
    restore_own_rollback_cmd
    return
  fi
  [[ -n "$name" ]] || fail 'нужно имя бэкапа: averra.sh restore <бэкап> (список: averra.sh backups)'
  take_lock
  [[ ! -e "$UPDATE_RUN" ]] || fail 'обновление не закончено: сначала доведите его (averra.sh update-resume)'
  [[ $from_s3 -eq 0 ]] || download_backup "$name"
  dir="$(backup_path "$name")"
  if [[ $yes -eq 0 ]]; then
    [[ -t 0 ]] || fail 'нет терминала для подтверждения: добавьте --yes'
    read -r -p "Всё, что изменилось после $name (заявки, страницы, картинки), пропадёт. Восстановить? [да/нет] " answer
    [[ "$answer" == 'да' ]] || fail 'отменено'
  fi
  # Своя база: новое восстановление переписало бы итог незаконченного, и имя прежней рабочей базы
  # потерялось бы, а срок хранения её удалил бы. У внешней восстановление из бэкапа — тоже выход
  # из незаконченного (страховочного дампа могло уже не быть), его не закрываем
  db_external || refuse_unfinished_restore 'новое восстановление не начато, ничего не менялось'
  # База и медиатека бэкапа встают рядом с прежними: место — до первого изменения
  ensure_space restore || fail "мало места на диске, ничего не менялось: $SPACE_PROBLEM"
  step 'Проверяю бэкап'
  check_sums "$dir" || fail 'контрольные суммы не сошлись: файлы бэкапа повреждены, ничего не менялось'
  verify_media "$dir/media.tar.gz" || fail 'архив медиатеки не читается, ничего не менялось'
  # Своя база: прежняя рабочая база прошлых версий (без времени в имени) — не разобранное прошлое
  # восстановление. Молча её не трогаем и срок хранения её не видит: пусть разберётся человек
  if ! db_external && [[ "$(probe "$DB_PROBE_LIMIT" db_exists averra_before_restore 2>/dev/null || true)" != 0 ]]; then
    say "На сервере уже есть база averra_before_restore (или Postgres не ответил): в ней могут быть нужные данные прошлого восстановления. Разберитесь и, если она не нужна, удалите (docker compose --project-directory $AVERRA_DIR exec postgres dropdb -U averra averra_before_restore), потом повторите"
    fail 'восстановление не начато, ничего не менялось'
  fi
  step 'Распаковываю медиатеку во временную папку (рабочая пока не тронута)'
  stage_media "$dir/media.tar.gz" || code=$?
  if [[ $code -ne 0 ]]; then
    [[ $code -ne 3 ]] || fail "в томе медиатеки уже есть папка .averra-before-restore — прежние картинки от прошлого восстановления, которое не дошло до конца. Разберитесь (docker compose --project-directory $AVERRA_DIR run --rm --no-deps --entrypoint sh api, папка $MEDIA_BEFORE) и, если они не нужны, удалите её, потом повторите; ничего не менялось"
    drop_media_stage
    fail 'медиатека из бэкапа не распаковалась, ничего не менялось'
  fi
  if db_external; then
    restore_external "$dir" "$name"
    return
  fi
  restore_own "$dir" "$name"
}

# Восстановление своей базы. Прежняя рабочая база отходит под именем averra_before_restore_<время>,
# неподнявшаяся восстановленная — averra_failed_restore_<то же время>: обе с копиями данных, их
# удаляет срок хранения бэкапов. Итог — в state/restore-last.json, как у внешней базы: «Состояние» и
# averra.sh status видят и незаконченное восстановление. Обрыв (Ctrl+C, обрыв SSH, kill) ловит trap
# и возвращает прежние базу и медиатеку с запущенным API; kill -9 и перезагрузку trap не ловит —
# их доводит averra.sh restore --rollback
RESTORE_ASIDE=''
RESTORE_FAILED=''

restore_own() {
  local dir="$1" name="$2" code=0 ts problem
  ts="$(stamp)"
  ts="${ts/-/_}"
  RESTORE_ASIDE="${BEFORE_RESTORE_PREFIX}$ts"
  RESTORE_FAILED="${FAILED_RESTORE_PREFIX}$ts"
  restore_begin backup "$name"
  # Имя прежней базы — в итоге до остановки API: по нему откат найдёт её после kill -9
  RESTORE_KEPT_DB="$RESTORE_ASIDE"
  trap 'restore_signal HUP' HUP
  trap 'restore_signal INT' INT
  trap 'restore_signal TERM' TERM
  step 'Восстанавливаю базу (сначала во временную)'
  restore_database "$dir" "$RESTORE_ASIDE" || code=$?
  if [[ $code -ne 0 ]]; then
    trap - HUP INT TERM
    drop_media_stage
    if [[ $code -eq 2 ]]; then
      restore_state failed false 'база не восстановлена, и рабочая база не на своём месте: averra.sh restore --rollback'
      fail 'база не восстановлена, и рабочая база не на своём месте: верните её — sudo averra.sh restore --rollback (подробности выше)'
    fi
    # API мог остановиться перед переименованием баз
    compose up -d api >/dev/null 2>&1 || true
    RESTORE_KEPT_DB=''
    restore_fail false 'база не восстановлена; рабочая база и медиатека не тронуты' \
      'база не восстановлена; рабочая база и медиатека не тронуты'
  fi
  # API остановлен (restore_database): до запуска ничего не собирается, медиатека и сайты меняются
  # без него
  step 'Подменяю медиатеку восстановленной (прежняя — рядом, пока API не поднимется)'
  code=0
  swap_media || code=$?
  if [[ $code -ne 0 ]]; then
    trap - HUP INT TERM
    # 5 — прежняя медиатека не переехала целиком и не вернулась: ничего не удалено, но она
    # разделена. Базу не трогаем: API без медиатеки не запустить, пусть разбирается человек
    [[ $code -ne 5 ]] ||
      restore_fail true 'медиатека не подменилась и разделена: база из бэкапа, API остановлен — нужен человек на сервере: averra.sh restore --rollback' \
        "медиатека не подменилась: прежние картинки не перенеслись целиком и не вернулись — часть в томе медиатеки на месте, часть в папке $MEDIA_BEFORE. Ничего не удалено. База восстановлена, прежняя — $RESTORE_ASIDE, API остановлен. Устраните причину (место на диске) и верните прежние базу и медиатеку: $AVERRA_DIR/averra.sh restore --rollback — его можно повторять"
    # 4 — прежняя медиатека не переехала целиком, но уже вернулась на место: возвращать нечего.
    # Иначе (сбой второй фазы или сама команда) — вернуть по списку из бэкапа
    if [[ $code -ne 4 ]] && ! unswap_media; then
      restore_fail true 'медиатека не подменилась, и прежнюю вернуть не вышло: база из бэкапа, API остановлен — нужен человек на сервере: averra.sh restore --rollback' \
        "медиатека не подменилась и прежнюю вернуть не вышло: прежние картинки — в томе медиатеки, папка $MEDIA_BEFORE (что не переехало — на месте). База восстановлена, прежняя — $RESTORE_ASIDE, API остановлен. Устраните причину и повторите возврат: $AVERRA_DIR/averra.sh restore --rollback"
    fi
    undo_restore_database "$RESTORE_ASIDE" "$RESTORE_FAILED" ||
      restore_fail true 'медиатека не подменилась (прежняя на месте), а прежнюю базу вернуть не вышло — нужен человек на сервере: averra.sh restore --rollback' \
        "медиатека не подменилась (прежняя на месте), и прежнюю базу вернуть не вышло: на сервере базы $RESTORE_FAILED (или averra) и $RESTORE_ASIDE. Повторите возврат: $AVERRA_DIR/averra.sh restore --rollback"
    RESTORE_KEPT_DB=''
    up_after_rollback
    restore_fail false 'медиатека не подменилась — прежние база и медиатека на месте' \
      "медиатека не подменилась — прежние база и медиатека на месте. Восстановленная база — $RESTORE_FAILED, она удалится со старыми бэкапами (BACKUP_KEEP дней)"
  fi
  step 'Очищаю собранные сайты: API соберёт их заново из восстановленных базы и медиатеки'
  # Сайт на домене сайта — сайт установки из восстановленной базы: ссылку main на него ставит
  # API при старте, Caddy отдаёт main/current. Править .env не нужно, даже если id у сайта другой
  # Не запустились сервисы (compose up -d) — тот же откат, что и у неподнявшегося API: иначе
  # set -e оборвал бы скрипт с остановленным API и прежней медиатекой в $MEDIA_BEFORE. Сайты не
  # очистились — тоже: API поднялся бы, а на домене остался бы сайт из прежних данных
  problem='API не поднялся на восстановленной базе'
  if ! clear_sites; then
    problem='собранные сайты не очистились, поэтому восстановление отменено'
  elif restore_api_up && wait_ready; then
    problem=''
  fi
  if [[ -n "$problem" ]]; then
    trap - HUP INT TERM
    # undo_restore_database сначала останавливает API: медиатека и сайты возвращаются без него
    undo_restore_database "$RESTORE_ASIDE" "$RESTORE_FAILED" ||
      restore_fail true "$problem, а прежнюю базу вернуть не вышло — нужен человек на сервере: averra.sh restore --rollback" \
        "$problem, и прежнюю базу вернуть не вышло: на сервере базы $RESTORE_FAILED (или averra) и $RESTORE_ASIDE. Прежние картинки — в томе медиатеки, папка $MEDIA_BEFORE. Повторите возврат: $AVERRA_DIR/averra.sh restore --rollback"
    # Имя прежней базы в итоге остаётся, пока не вернулась и медиатека: по нему restore --rollback
    # узнаёт, что восстановление не разобрано. API не поднимаем: в базе прежние данные, а картинки он
    # складывал бы в медиатеку бэкапа
    if ! unswap_media; then
      restore_fail false "$problem: база прежняя, а прежнюю медиатеку вернуть не вышло, API остановлен — нужен человек на сервере: averra.sh restore --rollback" \
        "$problem. Прежняя база на месте, а прежнюю медиатеку вернуть не вышло: она в томе медиатеки, папка $MEDIA_BEFORE. API остановлен. Устраните причину и повторите возврат, он поднимет и API: $AVERRA_DIR/averra.sh restore --rollback. База из бэкапа — $RESTORE_FAILED"
    fi
    RESTORE_KEPT_DB=''
    RESTORE_KEEP_ASIDE=false
    # Неподнявшийся API мог успеть собрать сайты из восстановленной базы: прежний соберёт свои
    clear_sites || true
    up_after_rollback
    restore_fail false "$problem — прежние база и медиатека на месте${SITES_PROBLEM:+; $SITES_PROBLEM}" \
      "$problem — прежние база и медиатека на месте. База из бэкапа — $RESTORE_FAILED: она удалится со старыми бэкапами (BACKUP_KEEP дней).$(sites_note)"
  fi
  trap - HUP INT TERM
  # Итог — раньше, чем прежняя медиатека отойдёт в папку со временем: оборвётся между ними — база и
  # картинки уже из бэкапа, а с итогом «не закончилось» откат вернул бы одну базу без картинок. По той
  # же причине без записанного итога она остаётся на месте
  RESTORE_KEEP_ASIDE=false
  restore_mark ok true ||
    fail "данные восстановлены из $name, API работает, но без итога восстановление не закончено: бэкапы и обновления не пойдут. Освободите место на диске и верните прежние данные ($AVERRA_DIR/averra.sh restore --rollback), потом восстановление можно повторить"
  remember_installation again
  # Прежние база и медиатека не удаляются сразу: ошибку в выборе бэкапа можно исправить, пока не
  # вышел срок хранения бэкапов. Их удалит ночной бэкап (rotate_backups) через BACKUP_KEEP дней
  keep_media_before "${ts/_/-}" ||
    say "Прежняя медиатека не отошла в папку со временем: она в томе медиатеки, папка $MEDIA_BEFORE (в бэкапы не попадает). Перенесите или удалите её, иначе следующее восстановление откажет"
  say "Готово: восстановлено из $name. Опубликованные сайты собираются заново из восстановленных базы и медиатеки — итог сборки на экране сайта в админке"
  say "Прежние данные сохранены на $(backup_keep 2>/dev/null || echo 7) дн. (срок хранения бэкапов): база $RESTORE_ASIDE и медиатека в томе медиатеки, папка ${MEDIA_KEPT_PREFIX}${ts/_/-}. Как вернуть их — https://midhey.github.io/averra-cms/install/backups/#вернуть-прежние-данные"
}

# Вернуть прежние базу и медиатеку оборванного восстановления своей базы и поднять сервисы.
# Повторяемо: решает по тому, какие базы и служебные папки есть сейчас, а не по шагу. Код 1 —
# не вышло (Postgres не ответил, переименование или возврат медиатеки не прошли): что где — в выводе.
# Третий аргумент — время: файлы бэкапа из медиатеки отложить под ним, а не удалять (unswap_media)
rollback_own_restore() {
  local aside="$1" failed="$2" keep="${3:-}" has_aside has_averra media changed=0
  stop_for_rollback "restore --rollback"
  has_aside="$(probe "$DB_PROBE_LIMIT" db_exists "$aside" 2>/dev/null || true)"
  has_averra="$(probe "$DB_PROBE_LIMIT" db_exists averra 2>/dev/null || true)"
  if [[ ! "$has_aside" =~ ^[01]$ || ! "$has_averra" =~ ^[01]$ ]]; then
    say 'Postgres не ответил: не узнать, где прежняя база'
    return 1
  fi
  if [[ "$has_aside" == 1 ]]; then
    # Отметка — до первого изменения: оборвётся откат после возврата базы — повтор увидит прежнюю
    # базу на месте и без отметки оставил бы сайты, собранные из бэкапа
    mark_sites_stale || return 1
    # Обе базы — averra уже из бэкапа: она отходит под именем failed (удалит срок хранения)
    if [[ "$has_averra" == 1 ]] &&
      ! psql_value postgres "ALTER DATABASE averra RENAME TO $failed" >/dev/null; then
      say "База из бэкапа не отошла под именем $failed: прежняя — $aside"
      return 1
    fi
    if ! psql_value postgres "ALTER DATABASE $aside RENAME TO averra" >/dev/null; then
      say "Прежняя база $aside не встала на место averra. Верните её: docker compose --project-directory $AVERRA_DIR exec postgres psql -U averra -d postgres -c 'ALTER DATABASE $aside RENAME TO averra'"
      return 1
    fi
    changed=1
  elif [[ "$has_averra" == 0 ]]; then
    say "Нет ни базы averra, ни прежней $aside: разберитесь руками (docker compose --project-directory $AVERRA_DIR exec postgres psql -U averra -d postgres -c '\\l')"
    return 1
  fi
  compose exec -T postgres dropdb -U averra --if-exists averra_restore >/dev/null 2>&1 || true
  media="$(media_swap_state)"
  case "$media" in
    none)
      # Прежняя уже на месте; что отложила прошлая попытка — до срока хранения, как и сейчас
      if [[ -n "$keep" ]]; then unswap_media "$keep" || true; else drop_media_stage; fi
      ;;
    done | partial)
      mark_sites_stale || return 1
      if ! unswap_media "$keep"; then
        say "Прежнюю медиатеку вернуть не вышло: что не вернулось — в томе медиатеки, папка $MEDIA_BEFORE. Удалённого нет: устраните причину (место на диске) и повторите"
        return 1
      fi
      changed=1
      ;;
    *)
      say 'Том медиатеки не прочитался: не узнать, подменялась ли медиатека'
      return 1
      ;;
  esac
  # Сайты могли собраться из восстановленных базы и медиатеки: API соберёт их заново из прежних.
  # Ничего не менялось ни сейчас, ни прошлым откатом (обрыв до замены базы) — пересобирать незачем.
  # Не очистились — данные всё равно на месте: API поднимается, а о сайтах скажет итог
  if [[ $changed -eq 1 || -e "$SITES_STALE" ]]; then clear_sites || true; fi
  compose up -d
}

# Обрыв восстановления своей базы: Ctrl+C, закрытый терминал или обрыв SSH (HUP), kill. Прежние
# база и медиатека возвращаются, API поднимается — иначе установка осталась бы с остановленным API.
# Терминала после HUP уже нет: вывод — в restore.log рядом, иначе первая же запись в закрытый
# терминал оборвала бы и сам откат
restore_signal() {
  local signal="$1" code=143
  trap '' HUP INT TERM PIPE
  set +e
  case "$signal" in
    HUP) code=129 ;;
    INT) code=130 ;;
  esac
  if [[ "$signal" == HUP ]]; then
    exec >>"$AVERRA_DIR/restore.log" 2>&1
    printf '\n%s\n' "$(now_iso)"
  fi
  say "Восстановление прервано (сигнал $signal): возвращаю прежние базу и медиатеку"
  if rollback_own_restore "$RESTORE_ASIDE" "$RESTORE_FAILED"; then
    RESTORE_KEPT_DB=''
    RESTORE_KEEP_ASIDE=false
    restore_state failed false "прервано (сигнал $signal): прежние база и медиатека возвращены, API запущен${SITES_PROBLEM:+; $SITES_PROBLEM}"
    say "Прежние база и медиатека на месте, API запущен. Восстановление можно повторить.$(sites_note)"
  else
    restore_state in-progress "$RESTORE_DB_RESTORED"
    say "Вернуть прежние базу и медиатеку не вышло (причина выше). Разберитесь и повторите: $AVERRA_DIR/averra.sh restore --rollback"
  fi
  exit "$code"
}

# averra.sh restore --rollback: восстановление своей базы оборвалось так, что trap не успел
# (kill -9, перезагрузка), — итог in-progress, а замок свободен. Вернуть прежние базу и медиатеку
restore_own_rollback_cmd() {
  local restore aside stamp_part keep=''
  ! db_external ||
    fail 'restore --rollback — для своей базы. Внешняя: вернуть прежнюю — averra.sh restore-dump <страховочный дамп>, оставить как есть — averra.sh restore-dump --dismiss'
  restore="$(cat "$STATE_DIR/restore-last.json" 2>/dev/null || true)"
  # Кроме оборванного (in-progress) — неудача, после которой прежние база или медиатека не на своём
  # месте: имя прежней базы из итога тогда не убрано. Что делать, rollback_own_restore решает по
  # базам и папкам
  aside="$(json_field "$restore" keptDatabase)"
  restore_unfinished ||
    fail 'незаконченного восстановления нет: возвращать нечего (averra.sh status)'
  # API мог работать на медиатеке бэкапа и принимать картинки: файлы из корня тогда не удаляются, а
  # откладываются до срока хранения
  if restore_keeps_aside "$restore" || [[ "$restore" == *'"result":"in-progress"'* ]]; then
    RESTORE_KEEP_ASIDE=true
    keep="$(stamp)"
  fi
  # Прежний averra.sh убирал имя прежней базы из итога, когда база вернулась, а медиатека — нет:
  # после неудачи пустое имя значит, что вернуть осталось только картинки
  if [[ -z "$aside" && "$restore" == *'"result":"failed"'* ]]; then
    aside="${BEFORE_RESTORE_PREFIX}${keep/-/_}"
  fi
  [[ "$aside" =~ ^${BEFORE_RESTORE_PREFIX}[0-9]{8}_[0-9]{6}$ ]] ||
    fail 'в итоге восстановления нет имени прежней базы (его пишет averra.sh этой версии): разберитесь руками — docker compose exec postgres psql -U averra -d postgres -c "\l"'
  stamp_part="${aside#"$BEFORE_RESTORE_PREFIX"}"
  RESTORE_KIND=backup
  RESTORE_SOURCE="$(json_field "$restore" source)"
  RESTORE_STARTED="$(json_field "$restore" startedAt)"
  [[ -n "$RESTORE_SOURCE" ]] || RESTORE_SOURCE='неизвестно'
  [[ -n "$RESTORE_STARTED" ]] || RESTORE_STARTED="$(now_iso)"
  RESTORE_KEPT_DB="$aside"
  RESTORE_DB_RESTORED=false
  [[ "$restore" != *'"dbRestored":true'* ]] || RESTORE_DB_RESTORED=true
  step "Возвращаю прежние базу и медиатеку оборванного восстановления из $RESTORE_SOURCE"
  if ! rollback_own_restore "$aside" "${FAILED_RESTORE_PREFIX}$stamp_part" "$keep"; then
    restore_state in-progress "$RESTORE_DB_RESTORED"
    fail 'вернуть прежние базу и медиатеку не вышло (причина выше): разберитесь и повторите'
  fi
  RESTORE_KEPT_DB=''
  RESTORE_KEEP_ASIDE=false
  restore_state failed false "оборвалось; на сервере прежние база и медиатека возвращены (averra.sh restore --rollback)${SITES_PROBLEM:+; $SITES_PROBLEM}"
  [[ -z "$SITES_PROBLEM" ]] ||
    fail "прежние база и медиатека на месте, API запущен.$(sites_note)"
  say 'Готово: прежние база и медиатека на месте, API запущен. Восстановление можно повторить'
}

# Итог восстановления (restore своей и внешней базы, restore-dump) — state/restore-last.json для
# «Состояния» и averra.sh status без API. Пишется перед остановкой API (in-progress: пока идёт
# проверка дампа, API работает, и тревожить «Состояние» незачем), после загрузки
# (dbRestored: база уже из бэкапа) и в конце: оборвалось посередине — видно, что и где страховочный
# дамп. Причины — фиксированный текст без путей: его видит владелец в админке. Своя база пишет тот же
# файл (restore): вместо страховочного дампа — keptDatabase, имя, под которым отходит прежняя база
RESTORE_KIND=''
RESTORE_INCOMING=''
RESTORE_SOURCE=''
RESTORE_STARTED=''
RESTORE_SAFETY=''
# Своя база: прежняя рабочая база (averra_before_restore_<время>) и заменена ли уже база
RESTORE_KEPT_DB=''
RESTORE_DB_RESTORED=false
# Страховочный дамп того же времени, что и прежняя медиатека в $MEDIA_BEFORE (mediaDump в итоге):
# restore-dump этого файла возвращает и её. Переходит от оборванного restore-dump к следующему,
# пока прежняя медиатека не вернулась: повтор той же команды её не потеряет
RESTORE_MEDIA_DUMP=''
# Внешняя база: начат возврат прежней базы из страховочного дампа (returning). С этой минуты не
# узнать, какая база загружена, — обрыв мог прийти и до, и после COMMIT, — и прежнюю медиатеку никто
# не удаляет, даже --dismiss. Снимается, когда на месте и база, и медиатека
RESTORE_RETURNING=false
# API запускали на медиатеке бэкапа (keepAside): среди её файлов могут быть принятые им, поэтому
# возврат прежней медиатеки их откладывает, а не удаляет. Переживает и неудачный повтор возврата
RESTORE_KEEP_ASIDE=false

restore_begin() {
  RESTORE_KIND="$1"
  RESTORE_SOURCE="${2:0:200}"
  RESTORE_STARTED="$(now_iso)"
  RESTORE_SAFETY=''
  RESTORE_MEDIA_DUMP=''
  RESTORE_KEPT_DB=''
  RESTORE_DB_RESTORED=false
  RESTORE_RETURNING=false
  RESTORE_KEEP_ASIDE=false
}

# Беречь ли файлы, которые возврат убирает из корня медиатеки, — по итогу прошлого восстановления.
# Прежний averra.sh после неудачи поднимал API, а отметки keepAside не ставил: любая неудача — тоже
restore_keeps_aside() { [[ "$1" == *'"keepAside":true'* || "$1" == *'"result":"failed"'* ]]; }

# Запустить сервисы на медиатеке бэкапа. Отметка — до запуска: оборвётся дальше — API после
# перезагрузки поднимется сам и будет принимать картинки
restore_api_up() {
  RESTORE_KEEP_ASIDE=true
  restore_mark in-progress true || return 1
  compose up -d
}

# Вернуть прежнюю внешнюю базу из страховочного дампа. Код 1 — не вышло. Без отметки не начинаем:
# итог говорил бы, что база из бэкапа, и --dismiss удалил бы прежнюю медиатеку
restore_return_db() {
  RESTORE_RETURNING=true
  restore_mark in-progress true || return 1
  check_external_site || return 1
  mark_sites_stale || return 1
  load_dump "$1" || { check_load_failure "$?" "$1"; return 1; }
}

# Какой дамп идёт в паре с прежней медиатекой — по итогу прошлого восстановления. Итог от версии
# без mediaDump: у восстановления бэкапа это его страховочный дамп
restore_media_dump_of() {
  if [[ "$1" == *'"mediaDump"'* ]]; then
    json_field "$1" mediaDump
  elif [[ "$(json_field "$1" kind)" == backup ]]; then
    json_field "$1" safetyDump
  fi
}

# restore_mark <in-progress|ok|failed> <база заменена: true|false> [<причина>] — итог, без которого
# дальше нельзя: по нему после обрыва узнают, где прежние данные. На диск — сразу (sync). Код 1 — не
# записался
restore_mark() {
  local finished='null'
  [[ "$1" == in-progress ]] || finished="$(json_str "$(now_iso)")"
  write_state restore-last.json "$(printf '{"kind":%s,"source":%s,"startedAt":%s,"finishedAt":%s,"result":%s,"dbRestored":%s,"safetyDump":%s,"mediaDump":%s,"keptDatabase":%s,"returning":%s,"keepAside":%s,"incomingSite":%s,"error":%s}' \
    "$(json_str "$RESTORE_KIND")" "$(json_str "$RESTORE_SOURCE")" "$(json_str "$RESTORE_STARTED")" \
    "$finished" "$(json_str "$1")" "$2" "$(json_or_null "${RESTORE_SAFETY##*/}")" \
    "$(json_or_null "${RESTORE_MEDIA_DUMP##*/}")" "$(json_or_null "$RESTORE_KEPT_DB")" \
    "$RESTORE_RETURNING" "$RESTORE_KEEP_ASIDE" "$(json_or_null "$RESTORE_INCOMING")" "$(json_or_null "${3:-}")")" && sync && return 0
  say "Итог восстановления не записался в $STATE_DIR: нет места на диске или папка только для чтения"
  return 1
}

# То же, когда итог уже ничего не решает: не записался — работа идёт дальше
restore_state() { restore_mark "$@" || true; }

# restore_fail <база заменена> <причина для состояния> <сообщение человеку>
restore_fail() {
  restore_state failed "$1" "$2"
  fail "$3"
}

# Не закончено ли восстановление с таким итогом: шло, когда оборвалось, или кончилось неудачей с
# базой из бэкапа
restore_left_unfinished() {
  case "$1" in
    *'"result":"in-progress"'* | *'"result":"failed"'*'"dbRestored":true'*) return 0 ;;
  esac
  return 1
}

# Вернуть на диск итог прошлого восстановления как был. Код 1 — не записался
restore_keep_mark() {
  write_state restore-last.json "$1" && sync && return 0
  say "Итог восстановления не записался в $STATE_DIR: нет места на диске или папка только для чтения"
  return 1
}

# restore_untouched_fail <прежний итог> <причина для состояния> <сообщение> — после этой попытки
# база та же, что до неё: не менялась или вернулась. Прошлое восстановление не закончено — его итог
# возвращается: с итогом «не удалось, база прежняя» пропало бы имя его страховочного дампа, а бэкапы
# пошли бы поверх неразобранных данных
restore_untouched_fail() {
  if restore_left_unfinished "$1"; then
    restore_keep_mark "$1" || true
    fail "$3"
  fi
  restore_fail false "$2" "$3"
}

# Восстановление во внешнюю базу: без новой базы и переименований (CREATEDB нет). Дамп сначала
# проверяется во временном контейнере, потом API останавливается, снимается страховочный дамп
# текущей базы, и дамп бэкапа грузится в ту же базу одной транзакцией. Не прошло — база прежняя;
# API не поднялся — страховочный дамп возвращается той же транзакцией. Медиатека — как у своей
# базы. Страховочный дамп удаляется только после успеха: до него он — путь назад
restore_external() {
  local dir="$1" name="$2" safety code=0 problem previous
  # Повтор поверх незаконченного восстановления — выход из него (restore_cmd). Но пока эта попытка
  # базу не заменила, незаконченным остаётся прошлое: его итог читается до restore_begin и
  # возвращается при неудаче, иначе пропали бы имя его страховочного дампа и запрет на бэкапы
  previous="$(cat "$STATE_DIR/restore-last.json" 2>/dev/null || true)"
  restore_begin backup "$name"
  step 'Проверяю дамп: восстанавливаю во временный контейнер PostgreSQL (рабочая база не тронута)'
  if ! verify_dump "$dir/db.dump" "$(manifest_number "$dir" migrations)" "$(manifest_number "$dir" tables)"; then
    drop_media_stage
    restore_untouched_fail "$previous" 'дамп бэкапа не восстановился во временный контейнер: ничего не менялось' \
      'дамп не восстановился во временный контейнер: рабочие база и медиатека не тронуты'
  fi
  step 'Останавливаю API и снимаю страховочный дамп текущей базы'
  if ! check_external_site; then
    drop_media_stage
    fail 'восстановление остановлено до замены данных'
  fi
  # Итог незаконченного восстановления остаётся, пока не снят новый страховочный дамп: в нём имя
  # прежнего. Переписываем его как есть — это та же проверка, что запись идёт
  if restore_left_unfinished "$previous"; then
    restore_keep_mark "$previous" || code=1
  else
    restore_mark in-progress false || code=1
  fi
  if [[ $code -ne 0 ]]; then
    drop_media_stage
    fail 'без записи об итоге восстановление не начинается: ничего не менялось'
  fi
  if ! compose stop api; then
    drop_media_stage
    compose up -d api >/dev/null 2>&1 || true
    restore_untouched_fail "$previous" 'API не остановился: ничего не менялось' 'API не остановился: ничего не менялось'
  fi
  safety="$(safety_dump_path before-restore)"
  if ! save_safety_dump "$safety"; then
    drop_media_stage
    compose up -d api >/dev/null 2>&1 || true
    restore_untouched_fail "$previous" 'страховочный дамп текущей базы не снялся: ничего не менялось' \
      'страховочный дамп текущей базы не снялся (база не ответила?): ничего не менялось'
  fi
  RESTORE_SAFETY="$safety"
  RESTORE_MEDIA_DUMP="$safety"
  if ! restore_mark in-progress false; then
    drop_media_stage
    compose up -d api >/dev/null 2>&1 || true
    restore_untouched_fail "$previous" 'имя страховочного дампа не записалось: ничего не менялось' \
      'без записи о страховочном дампе база не заменяется: ничего не менялось'
  fi
  say "Страховочный дамп текущей базы: $safety"
  say "Восстановление идёт одной транзакцией: при потере ответа проверьте итог загрузки. Вернуть прежнюю базу из страховочного дампа: $AVERRA_DIR/averra.sh restore-dump $safety --yes, потом docker compose --project-directory $AVERRA_DIR up -d"
  step 'Восстанавливаю базу из бэкапа (одной транзакцией)'
  load_dump "$dir/db.dump" || {
    check_load_failure "$?" "$safety"
    drop_media_stage
    compose up -d api >/dev/null 2>&1 || true
    restore_untouched_fail "$previous" 'база не восстановилась — транзакция откатилась, рабочие база и медиатека прежние' \
      "база не восстановилась — транзакция откатилась, рабочие база и медиатека прежние. Страховочный дамп: $safety (удалится со старыми бэкапами)"
  }
  # База уже из бэкапа: оборвётся дальше — «Состояние» скажет, что прежняя — в страховочном дампе
  restore_state in-progress true
  step 'Подменяю медиатеку восстановленной (прежняя — рядом, пока API не поднимется)'
  swap_media || code=$?
  if [[ $code -ne 0 ]]; then
    [[ $code -ne 5 ]] ||
      restore_fail true 'медиатека не подменилась и разделена: база из бэкапа, прежняя — в страховочном дампе, API остановлен — нужен человек на сервере: averra.sh restore-dump' \
        "медиатека не подменилась: прежние картинки не перенеслись целиком и не вернулись — часть в томе медиатеки на месте, часть в папке $MEDIA_BEFORE. Ничего не удалено. База восстановлена из бэкапа, API остановлен. Устраните причину (место на диске) и верните прежние базу и медиатеку: $AVERRA_DIR/averra.sh restore-dump $safety --yes — его можно повторять"
    if [[ $code -ne 4 ]] && ! unswap_media; then
      restore_fail true 'медиатека не подменилась, и прежнюю вернуть не вышло: база из бэкапа, прежняя — в страховочном дампе, API остановлен — нужен человек на сервере: averra.sh restore-dump' \
        "медиатека не подменилась и прежнюю вернуть не вышло: прежние картинки — в томе медиатеки, папка $MEDIA_BEFORE. База восстановлена из бэкапа, API остановлен. Устраните причину и верните прежние базу и медиатеку: $AVERRA_DIR/averra.sh restore-dump $safety --yes"
    fi
    restore_return_db "$safety" ||
      restore_fail true 'медиатека не подменилась (прежняя на месте), а прежнюю базу вернуть не вышло: она в страховочном дампе, API остановлен' \
        "медиатека не подменилась (прежняя на месте), и прежнюю базу вернуть не вышло: база — из бэкапа $name, прежняя — в страховочном дампе $safety (averra.sh restore-dump $safety). API остановлен"
    RESTORE_RETURNING=false
    up_after_rollback
    restore_untouched_fail "$previous" 'медиатека не подменилась — прежние база и медиатека на месте' \
      "медиатека не подменилась — прежние база и медиатека на месте. Страховочный дамп: $safety (удалится со старыми бэкапами)"
  fi
  step 'Очищаю собранные сайты: API соберёт их заново из восстановленных базы и медиатеки'
  # Не запустились сервисы или не очистились сайты — откат, как у своей базы (restore_own)
  problem='API не поднялся на восстановленной базе'
  if ! clear_sites; then
    problem='собранные сайты не очистились, поэтому восстановление отменено'
  elif restore_api_up && wait_ready; then
    problem=''
  fi
  if [[ -n "$problem" ]]; then
    stop_for_rollback "restore-dump $safety --yes"
    restore_return_db "$safety" ||
      restore_fail true "$problem, а прежнюю базу вернуть не вышло: она в страховочном дампе, API остановлен" \
        "$problem, и прежнюю базу вернуть не вышло: база — из бэкапа $name, прежняя — в страховочном дампе $safety (averra.sh restore-dump $safety). Прежние картинки — в томе медиатеки, папка $MEDIA_BEFORE"
    # API не поднимаем — как у своей базы (restore_own)
    if ! unswap_media; then
      restore_fail false "$problem: база прежняя, а прежнюю медиатеку вернуть не вышло, API остановлен — нужен человек на сервере: averra.sh restore-dump" \
        "$problem. Прежняя база на месте, а прежнюю медиатеку вернуть не вышло: она в томе медиатеки, папка $MEDIA_BEFORE. API остановлен. Устраните причину и повторите возврат, он поднимет и API: $AVERRA_DIR/averra.sh restore-dump $safety --yes (база вернётся к минуте восстановления)"
    fi
    RESTORE_RETURNING=false
    RESTORE_KEEP_ASIDE=false
    clear_sites || true
    up_after_rollback
    restore_untouched_fail "$previous" "$problem — прежние база и медиатека на месте${SITES_PROBLEM:+; $SITES_PROBLEM}" \
      "$problem — прежние база и медиатека на месте. Страховочный дамп: $safety (удалится со старыми бэкапами).$(sites_note)"
  fi
  # Прежние данные не удаляются сразу: ошибку в выборе бэкапа можно исправить, пока не вышел срок
  # хранения бэкапов. Страховочный дамп остаётся в папке бэкапов, прежняя медиатека отходит в папку
  # с тем же временем; их удалит ночной бэкап (rotate_backups) через BACKUP_KEEP дней
  local kept_stamp="${safety##*/before-restore-}"
  kept_stamp="${kept_stamp%.dump}"
  write_kept_dumps
  RESTORE_SAFETY=''
  RESTORE_MEDIA_DUMP=''
  RESTORE_KEEP_ASIDE=false
  # Итог — раньше переноса прежней медиатеки, как у своей базы (restore_own)
  restore_mark ok true ||
    fail "данные восстановлены из $name, API работает, но без итога восстановление не закончено: бэкапы и обновления не пойдут. Освободите место на диске и закройте его: $AVERRA_DIR/averra.sh restore-dump --dismiss. Вернуть прежние данные — $AVERRA_DIR/averra.sh restore-dump $safety --yes"
  remember_installation again
  keep_media_before "$kept_stamp" ||
    say "Прежняя медиатека не отошла в папку со временем: она в томе медиатеки, папка $MEDIA_BEFORE (в бэкапы не попадает). Перенесите или удалите её, иначе следующее восстановление откажет"
  say "Готово: восстановлено из $name. Опубликованные сайты собираются заново из восстановленных базы и медиатеки — итог сборки на экране сайта в админке"
  say "Прежние данные сохранены на $(backup_keep 2>/dev/null || echo 7) дн. (срок хранения бэкапов): база — страховочный дамп $safety, медиатека — в томе медиатеки, папка ${MEDIA_KEPT_PREFIX}$kept_stamp. Как вернуть их — https://midhey.github.io/averra-cms/install/backups/#вернуть-прежние-данные"
}

# Оборванное восстановление — «оставить как есть»: итог in-progress иначе висел бы в «Состоянии»
# навсегда. Итог становится failed с этой причиной (неделю видно, как прочие неудачи), страховочный
# дамп из итога уходит в общий список страховочных дампов — его удалит срок хранения. База и
# медиатека не трогаются, API поднимается
restore_dismiss() {
  local restore db_restored=false
  restore="$(cat "$STATE_DIR/restore-last.json" 2>/dev/null || true)"
  # Неудача, после которой база осталась из бэкапа, — тоже: иначе из неё не было бы выхода
  [[ "$restore" == *'"result":"in-progress"'* ]] || restore_unfinished ||
    fail 'незаконченного восстановления нет: оставлять как есть нечего (averra.sh status)'
  if [[ "$restore" == *'"dbRestored":true'* ]]; then
    db_restored=true
    RESTORE_INCOMING="$(json_field "$restore" incomingSite)"
  fi
  RESTORE_KIND="$(json_field "$restore" kind)"
  RESTORE_SOURCE="$(json_field "$restore" source)"
  RESTORE_STARTED="$(json_field "$restore" startedAt)"
  RESTORE_SAFETY=''
  # Прежняя медиатека остаётся в $MEDIA_BEFORE: restore-dump её дампа вернёт и её
  RESTORE_MEDIA_DUMP="$(restore_media_dump_of "$restore")"
  [[ "$RESTORE_KIND" == backup || "$RESTORE_KIND" == dump ]] || RESTORE_KIND=backup
  [[ -n "$RESTORE_SOURCE" ]] || RESTORE_SOURCE='неизвестно'
  [[ -n "$RESTORE_STARTED" ]] || RESTORE_STARTED="$(now_iso)"
  stop_for_rollback "restore-dump --dismiss"
  # Подмена медиатеки дошла до конца, и база — точно из бэкапа: прежние картинки в $MEDIA_BEFORE к
  # оставленным базе и медиатеке не относятся, и с ними следующее восстановление не запустится —
  # удаляются. Подмена оборвана, база прежняя или её уже начали возвращать (returning) — не трогаем:
  # других экземпляров рабочих картинок может не быть. Оборвался restore-dump (kind dump) — тоже: база
  # уже из дампа, и прежние картинки — к ней
  RESTORE_KEEP_ASIDE=true
  [[ "$restore" != *'"returning":true'* ]] || RESTORE_RETURNING=true
  local media media_note=''
  media="$(media_swap_state)"
  if [[ "$media" == done && $db_restored == true && $RESTORE_RETURNING == false && "$RESTORE_KIND" == backup ]]; then
    if drop_media_before; then
      RESTORE_MEDIA_DUMP=''
      media_note=' Прежняя медиатека удалена: база и картинки — из бэкапа.'
    else
      media_note=" Прежнюю медиатеку удалить не вышло: она в томе медиатеки, папка $MEDIA_BEFORE — удалите её руками, иначе следующее восстановление не запустится."
    fi
  elif [[ "$media" != none ]]; then
    media_note=" Прежние картинки остались в томе медиатеки, папка $MEDIA_BEFORE: подмена медиатеки не дошла до конца или база прежняя, и они могут быть рабочими."
    [[ -z "$RESTORE_MEDIA_DUMP" ]] ||
      media_note+=" Вернуть их вместе с базой: $AVERRA_DIR/averra.sh restore-dump $AVERRA_DIR/backups/$RESTORE_MEDIA_DUMP --yes."
    media_note+=" Пока папка лежит, бэкапы и обновления не идут: в копию попала бы неполная медиатека. $(drop_before_hint)."
  fi
  # База уже из бэкапа (или дампа), а сайты могли собраться из прежней: обрыв мог прийти до очистки
  if [[ $db_restored == true || -e "$SITES_STALE" ]]; then
    clear_sites || true
  fi
  restore_state failed "$db_restored" "оборвалось; на сервере решено оставить базу как есть${SITES_PROBLEM:+; $SITES_PROBLEM}"
  write_kept_dumps
  compose up -d
  remember_installation again
  say "Оборванное восстановление закрыто: база оставлена как есть, API запущен.$media_note Страховочные дампы в папке backups удалятся вместе со старыми бэкапами.$(sites_note)"
}

# База не заменена — вернуть API, как было до команды
restore_dump_up() {
  if [[ $1 -eq 1 ]]; then
    compose up -d >/dev/null 2>&1 || true
  else
    say 'API не запускаю: он был остановлен ещё до этой команды'
  fi
}


# Вернуть во внешнюю базу дамп-файл (страховочный дамп прерванного восстановления или отката):
# тоже со своим страховочным дампом и одной транзакцией. Медиатека меняется, только если дамп —
# страховочный дамп оборванного восстановления: оно могло успеть подменить медиатеку, и прежняя
# (того же времени, что и дамп) возвращается из $MEDIA_BEFORE вместе с базой
cmd_restore_dump() {
  local file='' yes=0 answer safety dismiss=0 previous media_back=0 keep='' pair='' was_up=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --yes | -y) yes=1; shift ;;
      --dismiss) dismiss=1; shift ;;
      -*) fail "непонятный аргумент: $1" ;;
      *) file="$1"; shift ;;
    esac
  done
  db_external ||
    fail 'restore-dump — для внешней базы. У своей базы прежние данные лежат служебными базами, бэкап восстанавливает averra.sh restore'
  if [[ $dismiss -eq 1 ]]; then
    [[ -z "$file" ]] || fail 'restore-dump --dismiss — без файла: он оставляет базу как есть'
    take_lock
    check_external_site || fail 'завершение восстановления отложено'
    restore_dismiss
    return
  fi
  [[ -n "$file" ]] || fail 'нужен файл дампа: averra.sh restore-dump <файл.dump> (страховочные дампы — в папке backups)'
  [[ -f "$file" && -s "$file" ]] || fail "нет файла дампа $file"
  take_lock
  if [[ $yes -eq 0 ]]; then
    [[ -t 0 ]] || fail 'нет терминала для подтверждения: добавьте --yes'
    read -r -p "База заменится содержимым $file. Продолжить? [да/нет] " answer
    [[ "$answer" == 'да' ]] || fail 'отменено'
  fi
  # Страховочный дамп текущей базы и проверочная копия — рядом с рабочей: место — до изменений
  ensure_space backup || fail "мало места на диске, база не тронута: $SPACE_PROBLEM"
  # Итог прошлого восстановления читается до restore_begin: тот перепишет его своим
  previous="$(cat "$STATE_DIR/restore-last.json" 2>/dev/null || true)"
  if [[ -e "$UPDATE_RUN" ]]; then
    # Два журнала могли остаться от прежней версии. Разрешаем только возврат её дампа.
    local pending
    pending="$(restore_media_dump_of "$previous")"
    [[ -n "$pending" ]] || pending="$(json_field "$previous" safetyDump)"
    if ! restore_unfinished || [[ ! "$pending" =~ $KEPT_DUMP_RE || ! "$file" -ef "$BACKUP_DIR/$pending" ]]; then
      fail 'обновление не закончено: сначала доведите его (averra.sh update-resume)'
    fi
  fi
  restore_begin dump "$(basename -- "$file")"
  # Пара прежней медиатеки не теряется и тогда, когда грузят другой дамп
  pair="$(restore_media_dump_of "$previous")"
  RESTORE_MEDIA_DUMP="$pair"
  if [[ -n "$pair" && "$pair" == "$(basename -- "$file")" ]]; then
    media_back=1
    # Как у своей базы (restore_own_rollback_cmd)
    # Даже без отметки о запуске API его могли поднять руками после обрыва.
    if restore_keeps_aside "$previous" || [[ "$(media_swap_state)" != none ]]; then
      RESTORE_KEEP_ASIDE=true
      keep="$(stamp)"
    fi
  elif [[ -n "$pair" ]]; then
    # Прежняя медиатека остаётся отложенной, а API сейчас поднимется
    RESTORE_KEEP_ASIDE=true
  fi
  step 'Проверяю дамп во временном контейнере PostgreSQL'
  verify_dump "$file" '' '' ||
    restore_untouched_fail "$previous" 'дамп не восстановился во временный контейнер: база не тронута' \
      'дамп не восстановился во временный контейнер: база не тронута'
  check_external_site || fail 'восстановление остановлено до замены данных'
  # Не выйдет до замены базы — API запускается, только если работал: остановить его могло прошлое
  # восстановление, после которого прежняя медиатека ещё не на месте
  ! grep -qx api <<<"$(compose ps --status running --services 2>/dev/null)" || was_up=1
  restore_mark in-progress false || fail 'без записи об итоге база не заменяется: ничего не менялось'
  compose stop api ||
    restore_untouched_fail "$previous" 'API не остановился: база не тронута' 'API не остановился: база не тронута'
  safety="$(safety_dump_path before-restore)"
  if ! save_safety_dump "$safety"; then
    restore_dump_up $was_up
    restore_untouched_fail "$previous" 'страховочный дамп текущей базы не снялся: база не тронута' \
      'страховочный дамп текущей базы не снялся: база не тронута'
  fi
  RESTORE_SAFETY="$safety"
  if ! restore_mark in-progress false; then
    restore_dump_up $was_up
    restore_untouched_fail "$previous" 'имя страховочного дампа не записалось: база не тронута' \
      'без записи о страховочном дампе база не заменяется: ничего не менялось'
  fi
  say "Страховочный дамп текущей базы: $safety"
  if ! mark_sites_stale; then
    restore_dump_up $was_up
    restore_untouched_fail "$previous" 'не записалась отметка о пересборке сайтов: база не тронута' \
      'без отметки о пересборке сайтов база не заменяется: ничего не менялось'
  fi
  step 'Загружаю дамп в базу (одной транзакцией)'
  load_dump "$file" || {
    check_load_failure "$?" "$safety"
    restore_dump_up $was_up
    restore_untouched_fail "$previous" 'дамп не загрузился — транзакция откатилась, база прежняя' \
      "дамп не загрузился — транзакция откатилась, база прежняя. Страховочный дамп: $safety"
  }
  restore_state in-progress true
  if [[ $media_back -eq 1 ]]; then
    # API остановлен: медиатека и сайты возвращаются без него. Подмены не было — unswap_media
    # только уберёт распакованную медиатеку бэкапа
    step 'Возвращаю прежнюю медиатеку (оборванное восстановление могло её подменить)'
    if ! unswap_media "$keep"; then
      restore_fail true 'база возвращена из страховочного дампа, а прежнюю медиатеку вернуть не вышло, API остановлен — нужен человек на сервере: averra.sh restore-dump' \
        "база возвращена из $file, а прежнюю медиатеку вернуть не вышло: что не вернулось — в томе медиатеки, папка $MEDIA_BEFORE. Удалённого нет, API остановлен: устраните причину (место на диске) и повторите ту же команду, она поднимет и API"
    fi
    # Прежняя медиатека на месте: оборвётся дальше — повтор команды её уже не трогает
    RESTORE_MEDIA_DUMP=''
    RESTORE_KEEP_ASIDE=false
    restore_state in-progress true
  fi
  step 'Очищаю собранные сайты: API соберёт их заново из этой базы'
  clear_sites || true
  if ! compose up -d || ! wait_ready; then
    restore_fail true 'база заменена дампом, но API не поднялся: прежняя база — в страховочном дампе' \
      "база заменена дампом $file, но API не поднялся. Прежняя база — в страховочном дампе $safety. Лог: docker compose --project-directory $AVERRA_DIR logs api"
  fi
  # Медиатека бэкапа, распакованная прерванным восстановлением, больше не нужна. Прежняя рядом (дамп
  # не в паре с ней, подмена оборвана) — остаются обе, и пара не забывается: картинки ещё возвращать
  drop_media_stage
  if [[ $media_back -eq 0 && -n "$pair" ]]; then
    case "$(media_swap_state)" in
      none)
        RESTORE_MEDIA_DUMP=''
        RESTORE_KEEP_ASIDE=false
        ;;
      partial)
        say "Медиатека неполная: её подмену оборвало прошлое восстановление, прежние картинки — в томе медиатеки, папка $MEDIA_BEFORE. Пока она лежит, бэкапы и обновления не идут. Вернуть картинки вместе с их базой: $AVERRA_DIR/averra.sh restore-dump $BACKUP_DIR/$pair --yes. $(drop_before_hint)"
        ;;
    esac
  fi
  # Повтор после неудачи: API между ними работал, и принятое им есть только в страховочном дампе
  if [[ -n "$keep" ]]; then
    say "Данные, принятые после прошлой попытки, — в страховочном дампе $safety: он удалится со старыми бэкапами"
  else
    rm -f "$safety"
  fi
  write_kept_dumps
  RESTORE_SAFETY=''
  remember_installation again
  # База на месте, но на домене может остаться сайт из прежней: это не «готово»
  [[ -z "$SITES_PROBLEM" ]] ||
    restore_fail true "база заменена дампом, API работает, но $SITES_PROBLEM" \
      "база — из $file, API работает.$(sites_note)"
  restore_mark ok true ||
    fail "база — из $file, API работает, но без итога восстановление не закончено: бэкапы и обновления не пойдут. Освободите место на диске и закройте его: $AVERRA_DIR/averra.sh restore-dump --dismiss"
  say "Готово: база — из $file, API работает. Сам файл не удалён: он удалится вместе со старыми бэкапами"
}

# ── Обновление ─────────────────────────────────────────────────────────────────────────────
# Обновление идёт отдельным процессом, отвязанным от терминала и SSH (update-worker): обрыв SSH,
# Ctrl+C у студии или закрытый терминал не бросают установку на полпути. Команда update запускает
# его и показывает его лог (update.log), пока он не кончится; её код — его код. Ход обновления
# записан в отметке .update-run (с какой версии, на какую, шаг, бэкап, число миграций): если
# процесс всё же оборвался (перезагрузка, kill -9), следующий update сначала доводит прерванное —
# проверяет новую версию и либо заканчивает обновление, либо откатывает

run_get() { kv_get "$UPDATE_RUN" "$1"; }
run_set() { kv_set "$UPDATE_RUN" "$1" "$2"; }

update_state() {
  # update_state <итог> <база восстановлена> <причина> [<отложенная база>] [<страховочный дамп>];
  # с, на, начало и шаг — из отметки. Итог in-progress — обновление идёт, времени конца нет
  local finished=null
  [[ "$1" == in-progress ]] || finished="$(json_str "$(now_iso)")"
  write_state update-last.json "$(printf '{"from":%s,"to":%s,"startedAt":%s,"finishedAt":%s,"result":%s,"step":%s,"failedStep":%s,"dbRestored":%s,"keptDatabase":%s,"keptDump":%s,"error":%s}' \
    "$(json_str "$(run_get FROM)")" "$(json_str "$(run_get TO)")" "$(json_str "$(run_get STARTED)")" \
    "$finished" "$(json_str "$1")" "$(json_or_null "$(run_get STEP)")" \
    "$(json_or_null "$(run_get FAILED_STEP)")" "$2" "$(json_or_null "${4:-}")" \
    "$(json_or_null "${5:-}")" "$(json_or_null "$3")")"
}

# Шаг обновления для админки (схема UpdateStep в API): pull, backup, migrate, verify, rollback.
# Только показ хода: решения при обрыве принимает PHASE, её смысл не меняется. Сбой записи
# состояния обновление не останавливает
update_step() {
  { run_set STEP "$1" && update_state in-progress false ''; } || true
}

# Бэкап перед обновлением из отметки: его внешняя копия выгружается в самом конце
resume_backup() {
  local saved
  saved="$(run_get BACKUP_DONE)"
  [[ -n "$saved" ]] || return 1
  read -r -a BACKUP_DONE <<<"$saved"
}

# Итог: состояние для API, внешняя копия бэкапа перед обновлением, отметка снята. Оборвётся на
# выгрузке — следующий update доделает только её (шаг finishing)
update_finish() {
  # update_finish <итог> <база восстановлена> <причина> [<отложенная база>] [<страховочный дамп>]
  # Итог — раньше шага: обрыв между ними оставляет прежний шаг, и повтор просто проходит его заново,
  # а шаг finishing без итога значил бы «чем кончилось — неизвестно». Не записались (нет места) —
  # не беда: отметка снимается в конце finish_run
  run_set RESULT "$1" || true
  run_set PHASE finishing || true
  update_state "$@" || true
  finish_run "$1"
}

# Итог обновления, если обрыв пришёлся на его запись: по версии в .env и шагу. Прежний averra.sh
# писал шаг finishing раньше итога, а «Состояние» пишется после обоих — оно могло остаться «идёт
# обновление». Печатает итог
settle_finished() {
  local result db_restored=false
  result="$(run_get RESULT)"
  if [[ -n "$result" ]] &&
    ! grep -q '"result":"in-progress"' "$STATE_DIR/update-last.json" 2>/dev/null; then
    printf '%s' "$result"
    return
  fi
  if [[ -z "$result" ]]; then
    if [[ "$(env_get AVERRA_VERSION)" == "$(run_get TO)" ]]; then
      result=updated
    elif ! previous_works >&2; then
      result=rollback-failed
    elif [[ "$(run_get STEP)" == rollback ]]; then
      result=rolled-back
    else
      result=failed
    fi
  fi
  if [[ "$result" == updated ]]; then
    update_state updated false '' || true
  else
    [[ "$(run_get RESTORED)" != 1 ]] || db_restored=true
    update_state "$result" "$db_restored" 'процесс прервался, когда записывал итог: подробности — в update.log на сервере' \
      "$([[ $db_restored == false ]] || run_get KEPT)" "$([[ $db_restored == false ]] || run_get KEPT_DUMP)" || true
  fi
  printf '%s' "$result"
}

# Хвост обновления (update_finish и шаг finishing после обрыва). Отметка снимается последней:
# перезагрузка во время выгрузки копии не должна оставить службы прежней версии
finish_run() {
  if resume_backup; then finish_backup || true; fi
  if [[ "$1" == updated ]]; then
    prune_images
    # Уже новый averra.sh (complete_update положил его на место) ставит свои службы systemd, папки и
    # проверяет версию: так изменения в них доезжают без ручного шага. install-units — договор
    # между версиями: у будущих averra.sh она должна остаться. Замок обновления она не берёт
    step 'Новый averra.sh ставит свои службы systemd и проверяет версию'
    "$BASH" "$AVERRA_DIR/averra.sh" install-units ||
      say "Службы systemd новой версии не встали — обновление при этом прошло. Повторите: $AVERRA_DIR/averra.sh install-units"
  fi
  rm -f "$UPDATE_RUN"
}

# Папки новой версии ставит её averra.sh (команда ensure-dirs) до её запуска. Копия — рядом с
# прежним, в папке установки: так новый скрипт видит свою папку установки. Без ensure-dirs (у
# новой версии её нет) или при сбое — предупреждение: прежние папки уже на месте
next_ensure_dirs() {
  local next="$1" copy="$AVERRA_DIR/.averra-next.sh"
  [[ -s "$next/averra.sh" ]] || return 0
  if ! install -m 700 "$next/averra.sh" "$copy" || ! "$BASH" "$copy" ensure-dirs; then
    say 'averra.sh новой версии не подготовил свои папки (ensure-dirs) — оставлены прежние'
  fi
  rm -f "$copy"
}

# Файлы новой версии и копия прежнего compose.yaml готовятся рядом с рабочими, пока прежняя версия
# ещё работает, и встают на место переименованием: оно не требует места на диске и не бывает
# наполовину. Запись прямо поверх рабочего compose.yaml при полном диске оставила бы установку без
# него и с остановленным API
COMPOSE_NEXT="$AVERRA_DIR/compose.yaml.next"
COMPOSE_PREV="$AVERRA_DIR/compose.yaml.prev"
SCRIPT_NEXT="$AVERRA_DIR/averra.sh.new"

# place_copy <откуда> <куда> <права> — целая копия или никакой
place_copy() {
  if install -m "$3" "$1" "$2.tmp" && cmp -s "$1" "$2.tmp" && mv -f "$2.tmp" "$2"; then return 0; fi
  rm -f "$2.tmp"
  return 1
}

prepare_next() {
  local next="$1"
  place_copy "$next/compose.yaml" "$COMPOSE_NEXT" 644 &&
    place_copy "$next/averra.sh" "$SCRIPT_NEXT" 700 &&
    place_copy "$AVERRA_DIR/compose.yaml" "$COMPOSE_PREV" 644 &&
    run_set PREV_SAVED 1
}

drop_next() {
  rm -rf "$AVERRA_DIR/.next"
  rm -f "$COMPOSE_NEXT" "$SCRIPT_NEXT"
}

# Образы прошлых версий: на диске остаются текущая и прежняя (её берёт откат). Версия — это
# ~0,8 ГБ, а диск у VPS маленький: без чистки он заполнялся бы с каждым обновлением. Удалённое
# при нужде скачается снова, поэтому сбой чистки обновление не портит
prune_images() {
  local current previous api web voice repo tag old=()
  current="$(env_get AVERRA_VERSION)"
  previous="$(env_get AVERRA_PREVIOUS_VERSION)"
  api="$(env_get AVERRA_API_IMAGE)"
  web="$(env_get AVERRA_WEB_IMAGE)"
  voice="$(env_get AVERRA_VOICE_IMAGE)"
  [[ -n "$current" ]] || return 0
  for repo in "${api:-ghcr.io/midhey/averra-api}" "${web:-ghcr.io/midhey/averra-web}" \
    "${voice:-ghcr.io/midhey/averra-voice}"; do
    while read -r tag; do
      [[ -n "$tag" && "$tag" != '<none>' && "$tag" != "$current" && "$tag" != "$previous" ]] &&
        old+=("$repo:$tag")
    done < <(docker images --format '{{.Tag}}' "$repo" 2>/dev/null || true)
  done
  [[ ${#old[@]} -gt 0 ]] || return 0
  if docker rmi "${old[@]}" >/dev/null 2>&1; then
    say "Удалены образы прошлых версий: ${old[*]}"
  else
    say "Образы прошлых версий удалились не все (${old[*]}): место освободится при следующем обновлении"
  fi
}

# Новая версия прошла проверку: новый averra.sh на место. Этот процесс дальше читает себя из
# прежнего файла (mv подменяет имя, открытый файл остаётся прежним), а службы ставит уже новый
# (finish_run)
complete_update() {
  local next="$AVERRA_DIR/.next"
  if [[ -s "$next/averra.sh" ]]; then
    # Готовая копия лежит с начала обновления (prepare_next). Нет её — обновление начинал averra.sh
    # прежней версии
    if ! { cmp -s "$next/averra.sh" "$SCRIPT_NEXT" || place_copy "$next/averra.sh" "$SCRIPT_NEXT" 700; } ||
      ! mv -f "$SCRIPT_NEXT" "$AVERRA_DIR/averra.sh"; then
      say "averra.sh новой версии не записался (есть ли место на диске?): оставлен прежний. Взять новый: docker run --rm --entrypoint cat <образ API>:$(run_get TO) /app/deploy/averra.sh"
    fi
  else
    say 'averra.sh новой версии не нашёлся (.next): оставлен прежний'
  fi
  drop_next
  say "Готово: версия $(run_get TO). Бэкап перед обновлением — $(run_get BACKUP)"
  update_finish updated false ''
  # Сайт и админка работают и без озвучки: обновление удалось, но промолчать нельзя — уроки остались
  # бы без новых записей. После итога: первая фраза новой версии может писаться минуты
  if voice_enabled && grep -q AVERRA_VOICE_IMAGE "$AVERRA_DIR/compose.yaml" && ! voice_check; then
    say "Внимание: озвучка на сервере включена, но пробная фраза не записалась (причина выше). На сайт и админку это не влияет, новые фразы уроков не записываются. Лог: docker compose --project-directory $AVERRA_DIR logs voice; проверить ещё раз — $AVERRA_DIR/averra.sh voice on"
  fi
}

# База не ответила: восстанавливать её или нет — неизвестно. Это не итог отката: отметка .update-run
# остаётся, и повтор update (или служба averra-update-resume при старте сервера) доводит его. API до
# решения о базе не запускается: принятое им ушло бы при повторе в отложенную базу
postpone_rollback() {
  # postpone_rollback [started|locked|site] — started: прежний API уже запущен и заработает, как ответит
  # база; locked: база отвечает, но её таблицу так и не отдал другой сеанс
  local now='админка и приём заявок пока не работают' reason='база не ответила'
  local why="база не ответила за $DB_TIMEOUT с" when='Когда база заработает'
  case "${1:-}" in
    started) now="прежняя версия $(run_get FROM) запущена и ждёт базу, до её ответа админка и приём заявок не работают" ;;
    site)
      reason="$SITE_PROBLEM"
      why="$reason"
      when='Проверьте адрес базы и .installation-id на сервере'
      ;;
    locked)
      reason='таблицу базы держит другой сеанс'
      why="$reason PostgreSQL"
      when='Когда он закончится (кто держит — pg_stat_activity и pg_locks)'
      ;;
  esac
  update_state in-progress "${db_restored:-false}" "$reason: откат не закончен"
  printf 'Ошибка: %s — откат не закончен, %s. %s, повторите: %s/averra.sh update --version %s (сначала доведёт откат)\n' "$why" "$now" "$when" "$AVERRA_DIR" "$(run_get TO)" >&2
  exit 3
}

# На диск не пишется то, без чего откат нельзя ни продолжить, ни повторить (версия в .env, имя
# отложенной базы): как и с молчащей базой, это не итог — отметка остаётся, повтор доводит откат
rollback_blocked() {
  update_state in-progress "${db_restored:-false}" 'файлы установки не записались: откат не закончен (есть ли место на диске?)' || true
  printf 'Ошибка: %s — откат не закончен, админка и приём заявок пока не работают. Освободите место на диске и повторите: %s/averra.sh update --version %s (сначала доведёт откат)\n' "$1" "$AVERRA_DIR" "$(run_get TO)" >&2
  exit 3
}

# Шаг восстановления не прошёл, но виновата могла быть связь с базой, пропавшая на минуту: дождаться
# базы и повторить. Код 1 — база отвечает, а попытки кончились: дело не в связи
ROLLBACK_ATTEMPTS=3
rollback_retry() {
  local attempt="$1"
  wait_db_number db_exists averra >/dev/null || postpone_rollback
  ((attempt < ROLLBACK_ATTEMPTS)) || return 1
  say "База отвечает — повторяю восстановление (попытка $((attempt + 1)) из $ROLLBACK_ATTEMPTS)"
}

# Откат на прежние .env и compose.yaml; база — из бэкапа, если миграции новой версии прошли.
# Рабочая база при этом не удаляется: новая версия могла успеть принять заявки. Выходит из
# процесса: 1 — откат удался, 2 — нет (нужен человек), 3 — не закончен: база не ответила или на
# диске нет места. ROLLBACK_REASON — новая версия даже не запускалась: её файлы не встали на место
ROLLBACK_REASON=''

rollback_update() {
  local from to backup before after kept kept_dump='' db_restored=false
  from="$(run_get FROM)"
  to="$(run_get TO)"
  backup="$(run_get BACKUP)"
  before="$(run_get BEFORE)"
  kept="$(run_get KEPT)"
  [[ "$(run_get RESTORED)" != 1 ]] || db_restored=true
  # На каком шаге новая версия не прошла (запуск и миграции или проверка) — для админки. Повтор
  # отката (обрыв посреди него) шаг не переписывает
  # Ни то, ни другое решений не меняет: не записалось (нет места) — откат идёт дальше. Шаг switch с
  # прежней версией в .env повтор тоже разберёт как откат
  [[ -n "$(run_get FAILED_STEP)" || "$(run_get STEP)" == rollback ]] ||
    run_set FAILED_STEP "$(run_get STEP)" || true
  run_set PHASE rollback || true
  update_step rollback
  if [[ -n "$ROLLBACK_REASON" ]]; then
    step "Не переключилось на $to ($ROLLBACK_REASON) — откатываю на $from"
  else
    step "Версия $to не прошла проверку (API или Caddy не работают) — откатываю на $from"
  fi
  # Сначала остановить новый API: пока он перезапускается по кругу, он может применить миграции
  # сразу после подсчёта, и прежний образ встал бы на новую схему без восстановления базы
  stop_for_rollback update-resume
  [[ "$(env_get AVERRA_VERSION)" == "$from" ]] || env_set AVERRA_VERSION "$from" ||
    rollback_blocked 'прежняя версия не записалась в .env'
  # compose.yaml.prev — только копия этого обновления (PREV_SAVED): файл от прошлого обновления
  # вернул бы конфигурацию позапрошлой версии. Переименованием: место на диске для него не нужно.
  # Файла уже нет — прошлая попытка отката его вернула
  [[ "$(run_get PREV_SAVED)" != 1 || ! -f "$COMPOSE_PREV" ]] ||
    mv -f "$COMPOSE_PREV" "$AVERRA_DIR/compose.yaml" ||
    rollback_blocked 'прежний compose.yaml не встал на место'
  if db_external; then rollback_external_db; else rollback_own_db; fi
  [[ "$db_restored" == true ]] || { kept=''; kept_dump=''; }
  drop_next
  # Готовность не наступает и из-за молчащей базы: дождаться её и проверить ещё раз
  if previous_works || { wait_db_number db_exists averra >/dev/null || postpone_rollback started; previous_works; }; then
    update_finish rolled-back "$db_restored" "${ROLLBACK_REASON:-версия $to не прошла проверку готовности}" "$kept" "$kept_dump"
    if [[ -n "$ROLLBACK_REASON" ]]; then
      printf 'Ошибка: %s Работает прежняя версия %s\n' "$ROLLBACK_REASON" "$from" >&2
    else
      printf 'Ошибка: обновление до %s не прошло проверку — работает прежняя версия %s. Лог новой версии: docker compose logs api caddy\n' "$to" "$from" >&2
    fi
    exit 1
  fi
  db_answers || postpone_rollback started
  update_finish rollback-failed "$db_restored" 'прежняя версия тоже не прошла проверку готовности' "$kept" "$kept_dump"
  printf 'Ошибка: откат не удался — прежняя версия %s не отвечает. Бэкап перед обновлением: %s. Лог: docker compose --project-directory %s logs api\n' "$from" "$backup" "$AVERRA_DIR" >&2
  exit 2
}

previous_works() { compose up -d && wait_ready && services_running; }

# Откат своей базы (часть rollback_update, её переменные). Повторяемо: прошлый откат или прошлая
# попытка могли оборваться посреди восстановления, поэтому каждая начинает с того, какие базы есть
rollback_own_db() {
  local attempt code kept_exists working_exists
  for ((attempt = 1; ; attempt++)); do
    kept_exists=0
    if [[ -n "$kept" ]]; then
      kept_exists="$(wait_db_number db_exists "$kept")" || postpone_rollback
    fi
    # Отложенная база есть — значит, первое переименование (averra → kept) прошло
    if [[ "$kept_exists" == 1 ]]; then
      working_exists="$(wait_db_number db_exists averra)" || postpone_rollback
      if [[ "$working_exists" != 0 ]]; then
        # Прошли оба переименования: база уже из бэкапа, прежняя — в kept
        break
      fi
      # Оборвался между переименованиями: рабочая база — под именем kept. Сначала вернуть её, потом
      # восстановление заново
      say "Прошлый откат оборвался между переименованиями баз: возвращаю рабочую базу $kept на место"
      if ! psql_value postgres "ALTER DATABASE $kept RENAME TO averra" >/dev/null; then
        if rollback_retry "$attempt"; then continue; fi
        update_finish rollback-failed "$db_restored" 'база не восстановилась из бэкапа, рабочая база не на своём месте' "$kept"
        printf "Ошибка: откат не удался — базы averra нет, рабочая лежит под именем %s. Верните её: docker compose --project-directory %s exec postgres psql -U averra -d postgres -c 'ALTER DATABASE %s RENAME TO averra'. Пока базы averra нет, срок хранения бэкапов её не удалит. Бэкап: %s\n" "$kept" "$AVERRA_DIR" "$kept" "$BACKUP_DIR/$backup" >&2
        exit 2
      fi
    fi
    [[ "$db_restored" != true ]] || return 0
    after="$(wait_db_number count_migrations averra)" || postpone_rollback
    [[ ! "$before" =~ ^[0-9]+$ || "$after" != "$before" ]] || return 0
    if [[ -z "$kept" ]]; then
      kept="${ROLLED_BACK_PREFIX}$(date -u +%Y%m%d_%H%M%S)"
      run_set KEPT "$kept" || rollback_blocked 'имя отложенной базы не записалось в отметку обновления'
    fi
    say "Миграции новой версии успели примениться ($before → $after): восстанавливаю базу из $backup"
    code=0
    restore_database "$BACKUP_DIR/$backup" "$kept" || code=$?
    [[ $code -ne 0 ]] || break
    if rollback_retry "$attempt"; then continue; fi
    drop_next
    if [[ $code -eq 2 ]]; then
      update_finish rollback-failed "$db_restored" 'база не восстановилась из бэкапа, рабочая база не на своём месте' "$kept"
      printf 'Ошибка: откат не удался — рабочая база под именем %s, верните её (команда выше); пока базы averra нет, срок хранения бэкапов её не удалит. Бэкап: %s\n' "$kept" "$BACKUP_DIR/$backup" >&2
    else
      update_finish rollback-failed "$db_restored" 'база не восстановилась из бэкапа перед обновлением'
      printf 'Ошибка: откат не удался — база не восстановилась. Бэкап: %s. Восстановите руками: averra.sh restore %s\n' "$BACKUP_DIR/$backup" "$backup" >&2
    fi
    exit 2
  done
  db_restored=true
  # Не записалось — повтор увидит обе базы и поймёт сам
  run_set RESTORED 1 || true
  say "Данные, которые новая версия успела принять после бэкапа $backup (заявки, правки), — в базе $kept. Она удалится вместе со старыми бэкапами (BACKUP_KEEP дней); посмотреть: docker compose --project-directory $AVERRA_DIR exec postgres psql -U averra -d $kept"
}

# Откат внешней базы (часть rollback_update, её переменные): миграции новой версии прошли — база
# возвращается из бэкапа перед обновлением в ту же базу одной транзакцией. Перед этим снимается
# страховочный дамп (данные, принятые новой версией после бэкапа). Повторяемо: оборвался прошлый
# откат — транзакция откатилась (база на новой схеме) или уже прошла (миграций снова before)
rollback_external_db() {
  local attempt=1 load_code
  kept_dump="$(run_get KEPT_DUMP)"
  [[ "$(run_get RESTORED)" != 1 ]] || db_restored=true
  [[ "$db_restored" != true ]] || return 0
  after="$(wait_db_number count_migrations averra)" || postpone_rollback
  if [[ -n "$kept_dump" && -s "$BACKUP_DIR/$kept_dump" &&
    "$before" =~ ^[0-9]+$ && "$after" == "$before" ]]; then
    # Страховочный дамп снят при миграциях новой версии, а сейчас их снова прежнее число: загрузка
    # бэкапа прошла, обрыв был после неё
    db_restored=true
    run_set RESTORED 1 || true
    return 0
  fi
  [[ ! "$before" =~ ^[0-9]+$ || "$after" != "$before" ]] || return 0
  check_external_site || {
    [[ $? -ne 2 ]] || postpone_rollback
    postpone_rollback site
  }
  if [[ -z "$kept_dump" ]]; then
    kept_dump="$(basename -- "$(safety_dump_path rolled-back)")"
    run_set KEPT_DUMP "$kept_dump" || rollback_blocked 'имя страховочного дампа не записалось в отметку обновления'
  fi
  say "Миграции новой версии успели примениться ($before → $after): восстанавливаю базу из $backup в ту же базу одной транзакцией"
  until [[ -s "$BACKUP_DIR/$kept_dump" ]] || save_safety_dump "$BACKUP_DIR/$kept_dump"; do
    if rollback_retry "$attempt"; then
      attempt=$((attempt + 1))
      continue
    fi
    [[ $DB_LOCKED -eq 0 ]] || postpone_rollback locked
    drop_next
    update_finish rollback-failed false 'не снялся страховочный дамп базы: она не восстановлена из бэкапа'
    printf 'Ошибка: откат не удался — не снялся страховочный дамп текущей базы (база не ответила?), поэтому база не восстанавливалась из бэкапа и осталась на миграциях новой версии. Бэкап: %s. Когда база ответит: averra.sh restore %s\n' "$BACKUP_DIR/$backup" "$backup" >&2
    exit 2
  done
  say "Данные, которые новая версия успела принять после бэкапа $backup (заявки, правки), — в страховочном дампе $BACKUP_DIR/$kept_dump. Он удалится вместе со старыми бэкапами (BACKUP_KEEP дней). Оборвётся откат — повтор averra.sh update доведёт откат; вернуть базу из дампа руками: averra.sh restore-dump $BACKUP_DIR/$kept_dump --yes"
  # Повтор безопасен и после загрузки, ответ на которую потерялся: она заменяет базу целиком
  until load_dump "$BACKUP_DIR/$backup/db.dump"; do
    load_code=$?
    if rollback_retry "$attempt"; then
      attempt=$((attempt + 1))
      continue
    fi
    [[ $DB_LOCKED -eq 0 ]] || postpone_rollback locked
    [[ $load_code -eq 3 ]] || postpone_rollback
    drop_next
    update_finish rollback-failed false 'база не восстановилась из бэкапа перед обновлением (транзакция откатилась)' '' "$kept_dump"
    printf 'Ошибка: откат не удался — база не восстановилась из бэкапа: транзакция откатилась, база на миграциях новой версии. Бэкап: %s. Восстановите руками: averra.sh restore %s\n' "$BACKUP_DIR/$backup" "$backup" >&2
    exit 2
  done
  db_restored=true
  run_set RESTORED 1 || true
}

# Прошлое обновление оборвалось (есть отметка, а процесса нет — замок наш): довести его до конца.
# Возврат — можно продолжать; откат выходит из процесса сам
recover_update() {
  local phase from to result
  if restore_unfinished; then
    REQUEST_NOTE="$RESTORE_PROBLEM"
    printf 'Обновление не продолжено: %s. %s\n' "$RESTORE_PROBLEM" "$RESTORE_HINT" >&2
    exit 3
  fi
  phase="$(run_get PHASE)"
  from="$(run_get FROM)"
  to="$(run_get TO)"
  [[ "$from" =~ $VERSION_RE && "$to" =~ $VERSION_RE ]] || fail "непонятная отметка $UPDATE_RUN: нет версий обновления"
  step "Прошлое обновление $from → $to не завершилось (шаг «$phase»): довожу его до конца"
  case "$phase" in
    prepare | backup)
      # .env и compose.yaml ещё прежние; API мог остаться остановленным на время бэкапа
      drop_next
      if compose up -d && wait_ready && services_running; then
        say "Работает прежняя версия $from, ничего не менялось"
        update_finish failed false 'обновление прервалось до запуска новой версии'
      else
        update_finish rollback-failed false 'обновление прервалось, и прежняя версия не поднялась'
        printf 'Ошибка: прежняя версия %s не отвечает. Лог: docker compose --project-directory %s logs api\n' "$from" "$AVERRA_DIR" >&2
        exit 2
      fi
      ;;
    switch)
      # В .env ещё прежняя версия — оборвалось до её смены (compose.yaml мог стать новым): то, что
      # поднимется, — не новая версия, и «проверка» её ничего не значит. Тогда откат
      if [[ "$(env_get AVERRA_VERSION)" == "$to" ]] && compose up -d && wait_ready && services_running; then
        say "Версия $to работает и проходит проверку — заканчиваю обновление"
        complete_update
      else
        rollback_update
      fi
      ;;
    rollback) rollback_update ;;
    finishing)
      result="$(settle_finished)"
      finish_run "$result"
      case "$result" in
        rolled-back) fail "прошлое обновление до $to откатилось на $from: повторите, когда причина будет устранена" ;;
        rollback-failed)
          printf 'Ошибка: у прошлого обновления до %s откат не удался — нужен человек (averra.sh status)\n' "$to" >&2
          exit 2
          ;;
      esac
      ;;
    *) fail "непонятная отметка $UPDATE_RUN (шаг «$phase»): разберитесь руками" ;;
  esac
}

# Само обновление (в процессе update-worker, под замком)
update_run() {
  local target="$1" current api_image next before
  if [[ -f "$UPDATE_RUN" ]]; then
    # Кончится откатом — процесс выйдет, и отказ по заявке скажет почему
    REQUEST_NOTE='сначала пришлось довести прерванное прошлое обновление, и оно кончилось откатом (итог — на экране состояния): заявка не выполнена'
    recover_update
    REQUEST_NOTE=''
  fi
  current="$(env_get AVERRA_VERSION)"
  [[ -n "$current" ]] || fail "в $ENV_FILE нет AVERRA_VERSION: это папка установки?"
  if [[ "$current" == "$target" ]]; then
    say "Уже версия $target"
    REQUEST_NOTE="версия $target уже стоит: до неё довелось прерванное прошлое обновление"
    return 0
  fi
  if restore_unfinished; then
    REQUEST_NOTE="$RESTORE_PROBLEM"
    fail "обновление не начато, ничего не менялось: $RESTORE_PROBLEM. $RESTORE_HINT"
  fi
  check_external_site || fail 'обновление не начато'
  local tmp
  tmp="$(umask 077 && mktemp "$UPDATE_RUN.XXXXXX")" || fail 'отметка обновления не записалась'
  if ! printf 'FROM=%s\nTO=%s\nSTARTED=%s\nPHASE=prepare\nSTEP=pull\n' \
    "$current" "$target" "$(now_iso)" >"$tmp" || ! mv -f "$tmp" "$UPDATE_RUN"; then
    rm -f "$tmp"
    fail 'отметка обновления не записалась'
  fi
  RUN_STARTED=1
  update_state in-progress false ''
  api_image="$(env_get AVERRA_API_IMAGE)"
  [[ -n "$api_image" ]] || api_image='ghcr.io/midhey/averra-api'

  if ! ensure_space update; then
    update_finish failed false "мало места на диске: $SPACE_PROBLEM"
    fail "мало места на диске, ничего не менялось: $SPACE_PROBLEM"
  fi

  # 1. Образы новой версии — пока всё работает. Не скачались — ничего не менялось
  step "Скачиваю образы $target"
  if ! AVERRA_VERSION="$target" compose pull api caddy; then
    update_finish failed false 'образы новой версии не скачались'
    fail 'образы не скачались, ничего не менялось'
  fi

  # 2. Конфигурация установки той же версии: compose.yaml и этот скрипт лежат в образе API
  next="$AVERRA_DIR/.next"
  rm -rf "$next"
  (umask 077 && mkdir -p "$next")
  # Внешняя база — свой файл Compose без сервиса postgres (в папке установки он — compose.yaml)
  local compose_source=compose.yaml
  ! db_external || compose_source=compose.external.yaml
  if ! docker run --rm --entrypoint cat "$api_image:$target" "/app/deploy/$compose_source" >"$next/compose.yaml" ||
    ! docker run --rm --entrypoint cat "$api_image:$target" /app/deploy/averra.sh >"$next/averra.sh" ||
    [[ ! -s "$next/compose.yaml" || ! -s "$next/averra.sh" ]]; then
    drop_next
    update_finish failed false "в образе нет $compose_source или averra.sh"
    fail "не удалось взять $compose_source и averra.sh из образа новой версии, ничего не менялось"
  fi
  # Остальные образы — по compose.yaml новой версии, тоже пока всё работает: в ней может смениться
  # тег postgres или появиться сервис, и без этого они качались бы уже после остановки API, в окне
  # простоя, а сбой сети превратился бы в откат. api и caddy уже скачаны — повтор их не тянет
  local next_compose=(-f "$next/compose.yaml")
  [[ ! -f "$AVERRA_DIR/compose.override.yaml" ]] || next_compose+=(-f "$AVERRA_DIR/compose.override.yaml")
  if ! AVERRA_VERSION="$target" compose "${next_compose[@]}" pull; then
    drop_next
    update_finish failed false 'образы новой версии не скачались'
    fail 'образы новой версии не скачались, ничего не менялось'
  fi
  # Всё, что понадобится для переключения и для возврата, — на диске до остановки API
  if ! prepare_next "$next"; then
    drop_next
    update_finish failed false 'файлы новой версии не записались: нет места на диске?'
    fail 'файлы новой версии не записались (есть ли место на диске?), ничего не менялось'
  fi

  # 3. API останавливается до бэкапа: с этой минуты заявки и правки не принимаются, и бэкап —
  # последнее состояние базы. Иначе всё, что прежний API принял между дампом и запуском новой
  # версии, пропало бы при откате с восстановлением базы. Бэкап с проверкой; внешняя копия —
  # после обновления, чтобы не держать сервис остановленным на время выгрузки
  run_set PHASE backup
  update_step backup
  step 'Останавливаю API на время бэкапа: сайт открыт, админка и приём заявок — нет'
  if ! compose stop api; then
    drop_next
    compose up -d api >/dev/null 2>&1 || true
    update_finish failed false 'API не остановился перед бэкапом'
    fail 'API не остановился перед бэкапом, ничего не менялось'
  fi
  if ! probe "$DB_PROBE_LIMIT" do_backup pre-update 1; then
    drop_next
    compose up -d api || true
    wait_ready || true
    update_finish failed false 'бэкап перед обновлением не удался'
    fail 'бэкап перед обновлением не удался, ничего не менялось: прежняя версия снова запущена'
  fi
  # API стоит: не записалась отметка (место съел бэкап) — вернуть прежнюю версию, а не выйти с
  # остановленным API. Без бэкапа и числа миграций в отметке откатывать было бы не на что
  before="$(probe "$DB_PROBE_LIMIT" count_migrations averra 2>/dev/null || true)"
  if ! run_set BACKUP "$BACKUP_NAME" || ! run_set BACKUP_DONE "${BACKUP_DONE[*]}" ||
    ! run_set BEFORE "$before" || ! run_set PHASE switch; then
    drop_next
    compose up -d api || true
    wait_ready || true
    update_finish failed false 'отметка обновления не записалась: нет места на диске?'
    fail 'отметка обновления не записалась (есть ли место на диске?), ничего не менялось: прежняя версия снова запущена'
  fi

  # 4. Новая версия: .env и compose.yaml, API применит миграции при старте. Копия прежнего
  # compose.yaml лежит рядом с начала обновления (prepare_next, PREV_SAVED): откат берёт только её
  update_step migrate
  step "Запускаю $target"
  # Версия без озвучки про сервис voice не знает, и compose up оставил бы его контейнер работать:
  # убрать, пока compose.yaml прежний. COMPOSE_PROFILES не меняется — откат и следующая версия с
  # озвучкой поднимут его сами
  if voice_enabled && ! grep -q AVERRA_VOICE_IMAGE "$next/compose.yaml"; then
    compose --profile voice rm -sf voice ||
      say 'Контейнер озвучки не удалился (причина выше): уберите его вручную, docker ps и docker rm -f'
  fi
  # Не переключилось — тот же откат, что и у неподнявшейся версии: он вернёт прежние файлы
  if ! mv -f "$COMPOSE_NEXT" "$AVERRA_DIR/compose.yaml" ||
    ! env_set AVERRA_PREVIOUS_VERSION "$current" || ! env_set AVERRA_VERSION "$target"; then
    ROLLBACK_REASON="файлы версии $target не записались: нет места на диске?"
    rollback_update
  fi
  # Папки, которые монтирует compose.yaml новой версии, — до её запуска: иначе Docker создал бы
  # их сам от root, и API в них не писал бы. Знает их только новый averra.sh: его команда
  # ensure-dirs (договор между версиями, как install-units) — из папки установки, а не из .next:
  # папку установки скрипт берёт по своему месту
  ensure_dirs || true
  next_ensure_dirs "$next"
  # 5. Готов — админка новой версии (Caddy) и остальное по новому compose.yaml. Проверяются
  # и API, и Caddy: Caddy с ошибкой в конфигурации положил бы сайт при «удачном» обновлении.
  # API готов — значит, миграции прошли: дальше шаг «проверка»
  if compose up -d api && wait_ready && update_step verify && compose up -d && wait_ready &&
    services_running; then
    complete_update
    return 0
  fi
  # 6. Не готов — откат
  rollback_update
}

# Процесс обновления по заявке: время заявки и версия. Процесс, который так и не начал своё
# обновление (RUN_STARTED), — например, прерванное прошлое кончилось откатом, — пишет на выходе
# отказ по заявке: иначе админка до срока показывала бы «сервер запускает обновление»
REQUESTED_AT=''
REQUESTED_VERSION=''
REQUEST_NOTE=''
RUN_STARTED=0
# Сколько доведение после перезагрузки ждёт замок, секунд
RESUME_LOCK_WAIT="${AVERRA_RESUME_LOCK_WAIT:-1800}"

# Процесс обновления, отвязанный от терминала: вывод — в update.log, итог — код в .update-exit.
# --resume — только довести прерванное обновление (после перезагрузки сервера), нового не начинать
cmd_update_worker() {
  local resume=0
  if [[ $# -eq 1 && "$1" == --resume ]]; then
    resume=1
  else
    [[ ($# -eq 2 || $# -eq 4) && "$1" == --version && "$2" =~ $VERSION_RE ]] ||
      fail 'update-worker --version <версия> [--request <время заявки>] | --resume'
    if [[ $# -eq 4 ]]; then
      [[ "$3" == --request && "$4" =~ $REQUESTED_AT_RE ]] || fail 'update-worker: --request <время заявки>'
      REQUESTED_AT="$4"
      REQUESTED_VERSION="$2"
    fi
  fi
  # Терминала у процесса нет, но и случайный HUP или закрытый канал его не остановят
  trap '' HUP PIPE
  exec 9>"$LOCK_FILE"
  # Доведение после перезагрузки ждёт замок (бэкап, запущенный руками, кончится сам): уйти ни с чем
  # значило бы оставить API остановленным до SSH. Код 3 — замок так и не дали
  if [[ $resume -eq 1 ]] && ! flock -w "$RESUME_LOCK_WAIT" 9; then
    printf 'Ошибка: замок .averra.lock занят дольше %s с — прерванное обновление не доведено\n' "$RESUME_LOCK_WAIT" >&2
    exit 3
  fi
  if [[ $resume -ne 1 ]] && ! flock -n 9; then
    # Между проверкой заявки и этой минутой замок взял другой (ночной бэкап): админка должна
    # узнать, что заявка не выполнена, а не ждать «запускается» до срока
    [[ -z "$REQUESTED_AT" ]] ||
      request_state rejected "$REQUESTED_VERSION" "$REQUESTED_AT" 'сервер был занят бэкапом или восстановлением: заявка не выполнена, отправьте её снова через несколько минут'
    fail 'уже идёт бэкап, восстановление или обновление (замок .averra.lock). Подождите'
  fi
  # Номер и итог пишет только процесс, взявший замок: второй, одновременный, не затирает их
  printf '%s\n' "$$" >"$UPDATE_PID"
  trap 'update_exit $?' EXIT
  if [[ $resume -eq 1 ]]; then
    if [[ -f "$UPDATE_RUN" ]]; then
      recover_update
    else
      say 'Прерванного обновления нет'
    fi
    return 0
  fi
  update_run "$2"
}

update_exit() {
  if [[ -n "$REQUESTED_AT" && $RUN_STARTED -ne 1 ]]; then
    request_state rejected "$REQUESTED_VERSION" "$REQUESTED_AT" "${REQUEST_NOTE:-обновление не началось, причина — в update.log на сервере: сообщите студии}" || true
  fi
  printf '%s\n' "$1" >"$UPDATE_EXIT.tmp" && mv -f "$UPDATE_EXIT.tmp" "$UPDATE_EXIT"
}

# Обновление после перезагрузки или kill: служба averra-update-resume при старте сервера (есть
# отметка .update-run) доводит прерванное — иначе API, остановленный на время бэкапа, так и лежал
# бы, а у владельца нет SSH. Тот же процесс обновления под замком, вывод — в update.log
cmd_update_resume() {
  [[ $# -eq 0 ]] || fail "непонятный аргумент: $1"
  [[ -f "$UPDATE_RUN" ]] || return 0
  if update_worker_pid >/dev/null; then
    say 'Обновление уже идёт'
    return 0
  fi
  rotate_update_log
  (umask 077 && printf '\n==== %s update-resume: довожу прерванное обновление ====\n' "$(now_iso)" >>"$UPDATE_LOG")
  rm -f "$UPDATE_EXIT" "$UPDATE_PID"
  local code=0
  "$BASH" "$AVERRA_DIR/averra.sh" update-worker --resume </dev/null >>"$UPDATE_LOG" 2>&1 || code=$?
  # Откат (код 1) — штатный итог доведения: он записан в update-last.json, админка его покажет, а
  # служба не помечается упавшей при каждой такой загрузке. Неудачный откат (2) и замок (3) — сбой
  if ((code == 1)); then
    [[ ! -e "$UPDATE_RUN" && "$(json_field "$(cat "$STATE_DIR/update-last.json" 2>/dev/null)" result)" == rolled-back ]] || return 3
    say 'Прерванное обновление откатилось: итог — в update-last.json'
    return 0
  fi
  return "$code"
}

# Чем отвязать процесс: transient-служба systemd (вне сессии SSH: её не убьёт и закрытие сессии
# с KillUserProcesses) или setsid (новая сессия без терминала), где systemd нет
detach_mode() {
  if [[ -n "${AVERRA_DETACH:-}" ]]; then
    printf '%s' "$AVERRA_DETACH"
  elif [[ -d /run/systemd/system ]] && command -v systemd-run >/dev/null 2>&1; then
    printf 'systemd-run'
  else
    printf 'setsid'
  fi
}

# Лог дописывается, запуски разделены чертой: лог прошлого обновления (в том числе оборвавшегося)
# остаётся выше. Больше мегабайта — прежний уходит в update.log.1
LOG_MAX_BYTES=1048576

rotate_update_log() {
  local size
  size="$({ wc -c <"$UPDATE_LOG"; } 2>/dev/null | tr -d ' ' || true)"
  if [[ "$size" =~ ^[0-9]+$ ]] && ((size > LOG_MAX_BYTES)); then
    mv -f "$UPDATE_LOG" "$UPDATE_LOG.1"
  fi
}

start_worker() {
  # start_worker <версия> [<строка в лог под чертой: откуда обновление>] [<время заявки из админки>]
  local worker=(update-worker --version "$1")
  [[ -z "${3:-}" ]] || worker+=(--request "$3")
  rm -f "$UPDATE_EXIT" "$UPDATE_PID"
  rotate_update_log
  (umask 077 && printf '\n==== %s update --version %s ====\n' "$(now_iso)" "$1" >>"$UPDATE_LOG")
  [[ -z "${2:-}" ]] || printf '%s\n' "$2" >>"$UPDATE_LOG"
  LOG_OFFSET="$(last_run_offset)"
  if [[ "$(detach_mode)" == systemd-run ]]; then
    # Окружение службы systemd — своё: HOME нужен docker (вход в реестр образов), PATH — командам
    systemd-run --quiet --collect --unit="averra-update-$(stamp)" \
      --setenv="AVERRA_READY_TIMEOUT=$READY_TIMEOUT" --setenv="AVERRA_DB_TIMEOUT=$DB_TIMEOUT" \
      --setenv="AVERRA_DB_TRANSFER_TIMEOUT=$DB_TRANSFER_TIMEOUT" \
      --setenv="AVERRA_VOICE_TIMEOUT=$VOICE_CHECK_TIMEOUT" \
      --setenv="HOME=${HOME:-/root}" --setenv="PATH=$PATH" \
      --property=StandardInput=null \
      --property="StandardOutput=append:$UPDATE_LOG" \
      --property="StandardError=append:$UPDATE_LOG" \
      "$BASH" "$AVERRA_DIR/averra.sh" "${worker[@]}" >/dev/null
  else
    setsid "$BASH" "$AVERRA_DIR/averra.sh" "${worker[@]}" </dev/null >>"$UPDATE_LOG" 2>&1 &
  fi
}

# Номер идущего процесса обновления; код 1 — не идёт
update_worker_pid() {
  local pid
  pid="$(cat "$UPDATE_PID" 2>/dev/null || true)"
  [[ "$pid" =~ ^[0-9]+$ && ! -f "$UPDATE_EXIT" ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  # Номер мог достаться другому процессу: это должен быть наш update-worker
  tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null | grep -q 'update-worker' || return 1
  printf '%s' "$pid"
}

LOG_OFFSET=0
# Где в логе начинается последний запуск (черта start_worker): показывается только он
last_run_offset() {
  local offset
  offset="$(grep -ab '^==== ' "$UPDATE_LOG" 2>/dev/null | tail -n 1 | cut -d: -f1 || true)"
  [[ "$offset" =~ ^[0-9]+$ ]] || offset=0
  printf '%s' "$offset"
}

print_new_log() {
  local size
  size="$({ wc -c <"$UPDATE_LOG"; } 2>/dev/null | tr -d ' ' || true)"
  [[ "$size" =~ ^[0-9]+$ ]] && ((size > LOG_OFFSET)) || return 0
  tail -c +$((LOG_OFFSET + 1)) "$UPDATE_LOG" | head -c $((size - LOG_OFFSET)) || true
  LOG_OFFSET=$size
}

# Показывать лог процесса обновления, пока он не кончится; код — его код. Оборвался без итога — 3
follow_update() {
  local pid code since=$SECONDS
  while :; do
    print_new_log
    if [[ -f "$UPDATE_EXIT" ]]; then
      print_new_log
      code="$(cat "$UPDATE_EXIT" 2>/dev/null || true)"
      [[ "$code" =~ ^[0-9]+$ ]] || code=1
      return "$code"
    fi
    pid="$(cat "$UPDATE_PID" 2>/dev/null || true)"
    if [[ "$pid" =~ ^[0-9]+$ ]]; then
      if ! kill -0 "$pid" 2>/dev/null && [[ ! -f "$UPDATE_EXIT" ]]; then
        print_new_log
        printf 'Ошибка: процесс обновления оборвался, не дойдя до конца. Повторите ту же команду: averra.sh update сначала доведёт прерванное (закончит или откатит). Лог: %s\n' "$UPDATE_LOG" >&2
        return 3
      fi
    elif ((SECONDS - since > 60)); then
      printf 'Ошибка: процесс обновления не запустился. Лог: %s\n' "$UPDATE_LOG" >&2
      return 3
    fi
    sleep 1
  done
}

cmd_update() {
  local target='' yes=0 current answer running code=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --version)
        [[ $# -ge 2 ]] || fail 'у --version нет значения'
        target="$2"
        shift 2
        ;;
      --yes | -y) yes=1; shift ;;
      *) fail "непонятный аргумент: $1" ;;
    esac
  done
  [[ "$target" =~ $VERSION_RE ]] || fail 'нужна версия: averra.sh update --version 0.2.0'
  current="$(env_get AVERRA_VERSION)"
  [[ -n "$current" ]] || fail "в $ENV_FILE нет AVERRA_VERSION: это папка установки?"
  # Обновление уже идёт (например, его запустила оборвавшаяся SSH-сессия): показать его ход
  if update_worker_pid >/dev/null; then
    running="$(run_get TO)"
    [[ "$running" == "$target" ]] ||
      fail "уже идёт обновление до ${running:-другой версии}: дождитесь его (лог — $UPDATE_LOG)"
    say "Обновление до $target уже идёт — показываю его ход"
    LOG_OFFSET="$(last_run_offset)"
    follow_update || code=$?
    exit "$code"
  fi
  if [[ "$current" == "$target" && ! -f "$UPDATE_RUN" ]]; then
    say "Уже версия $target"
    return 0
  fi
  if [[ $yes -eq 0 && -t 0 ]]; then
    read -r -p "Обновить $current → $target? Админка и приём заявок будут недоступны около минуты. [да/нет] " answer
    [[ "$answer" == 'да' ]] || fail 'отменено'
  fi
  # Замок занят (идёт бэкап или восстановление) — отказ сразу: процесс обновления не запускается,
  # отметки и лог прошлого обновления не трогаются. Замок берёт сам процесс: отпускаем его, и
  # дескриптор с замком процессу не достаётся
  exec 9>"$LOCK_FILE"
  flock -n 9 || fail 'уже идёт бэкап, восстановление или обновление (замок .averra.lock). Подождите и повторите'
  # Прерванное обновление доводится и так: откат — его путь назад, новое за ним откажет само
  [[ -f "$UPDATE_RUN" ]] || refuse_unfinished_restore 'обновление не начато'
  exec 9>&-
  # Заявка из админки, которую никто не забрал (служба заявок не работала), не должна ни висеть в
  # админке, ни сработать после этого обновления: решение студии по SSH — главнее
  rm -f "$REQUEST_FILE"
  say "Обновление идёт в фоне на сервере: обрыв SSH или Ctrl+C его не прервут. Лог — $UPDATE_LOG"
  start_worker "$target" || fail 'не удалось запустить процесс обновления'
  follow_update || code=$?
  exit "$code"
}

# ── Новая версия: проверка и заявка из админки ─────────────────────────────────────────────
# У контейнера API нет ни Docker, ни root, ни команд хоста. Он только кладёт файл-заявку в папку
# requests, а решает и обновляет хост: этот скрипт от root. Доступную версию хост узнаёт сам
# (check-update), и заявка проходит, только если просит ровно её

# Версия релиза — только X.Y.Z (так их выпускает release-please). Белый список: в заявке и в
# ответе источника ничего другого не принимается
RELEASE_VERSION_RE='^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$'
# Заявка — одна строка ровно такого вида (её пишет API, apps/api/src/status/host.ts)
REQUEST_RE='^\{"version":"([0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6})","requestedAt":"([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z)","requestedBy":"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"\}$'
REQUEST_MAX_BYTES=1024
# Время заявки — то же, что в REQUEST_RE: его update-request передаёт процессу обновления
REQUESTED_AT_RE='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z$'
# Найденный релиз (release-latest.json пишет release-info из образа API): версия — первым полем
LATEST_RE='^\{"version":"([0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6})",'
LATEST_MAX_BYTES=65536
# Ответ источника больше этого — не релиз, а что-то не то
SOURCE_MAX_BYTES=2000000

# $1 новее $2: обе — X.Y.Z, сравнение по числам. Иначе (dev, мусор) — «не новее»
version_gt() {
  [[ "$1" =~ $RELEASE_VERSION_RE && "$2" =~ $RELEASE_VERSION_RE ]] || return 1
  local a b i
  IFS=. read -r -a a <<<"$1"
  IFS=. read -r -a b <<<"$2"
  for i in 0 1 2; do
    if ((10#${a[i]} > 10#${b[i]})); then return 0; fi
    if ((10#${a[i]} < 10#${b[i]})); then return 1; fi
  done
  return 1
}

admin_update_enabled() { [[ "$(env_get ADMIN_UPDATE)" != off ]]; }

# Папки, которые compose.yaml монтирует в API: состояние (API читает) и заявки (API пишет, только
# в неё). Повторяемо; сбой chown — предупреждение: без него API не сможет положить заявку, и
# админка скажет это сама
ensure_dirs() {
  (umask 077 && mkdir -p "$BACKUP_DIR")
  (umask 022 && mkdir -p "$STATE_DIR")
  # CA провайдера внешней базы (может быть пустой): её монтирует compose.external.yaml
  ! db_external || (umask 022 && mkdir -p "$AVERRA_DIR/db-tls")
  if [[ -L "$REQUESTS_DIR" ]]; then
    say "$REQUESTS_DIR — ссылка, а не папка: заявки из админки не принимаются, разберитесь руками"
    return 1
  fi
  mkdir -p "$REQUESTS_DIR"
  chmod 700 "$REQUESTS_DIR"
  chown "$API_UID:$API_UID" "$REQUESTS_DIR" ||
    say "Не удалось отдать папку заявок пользователю API (uid $API_UID): кнопка «Обновить» в админке не сработает"
}

# Источник релизов: UPDATE_SOURCE в .env, по умолчанию — релизы GitHub репозитория Averra
update_source() {
  local source
  source="$(env_get UPDATE_SOURCE)"
  printf '%s' "${source:-$DEFAULT_UPDATE_SOURCE}"
}

# Источник → как его спрашивать: SOURCE_FORMAT (как разбирать ответ — release-info в образе API
# знает его), SOURCE_URL и заголовки запроса SOURCE_HEADERS. Всё, что зависит от источника, —
# здесь; check_update общий. Новый источник — ветка здесь и формат в apps/api/src/release. Код 1 —
# источник не понят
SOURCE_FORMAT=''
SOURCE_URL=''
SOURCE_HEADERS=()

release_source() {
  local source="$1" repo
  case "$source" in
    github:*)
      repo="${source#github:}"
      [[ "$repo" =~ ^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$ ]] || return 1
      SOURCE_FORMAT=github
      # Список, а не только последний: ломающий релиз между установленной и последней версией
      # (пропущенный) тоже должен убрать кнопку
      SOURCE_URL="https://api.github.com/repos/$repo/releases?per_page=30"
      SOURCE_HEADERS=(-H 'Accept: application/vnd.github+json' -H 'X-GitHub-Api-Version: 2022-11-28')
      ;;
    *) return 1 ;;
  esac
}

# Образы версии уже в реестре: релиз на GitHub появляется раньше, чем release.yml соберёт образы
# (минуты), а сборка может и упасть. Без образов кнопка вела бы к отказу на загрузке. Код 1 — нет
# (или реестр не ответил)
release_images_published() {
  # release_images_published <версия> <образ> ...
  local version="$1" image
  shift
  for image in "$@"; do
    timeout 60 docker manifest inspect "$image:$version" >/dev/null 2>&1 || return 1
  done
}

# Итог попытки проверки для админки: когда, какая версия стоит, удалась ли, включено ли обновление
# из админки. Найденный релиз — отдельно (release-latest.json) и при сбое сети не стирается
release_check_state() {
  # release_check_state <ok> <причина>
  local admin watched checks
  read -r admin watched checks <<<"$(update_button_flags)"
  write_state release-check.json "$(printf '{"checkedAt":%s,"current":%s,"ok":%s,"error":%s,"adminUpdate":%s,"requestsWatched":%s,"checksWatched":%s}' \
    "$(json_str "$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)")" "$(json_or_null "$(env_get AVERRA_VERSION)")" "$1" \
    "$(json_or_null "$2")" "$admin" "$watched" "$checks")"
}

# Что кнопкам админки доступно сейчас: adminUpdate, requestsWatched, checksWatched
update_button_flags() {
  local admin=false watched=false checks=false
  ! admin_update_enabled || admin=true
  ! requests_watched || watched=true
  if command -v systemctl >/dev/null 2>&1 &&
    systemctl is-enabled --quiet averra-check-update.path 2>/dev/null &&
    systemctl is-active --quiet averra-check-update.path 2>/dev/null; then checks=true; fi
  printf '%s %s %s' "$admin" "$watched" "$checks"
}

# Только эти три признака в прошлом итоге проверки: ADMIN_UPDATE и службы меняют и между
# проверками, а админка не должна показывать кнопку, которую некому выполнить
refresh_button_flags() {
  local file="$STATE_DIR/release-check.json" admin watched checks
  [[ -f "$file" ]] || return 0
  read -r admin watched checks <<<"$(update_button_flags)"
  write_state release-check.json "$(sed -E \
    -e "s/\"adminUpdate\":(true|false)/\"adminUpdate\":$admin/" \
    -e "s/\"requestsWatched\":(true|false)/\"requestsWatched\":$watched/" \
    -e "s/\"checksWatched\":(true|false)/\"checksWatched\":$checks/" "$file")"
}

# Заявки есть кому забирать: path-юнит включён и работает. Без systemd, с ADMIN_UPDATE=off, с
# юнитом, который выключили руками или который упал (например, упёрся в предел запусков службы),
# кнопки в админке нет — иначе заявка лежала бы, пока её не заметят
requests_watched() {
  command -v systemctl >/dev/null 2>&1 &&
    systemctl is-enabled --quiet averra-update-request.path 2>/dev/null &&
    systemctl is-active --quiet averra-update-request.path 2>/dev/null
}

# Проверка новой версии. Ответ источника — чужие данные: его разбирает node из образа
# установленной версии в контейнере без сети, без прав и с файловой системой только на чтение,
# а на хост возвращается одна строка JSON, которую скрипт ещё раз проверяет. Код 1 — не удалось
# (итог записан в состояние, как и удача)
check_update() (
  mkdir -p "$STATE_DIR"
  # Две проверки разом (ночная и по заявке из админки) не идут: вторая тихо уступает. Без flock
  # (не Linux) — без замка: лимит раз в 5 минут ниже всё равно держит частоту
  exec 8>"$STATE_DIR/.check-update.lock"
  if command -v flock >/dev/null 2>&1; then flock -n 8 || return 0; fi
  local last=0 epoch
  epoch="$(date -u +%s)"
  if [[ -f "$STATE_DIR/.check-update-at" ]]; then read -r last <"$STATE_DIR/.check-update-at" || last=0; fi
  if [[ "$last" =~ ^[0-9]{1,12}$ ]] && (( epoch >= last && epoch - last < 300 )); then
    refresh_button_flags
    say 'Новые версии уже проверялись: повторная проверка не чаще раза в 5 минут'
    return 0
  fi
  printf '%s\n' "$epoch" >"$STATE_DIR/.check-update-at"
  # Диапазоны в шаблонах — по байтам, а не по правилам языка системы
  local LC_ALL=C
  local current source images=() api_image web_image voice_image tmp out error='' version
  current="$(env_get AVERRA_VERSION)"
  if [[ ! "$current" =~ $VERSION_RE ]]; then
    say "в $ENV_FILE нет AVERRA_VERSION: это папка установки?"
    return 1
  fi
  source="$(update_source)"
  if [[ "$source" == off ]]; then
    release_check_state false 'проверка новых версий выключена (UPDATE_SOURCE=off)'
    say 'Проверка новых версий выключена: UPDATE_SOURCE=off в .env'
    return 0
  fi
  if ! release_source "$source"; then
    release_check_state false 'источник релизов не понят: UPDATE_SOURCE в .env'
    say "UPDATE_SOURCE=$source в .env — не источник. Нужен вид github:владелец/репозиторий или off"
    return 1
  fi
  api_image="$(env_get AVERRA_API_IMAGE)"
  [[ -n "$api_image" ]] || api_image='ghcr.io/midhey/averra-api'
  web_image="$(env_get AVERRA_WEB_IMAGE)"
  [[ -n "$web_image" ]] || web_image='ghcr.io/midhey/averra-web'
  images=("$api_image" "$web_image")
  # С озвучкой обновление скачивает и её образ, а собирается он отдельно от остальных
  if voice_enabled; then
    voice_image="$(env_get AVERRA_VOICE_IMAGE)"
    images+=("${voice_image:-ghcr.io/midhey/averra-voice}")
  fi
  tmp="$(mktemp -d)"
  local code=0
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --proto '=https' --max-time 30 --max-filesize "$SOURCE_MAX_BYTES" \
      "${SOURCE_HEADERS[@]}" -H 'User-Agent: averra-cms' \
      -o "$tmp/body" "$SOURCE_URL" 2>/dev/null || code=$?
  fi
  if ! command -v curl >/dev/null 2>&1; then
    error='на сервере нет curl'
  elif [[ $code -eq 22 ]]; then
    # Ответ 4xx/5xx: у GitHub это «релизов ещё нет» (404) или лимит запросов без входа (403)
    error='источник релизов ответил ошибкой: релизов ещё нет или превышен лимит запросов'
  elif [[ $code -eq 63 ]]; then
    error='ответ источника релизов слишком большой: это не релиз'
  elif [[ $code -ne 0 ]]; then
    error='не удалось связаться с источником релизов: нет сети или источник недоступен'
  else
    # Код 2 — разбор прошёл и релиза не нашёл (cli/release-info.ts); другой — не запустился сам
    # контейнер: образа установленной версии нет или Docker не отвечает
    code=0
    out="$(docker run --rm -i --network none --read-only --cap-drop ALL \
      --security-opt no-new-privileges:true --memory 256m --entrypoint node \
      "$api_image:$current" dist/server/release-info.js --format "$SOURCE_FORMAT" --current "$current" \
      <"$tmp/body" 2>/dev/null)" ||
      code=$?
    if [[ $code -eq 2 ]]; then
      error='в ответе источника нет подходящего релиза'
    elif [[ $code -ne 0 ]]; then
      error='не удалось разобрать ответ: образ установленной версии не запустился (docker)'
    elif [[ ${#out} -gt $LATEST_MAX_BYTES || "$out" == *$'\n'* || ! "$out" =~ $LATEST_RE ]]; then
      error='ответ разбора релиза не по формату'
    else
      # Новая версия — только с образами в реестре: прежний найденный релиз остаётся, админка
      # покажет причину, а следующая проверка найдёт версию, когда образы соберутся
      version="${BASH_REMATCH[1]}"
      if version_gt "$version" "$current" &&
        ! release_images_published "$version" "${images[@]}"; then
        error="образы версии $version в реестре не найдены или реестр не ответил: релиз только что вышел, его сборка не прошла или нет связи с реестром"
      fi
    fi
  fi
  rm -rf "$tmp"
  if [[ -n "$error" ]]; then
    release_check_state false "$error"
    say "Не удалось проверить новую версию: $error"
    return 1
  fi
  [[ "$out" =~ $LATEST_RE ]]
  version="${BASH_REMATCH[1]}"
  write_state release-latest.json "$out"
  release_check_state true ''
  if version_gt "$version" "$current"; then
    say "Доступна версия $version (установлена $current)"
  else
    say "Новых версий нет: установлена $current, последняя — $version"
  fi
)

cmd_check_update() {
  [[ $# -eq 0 ]] || fail "непонятный аргумент: $1"
  check_update || exit 1
}

# Что хост сделал с заявкой из админки — для админки: принята (обновление запущено) или отклонена
# и почему. Версия — только прошедшая белый список, иначе null: текст заявки сюда не попадает
request_state() {
  # request_state <accepted|rejected> <версия> <когда запрошено> <причина>
  write_state update-request.json "$(printf '{"at":%s,"version":%s,"requestedAt":%s,"result":%s,"error":%s}' \
    "$(json_str "$(now_iso)")" "$(json_or_null "$2")" "$(json_or_null "$3")" "$(json_str "$1")" \
    "$(json_or_null "$4")")"
}

request_rejected() {
  # request_rejected <версия или пусто> <когда запрошено или пусто> <причина>
  request_state rejected "$1" "$2" "$3"
  rotate_update_log
  (umask 077 && printf -- '---- %s заявка из админки отклонена: %s\n' "$(now_iso)" "$3" >>"$UPDATE_LOG")
  printf 'Заявка на обновление отклонена: %s\n' "$3" >&2
  return 0
}

# Заявка из админки (её зовёт служба averra-update-request, когда в папке заявок появился файл).
# Разбор строгий и без выполнения: заявка сразу уходит из папки API в свою (подменить её посреди
# разбора API уже не может), должна быть обычным файлом до 1 КБ ровно одного вида, версия — X.Y.Z,
# равна найденной check-update и новее установленной. Любое «не так» — отказ в update.log и в
# состояние, без обновления. Заявка удаляется до запуска; дальше — тот же update. Отказ — штатный
# итог (код 0): служба не помечается упавшей и не засоряет systemctl --failed. Предел запусков
# службе снят в юните (StartLimitIntervalSec=0): systemd считает запуски, а не падения, и без этого
# частые заявки остановили бы path-юнит; упавший path-юнит видно по is-active (requests_watched)
cmd_update_request() {
  [[ $# -eq 0 ]] || fail "непонятный аргумент: $1"
  local LC_ALL=C
  local taken="$AVERRA_DIR/.update-request" size text content version requested current available
  local latest last
  [[ -e "$REQUEST_FILE" || -L "$REQUEST_FILE" ]] || return 0
  rm -rf "$taken"
  if ! mv -f "$REQUEST_FILE" "$taken" 2>/dev/null; then
    rm -rf "$REQUEST_FILE" 2>/dev/null || true
    request_rejected '' '' 'заявку не удалось забрать из папки заявок'
    exit 0
  fi
  if [[ -L "$taken" || ! -f "$taken" ]]; then
    rm -rf "$taken"
    request_rejected '' '' 'заявка — не обычный файл'
    exit 0
  fi
  size="$(wc -c <"$taken" | tr -d ' ')"
  # Нулевые байты в переменную bash не попадают: считаем, сколько их было, а не молча выкидываем
  text="$(head -c "$REQUEST_MAX_BYTES" "$taken" | tr -d '\0' | wc -c | tr -d ' ')"
  content="$(head -c "$REQUEST_MAX_BYTES" "$taken" | tr -d '\0')"
  rm -f "$taken"
  if [[ ! "$size" =~ ^[0-9]+$ ]] || ((size == 0 || size > REQUEST_MAX_BYTES)); then
    request_rejected '' '' 'заявка пустая или больше 1 КБ'
    exit 0
  fi
  if [[ "$text" != "$size" ]]; then
    request_rejected '' '' 'заявка не по формату'
    exit 0
  fi
  if [[ ! "$content" =~ $REQUEST_RE ]]; then
    request_rejected '' '' 'заявка не по формату'
    exit 0
  fi
  version="${BASH_REMATCH[1]}"
  requested="${BASH_REMATCH[2]}"
  if ! admin_update_enabled; then
    request_rejected "$version" "$requested" 'обновление из админки выключено на сервере (ADMIN_UPDATE=off)'
    exit 0
  fi
  if update_worker_pid >/dev/null; then
    request_rejected "$version" "$requested" "уже идёт обновление до $(run_get TO)"
    exit 0
  fi
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    request_rejected "$version" "$requested" 'уже идёт обновление, бэкап или восстановление: повторите через несколько минут'
    exit 0
  fi
  if [[ ! -f "$UPDATE_RUN" ]] && restore_unfinished; then
    request_rejected "$version" "$requested" "$RESTORE_PROBLEM"
    exit 0
  fi
  exec 9>&-
  # Прошлое обновление кончилось неудачным откатом: установку сначала чинит человек, а дальше
  # обновляет по SSH (update запишет новый итог). Так же решает и админка (updateBlock)
  if grep -q '"result":"rollback-failed"' "$STATE_DIR/update-last.json" 2>/dev/null; then
    request_rejected "$version" "$requested" 'прошлое обновление кончилось неудачным откатом: сначала нужен человек на сервере, дальше — обновление по SSH'
    exit 0
  fi
  current="$(env_get AVERRA_VERSION)"
  available=''
  latest="$(head -c "$LATEST_MAX_BYTES" "$STATE_DIR/release-latest.json" 2>/dev/null || true)"
  if [[ "$latest" =~ $LATEST_RE ]]; then
    available="${BASH_REMATCH[1]}"
  fi
  if [[ -z "$available" ]]; then
    request_rejected "$version" "$requested" 'сервер ещё не нашёл ни одной версии: averra.sh check-update'
    exit 0
  fi
  if [[ "$version" != "$available" ]]; then
    request_rejected "$version" "$requested" "версия $version — не та, что найдена доступной ($available)"
    exit 0
  fi
  if ! version_gt "$version" "$current"; then
    request_rejected "$version" "$requested" "версия $version не новее установленной ${current:-?}"
    exit 0
  fi
  # Обновление до этой версии уже откатилось: повтор — снова минута-две без админки и ещё одна
  # отложенная база. Из админки — со следующей версией, эту ставит студия по SSH (updateBlock)
  last="$(head -c 4096 "$STATE_DIR/update-last.json" 2>/dev/null || true)"
  if [[ "$last" == *'"result":"rolled-back"'* && "$last" == *"\"to\":\"$version\","* ]]; then
    request_rejected "$version" "$requested" "обновление до $version уже откатилось: из админки — со следующей версией, эту ставит студия по SSH"
    exit 0
  fi
  # Ломающий релиз (раздел BREAKING CHANGES: шаг на сервере) — только по SSH. Признак пишет разбор
  # релиза до заметок; кавычки в заметках экранированы, текстом релиза его не подделать
  if [[ "$latest" == *'"breaking":true'* ]]; then
    request_rejected "$version" "$requested" "версия $version требует шага на сервере: её ставит студия по SSH"
    exit 0
  fi
  # «Принята» — до запуска: процесс обновления пишет свой ход сразу, и время заявки должно быть
  # раньше его начала. Не запустился — отказ поверх, иначе админка ждала бы «запускается» до срока
  request_state accepted "$version" "$requested" ''
  say "Заявка из админки: обновляю $current → $version. Обновление идёт в фоне, лог — $UPDATE_LOG"
  if ! start_worker "$version" "Заявка из админки от $requested: обновить $current → $version" "$requested"; then
    request_rejected "$version" "$requested" 'процесс обновления на сервере не запустился: сообщите студии'
    fail 'не удалось запустить процесс обновления'
  fi
}

# Служба и таймер бэкапа (заодно — проверка новой версии раз в сутки) и path-юнит заявок из
# админки. Пишутся целиком каждый раз: install-units новой версии приносит свои
write_unit() {
  local tmp
  tmp="$(mktemp "$SYSTEMD_DIR/.averra-unit.XXXXXX")"
  cat >"$tmp"
  chmod 644 "$tmp"
  mv -f "$tmp" "$SYSTEMD_DIR/$1"
}

cmd_install_units() {
  [[ $# -eq 0 ]] || fail "непонятный аргумент: $1"
  ensure_dirs || true
  # Команду зовут и install.sh, и обновление: база в эту минуту работает
  remember_installation
  if ! command -v systemctl >/dev/null 2>&1; then
    say "Нет systemd: бэкап по расписанию не поставлен — добавьте в cron: $AVERRA_DIR/averra.sh backup --kind scheduled. Обновление из админки без systemd не работает: кнопки в админке не будет"
    # Заявку забирать некому: лежащая осталась бы в админке «отправленной»
    rm -f "$REQUEST_FILE" "$CHECK_REQUEST_FILE"
    check_update || true
    return 0
  fi
  step 'Ставлю службы systemd: бэкап и проверка версии по расписанию, заявки из админки, доведение прерванного обновления'
  # Persistent — пропущенный, пока сервер был выключен, бэкап сделается при старте.
  # Проверка версии — перед бэкапом и с «-»: без сети она не удастся, а бэкап всё равно пойдёт
  write_unit averra-backup.service <<UNIT
[Unit]
Description=Бэкап установки Averra (база и медиа, с проверкой восстановлением) и проверка новой версии
Requires=docker.service
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStartPre=-$AVERRA_DIR/averra.sh check-update
ExecStart=$AVERRA_DIR/averra.sh backup --kind scheduled
UNIT
  write_unit averra-backup.timer <<UNIT
[Unit]
Description=Бэкап установки Averra раз в сутки

[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=30min
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  # Заявку видит path-юнит: сразу, без опроса раз в минуту. Служба кончается за секунды —
  # обновление уходит в свою службу (systemd-run). Заявка не переживает службу (ExecStopPost):
  # иначе PathExists запускал бы её по кругу
  write_unit averra-update-request.path <<UNIT
[Unit]
Description=Заявка на обновление Averra из админки

[Path]
PathExists=$REQUEST_FILE
Unit=averra-update-request.service

[Install]
WantedBy=paths.target
UNIT
  write_unit averra-update-request.service <<UNIT
[Unit]
Description=Обновление Averra по заявке из админки
Requires=docker.service
After=docker.service
StartLimitIntervalSec=0

[Service]
Type=oneshot
ExecStart=$AVERRA_DIR/averra.sh update-request
ExecStopPost=/bin/rm -f $REQUEST_FILE
UNIT
  write_unit averra-check-update.path <<UNIT
[Unit]
Description=Заявка на проверку новых версий Averra из админки

[Path]
PathExists=$CHECK_REQUEST_FILE
Unit=averra-check-update.service

[Install]
WantedBy=paths.target
UNIT
  write_unit averra-check-update.service <<UNIT
[Unit]
Description=Проверка новых версий Averra по заявке из админки
Requires=docker.service
After=docker.service network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=oneshot
TimeoutStartSec=4min
ExecStart=$AVERRA_DIR/averra.sh check-update
ExecStopPost=/bin/rm -f $CHECK_REQUEST_FILE
UNIT
  # Обновление, оборванное перезагрузкой, доводится при старте сервера: API мог остаться
  # остановленным на время бэкапа, а у владельца нет SSH. Условие — отметка .update-run, без неё
  # служба не запускается. Включается без --now: идущее сейчас обновление она не трогает. Раньше
  # пропущенного ночного бэкапа (Persistent=true запускает его при старте): иначе бэкап мог взять
  # замок первым, и прерванное так и осталось бы с остановленным API
  write_unit averra-update-resume.service <<UNIT
[Unit]
Description=Довести обновление Averra, прерванное перезагрузкой
Requires=docker.service
After=docker.service network-online.target
Before=averra-backup.service
Wants=network-online.target
ConditionPathExists=$UPDATE_RUN

[Service]
Type=oneshot
ExecStart=$AVERRA_DIR/averra.sh update-resume

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable --now averra-backup.timer
  systemctl enable --now averra-check-update.path
  systemctl enable averra-update-resume.service
  if admin_update_enabled; then
    systemctl enable --now averra-update-request.path
  else
    systemctl disable --now averra-update-request.path || true
    rm -f "$REQUEST_FILE"
    say 'Обновление из админки выключено (ADMIN_UPDATE=off): заявки не принимаются'
  fi
  check_update || true
}

# ── Защита сервера: SSH и канал панели хостера ─────────────────────────────────────────────
# Хостер (cloud-init) оставляет вход по SSH паролем, в том числе root: его пишет
# /etc/ssh/sshd_config.d/50-cloud-init.conf, и пароль root перебирают круглые сутки. Свой файл — с
# номером 00: sshd берёт первое встреченное значение, и файл хостера его не перебьёт. Закрываем,
# только если у того, кто запускает, есть ключ: иначе он потеряет доступ к серверу

# Кто запускает: под sudo — тот, кто вошёл по SSH (SUDO_USER), иначе — сам root
ssh_login_user() { printf '%s' "${SUDO_USER:-$(id -un)}"; }

# Файлы ключей пользователя по строке: AuthorizedKeysFile из настроек sshd (%h, %u; путь без «/» —
# от домашней папки). Без root sshd -T не отвечает (нет ключей хоста) — тогда значение по умолчанию
ssh_key_files() {
  local sshd="$1" user="$2" home="$3" spec file files
  spec="$("$sshd" -T -C "user=$user,host=localhost,addr=127.0.0.1" 2>/dev/null |
    awk '$1 == "authorizedkeysfile" { $1 = ""; print; exit }' || true)"
  [[ -n "${spec// /}" ]] || spec='.ssh/authorized_keys .ssh/authorized_keys2'
  read -r -a files <<<"$spec"
  for file in "${files[@]}"; do
    [[ "$file" != none ]] || continue
    # \% — знак буквой, чтобы не спутать с якорем «в конце строки» у ${x/%…}
    file="${file//\%h/$home}"
    file="${file//\%u/$user}"
    file="${file//\%\%/%}"
    [[ "$file" == /* ]] || file="$home/$file"
    printf '%s\n' "$file"
  done
}

# Строка ключа: тип и начало base64. Ключ с command= не считается: он пускает только в свою команду,
# а не в оболочку, — так cloud-init закрывает root («Please login as the user ubuntu»)
SSH_KEY_RE='(^|[[:space:]])(ssh-(ed25519|rsa|dss)|ecdsa-sha2-nistp(256|384|521)|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com)[[:space:]]+AAAA'
ssh_key_count() {
  local file count=0 found
  while IFS= read -r file; do
    [[ -n "$file" && -r "$file" ]] || continue
    found="$(grep -vE '^[[:space:]]*(#|$)' "$file" | grep -E "$SSH_KEY_RE" |
      grep -cvE '^[[:space:]]*[^[:space:]]*command=' || true)"
    count=$((count + ${found:-0}))
  done
  printf '%s' "$count"
}

ssh_dropin_text() {
  cat <<'CONF'
# Averra: вход по SSH только по ключу. Ведёт averra.sh harden-ssh (его зовёт и install.sh).
# Номер 00 — чтобы этот файл читался первым: sshd берёт первое значение, и файл хостера
# 50-cloud-init.conf с PasswordAuthentication yes его не перебьёт.
# Вернуть вход по паролю: удалить файл, затем systemctl reload ssh
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
CONF
}

# Новые настройки действуют на новые входы: открытая сессия не рвётся. На Ubuntu служба — ssh
# (sshd — на других системах). try-: служба не запущена (socket activation, ещё никто не входил) —
# настройки прочитаются при её запуске
reload_sshd() {
  command -v systemctl >/dev/null 2>&1 || return 1
  systemctl try-reload-or-restart ssh.service 2>/dev/null ||
    systemctl try-reload-or-restart sshd.service
}

# Что sshd на самом деле возьмёт для входа root: значения из sshd -T, а не из нашего файла. Чужой
# файл раньше нашего или блок Match перебили бы его — тогда вход по паролю остался бы открытым
sshd_still_open() {
  local sshd="$1" effective value open=''
  effective="$("$sshd" -T -C 'user=root,host=localhost,addr=127.0.0.1' 2>/dev/null || true)"
  value="$(awk '$1 == "passwordauthentication" { print $2; exit }' <<<"$effective")"
  [[ "$value" == no ]] || open+="${open:+, }PasswordAuthentication ${value:-?}"
  # До OpenSSH 8.7 — ChallengeResponseAuthentication
  value="$(awk '$1 == "kbdinteractiveauthentication" || $1 == "challengeresponseauthentication" { print $2; exit }' <<<"$effective")"
  [[ "$value" == no ]] || open+="${open:+, }KbdInteractiveAuthentication ${value:-?}"
  # prohibit-password sshd -T печатает прежним именем without-password
  value="$(awk '$1 == "permitrootlogin" { print $2; exit }' <<<"$effective")"
  [[ "$value" == without-password || "$value" == prohibit-password || "$value" == no ]] ||
    open+="${open:+, }PermitRootLogin ${value:-?}"
  printf '%s' "$open"
}

cmd_harden_ssh() {
  local check=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --check) check=1; shift ;;
      *) fail "непонятный аргумент: $1" ;;
    esac
  done
  local sshd user home files keys
  if ! sshd="$(command -v sshd)"; then
    say "$([[ $check -eq 0 ]] || printf '  ')SSH: сервера sshd здесь нет — закрывать нечего"
    return 0
  fi
  user="$(ssh_login_user)"
  home="$(getent passwd "$user" | cut -d: -f6 || true)"
  [[ -n "$home" ]] || fail "не нашёл домашнюю папку пользователя $user (getent passwd)"
  files="$(ssh_key_files "$sshd" "$user" "$home")"
  keys="$(ssh_key_count <<<"$files")"
  if [[ $keys -eq 0 ]]; then
    fail "у $user нет ни одного ключа SSH ($(paste -sd ' ' - <<<"$files")): если закрыть вход по паролю, на сервер будет не войти. Добавьте свой ключ (с машины студии: ssh-copy-id $user@<сервер>), проверьте в новом окне терминала, что вход по нему работает, и повторите"
  fi
  [[ -d "$SSHD_CONFIG_DIR" ]] ||
    fail "нет папки $SSHD_CONFIG_DIR: этот OpenSSH не читает из неё настройки. Нужна Ubuntu 22.04 или 24.04"
  if [[ $check -eq 1 ]]; then
    say "  SSH: ключей у $user — $keys, вход по паролю можно закрыть"
    return 0
  fi
  step "Закрываю вход по SSH паролем (ключей у $user — $keys)"
  [[ -w "$SSHD_CONFIG_DIR" ]] || fail "нет прав на запись в $SSHD_CONFIG_DIR: запустите через sudo"
  local out
  # Сначала — что настройки sshd исправны и без нас: иначе его ошибку приняли бы за ошибку
  # нашего файла
  out="$("$sshd" -t 2>&1)" ||
    fail "настройки sshd уже с ошибкой (sshd -t): ${out:-без текста}. Почините их и повторите — ничего не менялось"
  if [[ -f "$SSHD_DROPIN" ]] && cmp -s "$SSHD_DROPIN" <(ssh_dropin_text); then
    say "$SSHD_DROPIN уже на месте"
  else
    local tmp backup=''
    # Временные имена — не *.conf: sshd читает из папки только их
    tmp="$(mktemp "$SSHD_CONFIG_DIR/.00-averra-hardening.conf.XXXXXX")"
    ssh_dropin_text >"$tmp"
    chmod 644 "$tmp"
    if [[ -f "$SSHD_DROPIN" ]]; then
      backup="$(mktemp "$SSHD_CONFIG_DIR/.00-averra-hardening.conf.prev.XXXXXX")"
      cp "$SSHD_DROPIN" "$backup"
    fi
    mv -f "$tmp" "$SSHD_DROPIN"
    if ! out="$("$sshd" -t 2>&1)"; then
      if [[ -n "$backup" ]]; then mv -f "$backup" "$SSHD_DROPIN"; else rm -f "$SSHD_DROPIN"; fi
      fail "sshd не принял настройки (sshd -t): ${out:-без текста}. Файл $SSHD_DROPIN откатил, sshd не перезагружал: вход прежний"
    fi
    [[ -z "$backup" ]] || rm -f "$backup"
    say "Записал $SSHD_DROPIN, sshd -t его принял"
  fi
  local open
  open="$(sshd_still_open "$sshd")"
  # Наш файл только закрывает: даже если его что-то перебило, перезагрузить sshd не хуже, чем нет
  reload_sshd ||
    fail "настройки записаны и проверены, но sshd не перезагрузился: перезагрузите его сами (systemctl reload ssh)"
  if [[ -n "$open" ]]; then
    fail "sshd всё равно берёт для входа root: $open. Их задаёт другой файл в $SSHD_CONFIG_DIR, который читается раньше 00-averra-hardening.conf, или блок Match в /etc/ssh/sshd_config: найдите (grep -ri -E 'PasswordAuthentication|KbdInteractive|PermitRootLogin' /etc/ssh) и уберите"
  fi
  say 'Вход по SSH — только по ключу: пароль выключен, root входит только по ключу.'
  say 'Открытая сессия не прервётся. Не закрывайте её, пока в новом окне не проверите вход по ключу.'
  say "Вернуть вход по паролю: rm $SSHD_DROPIN && systemctl reload ssh (без SSH — консоль в панели хостера)"
}

# Канал панели хостера внутрь сервера: через qemu-guest-agent панель меняет пароль, кладёт ключ SSH
# и замораживает ФС для снимка. В декабре 2026 через уязвимость в панели хостера и этот агент
# подкладывали ключи SSH в VPS клиентов. Нужен mask, а не только disable: агент запускает udev, как
# только появляется его порт virtio (у службы в Ubuntu нет [Install]), и disable не помешал бы ему
# запустить её снова
cmd_disable_qemu_agent() {
  [[ $# -eq 0 ]] || fail "непонятный аргумент: $1"
  command -v systemctl >/dev/null 2>&1 ||
    fail 'нет systemd: остановите qemu-guest-agent сами (или удалите пакет qemu-guest-agent)'
  step 'Выключаю qemu-guest-agent и запрещаю ему запускаться'
  # Пакета нет — выключать нечего, а mask всё равно не даст агенту запуститься, если его поставят
  systemctl disable --now qemu-guest-agent.service >/dev/null 2>&1 || true
  systemctl mask --now qemu-guest-agent.service || fail 'qemu-guest-agent не замаскирован (причина выше)'
  say 'qemu-guest-agent выключен и замаскирован: через него панель хостера больше не меняет файлы в сервере.'
  say 'Не работают «сбросить пароль» и «добавить ключ SSH» в панели и заморозка ФС для снимков: снимок'
  say 'теперь — как после выключения питания. Ключи SSH храните у себя, доступ — консоль в панели хостера.'
  say 'Вернуть: systemctl unmask qemu-guest-agent && systemctl start qemu-guest-agent'
}

# ── Состояние ──────────────────────────────────────────────────────────────────────────────

# Что с обновлением, если API не отвечает: идёт (API остановлен на время бэкапа и запуска новой
# версии — это нормально), оборвалось или нет
update_note() {
  if update_worker_pid >/dev/null; then
    printf 'running'
  elif [[ -f "$UPDATE_RUN" ]]; then
    printf 'interrupted'
  else
    printf 'none'
  fi
}

# Строковое поле из нашего файла состояния (значения без кавычек внутри): json_field <json> <ключ>
json_field() {
  local re="\"$2\":\"([^\"]*)\""
  [[ "$1" =~ $re ]] && printf '%s' "${BASH_REMATCH[1]}"
  return 0
}

cmd_status() {
  local json=0 last update note
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --json) json=1; shift ;;
      *) fail "непонятный аргумент: $1" ;;
    esac
  done
  local args=()
  [[ $json -eq 0 ]] || args=(--json)
  # Состояние собирает сам API (та же функция, что у владельца в админке): база, почта, сборки
  if compose exec -T api node dist/server/status.js "${args[@]}" 2>/dev/null; then
    [[ $json -eq 1 || ! -e "$SITES_STALE" ]] || say "$SITES_STALE_TEXT"
    return 0
  fi
  # API лежит: говорим об этом и показываем то, что знаем без него
  last="$(cat "$STATE_DIR/backup-last.json" 2>/dev/null || true)"
  update="$(cat "$STATE_DIR/update-last.json" 2>/dev/null || true)"
  note="$(update_note)"
  # Внешняя база живёт без API и без этого сервера: отвечает ли она — частая причина, что API лёг
  local database=own db_up=null
  if db_external; then
    database=external
    if external_db_up; then db_up=true; else db_up=false; fi
  fi
  # Восстановление останавливает API: прерванное (kill -9, перезагрузка) видно только здесь — итог
  # in-progress, а замок свободен
  local restore kept restore_note=none safety source
  restore="$(cat "$STATE_DIR/restore-last.json" 2>/dev/null || true)"
  kept="$(cat "$STATE_DIR/kept-dumps.json" 2>/dev/null || true)"
  if [[ "$restore" == *'"result":"in-progress"'* ]]; then
    if (exec 8>"$LOCK_FILE" && flock -n 8); then restore_note=interrupted; else restore_note=running; fi
  elif [[ "$restore" == *'"result":"failed"'* ]]; then
    restore_note=failed
  fi
  if [[ $json -eq 1 ]]; then
    printf '{"apiDown":true,"configuredVersion":%s,"backupLast":%s,"updateLast":%s,"update":%s,"database":%s,"dbUp":%s,"restoreLast":%s,"restore":%s,"keptDumps":%s}\n' \
      "$(json_or_null "$(env_get AVERRA_VERSION)")" "${last:-null}" "${update:-null}" "$(json_str "$note")" \
      "$(json_str "$database")" "$db_up" "${restore:-null}" "$(json_str "$restore_note")" "${kept:-null}"
  else
    say "API не отвечает. Версия в .env: $(env_get AVERRA_VERSION)"
    case "$db_up" in
      true) say 'База: внешняя, отвечает' ;;
      false) say 'База: внешняя, НЕ отвечает — проверьте сервер базы, сеть и доступ с этого сервера' ;;
    esac
    source="$(json_field "$restore" source)"
    # После повторного обрыва только mediaDump вернёт прежние картинки вместе с базой.
    safety="$(restore_media_dump_of "$restore")"
    [[ -n "$safety" ]] || safety="$(json_field "$restore" safetyDump)"
    case "$restore_note" in
      running) say "Идёт восстановление базы из $source: API остановлен на его время" ;;
      interrupted)
        # Своя база: прежняя рабочая база лежит под своим именем (keptDatabase), путь назад один —
        # restore --rollback, он сам смотрит, какие базы и папки есть
        if [[ $database == own ]]; then
          if [[ "$restore" == *'"dbRestored":true'* ]]; then
            say "Восстановление базы из $source оборвалось после замены базы: база уже из него, прежняя — $(json_field "$restore" keptDatabase); медиатека и API — ещё нет."
          else
            say "Восстановление базы из $source оборвалось до замены базы или во время неё: прежняя база — averra или $(json_field "$restore" keptDatabase)."
          fi
          say "Вернуть прежние базу и медиатеку и поднять API: $AVERRA_DIR/averra.sh restore --rollback. Потом восстановление можно повторить"
        # Загрузка — одна транзакция, но обрыв мог прийти и после её COMMIT, до записи итога:
        # тогда честно — «либо, либо», а путь назад один и тот же
        elif [[ "$restore" == *'"returning":true'* ]]; then
          say "Восстановление базы из $source не удалось, и оборвался возврат прежних данных: база либо из него, либо уже прежняя, прежняя медиатека ещё не на месте."
        elif [[ "$restore" == *'"dbRestored":true'* ]]; then
          say "Восстановление базы из $source оборвалось после загрузки: база уже из него, медиатека и API — нет."
        elif [[ -n "$safety" ]]; then
          say "Восстановление базы из $source оборвалось во время загрузки: база либо прежняя (транзакция откатилась), либо уже из него (транзакция успела закончиться)."
        else
          say "Восстановление базы из $source оборвалось до загрузки."
        fi
        if [[ $database == own ]]; then
          :
        elif [[ -n "$safety" ]]; then
          if [[ -f "$BACKUP_DIR/$safety" ]]; then
            say "Прежняя база — в страховочном дампе $BACKUP_DIR/$safety. Вернуть её: $AVERRA_DIR/averra.sh restore-dump $BACKUP_DIR/$safety --yes; оставить как есть — $AVERRA_DIR/averra.sh restore-dump --dismiss"
          else
            say "Страховочного дампа $safety уже нет (удалён сроком хранения или руками): вернуть прежнюю базу можно только из бэкапа (averra.sh restore). Оставить как есть — $AVERRA_DIR/averra.sh restore-dump --dismiss"
          fi
        else
          say "Страховочный дамп не успел сняться — база не менялась: $AVERRA_DIR/averra.sh restore-dump --dismiss (поднимет API)"
        fi
        ;;
      failed) say "Восстановление базы из $source не удалось: $(json_field "$restore" error)" ;;
    esac
    if [[ "$kept" =~ \"files\":\[\"(.+)\"\] ]]; then
      say "Страховочные дампы в $BACKUP_DIR: ${BASH_REMATCH[1]//\",\"/, }"
    fi
    case "$note" in
      running) say "Идёт обновление до $(run_get TO): API остановлен на его время. Лог — $UPDATE_LOG" ;;
      interrupted) say "Обновление до $(run_get TO) оборвалось на полпути: повторите averra.sh update --version $(run_get TO) — он доведёт или откатит прерванное" ;;
    esac
    [[ ! -e "$SITES_STALE" ]] || say "$SITES_STALE_TEXT"
    say "Последний бэкап: ${last:-нет}"
    say "Лог: docker compose --project-directory $AVERRA_DIR logs api"
  fi
  return 1
}

# ── Голос уроков на сервере ────────────────────────────────────────────────────────────────
# Пороги — те же, что в админке (apps/api/src/modules/learn/audio-server.ts): VPS «на 4 ГБ» видит
# около 3,8 ГиБ, образ занимает около 1 ГБ, и столько же нужно на его следующую версию
VOICE_MIN_MEMORY_KB=$((3584 * 1024))
VOICE_MIN_FREE_KB=$((3 * 1024 * 1024))

# Сколько voice on и обновление ждут пробную фразу, секунд: первая загружает модель, на слабом
# сервере — минуты
VOICE_CHECK_TIMEOUT="${AVERRA_VOICE_TIMEOUT:-300}"

voice_enabled() { [[ ",$(env_get COMPOSE_PROFILES)," == *,voice,* ]]; }

# Контейнер запускается и тогда, когда модель в нём не загружается: работает ли озвучка, видно только
# по записанной фразе. Код 1 — не записалась
voice_check() {
  step "Жду пробную фразу озвучки (до $VOICE_CHECK_TIMEOUT с): первая загружает модель"
  compose exec -T api node dist/server/voice-check.js --timeout "$VOICE_CHECK_TIMEOUT"
}

# Прочие профили Compose из .env остаются как были
voice_profiles() {
  local profile rest=()
  while read -r profile; do
    [[ -z "$profile" || "$profile" == voice ]] || rest+=("$profile")
  done < <(tr ',' '\n' <<<"$(env_get COMPOSE_PROFILES)")
  [[ "$1" == off ]] || rest+=(voice)
  local IFS=,
  printf '%s' "${rest[*]-}"
}

voice_env() {
  env_set COMPOSE_PROFILES "$(voice_profiles "$1")"
  if [[ "$1" == on ]]; then env_set VOICE_URL 'http://voice:4100'; else env_set VOICE_URL ''; fi
}

cmd_voice() {
  [[ $# -eq 1 && "$1" =~ ^(on|off)$ ]] || fail 'нужно: averra.sh voice on или averra.sh voice off'
  take_lock
  [[ ! -f "$UPDATE_RUN" ]] || fail 'обновление не закончено: сначала доведите его (averra.sh status)'
  refuse_unfinished_restore 'озвучка не переключена, ничего не менялось'
  if [[ "$1" == off ]]; then
    step 'Выключаю озвучку на сервере'
    compose --profile voice rm -sf voice || fail 'контейнер озвучки не удалился (причина выше)'
    voice_env off
    compose up -d || fail 'сервисы не запустились (причина выше): повторите docker compose up -d'
    local image tags=()
    image="$(env_get AVERRA_VOICE_IMAGE)"
    [[ -n "$image" ]] || image='ghcr.io/midhey/averra-voice'
    mapfile -t tags < <(docker images --format '{{.Tag}}' "$image" 2>/dev/null | grep -v '<none>' || true)
    [[ ${#tags[@]} -eq 0 ]] || docker rmi "${tags[@]/#/$image:}" >/dev/null 2>&1 ||
      say 'Образ озвучки удалился не весь: docker image prune -a'
    say 'Озвучка на сервере выключена. Готовые записи остались в уроках.'
    say 'Новые фразы запишет компьютер, если в админке выбрать «Компьютер» (Обучение → Озвучка).'
    return 0
  fi

  [[ "$(env_get LEARN_ENABLED)" == true ]] ||
    fail 'модуль обучения выключен (LEARN_ENABLED в .env): озвучивать нечего'
  local memory free
  memory="$(awk '$1 == "MemTotal:" { print $2; exit }' "${AVERRA_MEMINFO_FILE:-/proc/meminfo}" 2>/dev/null || true)"
  if [[ "$memory" =~ ^[0-9]+$ ]] && ((memory < VOICE_MIN_MEMORY_KB)); then
    fail "на сервере $((memory / 1024)) МБ памяти, а для озвучки нужно 4 ГБ: сайт мог бы зависать. Подключите компьютер в админке (Обучение → Озвучка). Ничего не менялось"
  fi
  if [[ -z "$(env_get VOICE_URL)" ]]; then
    free="$(free_kb "$AVERRA_DIR")"
    if [[ "$free" =~ ^[0-9]+$ ]] && ((free < VOICE_MIN_FREE_KB)); then
      fail "на диске свободно $((free / 1024)) МБ, а для озвучки нужно около 3 ГБ. Ничего не менялось"
    fi
  fi
  step 'Скачиваю образ озвучки (около 1 ГБ)'
  compose --profile voice pull voice || fail 'образ озвучки не скачался, ничего не менялось'
  step 'Включаю озвучку: админка перезапустится, сайт работает'
  local profiles url
  profiles="$(env_get COMPOSE_PROFILES)"
  url="$(env_get VOICE_URL)"
  voice_env on
  if ! compose up -d || ! wait_ready; then
    env_set COMPOSE_PROFILES "$profiles"
    env_set VOICE_URL "$url"
    [[ -n "$url" ]] || compose --profile voice rm -sf voice >/dev/null 2>&1 || true
    compose up -d || true
    fail 'с озвучкой сервисы не запустились, вернул как было. Лог: docker compose logs api voice'
  fi
  voice_check ||
    fail "озвучка включена, но пробная фраза не записалась (причина выше): работает ли она, не подтверждено. Сайт и админка работают. Лог: docker compose --project-directory $AVERRA_DIR logs voice. Проверить ещё раз — $AVERRA_DIR/averra.sh voice on, выключить — $AVERRA_DIR/averra.sh voice off"
  say 'Озвучка на сервере включена и записала пробную фразу. В админке откройте «Обучение → Озвучка» и выберите «Сервер».'
}

# ── Команды ────────────────────────────────────────────────────────────────────────────────

[[ $# -ge 1 ]] || { usage; exit 1; }
command="$1"
shift
case "$command" in
  backup) cmd_backup "$@" ;;
  backups) cmd_backups "$@" ;;
  verify) cmd_verify "$@" ;;
  restore) cmd_restore "$@" ;;
  restore-dump) cmd_restore_dump "$@" ;;
  rebuild-sites) cmd_rebuild_sites "$@" ;;
  update) cmd_update "$@" ;;
  # Служебные: процесс обновления, который запускает update (см. start_worker), и доведение
  # прерванного обновления после перезагрузки (служба averra-update-resume)
  update-worker) cmd_update_worker "$@" ;;
  update-resume) cmd_update_resume "$@" ;;
  status) cmd_status "$@" ;;
  voice) cmd_voice "$@" ;;
  check-update) cmd_check_update "$@" ;;
  # Служебные: заявка из админки (служба averra-update-request) и службы systemd (install.sh,
  # прежний averra.sh после обновления)
  update-request) cmd_update_request "$@" ;;
  install-units) cmd_install_units "$@" ;;
  # Защита сервера: их зовёт и install.sh (harden-ssh --check — в сухом прогоне)
  harden-ssh) cmd_harden_ssh "$@" ;;
  disable-qemu-agent) cmd_disable_qemu_agent "$@" ;;
  # Служебная: папки этой версии — её зовёт прежний averra.sh перед запуском новой версии
  # (update_run). Договор между версиями, как install-units: не переименовывать
  ensure-dirs) [[ $# -eq 0 ]] || fail "непонятный аргумент: $1"; ensure_dirs ;;
  help | -h | --help) usage ;;
  *) fail "непонятная команда: $command. Справка: averra.sh help" ;;
esac
