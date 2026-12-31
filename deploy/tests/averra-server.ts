import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll } from 'vitest'
import { bash, pathEntry, posix, systemBin, tempDir } from './bash'

// Скрипт управления установкой deploy/averra.sh без Docker: настоящий bash, а docker, flock,
// sleep — подделки первыми в PATH. Подделка docker ведёт маленький «сервер»: базы — файлы с числом
// применённых миграций, запущенная версия API, здоровье по версии. Так проверяются решения скрипта
// по итогам шагов (бэкап, проверка, откат), а не сам Docker — он в чек-листе живой проверки
// (документация: Установка и сопровождение → Чек-лист живой проверки)

const original = fileURLToPath(new URL('../averra.sh', import.meta.url))

/**
 * averra.sh узнаёт свой update-worker по /proc, а на Mac его нет. Скрипт работает только на Linux,
 * поэтому сам он не меняется: тесты на Mac берут копию, где тот же ответ даёт ps
 */
function macScript() {
  const fromProc = `tr '\\0' ' ' <"/proc/$pid/cmdline"`
  const text = readFileSync(original, 'utf8')
  if (text.split(fromProc).length !== 2) {
    throw new Error('averra.sh читает /proc иначе: поправьте замену для Mac в averra-server.ts')
  }
  const dir = mkdtempSync(join(tmpdir(), 'averra-script-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const copy = join(dir, 'averra.sh')
  writeFileSync(
    copy,
    text.replace(fromProc, () => 'ps -ww -o command= -p "$pid"'),
  )
  return copy
}
export const script = process.platform === 'darwin' ? macScript() : original

export type Fakes = {
  /** compose pull падает */
  pullFails?: boolean
  /** Свободно на диске, КБ (df); по умолчанию — с большим запасом */
  freeKb?: number
  /** pg_dump падает */
  dumpFails?: boolean
  /**
   * pg_restore в эту базу падает (averra_verify — проверка бэкапа, averra_restore — восстановление)
   */
  restoreFailsInto?: string
  /** Эти версии API не отвечают на /api/health/ready */
  unhealthy?: string[]
  /** Запуск этой версии применяет новую миграцию */
  migratesOn?: string
  /** Архив медиатеки битый */
  badMedia?: boolean
  /** Код, с которым кончается tar медиатеки, хотя архив дописан */
  mediaTarCode?: number
  /** Код самого docker compose run после удачного архива медиатеки */
  mediaRunCode?: number
  /** Столько обращений к базе подряд кончаются отказом: она ещё поднимается или пропала связь */
  dbDownCalls?: number
  /** С какого вызова docker (регулярное выражение) база не отвечает; без него — с первого */
  dbDownFrom?: string
  /** С какого вызова docker (регулярное выражение) база принимает запросы, но не отвечает на них */
  dbHangsFrom?: string
  /** Только первый совпавший запрос зависает, повтор может пройти. */
  dbHangsOnce?: string
  dbTransferTimeout?: number
  /** Таблицу внешней базы держит другой сеанс: страховочный дамп (dump) или загрузка (load) её ждут */
  dbLockedOn?: 'dump' | 'load'
  /** Сколько секунд откат ждёт ответа базы (AVERRA_DB_TIMEOUT) */
  dbTimeout?: number
  /** В образе нет compose.yaml и averra.sh */
  noDeployFiles?: boolean
  /** В compose.yaml новой версии есть сервис озвучки */
  nextVoice?: boolean
  /** Контейнер озвучки не держится в running (модель не загрузилась, мало памяти) */
  voiceDown?: boolean
  /** Пробная фраза озвучки не записалась */
  voiceCheckFails?: boolean
  /** rclone copy падает */
  rcloneFails?: boolean
  /** Выгрузка обрывается: в хранилище успевает попасть только дамп */
  rclonePartial?: boolean
  /** Целые копии прежних версий во внешнем хранилище (rclone lsf): без признака COMPLETE */
  remote?: string[]
  /** Оборванные выгрузки во внешнем хранилище: один дамп */
  remotePartial?: string[]
  /** rclone lsf падает */
  lsfFails?: boolean
  /** rclone purge падает */
  purgeFails?: boolean
  /** У этих версий Caddy не держится в running (ошибка в Caddyfile, битый образ) */
  caddyDown?: string[]
  /**
   * Процесс обновления убивается (kill -9) на первом вызове docker, подходящем под это регулярное
   * выражение (часто — просто подстрока)
   */
  killOn?: string
  /** Переименование этих баз падает (ALTER DATABASE <имя> RENAME …) */
  renameFailsFrom?: string[]
  /** Чем отвязывать процесс обновления (по умолчанию setsid: systemd на машине тестов нет) */
  detach?: 'systemd-run'
  /** Вывод команды идёт в канал, который закрывается после стольких строк (обрыв SSH, Ctrl+C) */
  headLines?: number
  /** Замок .averra.lock занят: идёт бэкап, восстановление или другое обновление */
  lockHeld?: boolean
  /** Скрипт sh из контейнера API с этой подстрокой выполняется, но кончается сбоем */
  shFailsOn?: string
  /** Контейнер со скриптом sh с этой подстрокой не запускается: скрипт не выполняется */
  shRefusesOn?: string
  /** Столько раз подряд, потом — как обычно; без него — всегда */
  shRefusesTimes?: number
  /** Перенос этой записи тома медиатеки в .averra-before-restore падает (кончилось место) */
  mvFailsOn?: string
  /** Возврат этой записи из .averra-before-restore в корень тома падает */
  mvBackFailsOn?: string
  /** Перенос этой записи (содержимое бэкапа) из корня тома в .averra-restore-aside падает */
  mvAsideFailsOn?: string
  /** На диск не пишется: install, cp или mktemp с аргументами под это выражение bash падает */
  writeFailsOn?: string
  /** С какого вызова docker (регулярное выражение) это начинается; без него — сразу */
  writeFailsFrom?: string
  /** rmdir падает: обрыв между возвратом последней папки и уборкой служебных */
  rmdirFails?: boolean
  /**
   * curl не достучался до источника релизов (нет сети); http — источник ответил 4xx/5xx;
   * too-big — ответ больше предела
   */
  curlFails?: boolean | 'http' | 'too-big'
  /** Какие теги есть у образов API и Caddy на сервере (docker images) */
  imageTags?: string[]
  /** Что ответил разбор релиза в образе API (по умолчанию — релиз 0.7.0) */
  releaseOut?: string
  /** Разбор релиза в образе API не нашёл подходящего релиза; docker — сам контейнер не запустился */
  releaseFails?: boolean | 'docker'
  /** Path-юнит заявок выключен (systemctl is-enabled — нет), хотя install-units его не выключал */
  noWatch?: boolean
  /** Path-юнит заявок включён, но упал (systemctl is-active — нет): упёрся в предел запусков */
  watchFailed?: boolean
  /** systemd-run не запустил процесс обновления */
  systemdRunFails?: boolean
  /** Образов этой версии (или одного образа, имя:версия) ещё нет в реестре */
  noManifest?: string
  /** Внешняя база не отвечает (клиент PostgreSQL не соединяется) */
  extDown?: boolean
  uploadOnStart?: boolean
  stopFailsAfterStart?: boolean
  lostCommit?: boolean
  restoredSite?: string
  /** Загрузка дампа во внешнюю базу (одна транзакция) падает — база не меняется */
  loadFails?: boolean
  /**
   * Сам averra.sh убивается (kill -9, как перезагрузка) на первом вызове docker под это регулярное
   * выражение: для команд, которые идут не процессом обновления (восстановление)
   */
  killSelfOn?: string
  /**
   * То же, но вызов выполняется целиком (транзакция загрузки зафиксирована), а обрыв — сразу после
   * него: процесса обновления (killAfterOn) или самого averra.sh (killSelfAfterOn)
   */
  killAfterOn?: string
  killSelfAfterOn?: string
  /**
   * Файлы медиатеки, которые удаляют между дампом и архивом: по одному после каждого pg_dump (и из
   * рабочей базы тоже — следующий дамп их уже не требует)
   */
  deleteAfterDump?: string[]
  /** Картинка, которую загрузили после начала бэкапа и удалили до архива: она есть только в первом дампе */
  briefFile?: string
  /** В базе из дампа нет таблицы озвучки (бэкап прежней версии) */
  noAudioTable?: boolean
  /** Что внешняя база отвечает на show server_version_num (по умолчанию PostgreSQL 18) */
  extServerVersion?: string
  /** Фиксированное время для проверки совпавших имён страховочных дампов */
  now?: string
  /** Первый docker compose up -d кончается ошибкой, ничего не запустив */
  upFailsOnce?: boolean
  /**
   * Главному процессу averra.sh приходит SIGTERM (Ctrl+C, обрыв SSH) на первом вызове docker под это
   * регулярное выражение; сам вызов не выполняется
   */
  signalSelfOn?: string
}

/** curl: запоминает аргументы и кладёт в файл из -o ответ GitHub о последнем релизе */
const FAKE_CURL = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_STATE/curl.log"
[[ -z "\${FAKE_CURL_FAILS:-}" ]] || exit "\${FAKE_CURL_FAILS}"
out=''
while [[ $# -gt 0 ]]; do [[ "$1" != -o ]] || out="$2"; shift; done
printf '%s' '[{"tag_name":"v0.7.0","body":"## Новое"}]' > "$out"
`

/**
 * systemctl: запоминает команды. is-enabled и is-active path-юнита заявок — «да», пока последней
 * командой для него не было disable (или FAKE_NO_WATCH: юнит выключили руками; FAKE_WATCH_FAILED —
 * упал, is-active — нет); в журнал is-enabled и is-active не пишутся
 */
const FAKE_SYSTEMCTL = String.raw`#!/usr/bin/env bash
if [[ "$1" == is-enabled || "$1" == is-active ]]; then
  [[ -z "${'$'}{FAKE_NO_WATCH:-}" ]] || exit 1
  [[ "$1" != is-active || -z "${'$'}{FAKE_WATCH_FAILED:-}" ]] || exit 3
  last="$(grep 'averra-update-request.path' "$FAKE_STATE/systemctl.log" 2>/dev/null | tail -n 1)"
  [[ "$last" != disable* ]]
  exit $?
fi
printf '%s\n' "$*" >> "$FAKE_STATE/systemctl.log"
`

/**
 * systemd-run: запоминает аргументы и запускает команду в фоне с выводом в файл из StandardOutput.
 * Как настоящий, не ждёт конца команды
 */
const FAKE_SYSTEMD_RUN = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_STATE/systemd-run.log"
[[ -z "\${FAKE_SYSTEMD_RUN_FAILS:-}" ]] || exit 1
log=''
while [[ $# -gt 0 && "$1" == -* ]]; do
  case "$1" in
    --property=StandardOutput=append:*) log="\${1#--property=StandardOutput=append:}" ;;
    --setenv=*) export "\${1#--setenv=}" ;;
  esac
  shift
done
"$@" </dev/null >>"$log" 2>&1 &
`

/**
 * mv: перенос записи с именем FAKE_MV_FAILS_ON в .averra-before-restore падает (кончилось место),
 * возврат записи FAKE_MV_BACK_FAILS_ON из неё в корень тома и перенос FAKE_MV_ASIDE_FAILS_ON в
 * .averra-restore-aside — тоже; остальные записи той же команды переносятся. Всё прочее — настоящий mv
 */
const FAKE_MV = `#!/usr/bin/env bash
broken=''
[[ "$1 $2" != "-t .averra-before-restore" ]] || broken="\${FAKE_MV_FAILS_ON:-}"
[[ "$1 $2" != "-t ." ]] || broken="\${FAKE_MV_BACK_FAILS_ON:-}"
[[ "$1 $2" != "-t .averra-restore-aside" ]] || broken="\${FAKE_MV_ASIDE_FAILS_ON:-}"
if [[ -n "$broken" ]]; then
  dir="$2"
  shift 2
  code=0
  for source in "$@"; do
    # Возврат — только из .averra-before-restore: распакованный бэкап встаёт в корень той же командой
    if [[ "\${source##*/}" == "$broken" && ! ("$dir" == . && "$source" == *.averra-restore/media/*) ]]; then
      echo "mv: cannot move '$source': No space left on device" >&2
      code=1
    else
      ${systemBin}/mv -t "$dir" "$source" || code=$?
    fi
  done
  exit $code
fi
exec ${systemBin}/mv "$@"
`

/**
 * install, cp и mktemp: с аргументами под FAKE_WRITE_FAILS_ON — как при полном диске: в файле
 * назначения остаётся начало, код 1. Остальные вызовы — настоящие. FAKE_WRITE_FAILS_FROM — диск
 * кончился не сразу, а с этого вызова docker (отметку write-fails ставит его подделка)
 */
const fakeWriter = (name: string) => `#!/usr/bin/env bash
if [[ -n "\${FAKE_WRITE_FAILS_ON:-}" && "${name} $*" =~ $FAKE_WRITE_FAILS_ON &&
  (-z "\${FAKE_WRITE_FAILS_FROM:-}" || -e "$FAKE_STATE/write-fails") ]]; then
  [[ ${name} == mktemp ]] || head -c 5 "\${@: -2:1}" > "\${@: -1}"
  echo "${name}: No space left on device" >&2
  exit 1
fi
exec ${systemBin}/${name} "$@"
`

const FAKE_DOCKER = readFileSync(
  fileURLToPath(new URL('./fake-docker.sh', import.meta.url)),
  'utf8',
)

const BASE_ENV = [
  'AVERRA_VERSION=0.6.0',
  'AVERRA_API_IMAGE=ghcr.io/midhey/averra-api',
  'SITE_DOMAIN=example.ru',
  'BACKUP_PASSPHRASE=парольшифрованиябэкапов',
]

/** id сайта, который подделка базы отвечает на запрос о сайте установки */
export const SITE_ID = '0b3f2c4e-1d2a-4c5b-8e9f-0a1b2c3d4e5f'

/** Папка установки, как её оставляет install.sh: averra.sh, compose.yaml, .env, состояние */
/** Пароль внешней базы со знаками, которые ломают адреса и .env: @ $ # % : */
export const EXT_PASSWORD = 'p@ss$w#rd%:1'
/** Адрес внешней базы, как его пишет install.sh: пароль percent-encoded, в одинарных кавычках */
// $ — без кодирования: в адресе он законен, и его держат одинарные кавычки в .env
export const EXT_URL =
  'postgres://averra_app:p%40ss$w%23rd%25%3A1@db.example.test:6432/averra_site?sslmode=verify-full'
const EXT_ENV = [
  'AVERRA_DB_MODE=external',
  `DATABASE_URL='${EXT_URL}'`,
  'AVERRA_PG_IMAGE=postgres:18.6-alpine3.24',
]

export function server(options: { env?: string[]; migrations?: number; external?: boolean } = {}) {
  const root = tempDir('averra-server')
  const dir = join(root, 'averra')
  const fake = join(root, 'fake')
  const bin = join(root, 'bin')
  // Тома media и sites: по ним по-настоящему ходят tar и sh «контейнера» API
  const volumes = [join(fake, 'data', 'media', 'site'), join(fake, 'data', 'sites')]
  // Юниты systemd — в свою папку теста, а не в /etc/systemd
  const systemd = join(root, 'systemd')
  for (const path of [dir, fake, bin, systemd, ...volumes]) {
    mkdirSync(path, { recursive: true })
  }
  copyFileSync(script, join(dir, 'averra.sh'))
  writeFileSync(join(dir, 'compose.yaml'), '# compose прежний\n')
  writeFileSync(
    join(dir, '.env'),
    `${[...BASE_ENV, ...(options.external ? EXT_ENV : []), ...(options.env ?? [])].join('\n')}\n`,
  )
  // Своя база — файл db-averra; внешняя — db-ext (база на другом сервере)
  writeFileSync(
    join(fake, options.external ? 'db-ext' : 'db-averra'),
    `${options.migrations ?? 15}\n`,
  )
  // id сайта установки в базе (своей и внешней)
  writeFileSync(join(fake, 'site-id'), `${SITE_ID}\n`)
  writeFileSync(join(fake, 'running'), '0.6.0\n')
  writeFileSync(join(fake, 'data', 'media', 'site', 'original.jpg'), 'картинка')
  const write = (name: string, body: string) => {
    writeFileSync(join(bin, name), body)
    chmodSync(join(bin, name), 0o755)
  }
  write('docker', FAKE_DOCKER)
  write(
    'date',
    `#!/usr/bin/env bash
if [[ -n "\${FAKE_NOW:-}" && ( "$*" == '-u +%s' || "$*" == '-u +%Y%m%d-%H%M%S' ) ]]; then
  exec ${systemBin}/date -u -d "$FAKE_NOW" "\${@: -1}"
fi
exec ${systemBin}/date "$@"
`,
  )
  // Ключи замка запоминаются: доведение после перезагрузки ждёт его (-w), остальные — нет (-n)
  write(
    'flock',
    '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$FAKE_STATE/flock.log"\n[[ -z "$FAKE_LOCKED" ]] || exit 1\n',
  )
  // sleep — короткая настоящая пауза при любом аргументе: ждать секунды тестам незачем, а без паузы
  // циклы ожидания averra.sh (follow_update) крутятся вхолостую и на каждом круге запускают
  // процессы, отнимая процессор у фонового обновления, которого ждут
  write('sleep', `#!/usr/bin/env bash\nexec ${systemBin}/sleep 0.05\n`)
  // df: свободное место задаёт тест (FAKE_FREE_KB), иначе — с запасом, чтобы диск машины не влиял
  write(
    'df',
    `#!/usr/bin/env bash
printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\nfake 999999999 0 %s 0%% /\\n' "\${FAKE_FREE_KB:-999999999}"
`,
  )
  // setsid есть на любом Linux, в Git Bash его нет: здесь процесс просто уходит в фон
  write('setsid', '#!/usr/bin/env bash\nexec "$@"\n')
  write('systemd-run', FAKE_SYSTEMD_RUN)
  write('mv', FAKE_MV)
  for (const name of ['install', 'cp', 'mktemp']) write(name, fakeWriter(name))
  write(
    'rmdir',
    `#!/usr/bin/env bash
[[ -z "\${FAKE_RMDIR_FAILS:-}" ]] || exit 1
exec ${systemBin}/rmdir "$@"
`,
  )
  // Сброс дисков всей машины тестам не нужен
  write('sync', '#!/usr/bin/env bash\nexit 0\n')
  write('curl', FAKE_CURL)
  // systemctl и chown — только запоминают: тесты не трогают systemd машины и владельцев файлов
  write('systemctl', FAKE_SYSTEMCTL)
  write('chown', '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$FAKE_STATE/chown.log"\n')

  function run(args: string[], fakes: Fakes = {}) {
    const inBash = fakes.headLines
      ? `PATH="$AVERRA_FAKE_BIN:$PATH"; bash "$@" | head -n ${fakes.headLines}; exit \${PIPESTATUS[0]}`
      : 'FAKE_MAIN_PID=$$ PATH="$AVERRA_FAKE_BIN:$PATH" exec bash "$@"'
    const env: Record<string, string> = {
      ...process.env,
      AVERRA_FAKE_BIN: pathEntry(bin),
      FAKE_STATE: posix(fake),
      AVERRA_READY_TIMEOUT: '6',
      AVERRA_DB_TIMEOUT: String(fakes.dbTimeout ?? 60),
      AVERRA_SYSTEMD_DIR: posix(systemd),
    }
    if (fakes.curlFails) {
      env.FAKE_CURL_FAILS =
        fakes.curlFails === 'http' ? '22' : fakes.curlFails === 'too-big' ? '63' : '6'
    }
    if (fakes.releaseOut) env.FAKE_RELEASE_OUT = fakes.releaseOut
    if (fakes.releaseFails) env.FAKE_RELEASE_FAILS = fakes.releaseFails === 'docker' ? '125' : '2'
    if (fakes.noWatch) env.FAKE_NO_WATCH = '1'
    if (fakes.watchFailed) env.FAKE_WATCH_FAILED = '1'
    if (fakes.systemdRunFails) env.FAKE_SYSTEMD_RUN_FAILS = '1'
    if (fakes.noManifest) env.FAKE_NO_MANIFEST = fakes.noManifest
    if (fakes.pullFails) env.FAKE_PULL_FAILS = '1'
    if (fakes.freeKb !== undefined) env.FAKE_FREE_KB = String(fakes.freeKb)
    if (fakes.imageTags) env.FAKE_IMAGE_TAGS = fakes.imageTags.join(' ')
    if (fakes.dumpFails) env.FAKE_DUMP_FAILS = '1'
    if (fakes.restoreFailsInto) env.FAKE_RESTORE_FAILS_INTO = fakes.restoreFailsInto
    if (fakes.unhealthy) env.FAKE_UNHEALTHY = fakes.unhealthy.join(' ')
    if (fakes.migratesOn) env.FAKE_MIGRATES_ON = fakes.migratesOn
    if (fakes.badMedia) env.FAKE_BAD_MEDIA = '1'
    if (fakes.mediaTarCode) env.FAKE_MEDIA_TAR_CODE = String(fakes.mediaTarCode)
    if (fakes.mediaRunCode) env.FAKE_MEDIA_RUN_CODE = String(fakes.mediaRunCode)
    if (fakes.dbDownCalls) env.FAKE_DB_DOWN_CALLS = String(fakes.dbDownCalls)
    if (fakes.dbDownFrom) env.FAKE_DB_DOWN_FROM = fakes.dbDownFrom
    if (fakes.dbHangsOnce) env.FAKE_DB_HANGS_ONCE = fakes.dbHangsOnce
    if (fakes.dbTransferTimeout) env.AVERRA_DB_TRANSFER_TIMEOUT = String(fakes.dbTransferTimeout)
    if (fakes.dbHangsFrom) env.FAKE_DB_HANGS_FROM = fakes.dbHangsFrom
    if (fakes.dbLockedOn) env.FAKE_DB_LOCKED_ON = fakes.dbLockedOn
    if (fakes.noDeployFiles) env.FAKE_NO_DEPLOY_FILES = '1'
    if (fakes.nextVoice) env.FAKE_NEXT_VOICE = '1'
    if (fakes.voiceDown) env.FAKE_VOICE_DOWN = '1'
    if (fakes.voiceCheckFails) env.FAKE_VOICE_CHECK_FAILS = '1'
    if (fakes.rcloneFails) env.FAKE_RCLONE_FAILS = '1'
    if (fakes.rclonePartial) env.FAKE_RCLONE_PARTIAL = '1'
    if (fakes.remote) env.FAKE_REMOTE = fakes.remote.join(' ')
    if (fakes.remotePartial) env.FAKE_REMOTE_PARTIAL = fakes.remotePartial.join(' ')
    if (fakes.lsfFails) env.FAKE_LSF_FAILS = '1'
    if (fakes.purgeFails) env.FAKE_PURGE_FAILS = '1'
    if (fakes.caddyDown) env.FAKE_CADDY_DOWN = fakes.caddyDown.join(' ')
    if (fakes.killOn) env.FAKE_KILL_ON = fakes.killOn
    if (fakes.renameFailsFrom) env.FAKE_RENAME_FAILS_FROM = fakes.renameFailsFrom.join(' ')
    if (fakes.detach) env.AVERRA_DETACH = fakes.detach
    if (fakes.lockHeld) env.FAKE_LOCKED = '1'
    if (fakes.shFailsOn) env.FAKE_SH_FAILS_ON = fakes.shFailsOn
    if (fakes.shRefusesOn) env.FAKE_SH_REFUSES_ON = fakes.shRefusesOn
    if (fakes.shRefusesTimes) env.FAKE_SH_REFUSES_TIMES = String(fakes.shRefusesTimes)
    if (fakes.mvFailsOn) env.FAKE_MV_FAILS_ON = fakes.mvFailsOn
    if (fakes.mvBackFailsOn) env.FAKE_MV_BACK_FAILS_ON = fakes.mvBackFailsOn
    if (fakes.mvAsideFailsOn) env.FAKE_MV_ASIDE_FAILS_ON = fakes.mvAsideFailsOn
    if (fakes.rmdirFails) env.FAKE_RMDIR_FAILS = '1'
    if (fakes.writeFailsOn) env.FAKE_WRITE_FAILS_ON = fakes.writeFailsOn
    if (fakes.writeFailsFrom) env.FAKE_WRITE_FAILS_FROM = fakes.writeFailsFrom
    if (fakes.extDown) env.FAKE_EXT_DOWN = '1'
    if (fakes.uploadOnStart) env.FAKE_UPLOAD_ON_START = '1'
    if (fakes.stopFailsAfterStart) env.FAKE_STOP_FAILS_AFTER_START = '1'
    if (fakes.lostCommit) env.FAKE_LOST_COMMIT = '1'
    if (fakes.restoredSite) env.FAKE_RESTORED_SITE = fakes.restoredSite
    if (fakes.loadFails) env.FAKE_LOAD_FAILS = '1'
    if (fakes.killSelfOn) env.FAKE_KILL_SELF_ON = fakes.killSelfOn
    if (fakes.killAfterOn) env.FAKE_KILL_AFTER_ON = fakes.killAfterOn
    if (fakes.killSelfAfterOn) env.FAKE_KILL_SELF_AFTER_ON = fakes.killSelfAfterOn
    if (fakes.extServerVersion) env.FAKE_EXT_SERVER_VERSION = fakes.extServerVersion
    if (fakes.deleteAfterDump) env.FAKE_DELETE_AFTER_DUMP = fakes.deleteAfterDump.join(' ')
    if (fakes.briefFile) env.FAKE_BRIEF_FILE = fakes.briefFile
    if (fakes.noAudioTable) env.FAKE_NO_AUDIO_TABLE = '1'
    if (fakes.now) env.FAKE_NOW = fakes.now
    if (fakes.upFailsOnce) env.FAKE_UP_FAILS_ONCE = '1'
    if (fakes.signalSelfOn) env.FAKE_SIGNAL_SELF_ON = fakes.signalSelfOn
    // Запуск не от терминала: скрипт ничего не спрашивает
    const result = spawnSync(bash, ['-c', inBash, 'bash', posix(join(dir, 'averra.sh')), ...args], {
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      output: result.stdout + result.stderr,
    }
  }

  const calls = () =>
    (existsSync(join(fake, 'calls.log')) ? readFileSync(join(fake, 'calls.log'), 'utf8') : '')
      .replace(/--project-directory \S+ /g, '')
      .split('\n')
      .filter(Boolean)
  const state = (file: string) => JSON.parse(readFileSync(join(dir, 'state', file), 'utf8'))
  // Бэкапы — папки; файлы рядом (kept-media.list — сроки прежней медиатеки) бэкапами не считаются
  const backups = () =>
    existsSync(join(dir, 'backups'))
      ? readdirSync(join(dir, 'backups'), { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort()
      : []
  const migrations = (db = 'averra') => readFileSync(join(fake, `db-${db}`), 'utf8').trim()
  const env = () => readFileSync(join(dir, '.env'), 'utf8')
  const clearCalls = () => writeFileSync(join(fake, 'calls.log'), '')
  /** Дождаться конца процесса обновления: его итог — код в .update-exit */
  function waitWorker() {
    const exit = join(dir, '.update-exit')
    // С запасом до testTimeout (180 с): в pnpm check параллельно идут тесты других пакетов, и
    // настоящий bash с подделками docker под нагрузкой не всегда укладывался в минуту
    const until = Date.now() + 150_000
    while (!existsSync(exit)) {
      if (Date.now() > until) throw new Error('процесс обновления не кончился за 150 секунд')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    }
    return Number(readFileSync(exit, 'utf8').trim())
  }
  const running = () => readFileSync(join(fake, 'running'), 'utf8').trim()
  const mediaRoot = join(fake, 'data', 'media')
  /** Файлы в томе медиатеки (и в служебных папках .averra-*), пути через «/» */
  const media = () =>
    readdirSync(mediaRoot, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => posix(relative(mediaRoot, join(entry.parentPath, entry.name))))
      .sort()
  /** То же с содержимым: путь → текст файла */
  const mediaContent = () =>
    Object.fromEntries(media().map((path) => [path, readFileSync(join(mediaRoot, path), 'utf8')]))
  /** Записать файл в том медиатеки (папки создаются) */
  function putMedia(path: string, content: string) {
    mkdirSync(dirname(join(mediaRoot, path)), { recursive: true })
    writeFileSync(join(mediaRoot, path), content)
  }
  /** Каких файлов медиатеки требует рабочая база: картинки и записи озвучки (пути в томе) */
  function requireFiles(files: { media?: string[]; audio?: string[] }) {
    for (const [kind, paths] of Object.entries(files)) {
      const lines = paths.map((path) => `media/${path}\n`)
      writeFileSync(join(fake, `required-${kind}`), lines.join(''))
    }
  }
  /** Запуски API и картинки в медиатеке в ту минуту: из них API собирает сайты */
  const builds = () =>
    (existsSync(join(fake, 'builds.log')) ? readFileSync(join(fake, 'builds.log'), 'utf8') : '')
      .split('\n')
      .filter(Boolean)
  /** Что записала подделка (curl.log, systemctl.log, next-averra.log…); нет файла — пусто */
  const log = (name: string) =>
    existsSync(join(fake, name)) ? readFileSync(join(fake, name), 'utf8') : ''
  /** Заявка из админки — как её кладёт API в папку заявок */
  function request(content: string | Buffer) {
    mkdirSync(join(dir, 'requests'), { recursive: true })
    writeFileSync(join(dir, 'requests', 'update.json'), content)
  }
  const hasState = (file: string) => existsSync(join(dir, 'state', file))
  return {
    dir,
    fake,
    systemd,
    log,
    request,
    hasState,
    run,
    calls,
    state,
    backups,
    migrations,
    env,
    clearCalls,
    waitWorker,
    running,
    media,
    mediaContent,
    putMedia,
    requireFiles,
    builds,
  }
}

export const BACKUP_NAME = /^\d{8}-\d{6}-(manual|scheduled|pre-update)$/

/** Время days дней назад в формате имени бэкапа (UTC): срок хранения считается от сейчас */
export function stampAgo(days: number) {
  const iso = new Date(Date.now() - days * 24 * 3_600_000).toISOString()
  return `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}`
}

/** Заявка ровно того вида, что пишет API (apps/api/src/status/host.ts) */
export const requestLine = (version = '0.7.0') =>
  `{"version":"${version}","requestedAt":"2026-10-27T10:00:00.000Z","requestedBy":"0b3f2c4e-1d2a-4c5b-8e9f-0a1b2c3d4e5f"}\n`
