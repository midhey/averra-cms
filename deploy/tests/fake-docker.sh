#!/usr/bin/env bash
# Подделка docker для tests/averra-*.test.ts: маленький «сервер» в папке FAKE_STATE. Базы — файлы
# db-<имя> с числом применённых миграций, running — запущенная версия API (stopped — остановлен),
# data/ — тома media и sites: tar и sh из «контейнера» API выполняются по-настоящему над ними
# (/data → FAKE_STATE/data). Запуск API «собирает» сайт: в builds.log — какие картинки были в
# медиатеке в эту минуту. Каждый вызов пишется в calls.log. Поведение задают переменные FAKE_*
# (см. Fakes в тесте).
# Внешняя база (AVERRA_DB_MODE=external): db-ext — её число миграций; клиент PostgreSQL — docker run
# образа postgres с переменными libpq (их значения — в pg-env.log, не в calls.log); временный
# контейнер проверки — файл container-<имя> с числом миграций восстановленного дампа и его анонимный
# том данных (VOLUME образа postgres) — файл volume-<имя>: docker rm -f удаляет только контейнер,
# том — лишь rm -fv
S="$FAKE_STATE"
args="$*"
printf 'docker %s\n' "$args" >> "$S/calls.log"
project=''
if [[ "$1" == compose && "$2" == --project-directory ]]; then project="$3"; fi
version() {
  if [[ -n "${AVERRA_VERSION:-}" ]]; then printf '%s' "$AVERRA_VERSION"; return; fi
  grep -E '^AVERRA_VERSION=' "$project/.env" | tail -n 1 | cut -d= -f2
}
db() { printf '%s/db-%s' "$S" "$1"; }
# Команда процесса и его родитель: на Linux и в Git Bash — из /proc, на Mac его нет, отвечает ps
command_of() {
  if [[ -d /proc ]]; then tr '\0' ' ' <"/proc/$1/cmdline"; else ps -ww -o command= -p "$1"; fi 2>/dev/null
}
parent_of() {
  if [[ ! -d /proc ]]; then
    ps -o ppid= -p "$1" | tr -d ' '
  elif [[ -r "/proc/$1/ppid" ]]; then
    cat "/proc/$1/ppid"
  else
    awk '/^PPid:/ {print $2}' "/proc/$1/status"
  fi
}
# Обрыв процесса обновления (kill -9 — как перезагрузка: ни trap, ни итога) и обрыв самого
# averra.sh (восстановление идёт не процессом обновления: kill -9 всех предков, которые выполняют
# averra.sh, — и подоболочки, и главного процесса)
kill_worker() {
  # Без --project-directory (docker run клиента базы) — папка установки рядом с папкой подделки
  kill -9 "$(cat "${project:-$S/../averra}/.update-pid")" 2>/dev/null
}
kill_self() {
  if [[ -n "$FAKE_MAIN_PID" ]]; then
    kill -9 "$FAKE_MAIN_PID"
    return
  fi
  local victims=() pid=$PPID
  while [[ "$pid" =~ ^[0-9]+$ && "$pid" -gt 1 ]] && command_of "$pid" | grep -q 'averra\.sh'; do
    victims+=("$pid")
    pid="$(parent_of "$pid")"
  done
  kill -9 "${victims[@]}" 2>/dev/null
}
# FAKE_KILL_ON / FAKE_KILL_SELF_ON: на первом вызове под это регулярное выражение bash обрыв до
# вызова — сам вызов не выполняется (транзакция не дошла до COMMIT)
if [[ -n "${FAKE_KILL_ON:-}" && "$args" =~ $FAKE_KILL_ON && ! -e "$S/killed" ]]; then
  : > "$S/killed"
  kill_worker
  exit 1
fi
if [[ -n "${FAKE_KILL_SELF_ON:-}" && "$args" =~ $FAKE_KILL_SELF_ON && ! -e "$S/killed" ]]; then
  : > "$S/killed"
  kill_self
  exit 1
fi
# FAKE_SIGNAL_SELF_ON: на первом вызове под это выражение главному процессу averra.sh приходит
# SIGTERM (как Ctrl+C или обрыв SSH) — его ловит trap; сам вызов не выполняется
if [[ -n "${FAKE_SIGNAL_SELF_ON:-}" && "$args" =~ $FAKE_SIGNAL_SELF_ON && ! -e "$S/signalled" ]]; then
  : > "$S/signalled"
  if [[ -n "$FAKE_MAIN_PID" ]]; then
    kill -TERM "$FAKE_MAIN_PID"
    exit 1
  fi
  pid=$PPID
  main=''
  while [[ "$pid" =~ ^[0-9]+$ && "$pid" -gt 1 ]] && command_of "$pid" | grep -q 'averra\.sh'; do
    main="$pid"
    pid="$(parent_of "$pid")"
  done
  [[ -z "$main" ]] || kill -TERM "$main" 2>/dev/null
  exit 1
fi
# FAKE_KILL_AFTER_ON / FAKE_KILL_SELF_AFTER_ON: вызов выполняется целиком (транзакция зафиксирована),
# обрыв — сразу после него
if [[ -n "${FAKE_KILL_AFTER_ON:-}" && "$args" =~ $FAKE_KILL_AFTER_ON && ! -e "$S/killed" ]]; then
  : > "$S/killed"
  trap kill_worker EXIT
fi
if [[ -n "${FAKE_KILL_SELF_AFTER_ON:-}" && "$args" =~ $FAKE_KILL_SELF_AFTER_ON && ! -e "$S/killed" ]]; then
  : > "$S/killed"
  trap kill_self EXIT
fi
# FAKE_WRITE_FAILS_FROM: с первого вызова под это выражение место на диске кончилось (см. fakeWriter)
if [[ -n "${FAKE_WRITE_FAILS_FROM:-}" && "$args" =~ $FAKE_WRITE_FAILS_FROM ]]; then : > "$S/write-fails"; fi
# FAKE_DB_DOWN_CALLS: столько обращений к базе (своей или внешней) подряд кончаются отказом, начиная
# с вызова под FAKE_DB_DOWN_FROM (без него — с первого)
if [[ -n "${FAKE_DB_DOWN_CALLS:-}" ]]; then
  [[ ! "$args" =~ ${FAKE_DB_DOWN_FROM:-.} ]] || : > "$S/db-down"
  if [[ -e "$S/db-down" && ("$args" == *"exec -T postgres "* || "$args" == *" -e PGHOST "*) ]]; then
    printf x >> "$S/db-down-calls"
    if (($(wc -c < "$S/db-down-calls") <= FAKE_DB_DOWN_CALLS)); then
      echo 'psql: error: FATAL:  the database system is starting up' >&2
      exit 2
    fi
  fi
fi
# Каких файлов медиатеки требует база: required-media и required-audio (пути, как в архиве) — рабочая
# база; required-*.dump — та, что в последнем дампе. FAKE_DELETE_AFTER_DUMP: сразу после каждого
# pg_dump из медиатеки (и из рабочей базы) уходит очередной файл этого списка — как удаление
# картинки или чистка озвучки между дампом и архивом. FAKE_BRIEF_FILE — файл, который требует только
# первый дамп: картинку загрузили и удалили, пока снималась копия
after_dump() {
  local kind count path
  for kind in media audio; do
    cp -f "$S/required-$kind" "$S/required-$kind.dump" 2>/dev/null || : > "$S/required-$kind.dump"
  done
  printf x >> "$S/dumps-done"
  count="$(wc -c < "$S/dumps-done")"
  [[ -z "${FAKE_BRIEF_FILE:-}" || "$count" -ne 1 ]] || echo "media/$FAKE_BRIEF_FILE" >> "$S/required-media.dump"
  path="$(printf '%s\n' ${FAKE_DELETE_AFTER_DUMP:-} | sed -n "${count}p")"
  [[ -n "$path" ]] || return 0
  rm -f "$S/data/media/$path"
  for kind in media audio; do
    [[ -f "$S/required-$kind" ]] || continue
    grep -vxF "media/$path" "$S/required-$kind" > "$S/required.tmp"
    mv -f "$S/required.tmp" "$S/required-$kind"
  done
}
# required_query <запрос> [.dump] — ответ базы на запросы о файлах: рабочей или, с .dump, проверочной.
# Код 1 — запрос не о них
required_query() {
  case "$1" in
    *"to_regclass('public.learn_audio')"*) [[ -n "${FAKE_NO_AUDIO_TABLE:-}" ]] && echo f || echo t ;;
    *to_regclass*) echo t ;;
    *"from media m"*) cat "$S/required-media${2:-}" 2>/dev/null || true ;;
    *"from learn_audio"*) cat "$S/required-audio${2:-}" 2>/dev/null || true ;;
    *) return 1 ;;
  esac
}
if [[ -n "$FAKE_DB_HANGS_ONCE" && "$args" =~ $FAKE_DB_HANGS_ONCE && ! -e "$S/hung-once" ]]; then
  : > "$S/hung-once"
  if [[ -x /usr/bin/sleep ]]; then /usr/bin/sleep 10; else /bin/sleep 10; fi
  echo "$args" >> "$S/db-hang-finished"
  exit 2
fi
# FAKE_DB_HANGS_FROM: с первого вызова под это выражение обращения к базе принимаются, но не отвечают
# (запрос ждёт блокировку, соединение зависло). Дождались конца — строка в db-hang-finished
if [[ -n "${FAKE_DB_HANGS_FROM:-}" ]]; then
  [[ ! "$args" =~ $FAKE_DB_HANGS_FROM ]] || : > "$S/db-hangs"
  if [[ -e "$S/db-hangs" && ("$args" == *"exec -T postgres "* || "$args" == *" -e PGHOST "*) ]]; then
    if [[ -x /usr/bin/sleep ]]; then /usr/bin/sleep 40; else /bin/sleep 40; fi
    printf '%s\n' "$args" >> "$S/db-hang-finished"
    exit 2
  fi
fi
# locked <dump|load> <предел ожидания в команде> <ответ>: таблицу держит другой сеанс (FAKE_DB_LOCKED_ON).
# С пределом команда кончается отказом, как у PostgreSQL, без него — висит
locked() {
  [[ "${FAKE_DB_LOCKED_ON:-}" == "$1" ]] || return 0
  if [[ "$args" != *"$2"* ]]; then
    if [[ -x /usr/bin/sleep ]]; then /usr/bin/sleep 40; else /bin/sleep 40; fi
    printf '%s\n' "$args" >> "$S/db-hang-finished"
    exit 2
  fi
  printf '%s\n' "$3" >&2
  [[ "$1" != load ]] || exit 3
  exit 1
}
opt() { # значение после флага: opt -d
  local flag="$1"; shift
  while [[ $# -gt 0 ]]; do [[ "$1" == "$flag" ]] && { printf '%s' "$2"; return; }; shift; done
}
case "$args" in
  "run --rm -i --cap-drop ALL --security-opt no-new-privileges:true -v "*":/run/averra-db:ro "*)
    # Клиент внешней базы: что он получил переменными окружения (пароль — только здесь)
    printf 'host=%s port=%s user=%s password=%s db=%s sslmode=%s rootcert=%s\n' "${PGHOST:-}" \
      "${PGPORT:-}" "${PGUSER:-}" "${PGPASSWORD:-}" "${PGDATABASE:-}" "${PGSSLMODE:-}" \
      "${PGSSLROOTCERT:-}" >> "$S/pg-env.log"
    if [[ -n "${FAKE_EXT_DOWN:-}" ]]; then
      echo 'psql: error: connection to server failed: Connection timed out' >&2
      exit 2
    fi
    case "$args" in
      *" pg_dump -Fc"*)
        [[ -z "${FAKE_DUMP_FAILS:-}" ]] || exit 1
        locked dump --lock-wait-timeout= 'pg_dump: error: query failed: ERROR:  canceling statement due to statement timeout
pg_dump: detail: Query was: LOCK TABLE public.leads IN ACCESS SHARE MODE'
        # umask процесса, в чей stdout пишется дамп: файл дампа создан с ним (на Windows права
        # файла не видны — видно, с какой маской его создавали)
        umask >> "$S/dump-umask.log"
        printf 'DUMP %s\n' "$(cat "$(db ext)")"
        after_dump ;;
      *"--single-transaction"*)
        dump="$(cat)"
        locked load 'SET LOCAL lock_timeout' 'psql:/tmp/averra-clean.sql:46: ERROR:  55P03: canceling statement due to lock timeout'
        if [[ -n "${FAKE_LOAD_FAILS:-}" ]]; then
          echo 'pg_restore: connecting to database' >&2
          echo 'psql:/tmp/averra.sql:42: ERROR:  permission denied to create extension "pg_trgm"' >&2
          echo 'CONTEXT:  COPY leads, line 1: "Иван ivan@example.test"' >&2
          exit 3
        fi
        printf '%s\n' "${dump#DUMP }" > "$(db ext)"
        [[ -z "$FAKE_RESTORED_SITE" ]] || echo "$FAKE_RESTORED_SITE" > "$S/site-id"
        [[ -z "$FAKE_LOST_COMMIT" ]] || exit 2 ;;
      *" psql "*)
        query="${*: -1}"
        case "$query" in
          *drizzle*) cat "$(db ext)" ;;
          *'select id from sites'*) cat "$S/site-id" ;;
          *'select 1') echo 1 ;;
          *server_version_num*) echo "${FAKE_EXT_SERVER_VERSION:-180006}" ;;
          *) required_query "$query" || echo 12 ;;
        esac ;;
    esac
    exit 0 ;;
  "run -d --rm --name averra-verify-"*)
    name="$(opt --name "$@")"
    : > "$S/container-$name"
    : > "$S/volume-$name"
    echo "id-$name" ;;
  "ps -aq --filter label=averra.verify=1")
    for file in "$S"/container-*; do [[ -e "$file" ]] && printf '%s\n' "${file##*/container-}"; done
    exit 0 ;;
  "rm -f "* | "rm -fv "*)
    volumes="$2"
    shift 2
    for name in "$@"; do
      rm -f "$S/container-$name"
      [[ "$volumes" != -fv ]] || rm -f "$S/volume-$name"
    done ;;
  "exec "*"averra-verify-"*)
    name="$(awk '{for (i = 1; i <= NF; i++) if ($i ~ /^averra-verify-/) print $i}' <<<"$args")"
    [[ -f "$S/container-$name" ]] || exit 1
    case "$args" in
      *pg_isready*) exit 0 ;;
      *pg_restore*)
        dump="$(cat)"
        [[ "${FAKE_RESTORE_FAILS_INTO:-}" != verify-container ]] || exit 1
        printf '%s\n' "${dump#DUMP }" > "$S/container-$name" ;;
      *'select id from sites'*) echo "$FAKE_RESTORED_SITE" ;;
      *drizzle*) cat "$S/container-$name" ;;
      *) required_query "${*: -1}" .dump || echo 12 ;;
    esac ;;
  *"compose version"*|"info") exit 0 ;;
  *" pull "*|*" pull") [[ -z "${FAKE_PULL_FAILS:-}" ]] || exit 1; exit 0 ;;
  *"exec -T postgres pg_dump"*)
    [[ -z "${FAKE_DUMP_FAILS:-}" ]] || exit 1
    printf 'DUMP %s\n' "$(cat "$(db averra)")"
    after_dump ;;
  *"exec -T postgres createdb"*) : > "$(db "${@: -1}")" ;;
  *"exec -T postgres dropdb"*) rm -f "$(db "${@: -1}")" ;;
  *"exec -T postgres pg_restore"*)
    target="$(opt -d "$@")"
    dump="$(cat)"
    [[ "${FAKE_RESTORE_FAILS_INTO:-}" != "$target" ]] || exit 1
    [[ -f "$(db "$target")" ]] || exit 1
    printf '%s' "${dump#DUMP }" > "$(db "$target")" ;;
  *"exec -T postgres psql"*)
    name="$(opt -d "$@")"
    query="${@: -1}"
    if [[ "$query" == *"from pg_database where datname = '"* ]]; then
      wanted="$(sed -E "s/.*datname = '([a-z0-9_]+)'.*/\1/" <<<"$query")"
      if [[ -f "$(db "$wanted")" ]]; then echo 1; else echo 0; fi
      exit 0
    fi
    if [[ "$query" == *"from pg_database where datname ~"* ]]; then
      for file in "$S"/db-averra_*; do
        [[ -e "$file" ]] && printf '%s\n' "${file##*/db-}"
      done
      exit 0
    fi
    if [[ "$query" == *"RENAME TO"* ]]; then
      from="$(sed -E 's/ALTER DATABASE ([a-z0-9_]+) RENAME TO ([a-z0-9_]+)/\1/' <<<"$query")"
      to="$(sed -E 's/ALTER DATABASE ([a-z0-9_]+) RENAME TO ([a-z0-9_]+)/\2/' <<<"$query")"
      [[ -f "$(db "$from")" && ! -f "$(db "$to")" ]] || exit 1
      [[ " ${FAKE_RENAME_FAILS_FROM:-} " != *" $from "* ]] || exit 1
      if [[ "$from" == averra_restore && -n "$FAKE_RESTORED_SITE" ]]; then
        echo "$FAKE_RESTORED_SITE" > "$S/site-id"
      fi
      mv "$(db "$from")" "$(db "$to")"
      exit 0
    fi
    [[ -s "$(db "$name")" ]] || exit 1
    case "$query" in
      *drizzle*) cat "$(db "$name")" ;;
      *'select id from sites'*) cat "$S/site-id" ;;
      *) required_query "$query" "$([[ "$name" == averra ]] || echo .dump)" || echo 12 ;;
    esac ;;
  *" run --rm --no-deps -T --entrypoint tar api "*)
    # В 0.21.0 архив снимался прямым вызовом tar.
    COPYFILE_DISABLE=1 tar '--exclude=media/.averra-*' -C "$S/data" -cf - media | gzip ;;
  *" run --rm --no-deps -T --entrypoint sh api -c tar "*)
    if [[ -n "${FAKE_BAD_MEDIA:-}" ]]; then echo 'не архив'; exit 0; fi
    # Архив пишется по-настоящему; FAKE_MEDIA_TAR_CODE — с каким кодом после этого кончился tar,
    # FAKE_MEDIA_RUN_CODE — сам docker compose run
    script="${*: -1}"
    tar() {
      # tar на Mac дополняет сжатый архив нулями, и gzip -t в averra.sh счёл бы его битым: там
      # сжимает gzip. COPYFILE_DISABLE — без служебных файлов macOS (._имя)
      if [[ "$OSTYPE" == darwin* ]]; then
        COPYFILE_DISABLE=1 command tar "${@/#-czf/-cf}" | gzip
        [[ "${PIPESTATUS[0]}" == 0 ]]
      else
        command tar "$@"
      fi && return "${FAKE_MEDIA_TAR_CODE:-0}"
    }
    export -f tar
    export FAKE_MEDIA_TAR_CODE
    bash -c "${script//\/data /$S/data }" || exit $?
    exit "${FAKE_MEDIA_RUN_CODE:-0}" ;;
  *" ps --status running --services"*)
    echo postgres
    running="$(cat "$S/running" 2>/dev/null)"
    [[ -z "$running" || "$running" == stopped ]] || echo api
    # Озвучка включена профилем Compose; FAKE_VOICE_DOWN — её контейнер не держится
    [[ -n "${FAKE_VOICE_DOWN:-}" ]] || ! grep -qE '^COMPOSE_PROFILES=(.*,)?voice' "$project/.env" || echo voice
    [[ " ${FAKE_CADDY_DOWN:-} " == *" $(version) "* ]] || echo caddy ;;
  *"exec -T api node dist/server/status.js"*)
    [[ "$(cat "$S/running" 2>/dev/null)" != stopped ]] || exit 1
    echo '{"version":"from-api"}' ;;
  *"exec -T api node dist/server/voice-check.js"*)
    if [[ -n "${FAKE_VOICE_DOWN:-}" ]]; then echo 'Контейнер озвучки не отвечает' >&2; exit 1; fi
    if [[ -n "${FAKE_VOICE_CHECK_FAILS:-}" ]]; then
      echo 'Контейнер озвучки ответил 503' >&2
      exit 1
    fi
    echo 'Пробная фраза записана за 1,2 с' ;;
  *"exec -T api node -e"*)
    running="$(cat "$S/running" 2>/dev/null)"
    [[ -n "$running" && "$running" != stopped && " ${FAKE_UNHEALTHY:-} " != *" $running "* ]] ;;
  *" stop api"*)
    [[ -z "${FAKE_STOP_FAILS_AFTER_START:-}" || ! -f "$S/builds.log" ]] || exit 1
    echo stopped > "$S/running" ;;
  # Только база: API и остальное не запускаются
  *" up -d postgres") exit 0 ;;
  *" up -d"*)
    # FAKE_UP_FAILS_ONCE: первый запуск сервисов кончается ошибкой (Docker не создал контейнер,
    # занят порт), ничего не запустив; следующие — как обычно
    if [[ -n "${FAKE_UP_FAILS_ONCE:-}" && ! -e "$S/up-failed" ]]; then
      : > "$S/up-failed"
      echo 'Error response from daemon: failed to create task for container' >&2
      exit 1
    fi
    if [[ -n "$FAKE_UPLOAD_ON_START" && ! -e "$S/builds.log" ]]; then
      echo accepted > "$S/data/media/site/uploaded.jpg"
    fi
    v="$(version)"
    echo "$v" > "$S/running"
    printf 'compose.yaml=%s\n' "$(head -n 1 "$project/compose.yaml")" >> "$S/calls.log"
    # API при старте собирает опубликованные сайты из медиатеки — какая она в эту минуту
    printf 'build %s: %s\n' "$v" "$(cd "$S/data/media" && find . -path './.averra-*' -prune -o -type f -printf '%P\n' | sort | tr '\n' ' ')" >> "$S/builds.log"
    # Миграция применяется один раз на базу, как у настоящего мигратора
    working=averra
    [[ ! -f "$(db ext)" ]] || working=ext
    if [[ "$v" == "${FAKE_MIGRATES_ON:-}" && -f "$(db $working)" && "$(cat "$(db $working)")" == 15 ]]; then
      echo $(( $(cat "$(db $working)") + 1 )) > "$(db $working)"
    fi ;;
  *" run --rm --no-deps -T --entrypoint sh api -c "*)
    # Скрипт — последним аргументом, над папками томов подделки. FAKE_SH_FAILS_ON: скрипт с этой
    # подстрокой выполняется, но кончается сбоем (как упавший последний шаг)
    script="${*: -1}"
    # FAKE_SH_REFUSES_ON: контейнер со скриптом с этой подстрокой не запускается (сбой Docker) — сам
    # скрипт не выполняется; FAKE_SH_REFUSES_TIMES — столько раз, без неё — всегда
    if [[ -n "${FAKE_SH_REFUSES_ON:-}" && "$script" == *"$FAKE_SH_REFUSES_ON"* ]]; then
      printf x >> "$S/sh-refused"
      if (($(wc -c < "$S/sh-refused") <= ${FAKE_SH_REFUSES_TIMES:-1000})); then
        echo 'Error response from daemon: failed to create task for container' >&2
        exit 125
      fi
    fi
    bash -c "${script//\/data\//$S/data/}" || exit $?
    [[ -z "${FAKE_SH_FAILS_ON:-}" || "$script" != *"$FAKE_SH_FAILS_ON"* ]] || exit 1 ;;
  *" run --rm --no-deps"*) cat > /dev/null ;;
  *"--entrypoint cat"*)
    [[ -z "${FAKE_NO_DEPLOY_FILES:-}" ]] || exit 0
    image="$(awk '{for (i = 1; i <= NF; i++) if ($i ~ /averra-api:/) print $i}' <<<"$args")"
    case "$args" in
      *compose.external.yaml) echo "# compose external $image" ;;
      *compose.yaml)
        echo "# compose $image"
        [[ -z "${FAKE_NEXT_VOICE:-}" ]] || echo '    image: ${AVERRA_VOICE_IMAGE:-averra-voice}' ;;
      # averra.sh новой версии: запоминает, с какими командами его позвали (передача управления),
      # сколько раз к этой минуте поднимали сервисы и из какой папки его запустили
      *averra.sh)
        printf '#!/usr/bin/env bash\n# averra.sh %s\n' "$image"
        cat <<'NEXT'
printf '%s (up -d: %s, папка: %s)\n' "$*" "$(grep -c 'up -d' "$FAKE_STATE/calls.log" 2>/dev/null)" \
  "$(basename "$(dirname "$0")")" >> "$FAKE_STATE/next-averra.log"
NEXT
        ;;
    esac ;;
  "manifest inspect "*)
    # Образ версии в реестре; FAKE_NO_MANIFEST — образов этой версии (или
    # одного образа, имя:версия) там ещё нет
    [[ -z "${FAKE_NO_MANIFEST:-}" || "$args" != *[:/]"$FAKE_NO_MANIFEST" ]] || exit 1 ;;
  *"release-info.js"*)
    # Разбор ответа источника релизов в образе API: что пришло на stdin — в файл, ответ — из
    # FAKE_RELEASE_OUT (по умолчанию — релиз 0.7.0)
    cat > "$S/release-body"
    [[ -z "${FAKE_RELEASE_FAILS:-}" ]] || exit "$FAKE_RELEASE_FAILS"
    release='{"version":"0.7.0","publishedAt":"2026-10-20T10:00:00Z","notes":"Новое"}'
    printf '%s\n' "${FAKE_RELEASE_OUT:-$release}" ;;
  *"rclone/rclone"*" obscure -"*)
    read -r secret
    printf 'secret-on-stdin=%s\n' "$([[ -n "$secret" ]] && echo yes)" >> "$S/calls.log"
    echo OBSCURED ;;
  *"rclone/rclone"*)
    printf 'rclone-env key=%s secret=%s password=%s\n' "${RCLONE_CONFIG_AVERRAS3_ACCESS_KEY_ID:-}" \
      "${RCLONE_CONFIG_AVERRAS3_SECRET_ACCESS_KEY:+set}" "${RCLONE_CONFIG_AVERRA_PASSWORD:-}" >> "$S/calls.log"
    case "$args" in
      *" copy /backup "*)
        # Оборванная выгрузка: в хранилище успел попасть только дамп
        if [[ -n "${FAKE_RCLONE_PARTIAL:-}" ]]; then
          printf '%s/db.dump\n' "${args##*averra:}" >> "$S/remote.list"
          exit 1
        fi
        [[ -z "${FAKE_RCLONE_FAILS:-}" ]] || exit 1
        # Выгруженное «появляется» в хранилище: его увидит следующий lsf
        printf "${args##*averra:}/%s\n" db.dump media.tar.gz manifest.json SHA256SUMS >> "$S/remote.list"
        host="$(sed -E 's/.*-v (.+):\/backup:ro .*/\1/' <<<"$args")"
        [[ ! -e "$host/missing-files.txt" ]] || echo "${args##*averra:}/missing-files.txt" >> "$S/remote.list" ;;
      *" copyto /backup/SHA256SUMS "*)
        # Признак конца выгрузки (COMPLETE)
        [[ -z "${FAKE_RCLONE_FAILS:-}" ]] || exit 1
        printf '%s\n' "${args##*averra:}" >> "$S/remote.list" ;;
      *" copy averra:"*" /restore"*)
        # Скачивание: из «хранилища» $S/remote/<имя> в папку, смонтированную как /restore
        [[ -z "${FAKE_RCLONE_FAILS:-}" ]] || exit 1
        name="$(sed -E 's/.* copy averra:([^ ]+) \/restore.*/\1/' <<<"$args")"
        host="$(sed -E 's/.*-v (.+):\/restore .*/\1/' <<<"$args")"
        [[ -d "$S/remote/$name" ]] || exit 1
        cp -R "$S/remote/$name/." "$host/" ;;
      *" lsf --dirs-only "*)
        cut -d/ -f1 "$S/remote.list" 2>/dev/null | sort -u | sed 's|$|/|' ;;
      *" lsf "*)
        [[ -z "${FAKE_LSF_FAILS:-}" ]] || exit 1
        # FAKE_REMOTE — целые копии прежних версий (четыре файла, без COMPLETE), FAKE_REMOTE_PARTIAL —
        # оборванные (один дамп)
        for name in ${FAKE_REMOTE:-}; do
          printf "${name%/}/%s\n" db.dump media.tar.gz manifest.json SHA256SUMS
        done
        for name in ${FAKE_REMOTE_PARTIAL:-}; do printf '%s/db.dump\n' "${name%/}"; done
        cat "$S/remote.list" 2>/dev/null || true ;;
      *" purge "*)
        [[ -z "${FAKE_PURGE_FAILS:-}" ]] || exit 1
        [[ ! -f "$S/remote.list" ]] || { grep -v "^${args##*averra:}/" "$S/remote.list" > "$S/remote.tmp"; mv -f "$S/remote.tmp" "$S/remote.list"; } ;;
    esac ;;
  # Образы на «сервере»: теги из FAKE_IMAGE_TAGS у каждого репозитория; удалённые — в rmi.log
  "images --format {{.Tag}} "*) printf '%s\n' ${FAKE_IMAGE_TAGS:-} ;;
  "rmi "*) printf '%s\n' "${@:2}" >> "$S/rmi.log" ;;
  *) exit 0 ;;
esac
