import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { bash, pathEntry, posix, tempDir } from './bash'

// Скрипт управления установкой deploy/averra.sh без Docker: настоящий bash, а docker, flock,
// sleep — подделки первыми в PATH. Подделка docker ведёт маленький «сервер»: базы — файлы с числом
// применённых миграций, запущенная версия API, здоровье по версии. Так проверяются решения скрипта
// по итогам шагов (бэкап, проверка, откат), а не сам Docker — он в чек-листе живой проверки
// (документация: Установка и сопровождение → Чек-лист живой проверки)

const script = fileURLToPath(new URL('../averra.sh', import.meta.url))

type Fakes = {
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
  /** В образе нет compose.yaml и averra.sh */
  noDeployFiles?: boolean
  /** rclone copy падает */
  rcloneFails?: boolean
  /** Что лежит во внешнем хранилище (rclone lsf) */
  remote?: string[]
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
  /** Перенос этой записи тома медиатеки в .averra-before-restore падает (кончилось место) */
  mvFailsOn?: string
  /** Возврат этой записи из .averra-before-restore в корень тома падает */
  mvBackFailsOn?: string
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
  /** Образов этой версии ещё нет в реестре (docker manifest inspect) */
  noManifest?: string
  /** Внешняя база не отвечает (клиент PostgreSQL не соединяется) */
  extDown?: boolean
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
  /** Что внешняя база отвечает на show server_version_num (по умолчанию PostgreSQL 18) */
  extServerVersion?: string
  /** Фиксированное время для проверки совпавших имён страховочных дампов */
  now?: string
  /** Первый docker compose up -d кончается ошибкой, ничего не запустив */
  upFailsOnce?: boolean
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
 * возврат записи FAKE_MV_BACK_FAILS_ON из неё в корень тома — тоже; остальные записи той же
 * команды переносятся. Всё прочее — настоящий mv
 */
const FAKE_MV = `#!/usr/bin/env bash
broken=''
[[ "$1 $2" != "-t .averra-before-restore" ]] || broken="\${FAKE_MV_FAILS_ON:-}"
[[ "$1 $2" != "-t ." ]] || broken="\${FAKE_MV_BACK_FAILS_ON:-}"
if [[ -n "$broken" ]]; then
  dir="$2"
  shift 2
  code=0
  for source in "$@"; do
    if [[ "\${source##*/}" == "$broken" ]]; then
      echo "mv: cannot move '$source': No space left on device" >&2
      code=1
    else
      /usr/bin/mv -t "$dir" "$source" || code=$?
    fi
  done
  exit $code
fi
exec /usr/bin/mv "$@"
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

/** Папка установки, как её оставляет install.sh: averra.sh, compose.yaml, .env, состояние */
/** Пароль внешней базы со знаками, которые ломают адреса и .env: @ $ # % : */
const EXT_PASSWORD = 'p@ss$w#rd%:1'
/** Адрес внешней базы, как его пишет install.sh: пароль percent-encoded, в одинарных кавычках */
// $ — без кодирования: в адресе он законен, и его держат одинарные кавычки в .env
const EXT_URL =
  'postgres://averra_app:p%40ss$w%23rd%25%3A1@db.example.test:6432/averra_site?sslmode=verify-full'
const EXT_ENV = [
  'AVERRA_DB_MODE=external',
  `DATABASE_URL='${EXT_URL}'`,
  'AVERRA_PG_IMAGE=postgres:18.6-alpine3.24',
]

function server(options: { env?: string[]; migrations?: number; external?: boolean } = {}) {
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
  exec /usr/bin/date -u -d "$FAKE_NOW" "\${@: -1}"
fi
exec /usr/bin/date "$@"
`,
  )
  // Ключи замка запоминаются: доведение после перезагрузки ждёт его (-w), остальные — нет (-n)
  write(
    'flock',
    '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$FAKE_STATE/flock.log"\n[[ -z "$FAKE_LOCKED" ]] || exit 1\n',
  )
  write('sleep', '#!/usr/bin/env bash\nexit 0\n')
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
  write('curl', FAKE_CURL)
  // systemctl и chown — только запоминают: тесты не трогают systemd машины и владельцев файлов
  write('systemctl', FAKE_SYSTEMCTL)
  write('chown', '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$FAKE_STATE/chown.log"\n')

  function run(args: string[], fakes: Fakes = {}) {
    const inBash = fakes.headLines
      ? `PATH="$AVERRA_FAKE_BIN:$PATH"; bash "$@" | head -n ${fakes.headLines}; exit \${PIPESTATUS[0]}`
      : 'PATH="$AVERRA_FAKE_BIN:$PATH" exec bash "$@"'
    const env: Record<string, string> = {
      ...process.env,
      AVERRA_FAKE_BIN: pathEntry(bin),
      FAKE_STATE: posix(fake),
      AVERRA_READY_TIMEOUT: '6',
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
    if (fakes.noDeployFiles) env.FAKE_NO_DEPLOY_FILES = '1'
    if (fakes.rcloneFails) env.FAKE_RCLONE_FAILS = '1'
    if (fakes.remote) env.FAKE_REMOTE = fakes.remote.join(' ')
    if (fakes.lsfFails) env.FAKE_LSF_FAILS = '1'
    if (fakes.purgeFails) env.FAKE_PURGE_FAILS = '1'
    if (fakes.caddyDown) env.FAKE_CADDY_DOWN = fakes.caddyDown.join(' ')
    if (fakes.killOn) env.FAKE_KILL_ON = fakes.killOn
    if (fakes.renameFailsFrom) env.FAKE_RENAME_FAILS_FROM = fakes.renameFailsFrom.join(' ')
    if (fakes.detach) env.AVERRA_DETACH = fakes.detach
    if (fakes.lockHeld) env.FAKE_LOCKED = '1'
    if (fakes.shFailsOn) env.FAKE_SH_FAILS_ON = fakes.shFailsOn
    if (fakes.mvFailsOn) env.FAKE_MV_FAILS_ON = fakes.mvFailsOn
    if (fakes.mvBackFailsOn) env.FAKE_MV_BACK_FAILS_ON = fakes.mvBackFailsOn
    if (fakes.extDown) env.FAKE_EXT_DOWN = '1'
    if (fakes.loadFails) env.FAKE_LOAD_FAILS = '1'
    if (fakes.killSelfOn) env.FAKE_KILL_SELF_ON = fakes.killSelfOn
    if (fakes.killAfterOn) env.FAKE_KILL_AFTER_ON = fakes.killAfterOn
    if (fakes.killSelfAfterOn) env.FAKE_KILL_SELF_AFTER_ON = fakes.killSelfAfterOn
    if (fakes.extServerVersion) env.FAKE_EXT_SERVER_VERSION = fakes.extServerVersion
    if (fakes.now) env.FAKE_NOW = fakes.now
    if (fakes.upFailsOnce) env.FAKE_UP_FAILS_ONCE = '1'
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
  const backups = () =>
    existsSync(join(dir, 'backups')) ? readdirSync(join(dir, 'backups')).sort() : []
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
    builds,
  }
}

const BACKUP_NAME = /^\d{8}-\d{6}-(manual|scheduled|pre-update)$/

/** Время days дней назад в формате имени бэкапа (UTC): срок хранения считается от сейчас */
function stampAgo(days: number) {
  const iso = new Date(Date.now() - days * 24 * 3_600_000).toISOString()
  return `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}`
}

describe('бэкап', () => {
  it('дамп, архив медиа, проверка восстановлением во временную базу, манифест и состояние', () => {
    const srv = server()
    const run = srv.run(['backup'])
    expect(run.status, run.output).toBe(0)
    const [name] = srv.backups()
    expect(name).toMatch(BACKUP_NAME)
    expect(name).toMatch(/-manual$/)
    const files = readdirSync(join(srv.dir, 'backups', name ?? '')).sort()
    expect(files).toEqual(['SHA256SUMS', 'db.dump', 'manifest.json', 'media.tar.gz'])
    const manifest = JSON.parse(
      readFileSync(join(srv.dir, 'backups', name ?? '', 'manifest.json'), 'utf8'),
    )
    expect(manifest).toMatchObject({
      name,
      kind: 'manual',
      version: '0.6.0',
      migrations: 15,
      tables: 12,
      verified: true,
    })

    const calls = srv.calls()
    const steps = calls.map((line) => line.replace(/ -U averra/g, ''))
    expect(steps).toEqual([
      'docker compose exec -T postgres pg_dump -d averra -Fc',
      'docker compose exec -T postgres psql -d averra -tAc select count(*) from drizzle.__drizzle_migrations',
      "docker compose exec -T postgres psql -d averra -tAc select count(*) from information_schema.tables where table_schema = 'public'",
      // Медиатека — отдельным контейнером с томом: бэкап не зависит от того, запущен ли API
      'docker compose run --rm --no-deps -T --entrypoint tar api --exclude=media/.averra-* -C /data -czf - media',
      'docker compose exec -T postgres dropdb --if-exists averra_verify',
      'docker compose exec -T postgres createdb averra_verify',
      'docker compose exec -T postgres pg_restore -d averra_verify --no-owner --exit-on-error',
      'docker compose exec -T postgres psql -d averra_verify -tAc select count(*) from drizzle.__drizzle_migrations',
      "docker compose exec -T postgres psql -d averra_verify -tAc select count(*) from information_schema.tables where table_schema = 'public'",
      'docker compose exec -T postgres dropdb --if-exists averra_verify',
      // Срок хранения: базы, отложенные при откате обновления, — только когда рабочая на месте
      "docker compose exec -T postgres psql -d postgres -tAc select count(*) from pg_database where datname = 'averra'",
      "docker compose exec -T postgres psql -d postgres -tAc select datname from pg_database where datname ~ '^averra_(rolled_back|failed_restore)_'",
    ])
    // Временной базы после проверки нет
    expect(existsSync(join(srv.fake, 'db-averra_verify'))).toBe(false)

    const state = srv.state('backup-last.json')
    expect(state).toMatchObject({
      name,
      kind: 'manual',
      ok: true,
      verified: true,
      remote: 'off',
      error: null,
    })
    expect(state.dbBytes).toBeGreaterThan(0)
    expect(state.mediaBytes).toBeGreaterThan(0)
    expect(srv.state('backup-last-ok.json')).toEqual(state)
  })

  it('сбой дампа, проверки или архива — бэкап не удался, неполных файлов нет, прежний удачный остаётся', () => {
    const srv = server()
    expect(srv.run(['backup', '--kind', 'scheduled']).status).toBe(0)
    const good = srv.state('backup-last-ok.json')
    for (const [fakes, error] of [
      [{ dumpFails: true }, 'pg_dump не прошёл: база не ответила'],
      [{ restoreFailsInto: 'averra_verify' }, 'дамп не восстановился во временную базу'],
      [{ badMedia: true }, 'архив медиатеки не читается'],
    ] as const) {
      const run = srv.run(['backup'], fakes)
      expect(run.status, error).toBe(1)
      expect(srv.state('backup-last.json')).toMatchObject({ ok: false, verified: false, error })
      expect(srv.state('backup-last-ok.json')).toEqual(good)
      // Только удачный бэкап, без временных папок с персональными данными
      expect(srv.backups()).toEqual([good.name])
    }
  })

  it('ротация: остаются BACKUP_KEEP последних, временные папки удаляются, новый — всегда', () => {
    const srv = server({ env: ['BACKUP_KEEP=3'] })
    const dir = join(srv.dir, 'backups')
    const [a, b, c, d] = [2.9, 2.5, 2, 1].map((days) => stampAgo(days))
    for (const name of [
      `${a}-scheduled`,
      `${b}-scheduled`,
      `${c}-pre-update`,
      `${d}-scheduled`,
      `.tmp-${d}-scheduled`,
    ]) {
      mkdirSync(join(dir, name), { recursive: true })
    }
    // Чужая папка с непохожим именем не трогается
    mkdirSync(join(dir, 'руками'), { recursive: true })
    const run = srv.run(['backup'])
    expect(run.status, run.output).toBe(0)
    const left = srv.backups()
    expect(left).toHaveLength(4)
    expect(left.slice(0, 2)).toEqual([`${c}-pre-update`, `${d}-scheduled`])
    expect(left[2]).toMatch(/-manual$/)
    expect(left[3]).toBe('руками')
  })

  it('срок хранения (152-ФЗ): старше BACKUP_KEEP дней не хранится, даже если бэкапов мало', () => {
    const srv = server({ env: ['BACKUP_KEEP=7'] })
    const dir = join(srv.dir, 'backups')
    const old = `${stampAgo(7.5)}-scheduled`
    const fresh = `${stampAgo(6.5)}-scheduled`
    for (const name of [old, fresh]) mkdirSync(join(dir, name), { recursive: true })
    // Базы, отложенные при откате обновления: имя несёт время отката
    const stale = `averra_rolled_back_${stampAgo(8).replace('-', '_')}`
    const recent = `averra_rolled_back_${stampAgo(1).replace('-', '_')}`
    // И базы, на которых не поднялся API при восстановлении: в них данные бэкапа
    const staleFailed = `averra_failed_restore_${stampAgo(9).replace('-', '_')}`
    const recentFailed = `averra_failed_restore_${stampAgo(2).replace('-', '_')}`
    for (const db of [stale, recent, staleFailed, recentFailed, 'averra_before_restore']) {
      writeFileSync(join(srv.fake, `db-${db}`), '16\n')
    }
    const run = srv.run(['backup'])
    expect(run.status, run.output).toBe(0)
    expect(srv.backups()).toEqual([fresh, expect.stringMatching(/-manual$/)])
    expect(existsSync(join(srv.fake, `db-${stale}`))).toBe(false)
    expect(existsSync(join(srv.fake, `db-${recent}`))).toBe(true)
    expect(existsSync(join(srv.fake, `db-${staleFailed}`))).toBe(false)
    expect(existsSync(join(srv.fake, `db-${recentFailed}`))).toBe(true)
    // Прежняя рабочая база от неразобранного восстановления — не по сроку: её разбирает человек
    expect(existsSync(join(srv.fake, 'db-averra_before_restore'))).toBe(true)
    expect(run.stdout).toContain(`Удалена база ${stale}: срок хранения (7 дн.) вышел`)
    expect(run.stdout).toContain(`Удалена база ${staleFailed}: срок хранения (7 дн.) вышел`)
  })

  it('базы averra нет (откат кончился rollback-failed) — служебные базы по сроку не удаляются', () => {
    const srv = server({ env: ['BACKUP_KEEP=1'] })
    // Откат оборвался между переименованиями, повтор не вернул имя: рабочие данные — только
    // в отложенной базе, отметки .update-run уже нет. Ночной бэкап падает: базы averra нет
    const kept = `averra_rolled_back_${stampAgo(3).replace('-', '_')}`
    const failed = `averra_failed_restore_${stampAgo(5).replace('-', '_')}`
    rmSync(join(srv.fake, 'db-averra'))
    writeFileSync(join(srv.fake, `db-${kept}`), '16\n')
    writeFileSync(join(srv.fake, `db-${failed}`), '15\n')
    const run = srv.run(['backup'], { dumpFails: true })
    expect(run.status).toBe(1)
    expect(existsSync(join(srv.fake, `db-${kept}`))).toBe(true)
    expect(existsSync(join(srv.fake, `db-${failed}`))).toBe(true)
    expect(run.output).not.toContain('Удалена база')
    expect(run.stdout).toContain('Базы averra нет: служебные базы')

    // Рабочую базу вернули — срок хранения снова действует
    writeFileSync(join(srv.fake, 'db-averra'), '16\n')
    const ok = srv.run(['backup'])
    expect(ok.status, ok.output).toBe(0)
    expect(existsSync(join(srv.fake, `db-${kept}`))).toBe(false)
  })

  it('бэкапы падают — старые копии всё равно уходят по сроку', () => {
    const srv = server({ env: ['BACKUP_KEEP=3'] })
    const dir = join(srv.dir, 'backups')
    const old = `${stampAgo(4)}-scheduled`
    const fresh = `${stampAgo(1)}-scheduled`
    for (const name of [old, fresh]) mkdirSync(join(dir, name), { recursive: true })
    const run = srv.run(['backup'], { dumpFails: true })
    expect(run.status).toBe(1)
    expect(srv.backups()).toEqual([fresh])
  })

  it('мало места на диске — бэкап не начинается, причина с цифрами в состоянии', () => {
    const srv = server()
    // Прошлый бэкап: дамп 100 МБ и медиатека 200 МБ — нужно около 1,2 ГБ
    mkdirSync(join(srv.dir, 'state'), { recursive: true })
    writeFileSync(
      join(srv.dir, 'state', 'backup-last-ok.json'),
      JSON.stringify({
        name: '20261201-030000-scheduled',
        dbBytes: 104857600,
        mediaBytes: 209715200,
      }),
    )
    const run = srv.run(['backup'], { freeKb: 300 * 1024 })
    expect(run.status).toBe(1)
    expect(run.stdout + run.stderr).toContain('свободно 300 МБ, а нужно около')
    expect(srv.calls().join('\n')).not.toContain('pg_dump')
    expect(srv.state('backup-last.json')).toMatchObject({
      ok: false,
      error: expect.stringContaining('мало места на диске'),
    })
    // Места хватает — бэкап идёт
    expect(srv.run(['backup'], { freeKb: 2 * 1024 * 1024 }).status).toBe(0)
  })

  it('кривой BACKUP_KEEP — отказ до бэкапа, причина видна в состоянии сразу', () => {
    const srv = server({ env: ['BACKUP_KEEP=0'] })
    const run = srv.run(['backup'])
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('BACKUP_KEEP=0 в .env — число от 1 до 365')
    expect(srv.calls()).toEqual([])
    expect(srv.state('backup-last.json')).toMatchObject({
      ok: false,
      kind: 'manual',
      error: 'BACKUP_KEEP в .env неверный: нужно число от 1 до 365',
    })
  })

  it('API лежит — бэкап всё равно делается: медиатека из тома, без запущенного API', () => {
    const srv = server()
    writeFileSync(join(srv.fake, 'running'), 'stopped\n')
    const run = srv.run(['backup'])
    expect(run.status, run.output).toBe(0)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true })
  })

  it('служебные папки восстановления (media/.averra-*) в архив медиатеки не попадают', () => {
    const srv = server()
    const media = join(srv.fake, 'data', 'media')
    mkdirSync(join(media, '.averra-before-restore', 'site'), { recursive: true })
    writeFileSync(join(media, '.averra-before-restore', 'site', 'old.jpg'), 'прежняя')
    mkdirSync(join(media, '.averra-restore', 'media', 'site'), { recursive: true })
    writeFileSync(join(media, '.averra-restore', 'media', 'site', 'staged.jpg'), 'из бэкапа')
    const run = srv.run(['backup'])
    expect(run.status, run.output).toBe(0)
    const [name = ''] = srv.backups()
    // tar Git Bash считает «C:» в пути к архиву именем хоста: читаем из папки бэкапа
    const list = spawnSync(
      bash,
      ['-c', 'cd "$1" && tar -tzf media.tar.gz', 'bash', posix(join(srv.dir, 'backups', name))],
      {
        encoding: 'utf8',
      },
    )
    expect(list.status, list.stderr).toBe(0)
    expect(list.stdout).toContain('media/site/original.jpg')
    expect(list.stdout).not.toContain('.averra')
  })

  it('бэкап посреди незавершённого обновления не удаляет его бэкап и отложенную базу: из них откатывает повтор', () => {
    const srv = server({ env: ['BACKUP_KEEP=1'] })
    const dir = join(srv.dir, 'backups')
    const pending = `${stampAgo(3)}-pre-update`
    const older = `${stampAgo(4)}-scheduled`
    for (const name of [older, pending]) mkdirSync(join(dir, name), { recursive: true })
    const kept = `averra_rolled_back_${stampAgo(3).replace('-', '_')}`
    writeFileSync(join(srv.fake, `db-${kept}`), '16\n')
    // Обновление оборвалось посреди отката (перезагрузка), таймер сделал бэкап при старте сервера
    writeFileSync(
      join(srv.dir, '.update-run'),
      `FROM=0.6.0\nTO=0.7.0\nPHASE=rollback\nBEFORE=15\nBACKUP=${pending}\nKEPT=${kept}\n`,
    )
    const run = srv.run(['backup', '--kind', 'scheduled'])
    expect(run.status, run.output).toBe(0)
    expect(srv.backups()).toEqual([pending, expect.stringMatching(/-scheduled$/)])
    expect(existsSync(join(srv.fake, `db-${kept}`))).toBe(true)
    // Обновление доведено — дальше срок хранения как обычно
    rmSync(join(srv.dir, '.update-run'))
    expect(srv.run(['backup']).status).toBe(0)
    expect(srv.backups()).toEqual([expect.stringMatching(/-manual$/)])
    expect(existsSync(join(srv.fake, `db-${kept}`))).toBe(false)
  })

  it('только что сделанный бэкап занимает своё место из BACKUP_KEEP, даже если по имени он не последний', () => {
    // Два бэкапа в одну секунду (ручной и по таймеру) сортируются по виду: «…-manual» раньше
    // «…-scheduled». Имя «из будущего» воспроизводит это без гонки за секундой
    const srv = server({ env: ['BACKUP_KEEP=1'] })
    const later = '99991231-235959-scheduled'
    mkdirSync(join(srv.dir, 'backups', later), { recursive: true })
    const run = srv.run(['backup'])
    expect(run.status, run.output).toBe(0)
    expect(srv.backups()).toEqual([expect.stringMatching(/-manual$/)])
  })
})

describe('внешнее хранилище', () => {
  const s3 = [
    'BACKUP_S3_BUCKET=studio-backups',
    'BACKUP_S3_ACCESS_KEY_ID=YCAJE-ключ',
    'BACKUP_S3_SECRET_ACCESS_KEY=YCP-секрет-хранилища',
  ]

  it('копия шифруется (crypt), секреты — переменными окружения, лишнее в хранилище удаляется', () => {
    const srv = server({ env: [...s3, 'BACKUP_KEEP=2'] })
    const [a, b, c] = [1.5, 1, 0.5].map((days) => `${stampAgo(days)}-scheduled`)
    const run = srv.run(['backup'], { remote: [`${a}/`, `${b}/`, `${c}/`] })
    expect(run.status, run.output).toBe(0)
    const [name] = srv.backups()
    const calls = srv.calls()
    const text = calls.join('\n')
    // Ни ключ, ни пароль шифрования не попали в аргументы docker
    expect(text).not.toContain('YCP-секрет-хранилища')
    expect(text).not.toContain('парольшифрованиябэкапов')
    expect(text).toContain('secret-on-stdin=yes')
    // В контейнер они ушли переменными (-e без значения), пароль — «затемнённым»
    expect(text).toContain('rclone-env key=YCAJE-ключ secret=set password=OBSCURED')
    const copy = calls.find((line) => line.includes(' copy '))
    expect(copy).toContain(`/backups/${name}:/backup:ro`)
    expect(copy).toContain('-e RCLONE_CONFIG_AVERRAS3_SECRET_ACCESS_KEY ')
    expect(copy).toContain('-e RCLONE_CONFIG_AVERRA_TYPE=crypt')
    expect(copy).toContain(
      '-e RCLONE_CONFIG_AVERRA_REMOTE=averras3:studio-backups/averra/example.ru',
    )
    expect(copy).toContain(`copy /backup averra:${name}`)
    // В хранилище было 3 + новый, хранится 2: удалены два самых старых
    const purged = calls
      .filter((line) => line.includes(' purge '))
      .map((line) => line.split(' ').at(-1))
    expect(purged).toEqual([`averra:${a}`, `averra:${b}`])
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true, remote: 'uploaded' })
  })

  it('в хранилище тоже срок: копии старше BACKUP_KEEP дней удаляются, хоть их и мало', () => {
    const srv = server({ env: [...s3, 'BACKUP_KEEP=7'] })
    const old = `${stampAgo(8)}-scheduled`
    const fresh = `${stampAgo(2)}-scheduled`
    const run = srv.run(['backup'], { remote: [`${old}/`, `${fresh}/`] })
    expect(run.status, run.output).toBe(0)
    const purged = srv
      .calls()
      .filter((line) => line.includes(' purge '))
      .map((line) => line.split(' ').at(-1))
    expect(purged).toEqual([`averra:${old}`])
  })

  it('чистка хранилища не прошла — копия выгружена, но это видно в состоянии (cleanup-failed)', () => {
    for (const fakes of [{ lsfFails: true }, { purgeFails: true }]) {
      const srv = server({ env: [...s3, 'BACKUP_KEEP=1'] })
      const run = srv.run(['backup'], { ...fakes, remote: [`${stampAgo(3)}-scheduled/`] })
      expect(run.status, run.output).toBe(0)
      expect(run.stdout).toContain('старые копии там не удалились')
      expect(srv.state('backup-last.json')).toMatchObject({ ok: true, remote: 'cleanup-failed' })
    }
  })

  it('бэкап не удался — хранилище чистится по сроку всё равно, сбой чистки виден', () => {
    const srv = server({ env: [...s3, 'BACKUP_KEEP=2'] })
    const old = `${stampAgo(5)}-scheduled`
    const failed = srv.run(['backup'], { dumpFails: true, remote: [`${old}/`] })
    expect(failed.status).toBe(1)
    expect(srv.calls().some((line) => line.endsWith(` purge averra:${old}`))).toBe(true)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: false, remote: 'off' })
    const broken = srv.run(['backup'], { dumpFails: true, lsfFails: true })
    expect(broken.status).toBe(1)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: false, remote: 'cleanup-failed' })
  })

  it('бэкапы падают дольше срока — последний удачный остаётся, и в хранилище тоже', () => {
    const srv = server({ env: [...s3, 'BACKUP_KEEP=3'] })
    const dir = join(srv.dir, 'backups')
    const older = `${stampAgo(6)}-scheduled`
    const lastOk = `${stampAgo(5)}-scheduled`
    for (const name of [older, lastOk]) mkdirSync(join(dir, name), { recursive: true })
    const run = srv.run(['backup'], { dumpFails: true, remote: [`${older}/`, `${lastOk}/`] })
    expect(run.status).toBe(1)
    // Обе старше срока, но без последней удачной восстанавливаться было бы не из чего
    expect(srv.backups()).toEqual([lastOk])
    const calls = srv.calls()
    expect(calls.some((line) => line.endsWith(` purge averra:${older}`))).toBe(true)
    expect(calls.some((line) => line.endsWith(` purge averra:${lastOk}`))).toBe(false)
  })

  it('сбой выгрузки — бэкап удачный (локальный проверен), но копия видна как не выгрузившаяся', () => {
    const srv = server({ env: s3 })
    const run = srv.run(['backup'], { rcloneFails: true })
    expect(run.status, run.output).toBe(0)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true, remote: 'failed' })
    expect(srv.state('backup-last-ok.json')).toMatchObject({ remote: 'failed' })
  })
})

describe('обновление', () => {
  it('удачное: образы, конфигурация из образа, API стоит на время бэкапа, новая версия, Caddy, новый averra.sh', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], { migratesOn: '0.7.0' })
    expect(run.status, run.output).toBe(0)
    const calls = srv
      .calls()
      .filter((line) => !/postgres (psql|dropdb|createdb|pg_restore)/.test(line))
    expect(calls).toEqual([
      'docker compose pull api caddy',
      'docker run --rm --entrypoint cat ghcr.io/midhey/averra-api:0.7.0 /app/deploy/compose.yaml',
      'docker run --rm --entrypoint cat ghcr.io/midhey/averra-api:0.7.0 /app/deploy/averra.sh',
      // Остальные образы — по compose.yaml новой версии, до остановки API
      expect.stringMatching(/^docker compose -f \S+\/\.next\/compose\.yaml pull$/),
      // Прежний API остановлен до дампа: всё, что он принял, есть в бэкапе
      'docker compose stop api',
      'docker compose exec -T postgres pg_dump -U averra -d averra -Fc',
      'docker compose run --rm --no-deps -T --entrypoint tar api --exclude=media/.averra-* -C /data -czf - media',
      'docker compose up -d api',
      'compose.yaml=# compose ghcr.io/midhey/averra-api:0.7.0',
      expect.stringMatching(/^docker compose exec -T api node -e fetch/),
      'docker compose up -d',
      'compose.yaml=# compose ghcr.io/midhey/averra-api:0.7.0',
      expect.stringMatching(/^docker compose exec -T api node -e fetch/),
      // И API, и Caddy держатся в running — дважды с паузой
      'docker compose ps --status running --services',
      'docker compose ps --status running --services',
      // Образы прошлых версий: здесь их нет — и удалять нечего
      'docker images --format {{.Tag}} ghcr.io/midhey/averra-api',
      'docker images --format {{.Tag}} ghcr.io/midhey/averra-web',
    ])
    expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.7\.0$/m)
    expect(srv.env()).toMatch(/^AVERRA_PREVIOUS_VERSION=0\.6\.0$/m)
    expect(srv.migrations()).toBe('16')
    expect(readFileSync(join(srv.dir, 'compose.yaml.prev'), 'utf8')).toBe('# compose прежний\n')
    expect(readFileSync(join(srv.dir, 'averra.sh'), 'utf8')).toContain(
      'averra.sh ghcr.io/midhey/averra-api:0.7.0',
    )
    expect(existsSync(join(srv.dir, '.next'))).toBe(false)
    expect(srv.backups()[0]).toMatch(/-pre-update$/)
    expect(srv.state('update-last.json')).toMatchObject({
      from: '0.6.0',
      to: '0.7.0',
      result: 'updated',
      // Последний шаг перед итогом — проверка: его админка показывает пройденным
      step: 'verify',
      dbRestored: false,
      keptDatabase: null,
      error: null,
    })
    // Состояние бэкапа записано после обновления (внешняя копия — тоже после)
    expect(srv.state('backup-last-ok.json').name).toBe(srv.backups()[0])
    // Новый averra.sh готовит свои папки до запуска новой версии (ни одного «up -d» до него) и из
    // папки установки, а не из .next. После проверки управление — ему: он ставит свои службы
    // systemd и папки (а с ними и проверку версии), прежний скрипт этого за него не делает
    expect(srv.log('next-averra.log')).toBe(
      'ensure-dirs (up -d: 0, папка: averra)\ninstall-units (up -d: 2, папка: averra)\n',
    )
    expect(existsSync(join(srv.dir, '.averra-next.sh'))).toBe(false)
    expect(existsSync(join(srv.dir, 'requests'))).toBe(true)
  })

  it('после удачного обновления на диске остаются образы только текущей и прежней версии', () => {
    const srv = server()
    const tags = ['0.7.0', '0.6.0', '0.5.0', '0.4.1', '<none>']
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], { imageTags: tags })
    expect(run.status, run.output).toBe(0)
    expect(srv.log('rmi.log')).toBe(
      [
        'ghcr.io/midhey/averra-api:0.5.0',
        'ghcr.io/midhey/averra-api:0.4.1',
        'ghcr.io/midhey/averra-web:0.5.0',
        'ghcr.io/midhey/averra-web:0.4.1',
        '',
      ].join('\n'),
    )
    expect(run.output).toContain('Удалены образы прошлых версий')
  })

  it('мало места на диске — обновление отказывает до скачивания образов, ничего не меняя', () => {
    const srv = server()
    mkdirSync(join(srv.dir, 'state'), { recursive: true })
    writeFileSync(
      join(srv.dir, 'state', 'backup-last-ok.json'),
      JSON.stringify({
        name: '20261201-030000-scheduled',
        dbBytes: 104857600,
        mediaBytes: 209715200,
      }),
    )
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], { freeKb: 500 * 1024 })
    expect(run.status).toBe(1)
    expect(srv.calls()).toEqual([])
    expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'failed',
      error: expect.stringContaining('мало места на диске'),
    })
  })

  it('неудачное обновление образы не трогает: откату нужна прежняя версия', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
      imageTags: ['0.7.0', '0.6.0', '0.5.0'],
      unhealthy: ['0.7.0'],
    })
    expect(run.status).not.toBe(0)
    expect(srv.calls().some((line) => line.startsWith('docker rmi'))).toBe(false)
  })

  it('шаги для админки: загрузка образов, бэкап, миграции, проверка — по ходу обновления', () => {
    const srv = server()
    // Убиваем процесс на каждом шаге и смотрим, какой шаг записан в состоянии к этой минуте
    const cases = [
      ['pg_dump', 'backup'],
      ['up -d api', 'migrate'],
      ['ps --status running', 'verify'],
    ] as const
    for (const [killOn, step] of cases) {
      const fresh = server()
      fresh.run(['update', '--version', '0.7.0', '--yes'], { killOn })
      expect(fresh.state('update-last.json'), killOn).toMatchObject({
        result: 'in-progress',
        step,
        finishedAt: null,
      })
    }
    const failed = srv.run(['update', '--version', '0.7.0', '--yes'], { pullFails: true })
    expect(failed.status).toBe(1)
    expect(srv.state('update-last.json')).toMatchObject({ result: 'failed', step: 'pull' })
  })

  it('внешняя копия бэкапа перед обновлением выгружается после запуска новой версии', () => {
    const srv = server({
      env: [
        'BACKUP_S3_BUCKET=studio-backups',
        'BACKUP_S3_ACCESS_KEY_ID=YCAJE-ключ',
        'BACKUP_S3_SECRET_ACCESS_KEY=YCP-секрет-хранилища',
      ],
    })
    const run = srv.run(['update', '--version', '0.7.0', '--yes'])
    expect(run.status, run.output).toBe(0)
    const calls = srv.calls()
    const upload = calls.findIndex((line) => line.includes(' copy /backup '))
    const lastUp = calls.findLastIndex((line) => line.startsWith('docker compose up -d'))
    expect(upload).toBeGreaterThan(lastUp)
    expect(srv.state('backup-last.json')).toMatchObject({ kind: 'pre-update', remote: 'uploaded' })
  })

  it('по SSH: заявка из админки, которую никто не забрал, удаляется — решение студии главнее', () => {
    const srv = server()
    srv.request(requestLine())
    const run = srv.run(['update', '--version', '0.7.0', '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(existsSync(join(srv.dir, 'requests', 'update.json'))).toBe(false)
  })

  it('уже эта версия — ничего не делает', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.6.0'])
    expect(run.status).toBe(0)
    expect(run.stdout).toContain('Уже версия 0.6.0')
    expect(srv.calls()).toEqual([])
  })

  it('не скачались образы или нет конфигурации в образе — ничего не менялось', () => {
    for (const fakes of [{ pullFails: true }, { noDeployFiles: true }]) {
      const srv = server()
      const run = srv.run(['update', '--version', '0.7.0', '--yes'], fakes)
      expect(run.status).toBe(1)
      expect(run.output).toContain('ничего не менялось')
      expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
      expect(srv.calls().join('\n')).not.toMatch(/up -d|pg_dump|stop api/)
      expect(srv.backups()).toEqual([])
      expect(srv.state('update-last.json')).toMatchObject({ result: 'failed', dbRestored: false })
    }
  })

  it('не удался бэкап перед обновлением — не обновляем, прежняя версия снова запущена', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], { dumpFails: true })
    expect(run.status).toBe(1)
    expect(run.output).toContain('бэкап перед обновлением не удался, ничего не менялось')
    expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
    expect(readFileSync(join(srv.dir, 'compose.yaml'), 'utf8')).toBe('# compose прежний\n')
    const ups = srv.calls().filter((line) => line.startsWith('compose.yaml='))
    expect(ups).toEqual(['compose.yaml=# compose прежний'])
    expect(readFileSync(join(srv.fake, 'running'), 'utf8').trim()).toBe('0.6.0')
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'failed',
      error: 'бэкап перед обновлением не удался',
    })
  })

  it('новая версия не готова, миграций не было — откат образа без восстановления базы', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], { unhealthy: ['0.7.0'] })
    expect(run.status).toBe(1)
    expect(run.output).toContain('работает прежняя версия 0.6.0')
    expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
    expect(readFileSync(join(srv.dir, 'compose.yaml'), 'utf8')).toBe('# compose прежний\n')
    expect(srv.calls().join('\n')).not.toContain('averra_restore')
    // Последним поднят прежний API с прежним compose.yaml
    expect(
      srv
        .calls()
        .filter((line) => line.startsWith('compose.yaml='))
        .at(-1),
    ).toBe('compose.yaml=# compose прежний')
    expect(readFileSync(join(srv.fake, 'running'), 'utf8').trim()).toBe('0.6.0')
    // Скрипт не заменён на новую версию, и управление новому не передавалось: он только успел
    // подготовить свои папки перед запуском
    expect(readFileSync(join(srv.dir, 'averra.sh'), 'utf8')).toBe(readFileSync(script, 'utf8'))
    expect(srv.log('next-averra.log')).toBe('ensure-dirs (up -d: 0, папка: averra)\n')
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'rolled-back',
      step: 'rollback',
      // Не прошёл запуск: админка отметит его, а не проверку
      failedStep: 'migrate',
      dbRestored: false,
      keptDatabase: null,
    })
  })

  it('новая версия не готова после миграций — база из бэкапа, а данные после бэкапа не пропадают', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
      unhealthy: ['0.7.0'],
      migratesOn: '0.7.0',
    })
    expect(run.status).toBe(1)
    expect(run.output).toContain('Миграции новой версии успели примениться (15 → 16)')
    // База — снова с 15 миграциями: из дампа, через averra_restore и переименование
    expect(srv.migrations()).toBe('15')
    const text = srv.calls().join('\n')
    expect(text).toContain('pg_restore -U averra -d averra_restore')
    expect(text).toContain('ALTER DATABASE averra_restore RENAME TO averra')
    // Прежняя рабочая база (с тем, что новая версия успела принять) не удалена, а отложена
    const kept = readdirSync(srv.fake).filter((name) => name.startsWith('db-averra_rolled_back_'))
    expect(kept).toHaveLength(1)
    const keptName = (kept[0] ?? '').replace(/^db-/, '')
    expect(keptName).toMatch(/^averra_rolled_back_\d{8}_\d{6}$/)
    expect(srv.migrations(keptName)).toBe('16')
    expect(text).toContain(`ALTER DATABASE averra RENAME TO ${keptName}`)
    expect(text).not.toMatch(/dropdb .*averra_rolled_back_/)
    expect(text).not.toContain('averra_before_restore')
    // Человек узнаёт, где эти данные: в выводе и в состоянии
    expect(run.stdout).toContain(`— в базе ${keptName}`)
    expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'rolled-back',
      dbRestored: true,
      keptDatabase: keptName,
    })
  })

  it('Caddy новой версии не держится — откат, хотя API готов', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
      caddyDown: ['0.7.0'],
      migratesOn: '0.7.0',
    })
    expect(run.status, run.output).toBe(1)
    expect(run.output).toContain('работает прежняя версия 0.6.0')
    expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
    // Новая версия успела поработать с базой: она отложена, а не удалена
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'rolled-back',
      // API встал, не прошла проверка с Caddy
      failedStep: 'verify',
      dbRestored: true,
      keptDatabase: expect.stringMatching(/^averra_rolled_back_/),
    })
    expect(readFileSync(join(srv.dir, 'averra.sh'), 'utf8')).toBe(readFileSync(script, 'utf8'))
  })

  it('откат не удался — код 2 и состояние «нужен человек»', () => {
    const srv = server()
    const unhealthy = srv.run(['update', '--version', '0.7.0', '--yes'], {
      unhealthy: ['0.7.0', '0.6.0'],
    })
    expect(unhealthy.status).toBe(2)
    expect(unhealthy.output).toContain('откат не удался')
    expect(srv.state('update-last.json')).toMatchObject({ result: 'rollback-failed' })

    const srv2 = server()
    const noRestore = srv2.run(['update', '--version', '0.7.0', '--yes'], {
      unhealthy: ['0.7.0'],
      migratesOn: '0.7.0',
      restoreFailsInto: 'averra_restore',
    })
    expect(noRestore.status).toBe(2)
    expect(noRestore.output).toContain('averra.sh restore')
    expect(srv2.state('update-last.json')).toMatchObject({
      result: 'rollback-failed',
      dbRestored: false,
    })
    // Рабочая база не тронута: восстановление не встало
    expect(srv2.migrations()).toBe('16')
  })

  it('откат сначала останавливает новый API, потом считает миграции', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
      unhealthy: ['0.7.0'],
      migratesOn: '0.7.0',
    })
    expect(run.status).toBe(1)
    const calls = srv.calls()
    // После запуска новой версии: первая остановка API — раньше первого подсчёта миграций
    const started = calls.indexOf('compose.yaml=# compose ghcr.io/midhey/averra-api:0.7.0')
    const after = (match: (line: string) => boolean) =>
      calls.findIndex((line, index) => index > started && match(line))
    const stop = after((line) => line.endsWith('compose stop api'))
    const count = after((line) =>
      line.includes('-d averra -tAc select count(*) from drizzle.__drizzle_migrations'),
    )
    expect(started).toBeGreaterThan(-1)
    expect(stop).toBeGreaterThan(started)
    expect(stop).toBeLessThan(count)
  })

  it('обновление — отдельным процессом с логом: отметки хода после него не остаётся', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.7.0', '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(run.stdout).toContain('Обновление идёт в фоне на сервере')
    // Ход обновления пришёл из лога процесса
    expect(run.stdout).toContain('Готово: версия 0.7.0')
    expect(readFileSync(join(srv.dir, 'update.log'), 'utf8')).toContain('Готово: версия 0.7.0')
    expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
    expect(readFileSync(join(srv.dir, '.update-exit'), 'utf8').trim()).toBe('0')
  })

  it('systemd-run: процесс — transient-службой с выводом в update.log', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], { detach: 'systemd-run' })
    expect(run.status, run.output).toBe(0)
    const args = readFileSync(join(srv.fake, 'systemd-run.log'), 'utf8')
    expect(args).toMatch(/--unit=averra-update-\d{8}-\d{6}/)
    expect(args).toContain('--collect')
    expect(args).toContain('--setenv=AVERRA_READY_TIMEOUT=6')
    expect(args).toMatch(/--property=StandardOutput=append:\S+\/averra\/update\.log /)
    expect(args).toContain('averra.sh update-worker --version 0.7.0')
    expect(srv.running()).toBe('0.7.0')
  })

  describe('обрыв посреди обновления', () => {
    it('закрытый канал вывода (обрыв SSH, Ctrl+C) не останавливает обновление', () => {
      const srv = server()
      const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
        migratesOn: '0.7.0',
        headLines: 4,
      })
      // Сама команда умерла от закрытого канала, а процесс обновления доработал
      expect(run.stdout.trimEnd().split('\n').length).toBeLessThanOrEqual(4)
      expect(srv.waitWorker()).toBe(0)
      expect(srv.running()).toBe('0.7.0')
      expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.7\.0$/m)
      expect(srv.state('update-last.json')).toMatchObject({ result: 'updated' })
      expect(srv.state('backup-last-ok.json').kind).toBe('pre-update')
      expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
      expect(existsSync(join(srv.dir, '.next'))).toBe(false)
    })

    it('то же при неготовой версии с миграцией: откат и восстановление базы доходят до конца', () => {
      const srv = server()
      srv.run(['update', '--version', '0.7.0', '--yes'], {
        unhealthy: ['0.7.0'],
        migratesOn: '0.7.0',
        headLines: 9,
      })
      expect(srv.waitWorker()).toBe(1)
      expect(srv.running()).toBe('0.6.0')
      expect(srv.migrations()).toBe('15')
      expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
      expect(readFileSync(join(srv.dir, 'compose.yaml'), 'utf8')).toBe('# compose прежний\n')
      expect(srv.state('update-last.json')).toMatchObject({
        result: 'rolled-back',
        dbRestored: true,
      })
      // Отложенный бэкап записан в состояние
      expect(srv.state('backup-last.json').kind).toBe('pre-update')
    })

    it('процесс убит после запуска новой версии — повтор не говорит «уже версия», а откатывает', () => {
      const srv = server()
      const killed = srv.run(['update', '--version', '0.7.0', '--yes'], {
        migratesOn: '0.7.0',
        killOn: 'exec -T api node -e',
      })
      expect(killed.status, killed.output).toBe(3)
      expect(killed.stderr).toContain('процесс обновления оборвался')
      // Брошено на полпути: новая версия в .env, миграция применена, отметка хода осталась
      expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.7\.0$/m)
      expect(srv.migrations()).toBe('16')
      expect(srv.state('update-last.json')).toMatchObject({
        result: 'in-progress',
        finishedAt: null,
        from: '0.6.0',
        to: '0.7.0',
      })
      expect(readFileSync(join(srv.dir, '.update-run'), 'utf8')).toMatch(/^PHASE=switch$/m)
      // API ещё не знает, что процесс мёртв: без API status.sh скажет, что обновление оборвалось
      writeFileSync(join(srv.fake, 'running'), 'stopped\n')
      const status = srv.run(['status', '--json'])
      expect(JSON.parse(status.stdout)).toMatchObject({
        apiDown: true,
        update: 'interrupted',
        updateLast: { result: 'in-progress' },
      })

      // Повтор: новая версия не готова — откат с восстановлением базы
      const again = srv.run(['update', '--version', '0.7.0', '--yes'], { unhealthy: ['0.7.0'] })
      expect(again.status, again.output).toBe(1)
      expect(again.stdout).not.toContain('Уже версия')
      expect(again.stdout).toContain(
        'Прошлое обновление 0.6.0 → 0.7.0 не завершилось (шаг «switch»)',
      )
      expect(srv.migrations()).toBe('15')
      expect(srv.running()).toBe('0.6.0')
      expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
      expect(srv.state('update-last.json')).toMatchObject({
        result: 'rolled-back',
        dbRestored: true,
        keptDatabase: expect.stringMatching(/^averra_rolled_back_/),
      })
      expect(srv.state('backup-last.json').kind).toBe('pre-update')
      expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
    })

    it('процесс убит после запуска новой версии, а она работает — повтор заканчивает обновление', () => {
      const srv = server()
      expect(
        srv.run(['update', '--version', '0.7.0', '--yes'], { killOn: 'exec -T api node -e' })
          .status,
      ).toBe(3)
      const again = srv.run(['update', '--version', '0.7.0', '--yes'])
      expect(again.status, again.output).toBe(0)
      expect(again.stdout).toContain(
        'Версия 0.7.0 работает и проходит проверку — заканчиваю обновление',
      )
      expect(srv.state('update-last.json')).toMatchObject({ result: 'updated', from: '0.6.0' })
      expect(readFileSync(join(srv.dir, 'averra.sh'), 'utf8')).toContain(
        'averra.sh ghcr.io/midhey/averra-api:0.7.0',
      )
      expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
    })

    it('сервер перезагрузили посреди бэкапа — служба при старте доводит прерванное, нового обновления не начинает', () => {
      const srv = server()
      expect(srv.run(['update', '--version', '0.7.0', '--yes'], { killOn: 'pg_dump' }).status).toBe(
        3,
      )
      expect(srv.running()).toBe('stopped')
      srv.clearCalls()
      const resume = srv.run(['update-resume'])
      expect(resume.status, resume.output).toBe(0)
      // Прежняя версия снова работает, а обновление до 0.7.0 само не повторяется
      expect(srv.running()).toBe('0.6.0')
      expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
      expect(srv.calls().join('\n')).not.toContain(' pull ')
      expect(srv.state('update-last.json')).toMatchObject({
        result: 'failed',
        error: 'обновление прервалось до запуска новой версии',
      })
      expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
      const log = readFileSync(join(srv.dir, 'update.log'), 'utf8')
      expect(log).toMatch(/^==== \S+ update-resume: довожу прерванное обновление ====$/m)
      expect(log).toContain('Работает прежняя версия 0.6.0, ничего не менялось')
      // Отметки нет — служба ничего не делает
      srv.clearCalls()
      expect(srv.run(['update-resume']).status).toBe(0)
      expect(srv.calls()).toEqual([])
      expect(srv.run(['update-resume', 'лишнее']).status).toBe(1)
    })

    it('сервер перезагрузили после запуска новой версии, а она работает — служба заканчивает обновление', () => {
      const srv = server()
      expect(
        srv.run(['update', '--version', '0.7.0', '--yes'], { killOn: 'exec -T api node -e' })
          .status,
      ).toBe(3)
      const resume = srv.run(['update-resume'])
      expect(resume.status, resume.output).toBe(0)
      expect(srv.running()).toBe('0.7.0')
      expect(srv.state('update-last.json')).toMatchObject({ result: 'updated', to: '0.7.0' })
      expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
    })

    it('доведение после перезагрузки кончилось откатом — служба не падает, итог в update-last.json', () => {
      const srv = server()
      expect(
        srv.run(['update', '--version', '0.7.0', '--yes'], {
          killOn: 'exec -T api node -e',
          unhealthy: ['0.7.0'],
        }).status,
      ).toBe(3)
      const resume = srv.run(['update-resume'], { unhealthy: ['0.7.0'] })
      expect(resume.status, resume.output).toBe(0)
      expect(srv.running()).toBe('0.6.0')
      expect(srv.state('update-last.json')).toMatchObject({ result: 'rolled-back', to: '0.7.0' })
      expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
    })

    it('доведение после перезагрузки ждёт замок, а не уходит сразу; не дождалось — сбой службы', () => {
      const srv = server()
      expect(srv.run(['update', '--version', '0.7.0', '--yes'], { killOn: 'pg_dump' }).status).toBe(
        3,
      )
      srv.clearCalls()
      const resume = srv.run(['update-resume'], { lockHeld: true })
      expect(resume.status, resume.output).toBe(3)
      expect(srv.log('flock.log')).toMatch(/^-w 1800 9$/m)
      expect(readFileSync(join(srv.dir, 'update.log'), 'utf8')).toContain(
        'замок .averra.lock занят дольше 1800 с',
      )
      // Ничего не тронуто: отметка на месте, следующая загрузка (или повтор) доведёт
      expect(srv.calls()).toEqual([])
      expect(existsSync(join(srv.dir, '.update-run'))).toBe(true)
    })

    it('процесс убит во время бэкапа (API остановлен) — повтор поднимает прежнюю версию и обновляет', () => {
      const srv = server()
      expect(srv.run(['update', '--version', '0.7.0', '--yes'], { killOn: 'pg_dump' }).status).toBe(
        3,
      )
      expect(srv.running()).toBe('stopped')
      const again = srv.run(['update', '--version', '0.7.0', '--yes'])
      expect(again.status, again.output).toBe(0)
      expect(again.stdout).toContain('Работает прежняя версия 0.6.0, ничего не менялось')
      expect(again.stdout).toContain('Готово: версия 0.7.0')
      expect(srv.running()).toBe('0.7.0')
      expect(srv.state('update-last.json')).toMatchObject({ result: 'updated' })
      // Брошенной временной папки бэкапа нет: её убрала ротация
      expect(srv.backups()).toEqual([expect.stringMatching(/-pre-update$/)])
    })

    it('процесс убит посреди отката между переименованиями баз — повтор возвращает рабочую базу и откатывает', () => {
      const srv = server()
      const killed = srv.run(['update', '--version', '0.7.0', '--yes'], {
        unhealthy: ['0.7.0'],
        migratesOn: '0.7.0',
        killOn: 'averra_restore RENAME TO averra',
      })
      expect(killed.status, killed.output).toBe(3)
      // Брошено между переименованиями: базы averra нет, а рабочая (16 миграций) лежит под
      // отложенным именем
      expect(existsSync(join(srv.fake, 'db-averra'))).toBe(false)
      const kept = (
        readdirSync(srv.fake).find((file) => file.startsWith('db-averra_rolled_back_')) ?? ''
      ).replace(/^db-/, '')
      expect(srv.migrations(kept)).toBe('16')
      expect(readFileSync(join(srv.dir, '.update-run'), 'utf8')).toMatch(/^PHASE=rollback$/m)

      const again = srv.run(['update', '--version', '0.7.0', '--yes'], { unhealthy: ['0.7.0'] })
      expect(again.status, again.output).toBe(1)
      expect(again.stdout).toContain(`возвращаю рабочую базу ${kept} на место`)
      // Откат дошёл: база из бэкапа, данные новой версии — в отложенной, удалять её не советуют
      expect(srv.migrations()).toBe('15')
      expect(srv.migrations(kept)).toBe('16')
      expect(again.output).not.toContain('dropdb')
      expect(srv.running()).toBe('0.6.0')
      expect(srv.state('update-last.json')).toMatchObject({
        result: 'rolled-back',
        dbRestored: true,
        keptDatabase: kept,
      })
    })

    it('процесс убит посреди отката после обоих переименований — повтор не восстанавливает второй раз и помнит отложенную базу', () => {
      const srv = server()
      expect(
        srv.run(['update', '--version', '0.7.0', '--yes'], {
          unhealthy: ['0.7.0'],
          migratesOn: '0.7.0',
          // Запуск прежней версии после восстановления базы
          killOn: ' up -d$',
        }).status,
      ).toBe(3)
      // Как если бы процесс убили сразу после переименований, до отметки RESTORED
      const mark = join(srv.dir, '.update-run')
      writeFileSync(mark, readFileSync(mark, 'utf8').replace(/^RESTORED=1\n/m, ''))
      const kept = (
        readdirSync(srv.fake).find((file) => file.startsWith('db-averra_rolled_back_')) ?? ''
      ).replace(/^db-/, '')
      expect(srv.migrations()).toBe('15')
      srv.clearCalls()
      const again = srv.run(['update', '--version', '0.7.0', '--yes'], { unhealthy: ['0.7.0'] })
      expect(again.status, again.output).toBe(1)
      expect(srv.calls().join('\n')).not.toContain('pg_restore')
      expect(srv.migrations(kept)).toBe('16')
      expect(srv.state('update-last.json')).toMatchObject({
        result: 'rolled-back',
        dbRestored: true,
        keptDatabase: kept,
      })
    })

    it('процесс убит на шаге switch до записи новой версии в .env — повтор откатывает, а не пишет «обновлено»', () => {
      const srv = server()
      expect(
        srv.run(['update', '--version', '0.7.0', '--yes'], { killOn: 'exec -T api node -e' })
          .status,
      ).toBe(3)
      // Как если бы процесс убили до записи .env: compose.yaml уже новый, а версия в .env — прежняя
      writeFileSync(
        join(srv.dir, '.env'),
        srv.env().replace(/^AVERRA_VERSION=0\.7\.0$/m, 'AVERRA_VERSION=0.6.0'),
      )
      const again = srv.run(['update', '--version', '0.7.0', '--yes'])
      expect(again.status, again.output).toBe(1)
      expect(again.stdout).not.toContain('заканчиваю обновление')
      expect(readFileSync(join(srv.dir, 'compose.yaml'), 'utf8')).toBe('# compose прежний\n')
      expect(readFileSync(join(srv.dir, 'averra.sh'), 'utf8')).toBe(readFileSync(script, 'utf8'))
      expect(srv.running()).toBe('0.6.0')
      expect(srv.state('update-last.json')).toMatchObject({ result: 'rolled-back' })
    })

    it('откат берёт compose.yaml.prev только этого обновления, а не оставшийся от прошлого', () => {
      const srv = server()
      expect(
        srv.run(['update', '--version', '0.7.0', '--yes'], { killOn: 'exec -T api node -e' })
          .status,
      ).toBe(3)
      // Отметка без копии этого обновления (PREV_SAVED) и compose.yaml.prev от позапрошлой версии
      const mark = join(srv.dir, '.update-run')
      writeFileSync(mark, readFileSync(mark, 'utf8').replace(/^PREV_SAVED=1\n/m, ''))
      writeFileSync(join(srv.dir, 'compose.yaml.prev'), '# compose позапрошлый\n')
      writeFileSync(join(srv.dir, 'compose.yaml'), '# compose прежний\n')
      writeFileSync(
        join(srv.dir, '.env'),
        srv.env().replace(/^AVERRA_VERSION=0\.7\.0$/m, 'AVERRA_VERSION=0.6.0'),
      )
      const again = srv.run(['update', '--version', '0.7.0', '--yes'])
      expect(again.status, again.output).toBe(1)
      expect(readFileSync(join(srv.dir, 'compose.yaml'), 'utf8')).toBe('# compose прежний\n')
    })
  })

  it('замок занят (идёт бэкап или восстановление) — отказ сразу, лог и итог прошлого обновления целы', () => {
    const srv = server()
    const log = join(srv.dir, 'update.log')
    writeFileSync(log, 'лог прошлого обновления\n')
    writeFileSync(join(srv.dir, '.update-exit'), '2\n')
    const busy = srv.run(['update', '--version', '0.7.0', '--yes'], { lockHeld: true })
    expect(busy.status).toBe(1)
    expect(busy.stderr).toContain('замок .averra.lock')
    expect(readFileSync(log, 'utf8')).toBe('лог прошлого обновления\n')
    expect(readFileSync(join(srv.dir, '.update-exit'), 'utf8')).toBe('2\n')
    expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
    expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)

    // Замок свободен: лог дописывается (прошлый — выше черты), на экран — только этот запуск
    const run = srv.run(['update', '--version', '0.7.0', '--yes'])
    expect(run.status, run.output).toBe(0)
    const text = readFileSync(log, 'utf8')
    expect(text.startsWith('лог прошлого обновления\n')).toBe(true)
    expect(text).toMatch(/^==== \S+ update --version 0\.7\.0 ====$/m)
    expect(text).toContain('Готово: версия 0.7.0')
    expect(run.stdout).toContain('Готово: версия 0.7.0')
    expect(run.stdout).not.toContain('лог прошлого обновления')
  })

  it('процесс обновления, не взявший замок, не трогает номер и итог идущего', () => {
    const srv = server()
    writeFileSync(join(srv.dir, '.update-pid'), '424242\n')
    const run = srv.run(['update-worker', '--version', '0.7.0'], { lockHeld: true })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('замок')
    expect(readFileSync(join(srv.dir, '.update-pid'), 'utf8')).toBe('424242\n')
    expect(existsSync(join(srv.dir, '.update-exit'))).toBe(false)
  })

  it('кривая версия — отказ', () => {
    const run = server().run(['update', '--version', '0.7 ; rm -rf /'])
    expect(run.status).toBe(1)
    expect(run.output).toContain('нужна версия')
  })
})

describe('восстановление', () => {
  it('через новую базу и переименование; медиатека подменяется, пока API стоит; сайты пересобираются', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    // После бэкапа база ушла вперёд (новые миграции и данные), в медиатеке новая картинка
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    writeFileSync(join(srv.fake, 'data', 'sites', 'built.html'), 'собранный сайт')
    srv.clearCalls()
    const run = srv.run(['restore', name ?? '', '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(srv.migrations()).toBe('15')
    const steps = srv.calls().map((line) => line.replace(/ -U averra/g, ''))
    const index = (needle: string) => steps.findIndex((line) => line.includes(needle))
    // Дамп встаёт в отдельную базу раньше, чем останавливается API
    expect(index('pg_restore -d averra_restore')).toBeLessThan(index('stop api'))
    expect(index('stop api')).toBeLessThan(index('RENAME TO averra_before_restore'))
    // Медиатека распаковывается во временную папку до изменений, а подменяет рабочую, пока API
    // остановлен: после переименования баз, до запуска. Сайты очищаются тоже без API
    const stage = index(
      'mkdir /data/media/.averra-restore && tar -C /data/media/.averra-restore -xzf -',
    )
    const swap = index('mkdir .averra-before-restore')
    const sites = index('find /data/sites')
    const up = index('up -d')
    expect(stage).toBeGreaterThanOrEqual(0)
    expect(stage).toBeLessThan(index('pg_restore -d averra_restore'))
    expect(swap).toBeGreaterThan(index('averra_restore RENAME TO averra'))
    expect(swap).toBeLessThan(sites)
    expect(sites).toBeLessThan(up)
    // Между остановкой и подменой API не запускался
    expect(steps.slice(index('stop api'), swap).some((line) => line.includes('up -d'))).toBe(false)
    // Медиатека — как в бэкапе, служебных папок не осталось; сайты собраны заново
    expect(srv.media()).toEqual(['site/original.jpg'])
    expect(existsSync(join(srv.fake, 'data', 'sites', 'built.html'))).toBe(false)
    expect(srv.builds().at(-1)).toBe('build 0.6.0: site/original.jpg ')
    // Восстановление на месте человек подтвердил: прежние база и медиатека удаляются после успеха
    expect(existsSync(join(srv.fake, 'db-averra_before_restore'))).toBe(false)
    expect(run.stdout).toContain('Опубликованные сайты собираются заново')
  })

  it('новый сервер с пустой медиатекой: API при старте собирает сайт уже с картинками из бэкапа', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    // Новый сервер: медиатека пуста, сборок ещё не было
    rmSync(join(srv.fake, 'data', 'media', 'site'), { recursive: true })
    rmSync(join(srv.fake, 'builds.log'), { force: true })
    const run = srv.run(['restore', name ?? '', '--yes'])
    expect(run.status, run.output).toBe(0)
    // Каждый запуск API во время восстановления видел восстановленную медиатеку: сборка без
    // картинок («в медиатеке нет файла») не случается
    expect(srv.builds()).toEqual(['build 0.6.0: site/original.jpg '])
    expect(srv.media()).toEqual(['site/original.jpg'])
  })

  it('восстановление не трогает .env: сайт на домене выбирает API по восстановленной базе', () => {
    // SITE_ID в .env прежних версий: восстановление его больше не переписывает — Caddy берёт
    // сайт по ссылке main, которую API ставит при старте на сайт установки из базы
    const other = '11111111-1111-4111-8111-111111111111'
    const srv = server({ env: [`SITE_ID=${other}`] })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    const manifest = readFileSync(join(srv.dir, 'backups', name ?? '', 'manifest.json'), 'utf8')
    expect(manifest).not.toContain('siteId')
    const before = srv.env()
    const run = srv.run(['restore', name ?? '', '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(srv.env()).toBe(before)
    expect(run.stdout).not.toContain('SITE_ID')
  })

  it('дамп не встал — рабочие база и медиатека не тронуты, API не останавливался', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    srv.clearCalls()
    const run = srv.run(['restore', name ?? '', '--yes'], { restoreFailsInto: 'averra_restore' })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('рабочая база и медиатека не тронуты')
    expect(srv.migrations()).toBe('17')
    const text = srv.calls().join('\n')
    expect(text).not.toContain('stop api')
    // Распакованная медиатека убрана, рабочая не подменялась
    expect(srv.calls().some((line) => line.endsWith('-c rm -rf /data/media/.averra-restore'))).toBe(
      true,
    )
    expect(text).not.toContain('mkdir .averra-before-restore')
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
  })

  it('API не поднялся на восстановленной базе — прежние база и медиатека на месте, неподнявшаяся база — с временем в имени', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    // После бэкапа: одна картинка удалена, другая загружена
    rmSync(join(srv.fake, 'data', 'media', 'site', 'original.jpg'))
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    srv.clearCalls()
    const run = srv.run(['restore', name ?? '', '--yes'], { unhealthy: ['0.6.0'] })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('прежние база и медиатека на месте')
    expect(srv.migrations()).toBe('17')
    const failed = readdirSync(srv.fake)
      .filter((file) => file.startsWith('db-averra_failed_restore_'))
      .map((file) => file.replace(/^db-/, ''))
    expect(failed).toHaveLength(1)
    expect(failed[0]).toMatch(/^averra_failed_restore_\d{8}_\d{6}$/)
    expect(srv.migrations(failed[0])).toBe('15')
    expect(run.stderr).toContain(`Неподнявшаяся база — ${failed[0]}`)
    expect(existsSync(join(srv.fake, 'db-averra_before_restore'))).toBe(false)
    // Медиатека — прежняя, служебных папок нет; прежний API собрал сайт из неё
    expect(srv.media()).toEqual(['site/after-backup.jpg'])
    expect(srv.builds().at(-1)).toBe('build 0.6.0: site/after-backup.jpg ')
    // Медиатека и сайты возвращаются, пока API остановлен
    const steps = srv.calls()
    const unswap = steps.findIndex((line) => line.includes('rm -rf "./$name"'))
    expect(unswap).toBeGreaterThan(steps.findLastIndex((line) => line.endsWith('stop api')))
    expect(unswap).toBeLessThan(steps.findLastIndex((line) => line.endsWith('up -d')))
  })

  it('сервисы не запустились (up -d с ошибкой) — откат, как у неподнявшегося API; следующее восстановление проходит', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], { upFailsOnce: true })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('прежние база и медиатека на месте')
    expect(run.output).not.toContain('Готово')
    // Прежние база и медиатека на месте, служебной папки .averra-before-restore нет, API запущен
    expect(srv.migrations()).toBe('17')
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
    expect(existsSync(join(srv.fake, 'db-averra_before_restore'))).toBe(false)
    expect(srv.running()).toBe('0.6.0')
    // Ничего не мешает повторить восстановление
    const again = srv.run(['restore', name ?? '', '--yes'])
    expect(again.status, again.output).toBe(0)
    expect(srv.migrations()).toBe('15')
    expect(srv.media()).toEqual(['site/original.jpg'])
  })

  it('медиатека не подменилась — прежние база и медиатека на месте, сообщение честное', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    srv.clearCalls()
    // Подмена прошла до конца, но кончилась сбоем: прежнюю медиатеку надо вернуть из соседней папки
    const run = srv.run(['restore', name ?? '', '--yes'], {
      shFailsOn: 'mkdir .averra-before-restore',
    })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('медиатека не подменилась — прежние база и медиатека на месте')
    expect(run.output).not.toContain('Готово')
    expect(srv.migrations()).toBe('17')
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
    expect(existsSync(join(srv.fake, 'db-averra_before_restore'))).toBe(false)
    expect(srv.running()).toBe('0.6.0')
    // API ни разу не запускался на восстановленной базе
    expect(srv.calls().filter((line) => line.endsWith('up -d'))).toHaveLength(1)
  })

  it('прежняя медиатека переехала не целиком — возвращается на место, ничего не удалено', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    // После бэкапа — картинки ещё одного сайта; их папка в .averra-before-restore не переедет
    mkdirSync(join(srv.fake, 'data', 'media', 'other'))
    writeFileSync(join(srv.fake, 'data', 'media', 'other', 'after.jpg'), 'новая')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], { mvFailsOn: 'other' })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('медиатека не подменилась — прежние база и медиатека на месте')
    // Прежняя медиатека целиком, служебных папок нет
    expect(srv.media()).toEqual(['other/after.jpg', 'site/after-backup.jpg', 'site/original.jpg'])
    expect(srv.migrations()).toBe('17')
    expect(srv.running()).toBe('0.6.0')
  })

  it('прежняя медиатека не переехала и не вернулась — ничего не удалено, сообщение говорит где она', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    mkdirSync(join(srv.fake, 'data', 'media', 'other'))
    writeFileSync(join(srv.fake, 'data', 'media', 'other', 'after.jpg'), 'новая')
    // Папка other не переезжает в .averra-before-restore, а уже переехавшая site не возвращается
    const run = srv.run(['restore', name ?? '', '--yes'], {
      mvFailsOn: 'other',
      mvBackFailsOn: 'site',
    })
    expect(run.status).toBe(1)
    expect(run.output).not.toContain('на месте —')
    expect(run.output).not.toContain('Готово')
    expect(run.stderr).toContain(
      'часть в папке /data/media/.averra-before-restore. Ничего не удалено',
    )
    // Ни одна прежняя картинка не удалена: одна на месте, другая в соседней папке
    expect(srv.media()).toEqual(['.averra-before-restore/site/original.jpg', 'other/after.jpg'])
    // API на этой половине медиатеки не запускался
    expect(srv.running()).toBe('stopped')
  })

  it('в томе осталась прежняя медиатека от прошлого восстановления — отказ до изменений, она не удаляется', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    mkdirSync(join(srv.fake, 'data', 'media', '.averra-before-restore', 'site'), {
      recursive: true,
    })
    writeFileSync(join(srv.fake, 'data', 'media', '.averra-before-restore', 'site', 'old.jpg'), 'x')
    srv.clearCalls()
    const run = srv.run(['restore', name ?? '', '--yes'])
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('уже есть папка .averra-before-restore')
    expect(run.stderr).toContain('ничего не менялось')
    expect(srv.media()).toEqual(['.averra-before-restore/site/old.jpg', 'site/original.jpg'])
    expect(srv.calls().join('\n')).not.toMatch(/pg_restore|stop api|RENAME/)
  })

  it('восстановленная база не встала на место — прежняя возвращается, сообщение честное', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    srv.clearCalls()
    const run = srv.run(['restore', name ?? '', '--yes'], { renameFailsFrom: ['averra_restore'] })
    expect(run.status).toBe(1)
    expect(run.stdout).toContain('рабочая база возвращена')
    expect(run.stderr).toContain('рабочая база и медиатека не тронуты')
    expect(srv.migrations()).toBe('17')
    expect(existsSync(join(srv.fake, 'db-averra_before_restore'))).toBe(false)
    expect(existsSync(join(srv.fake, 'db-averra_restore'))).toBe(false)
    // API снова запущен: перед переименованием его останавливали
    expect(srv.running()).toBe('0.6.0')

    // Вернуть не вышло — скрипт не говорит «не тронута», а говорит, где база и что делать
    const srv2 = server()
    expect(srv2.run(['backup']).status).toBe(0)
    const [name2] = srv2.backups()
    const broken = srv2.run(['restore', name2 ?? '', '--yes'], {
      renameFailsFrom: ['averra_restore', 'averra_before_restore'],
    })
    expect(broken.status).toBe(1)
    expect(broken.stdout).toContain(
      'Рабочей базы averra сейчас нет: прежняя лежит под именем averra_before_restore',
    )
    expect(broken.stderr).toContain('рабочая база не на своём месте')
    expect(broken.stderr).not.toContain('не тронут')
  })

  it('уже есть averra_before_restore от прошлого раза — отказ, ни одна база не удаляется', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-averra_before_restore'), '14\n')
    srv.clearCalls()
    const run = srv.run(['restore', name ?? '', '--yes'])
    expect(run.status).toBe(1)
    expect(run.stdout).toContain('уже есть база averra_before_restore')
    expect(srv.migrations('averra_before_restore')).toBe('14')
    expect(srv.migrations()).toBe('15')
    expect(srv.calls().join('\n')).not.toMatch(/dropdb|stop api|RENAME/)
  })

  it('--from-s3: скачивает и расшифровывает копию, потом восстанавливает', () => {
    const s3 = [
      'BACKUP_S3_BUCKET=studio-backups',
      'BACKUP_S3_ACCESS_KEY_ID=YCAJE-ключ',
      'BACKUP_S3_SECRET_ACCESS_KEY=YCP-секрет-хранилища',
    ]
    const srv = server({ env: s3 })
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    // Сервер новый: локальной копии нет, есть только в хранилище
    mkdirSync(join(srv.fake, 'remote'), { recursive: true })
    renameSync(join(srv.dir, 'backups', name), join(srv.fake, 'remote', name))
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    srv.clearCalls()
    const run = srv.run(['restore', '--from-s3', name, '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(srv.backups()).toEqual([name])
    expect(srv.migrations()).toBe('15')
    const copy = srv.calls().find((line) => line.includes(` copy averra:${name} /restore`))
    expect(copy).toContain('-e RCLONE_CONFIG_AVERRA_TYPE=crypt')
    expect(srv.calls().join('\n')).not.toContain('YCP-секрет-хранилища')
    // Ничего временного не осталось
    expect(readdirSync(join(srv.dir, 'backups'))).toEqual([name])
  })

  it('--from-s3 без BACKUP_PASSPHRASE — отказ до скачивания', () => {
    const srv = server({
      env: [
        'BACKUP_S3_BUCKET=studio-backups',
        'BACKUP_S3_ACCESS_KEY_ID=YCAJE-ключ',
        'BACKUP_S3_SECRET_ACCESS_KEY=YCP-секрет-хранилища',
        'BACKUP_PASSPHRASE=',
      ],
    })
    const run = srv.run(['restore', '--from-s3', '20261016-033000-scheduled', '--yes'])
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('BACKUP_PASSPHRASE')
    expect(srv.calls().join('\n')).not.toContain(' copy ')
  })

  it('без терминала и --yes — отказ; повреждённый бэкап — отказ до изменений; чужое имя — отказ', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    expect(srv.run(['restore', name ?? '']).stderr).toContain('добавьте --yes')
    writeFileSync(join(srv.dir, 'backups', name ?? '', 'db.dump'), 'испорчено')
    srv.clearCalls()
    const broken = srv.run(['restore', name ?? '', '--yes'])
    expect(broken.status).toBe(1)
    expect(broken.stderr).toContain('контрольные суммы не сошлись')
    expect(srv.calls()).toEqual([])
    expect(srv.run(['restore', '../../etc', '--yes']).stderr).toContain('не имя бэкапа')
  })

  it('verify проверяет бэкап ещё раз', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    const run = srv.run(['verify', name ?? ''])
    expect(run.status, run.output).toBe(0)
    expect(run.stdout).toContain('в порядке')
  })
})

describe('состояние', () => {
  it('отдаёт ответ API, а без API — что известно без него', () => {
    const srv = server()
    const ok = srv.run(['status', '--json'])
    expect(ok.status).toBe(0)
    expect(ok.stdout.trim()).toBe('{"version":"from-api"}')
    expect(srv.calls().at(-1)).toBe('docker compose exec -T api node dist/server/status.js --json')

    expect(srv.run(['backup']).status).toBe(0)
    writeFileSync(join(srv.fake, 'running'), 'stopped\n')
    const down = srv.run(['status', '--json'])
    expect(down.status).toBe(1)
    const body = JSON.parse(down.stdout)
    expect(body).toMatchObject({ apiDown: true, configuredVersion: '0.6.0' })
    expect(body.backupLast).toMatchObject({ ok: true })
  })
})

/** Заявка ровно того вида, что пишет API (apps/api/src/status/host.ts) */
const requestLine = (version = '0.7.0') =>
  `{"version":"${version}","requestedAt":"2026-10-27T10:00:00.000Z","requestedBy":"0b3f2c4e-1d2a-4c5b-8e9f-0a1b2c3d4e5f"}\n`

describe('проверка новой версии', () => {
  it('повтор до пяти минут не обращается к источнику; после интервала проверяет снова', () => {
    const srv = server()
    expect(srv.run(['check-update']).status).toBe(0)
    const first = srv.log('curl.log')
    expect(srv.run(['check-update']).status).toBe(0)
    expect(srv.log('curl.log')).toBe(first)
    writeFileSync(
      join(srv.dir, 'state', '.check-update-at'),
      `${Math.floor(Date.now() / 1000) - 301}\n`,
    )
    expect(srv.run(['check-update']).status).toBe(0)
    expect(srv.log('curl.log').length).toBeGreaterThan(first.length)
    expect(srv.log('flock.log')).toContain('-n 8')
  })
  it('ответ источника разбирается в образе без сети, итог и релиз — в состоянии', () => {
    const srv = server()
    const run = srv.run(['check-update'])
    expect(run.status, run.output).toBe(0)
    expect(run.stdout).toContain('Доступна версия 0.7.0 (установлена 0.6.0)')
    const curl = srv.log('curl.log')
    // Список релизов, а не только последний: пропущенный ломающий релиз тоже виден
    expect(curl).toContain('https://api.github.com/repos/midhey/averra-cms/releases?per_page=30')
    expect(curl).toContain('-H Accept: application/vnd.github+json')
    expect(curl).toContain('--proto =https')
    expect(curl).toContain('--max-time 30')
    // Ответ — чужие данные: разбирает node в образе установленной версии без сети и прав. Новая
    // версия — только с образами api и web в реестре
    expect(srv.calls()).toEqual([
      'docker run --rm -i --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true --memory 256m --entrypoint node ghcr.io/midhey/averra-api:0.6.0 dist/server/release-info.js --format github --current 0.6.0',
      'docker manifest inspect ghcr.io/midhey/averra-api:0.7.0',
      'docker manifest inspect ghcr.io/midhey/averra-web:0.7.0',
    ])
    expect(srv.log('release-body')).toBe('[{"tag_name":"v0.7.0","body":"## Новое"}]')
    expect(srv.state('release-latest.json')).toEqual({
      version: '0.7.0',
      publishedAt: '2026-10-20T10:00:00Z',
      notes: 'Новое',
    })
    expect(srv.state('release-check.json')).toMatchObject({
      current: '0.6.0',
      ok: true,
      error: null,
      adminUpdate: true,
      // Path-юнит заявок включён: заявку есть кому забрать
      requestsWatched: true,
    })
  })

  it('path-юнит заявок выключен руками или упал — админка узнаёт, что заявки забирать некому', () => {
    for (const fakes of [{ noWatch: true }, { watchFailed: true }]) {
      const srv = server()
      expect(srv.run(['check-update'], fakes).status).toBe(0)
      expect(srv.state('release-check.json'), JSON.stringify(fakes)).toMatchObject({
        ok: true,
        adminUpdate: true,
        requestsWatched: false,
      })
    }
  })

  it('образов новой версии ещё нет в реестре — проверка не удалась, прежний найденный релиз остаётся', () => {
    const srv = server()
    mkdirSync(join(srv.dir, 'state'), { recursive: true })
    writeFileSync(
      join(srv.dir, 'state', 'release-latest.json'),
      '{"version":"0.6.5","publishedAt":null,"notes":""}\n',
    )
    const run = srv.run(['check-update'], { noManifest: '0.7.0' })
    expect(run.status).toBe(1)
    expect(srv.state('release-check.json')).toMatchObject({
      ok: false,
      error:
        'образы версии 0.7.0 в реестре не найдены или реестр не ответил: релиз только что вышел, его сборка не прошла или нет связи с реестром',
    })
    expect(srv.state('release-latest.json').version).toBe('0.6.5')
    // Через пять минут образы собрались — следующая проверка находит версию.
    writeFileSync(join(srv.dir, 'state', '.check-update-at'), '0\n')
    expect(srv.run(['check-update']).status).toBe(0)
    expect(srv.state('release-latest.json').version).toBe('0.7.0')
    // Версия не новее установленной — реестр не спрашивается
    const latest = server({ env: ['AVERRA_VERSION=0.7.0'] })
    expect(latest.run(['check-update'], { noManifest: '0.7.0' }).status).toBe(0)
    expect(latest.calls().join('\n')).not.toContain('manifest')
  })

  it('последняя версия уже стоит — «новых версий нет»', () => {
    const srv = server({ env: ['AVERRA_VERSION=0.7.0'] })
    const run = srv.run(['check-update'])
    expect(run.status, run.output).toBe(0)
    expect(run.stdout).toContain('Новых версий нет: установлена 0.7.0')
  })

  it('сеть недоступна — «не удалось проверить», найденный раньше релиз не стирается', () => {
    const srv = server()
    expect(srv.run(['check-update']).status).toBe(0)
    writeFileSync(join(srv.dir, 'state', '.check-update-at'), '0\n')
    const run = srv.run(['check-update'], { curlFails: true })
    expect(run.status).toBe(1)
    expect(run.stdout).toContain('Не удалось проверить новую версию')
    expect(srv.state('release-check.json')).toMatchObject({
      ok: false,
      error: 'не удалось связаться с источником релизов: нет сети или источник недоступен',
    })
    expect(srv.state('release-latest.json').version).toBe('0.7.0')
  })

  it('ответ без релиза или разбор не по формату — не удалось, релиз не записан', () => {
    const cases: [Fakes, string][] = [
      // GitHub ответил 404 (релизов ещё нет) или 403 (лимит запросов) — curl -f, код 22
      [
        { curlFails: 'http' },
        'источник релизов ответил ошибкой: релизов ещё нет или превышен лимит запросов',
      ],
      [{ releaseFails: true }, 'в ответе источника нет подходящего релиза'],
      // Ответ больше предела (curl --max-filesize, код 63) — не «нет сети»
      [{ curlFails: 'too-big' }, 'ответ источника релизов слишком большой: это не релиз'],
      // Не запустился сам контейнер разбора (нет образа установленной версии) — не «нет релиза»
      [
        { releaseFails: 'docker' },
        'не удалось разобрать ответ: образ установленной версии не запустился (docker)',
      ],
      [
        { releaseOut: '{"version":"0.7.0$(reboot)","notes":""}' },
        'ответ разбора релиза не по формату',
      ],
      [{ releaseOut: '{"version":"v0.7.0","notes":""}' }, 'ответ разбора релиза не по формату'],
      [{ releaseOut: 'не JSON' }, 'ответ разбора релиза не по формату'],
    ]
    for (const [fakes, error] of cases) {
      const srv = server()
      const run = srv.run(['check-update'], fakes)
      expect(run.status, JSON.stringify(fakes)).toBe(1)
      expect(srv.state('release-check.json')).toMatchObject({ ok: false, error })
      expect(srv.hasState('release-latest.json')).toBe(false)
    }
  })

  it('источник — из UPDATE_SOURCE: свой репозиторий, off — не проверять, мусор — отказ', () => {
    const fork = server({ env: ['UPDATE_SOURCE=github:studio/averra-fork'] })
    expect(fork.run(['check-update']).status).toBe(0)
    expect(fork.log('curl.log')).toContain(
      'https://api.github.com/repos/studio/averra-fork/releases?per_page=30',
    )

    const off = server({ env: ['UPDATE_SOURCE=off'] })
    expect(off.run(['check-update']).status).toBe(0)
    expect(off.log('curl.log')).toBe('')
    expect(off.state('release-check.json')).toMatchObject({
      ok: false,
      error: 'проверка новых версий выключена (UPDATE_SOURCE=off)',
    })

    for (const source of ['http://evil.example/releases', 'github:a/b;reboot', 'github:a/b/c']) {
      const bad = server({ env: [`UPDATE_SOURCE=${source}`] })
      const run = bad.run(['check-update'])
      expect(run.status, source).toBe(1)
      expect(bad.log('curl.log'), source).toBe('')
      expect(bad.state('release-check.json').error).toBe(
        'источник релизов не понят: UPDATE_SOURCE в .env',
      )
    }
  })

  it('ADMIN_UPDATE=off — админка узнаёт, что кнопки нет', () => {
    const srv = server({ env: ['ADMIN_UPDATE=off'] })
    expect(srv.run(['check-update']).status).toBe(0)
    expect(srv.state('release-check.json').adminUpdate).toBe(false)
  })
})

describe('заявка из админки', () => {
  /** Установка, где проверка уже нашла 0.7.0 */
  function checked(options: Parameters<typeof server>[0] = {}) {
    const srv = server(options)
    expect(srv.run(['check-update']).status).toBe(0)
    srv.clearCalls()
    return srv
  }

  it('валидная — заявка удаляется до запуска, дальше тот же update с бэкапом', () => {
    const srv = checked()
    srv.request(requestLine())
    const run = srv.run(['update-request'])
    expect(run.status, run.output).toBe(0)
    expect(run.stdout).toContain('обновляю 0.6.0 → 0.7.0')
    expect(existsSync(join(srv.dir, 'requests', 'update.json'))).toBe(false)
    expect(existsSync(join(srv.dir, '.update-request'))).toBe(false)
    expect(srv.state('update-request.json')).toMatchObject({
      version: '0.7.0',
      requestedAt: '2026-10-27T10:00:00.000Z',
      result: 'accepted',
      error: null,
    })
    expect(srv.waitWorker()).toBe(0)
    // Обновление этой заявки прошло — отказ поверх «принята» не пишется
    expect(srv.state('update-request.json').result).toBe('accepted')
    expect(srv.running()).toBe('0.7.0')
    expect(srv.backups()[0]).toMatch(/-pre-update$/)
    expect(srv.state('update-last.json')).toMatchObject({ result: 'updated', to: '0.7.0' })
    const log = readFileSync(join(srv.dir, 'update.log'), 'utf8')
    expect(log).toMatch(/^==== \S+ update --version 0\.7\.0 ====$/m)
    expect(log).toContain('Заявка из админки от 2026-10-27T10:00:00.000Z: обновить 0.6.0 → 0.7.0')
  })

  it('нет заявки — ничего не делает', () => {
    const srv = checked()
    const run = srv.run(['update-request'])
    expect(run.status).toBe(0)
    expect(srv.calls()).toEqual([])
    expect(srv.hasState('update-request.json')).toBe(false)
  })

  /**
   * Отказ: обновления нет, заявки нет, причина — в состоянии и в update.log. Отказ — штатный итог
   * (код 0): служба заявок не помечается упавшей
   */
  function expectRejected(srv: ReturnType<typeof server>, error: string | RegExp) {
    const run = srv.run(['update-request'])
    expect(run.status, run.output).toBe(0)
    expect(existsSync(join(srv.dir, 'requests', 'update.json'))).toBe(false)
    expect(existsSync(join(srv.dir, '.update-request'))).toBe(false)
    expect(srv.calls().join('\n')).not.toMatch(/pull|stop api|pg_dump/)
    expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
    const state = srv.state('update-request.json')
    expect(state.result).toBe('rejected')
    expect(state.error).toMatch(error)
    expect(readFileSync(join(srv.dir, 'update.log'), 'utf8')).toMatch(
      /^---- \S+ заявка из админки отклонена: /m,
    )
    return state
  }

  it('чужая версия — не та, что найдена доступной', () => {
    const srv = checked()
    srv.request(requestLine('0.8.0'))
    const state = expectRejected(srv, 'версия 0.8.0 — не та, что найдена доступной (0.7.0)')
    expect(state.version).toBe('0.8.0')
  })

  it('старая версия или та же, что стоит, — не новее установленной', () => {
    for (const version of ['0.6.0', '0.5.9']) {
      const srv = checked()
      writeFileSync(
        join(srv.dir, 'state', 'release-latest.json'),
        `{"version":"${version}","publishedAt":null,"notes":""}\n`,
      )
      srv.request(requestLine(version))
      expectRejected(srv, `версия ${version} не новее установленной 0.6.0`)
    }
  })

  it('проверка ещё ничего не нашла — отказ', () => {
    const srv = server()
    srv.request(requestLine())
    expectRejected(srv, 'сервер ещё не нашёл ни одной версии: averra.sh check-update')
  })

  it('мусор, пустой файл, лишняя строка, нулевой байт, больше 1 КБ, инъекция в версии — отказ без выполнения', () => {
    const pwned = posix(join(tempDir(), 'pwned'))
    const line = requestLine()
    const bad: (string | Buffer)[] = [
      '',
      'не JSON',
      '{"version":"0.7.0"}',
      // Порядок и набор полей — ровно как пишет API
      '{"requestedAt":"2026-10-27T10:00:00.000Z","version":"0.7.0","requestedBy":"0b3f2c4e-1d2a-4c5b-8e9f-0a1b2c3d4e5f"}',
      line.replace('}\n', ',"extra":1}\n'),
      `${line}reboot\n`,
      requestLine(`0.7.0$(touch ${pwned})`),
      requestLine(`0.7.0\`touch ${pwned}\``),
      requestLine(`0.7.0;touch ${pwned}`),
      requestLine('0.7.0\n0.8.0'),
      requestLine('v0.7.0'),
      requestLine('0.7.0-beta'),
      Buffer.concat([
        Buffer.from(line.slice(0, 20)),
        Buffer.from([0]),
        Buffer.from(line.slice(20)),
      ]),
      line.replace('}\n', `,"pad":"${'x'.repeat(1100)}"}\n`),
    ]
    for (const content of bad) {
      const srv = checked()
      srv.request(content)
      const state = expectRejected(srv, /^заявка (пустая или больше 1 КБ|не по формату)$/)
      // Текст кривой заявки в состояние не попадает
      expect(state.version, String(content)).toBeNull()
      expect(existsSync(pwned)).toBe(false)
    }
  })

  it('не обычный файл (папка, ссылка) — отказ, по ссылке ничего не читается и не удаляется', () => {
    const srv = checked()
    mkdirSync(join(srv.dir, 'requests', 'update.json'), { recursive: true })
    writeFileSync(join(srv.dir, 'requests', 'update.json', 'x'), 'x')
    expectRejected(srv, 'заявка — не обычный файл')
    if (process.platform !== 'win32') {
      const other = checked()
      const target = join(other.dir, '.env')
      // Папку заявок создаёт админка, у свежей установки её ещё нет
      mkdirSync(join(other.dir, 'requests'), { recursive: true })
      symlinkSync(target, join(other.dir, 'requests', 'update.json'))
      expectRejected(other, 'заявка — не обычный файл')
      expect(existsSync(target)).toBe(true)
    }
  })

  it('идёт обновление, бэкап или восстановление (замок занят) — отказ', () => {
    const srv = checked()
    srv.request(requestLine())
    const run = srv.run(['update-request'], { lockHeld: true })
    expect(run.status).toBe(0)
    expect(srv.state('update-request.json')).toMatchObject({
      result: 'rejected',
      version: '0.7.0',
      error: 'уже идёт обновление, бэкап или восстановление: повторите через несколько минут',
    })
    expect(existsSync(join(srv.dir, 'requests', 'update.json'))).toBe(false)
    expect(srv.calls()).toEqual([])
  })

  it('ADMIN_UPDATE=off — заявка не принимается', () => {
    const srv = checked({ env: ['ADMIN_UPDATE=off'] })
    srv.request(requestLine())
    expectRejected(srv, 'обновление из админки выключено на сервере (ADMIN_UPDATE=off)')
  })

  it('прошлое обновление кончилось неудачным откатом — отказ: сначала человек на сервере', () => {
    const srv = checked()
    writeFileSync(
      join(srv.dir, 'state', 'update-last.json'),
      '{"from":"0.5.0","to":"0.6.0","startedAt":"2026-10-26T10:00:00Z","finishedAt":"2026-10-26T10:05:00Z","result":"rollback-failed","step":"rollback","dbRestored":false,"keptDatabase":null,"error":"прежняя версия тоже не прошла проверку готовности"}\n',
    )
    srv.request(requestLine())
    expectRejected(srv, /^прошлое обновление кончилось неудачным откатом/)
  })

  it('ломающий релиз (шаг на сервере) — отказ: только по SSH; «breaking» в заметках не обманет', () => {
    const srv = checked()
    writeFileSync(
      join(srv.dir, 'state', 'release-latest.json'),
      '{"version":"0.7.0","publishedAt":null,"breaking":true,"notes":"⚠ BREAKING CHANGES"}\n',
    )
    srv.request(requestLine())
    expectRejected(srv, 'версия 0.7.0 требует шага на сервере: её ставит студия по SSH')

    const quoted = checked()
    writeFileSync(
      join(quoted.dir, 'state', 'release-latest.json'),
      '{"version":"0.7.0","publishedAt":null,"breaking":false,"notes":"\\"breaking\\":true"}\n',
    )
    quoted.request(requestLine())
    expect(quoted.run(['update-request']).status).toBe(0)
    expect(quoted.waitWorker()).toBe(0)
  })

  it('обновление до этой же версии уже откатилось — отказ до следующей версии', () => {
    const rolledBack = (to: string) =>
      `{"from":"0.6.0","to":"${to}","startedAt":"2026-10-26T10:00:00Z","finishedAt":"2026-10-26T10:05:00Z","result":"rolled-back","step":"rollback","failedStep":"migrate","dbRestored":false,"keptDatabase":null,"error":"версия ${to} не прошла проверку готовности"}\n`
    const srv = checked()
    writeFileSync(join(srv.dir, 'state', 'update-last.json'), rolledBack('0.7.0'))
    srv.request(requestLine())
    expectRejected(
      srv,
      'обновление до 0.7.0 уже откатилось: из админки — со следующей версией, эту ставит студия по SSH',
    )
    // Откатилась другая версия — эта обновляется
    const other = checked()
    writeFileSync(join(other.dir, 'state', 'update-last.json'), rolledBack('0.6.5'))
    other.request(requestLine())
    expect(other.run(['update-request']).status).toBe(0)
    expect(other.waitWorker()).toBe(0)
    expect(other.running()).toBe('0.7.0')
  })

  it('процесс обновления не запустился — отказ поверх «принята», а не «запускается» до срока', () => {
    const srv = checked()
    srv.request(requestLine())
    const run = srv.run(['update-request'], { detach: 'systemd-run', systemdRunFails: true })
    expect(run.status).toBe(1)
    expect(srv.state('update-request.json')).toMatchObject({
      result: 'rejected',
      version: '0.7.0',
      error: 'процесс обновления на сервере не запустился: сообщите студии',
    })
  })

  it('прерванное прошлое обновление пришлось откатить — заявка не выполнена, админка узнаёт', () => {
    const srv = checked()
    // Прошлое обновление оборвалось после запуска 0.7.0, а та не готова
    expect(
      srv.run(['update', '--version', '0.7.0', '--yes'], {
        killOn: 'exec -T api node -e',
        unhealthy: ['0.7.0'],
      }).status,
    ).toBe(3)
    const run = srv.run(
      ['update-worker', '--version', '0.7.0', '--request', '2026-10-27T10:00:00.000Z'],
      { unhealthy: ['0.7.0'] },
    )
    expect(run.status).toBe(1)
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'rolled-back',
      failedStep: 'migrate',
    })
    expect(srv.state('update-request.json')).toMatchObject({
      result: 'rejected',
      version: '0.7.0',
      requestedAt: '2026-10-27T10:00:00.000Z',
      error: expect.stringContaining('прерванное прошлое обновление'),
    })
  })

  it('до запрошенной версии довело прерванное прошлое обновление — отказ «уже стоит», без «отправьте снова»', () => {
    const srv = checked()
    // Прошлое обновление до 0.7.0 оборвалось после запуска новой версии, а она работает
    expect(
      srv.run(['update', '--version', '0.7.0', '--yes'], { killOn: 'exec -T api node -e' }).status,
    ).toBe(3)
    const run = srv.run([
      'update-worker',
      '--version',
      '0.7.0',
      '--request',
      '2026-10-27T10:00:00.000Z',
    ])
    expect(run.status, run.output).toBe(0)
    expect(srv.running()).toBe('0.7.0')
    expect(srv.state('update-last.json')).toMatchObject({ result: 'updated', to: '0.7.0' })
    expect(srv.state('update-request.json')).toMatchObject({
      result: 'rejected',
      version: '0.7.0',
      requestedAt: '2026-10-27T10:00:00.000Z',
      error: 'версия 0.7.0 уже стоит: до неё довелось прерванное прошлое обновление',
    })
  })

  it('процесс по заявке упал до начала обновления не из-за прерванного — причина общая', () => {
    const srv = checked()
    writeFileSync(
      join(srv.dir, '.env'),
      readFileSync(join(srv.dir, '.env'), 'utf8').replace(/^AVERRA_VERSION=.*\n/m, ''),
    )
    const run = srv.run([
      'update-worker',
      '--version',
      '0.7.0',
      '--request',
      '2026-10-27T10:00:00.000Z',
    ])
    expect(run.status).toBe(1)
    expect(srv.state('update-request.json')).toMatchObject({
      result: 'rejected',
      error: 'обновление не началось, причина — в update.log на сервере: сообщите студии',
    })
  })

  it('замок взяли между проверкой заявки и запуском (ночной бэкап) — админка узнаёт отказ', () => {
    const srv = checked()
    const run = srv.run(
      ['update-worker', '--version', '0.7.0', '--request', '2026-10-27T10:00:00.000Z'],
      { lockHeld: true },
    )
    expect(run.status).toBe(1)
    expect(srv.state('update-request.json')).toMatchObject({
      result: 'rejected',
      version: '0.7.0',
      requestedAt: '2026-10-27T10:00:00.000Z',
      error: expect.stringContaining('сервер был занят'),
    })
    expect(srv.calls()).toEqual([])
    // Не доведение после перезагрузки — замок не ждут
    expect(srv.log('flock.log')).toMatch(/^-n 9$/m)
    // Время заявки — только по шаблону
    const bad = srv.run(['update-worker', '--version', '0.7.0', '--request', '$(reboot)'])
    expect(bad.status).toBe(1)
    expect(bad.output).toContain('--request <время заявки>')
  })
})

describe('службы systemd и папки (install-units)', () => {
  it('бэкап с проверкой версии раз в сутки и path-юнит заявок; папка заявок — пользователю API', () => {
    const srv = server()
    const run = srv.run(['install-units'])
    expect(run.status, run.output).toBe(0)
    const unit = (name: string) => readFileSync(join(srv.systemd, name), 'utf8')
    // Папка установки — как её видит bash (в Git Bash временная папка — /tmp/…)
    const dir = /ExecStart=(\S+\/averra)\/averra\.sh backup --kind scheduled$/m.exec(
      unit('averra-backup.service'),
    )?.[1]
    expect(dir).toMatch(/\/averra$/)
    // Проверка версии — заодно с ночным бэкапом и с «-»: без сети бэкап всё равно идёт
    expect(unit('averra-backup.service')).toContain(`ExecStartPre=-${dir}/averra.sh check-update`)
    expect(unit('averra-backup.timer')).toContain('Persistent=true')
    expect(unit('averra-check-update.path')).toContain(
      `PathExists=${dir}/requests/check-update.json`,
    )
    expect(unit('averra-check-update.service')).toContain(`ExecStart=${dir}/averra.sh check-update`)
    expect(unit('averra-check-update.service')).toContain(
      `ExecStopPost=/bin/rm -f ${dir}/requests/check-update.json`,
    )
    expect(unit('averra-update-request.path')).toContain(`PathExists=${dir}/requests/update.json`)
    expect(unit('averra-update-request.service')).toContain(
      `ExecStart=${dir}/averra.sh update-request`,
    )
    // Заявка не переживает службу: иначе PathExists запускал бы её по кругу
    expect(unit('averra-update-request.service')).toContain(
      `ExecStopPost=/bin/rm -f ${dir}/requests/update.json`,
    )
    // systemd считает запуски, а не падения: частые заявки не должны остановить path-юнит
    expect(unit('averra-update-request.service')).toContain('StartLimitIntervalSec=0')
    // Обновление, оборванное перезагрузкой, доводится при старте сервера — если есть отметка
    expect(unit('averra-update-resume.service')).toContain(`ConditionPathExists=${dir}/.update-run`)
    expect(unit('averra-update-resume.service')).toContain(
      `ExecStart=${dir}/averra.sh update-resume`,
    )
    expect(unit('averra-update-resume.service')).toContain('WantedBy=multi-user.target')
    // Раньше пропущенного ночного бэкапа: он не возьмёт замок первым
    expect(unit('averra-update-resume.service')).toContain('Before=averra-backup.service')
    expect(srv.log('systemctl.log')).toBe(
      'daemon-reload\nenable --now averra-backup.timer\nenable --now averra-check-update.path\nenable averra-update-resume.service\nenable --now averra-update-request.path\n',
    )
    expect(srv.log('chown.log')).toBe(`1000:1000 ${dir}/requests\n`)
    expect(existsSync(join(srv.dir, 'state'))).toBe(true)
    // И сразу проверка версии: админка видит её, не дожидаясь ночи
    expect(srv.state('release-check.json')).toMatchObject({ ok: true })
    // Временных файлов юнитов не остаётся
    expect(readdirSync(srv.systemd).sort()).toEqual([
      'averra-backup.service',
      'averra-backup.timer',
      'averra-check-update.path',
      'averra-check-update.service',
      'averra-update-request.path',
      'averra-update-request.service',
      'averra-update-resume.service',
    ])
  })

  it('ADMIN_UPDATE=off — path-юнит выключается; сеть недоступна — юниты всё равно встают', () => {
    const srv = server({ env: ['ADMIN_UPDATE=off'] })
    // Заявка, отправленная до выключения, не остаётся висеть «отправленной»
    srv.request(requestLine())
    const run = srv.run(['install-units'], { curlFails: true })
    expect(existsSync(join(srv.dir, 'requests', 'update.json'))).toBe(false)
    expect(run.status, run.output).toBe(0)
    expect(srv.log('systemctl.log')).toContain('disable --now averra-update-request.path')
    expect(srv.log('systemctl.log')).not.toContain('enable --now averra-update-request.path')
    expect(srv.state('release-check.json')).toMatchObject({
      ok: false,
      adminUpdate: false,
      requestsWatched: false,
    })
  })

  it('ensure-dirs — папки этой версии, из папки установки (договор с прежним averra.sh)', () => {
    const srv = server()
    const run = srv.run(['ensure-dirs'])
    expect(run.status, run.output).toBe(0)
    for (const dir of ['state', 'backups', 'requests']) {
      expect(existsSync(join(srv.dir, dir)), dir).toBe(true)
    }
    expect(srv.log('chown.log')).toMatch(/^1000:1000 \S+\/averra\/requests\n$/)
    expect(srv.run(['ensure-dirs', 'лишнее']).status).toBe(1)
  })
})

describe('внешняя база (install.sh --external-db)', () => {
  /**
   * Временные контейнеры проверки, которые ещё «живы» у подделки, и их анонимные тома (в них копия
   * рабочей базы): ни того, ни другого после проверки остаться не должно
   */
  const containers = (srv: ReturnType<typeof server>) =>
    readdirSync(srv.fake).filter(
      (name) => name.startsWith('container-') || name.startsWith('volume-'),
    )
  const keptDumps = (srv: ReturnType<typeof server>) =>
    existsSync(join(srv.dir, 'backups'))
      ? readdirSync(join(srv.dir, 'backups')).filter((name) => name.endsWith('.dump'))
      : []
  const dumpFile = (srv: ReturnType<typeof server>, name: string) =>
    readFileSync(join(srv.dir, 'backups', name), 'utf8').trim()
  /** Пароль внешней базы — ни в аргументах docker, ни в выводе: ни как есть, ни закодированным */
  function expectNoPassword(srv: ReturnType<typeof server>, output: string) {
    const calls = srv.calls().join('\n')
    for (const secret of [EXT_PASSWORD, 'p%40ss', EXT_URL]) {
      expect(calls).not.toContain(secret)
      expect(output).not.toContain(secret)
    }
  }

  it('бэкап: pg_dump с внешней базы, проверка во временном контейнере без сети, он удаляется', () => {
    const srv = server({ external: true })
    const run = srv.run(['backup'])
    expect(run.status, run.output).toBe(0)
    const [name] = srv.backups()
    expect(name).toMatch(BACKUP_NAME)
    const manifest = JSON.parse(
      readFileSync(join(srv.dir, 'backups', name ?? '', 'manifest.json'), 'utf8'),
    )
    expect(manifest).toMatchObject({ migrations: 15, tables: 12, verified: true })
    expect(readFileSync(join(srv.dir, 'backups', name ?? '', 'db.dump'), 'utf8')).toBe('DUMP 15\n')
    const calls = srv.calls()
    const client = calls.filter((line) => line.includes('/run/averra-db:ro'))
    // Клиент той же версии, что сервер, переменные libpq — без значений, CA — из папки установки
    for (const line of client) {
      expect(line).toMatch(
        /^docker run --rm -i --cap-drop ALL --security-opt no-new-privileges:true -v \S+\/averra\/db-tls:\/run\/averra-db:ro -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE -e PGSSLROOTCERT -e PGCONNECT_TIMEOUT postgres:18\.6-alpine3\.24 /,
      )
    }
    expect(client.map((line) => line.replace(/^.*alpine3\.24 /, ''))).toEqual([
      'pg_dump -Fc',
      'psql -X -tAc select count(*) from drizzle.__drizzle_migrations',
      "psql -X -tAc select count(*) from information_schema.tables where table_schema = 'public'",
    ])
    const verify = calls.filter(
      (line) => line.includes('averra-verify-') || line.includes('label='),
    )
    expect(verify.map((line) => line.replace(/averra-verify-[\d-]+/g, 'NAME'))).toEqual([
      'docker ps -aq --filter label=averra.verify=1',
      'docker run -d --rm --name NAME --label averra.verify=1 --network none -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=averra_verify postgres:18.6-alpine3.24 postgres -c fsync=off -c shared_buffers=32MB -c max_connections=10',
      'docker exec NAME pg_isready -h 127.0.0.1 -U postgres -d averra_verify',
      'docker exec -i NAME pg_restore -h 127.0.0.1 -U postgres -d averra_verify --no-owner --no-privileges --exit-on-error',
      'docker exec NAME psql -X -h 127.0.0.1 -U postgres -d averra_verify -tAc select count(*) from drizzle.__drizzle_migrations',
      "docker exec NAME psql -X -h 127.0.0.1 -U postgres -d averra_verify -tAc select count(*) from information_schema.tables where table_schema = 'public'",
      'docker rm -fv NAME',
    ])
    expect(containers(srv)).toEqual([])
    // Своей базы нет: ни compose exec postgres, ни служебных баз и их поиска
    expect(calls.join('\n')).not.toMatch(/exec -T postgres|createdb|dropdb|pg_database/)
    // Пароль со знаками @ $ # % : дошёл до клиента раскодированным — переменной окружения
    expect(srv.log('pg-env.log').split('\n').filter(Boolean)).toEqual(
      Array(3).fill(
        `host=db.example.test port=6432 user=averra_app password=${EXT_PASSWORD} db=averra_site sslmode=verify-full rootcert=system`,
      ),
    )
    expectNoPassword(srv, run.output)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true, verified: true })
  })

  it('CA провайдера в адресе — клиент проверяет сертификат по нему', () => {
    const url = EXT_URL.replace('verify-full', 'verify-full&sslrootcert=/run/averra-db/ca.pem')
    const srv = server({ external: true, env: [`DATABASE_URL='${url}'`] })
    expect(srv.run(['backup']).status).toBe(0)
    expect(srv.log('pg-env.log')).toContain('rootcert=/run/averra-db/ca.pem\n')
    expect(srv.log('pg-env.log')).not.toContain('rootcert=system')
  })

  it('дамп не встал во временный контейнер — бэкап не удался, контейнер всё равно удалён', () => {
    const srv = server({ external: true })
    // Брошенный прошлой проверкой (kill -9) контейнер убирается перед новой
    writeFileSync(join(srv.fake, 'container-averra-verify-old'), '')
    writeFileSync(join(srv.fake, 'volume-averra-verify-old'), '')
    const run = srv.run(['backup'], { restoreFailsInto: 'verify-container' })
    expect(run.status).toBe(1)
    expect(srv.state('backup-last.json')).toMatchObject({
      ok: false,
      error: 'дамп не восстановился во временную базу',
    })
    expect(containers(srv)).toEqual([])
    expect(srv.backups()).toEqual([])
  })

  it('внешняя база не отвечает — бэкап не удался, причина в состоянии', () => {
    const srv = server({ external: true })
    const run = srv.run(['backup'], { extDown: true })
    expect(run.status).toBe(1)
    expect(srv.state('backup-last.json')).toMatchObject({
      ok: false,
      error: 'pg_dump не прошёл: база не ответила',
    })
  })

  it('восстановление: проверка во временном контейнере, страховочный дамп, одна транзакция в ту же базу', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    srv.clearCalls()
    const run = srv.run(['restore', name ?? '', '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(srv.migrations('ext')).toBe('15')
    const steps = srv.calls()
    const index = (needle: string) => steps.findIndex((line) => line.includes(needle))
    // Дамп проверен до остановки API; страховочный дамп — после остановки, до загрузки
    expect(index('exec -i averra-verify-')).toBeLessThan(index('stop api'))
    expect(index('stop api')).toBeLessThan(index('pg_dump -Fc'))
    expect(index('pg_dump -Fc')).toBeLessThan(index('--single-transaction'))
    expect(index('--single-transaction')).toBeLessThan(index('mkdir .averra-before-restore'))
    expect(index('mkdir .averra-before-restore')).toBeLessThan(
      steps.findLastIndex((l) => l.endsWith('up -d')),
    )
    // Без новых баз и переименований
    expect(steps.join('\n')).not.toMatch(/RENAME|createdb|dropdb|exec -T postgres/)
    // Загрузка — одной транзакцией: сначала очистка drizzle и public, потом SQL дампа
    const load = steps.join('\n')
    expect(load).toContain('DROP SCHEMA IF EXISTS drizzle CASCADE')
    expect(load).toContain(
      'pg_restore --no-owner --no-privileges -f /tmp/averra.sql /tmp/averra.dump',
    )
    expect(load).toContain(
      'psql -X -q -v ON_ERROR_STOP=1 --single-transaction -f /tmp/averra-clean.sql -f /tmp/averra.sql',
    )
    expect(srv.media()).toEqual(['site/original.jpg'])
    expect(containers(srv)).toEqual([])
    // Удачно — страховочный дамп удалён: восстановление человек подтвердил
    expect(keptDumps(srv)).toEqual([])
    expect(srv.state('kept-dumps.json')).toEqual({ files: [] })
    expect(srv.running()).toBe('0.6.0')
    expect(srv.state('restore-last.json')).toMatchObject({
      kind: 'backup',
      source: name,
      result: 'ok',
      dbRestored: true,
      safetyDump: null,
      error: null,
    })
    expect(srv.state('restore-last.json').finishedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expectNoPassword(srv, run.output)
  })

  it('загрузка не прошла — транзакция откатилась: база и медиатека прежние, API снова запущен', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    const run = srv.run(['restore', name ?? '', '--yes'], { loadFails: true })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('транзакция откатилась, рабочие база и медиатека прежние')
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.media()).toEqual(['site/original.jpg'])
    const [safety] = keptDumps(srv)
    expect(safety).toMatch(/^before-restore-\d{8}-\d{6}\.dump$/)
    expect(dumpFile(srv, safety ?? '')).toBe('DUMP 17')
    expect(srv.state('kept-dumps.json')).toEqual({ files: [safety] })
    // Причина сбоя — строки ошибок клиента в выводе; строки данных (CONTEXT) — нет
    expect(run.stderr).toContain('permission denied to create extension "pg_trgm"')
    expect(run.stderr).not.toContain('Иван')
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'failed',
      dbRestored: false,
      safetyDump: safety,
      error: 'база не восстановилась — транзакция откатилась, рабочие база и медиатека прежние',
    })
    // В состоянии — фиксированный текст, не вывод клиента
    expect(JSON.stringify(srv.state('restore-last.json'))).not.toContain('pg_trgm')
  })

  it('дамп бэкапа битый — отказ до остановки API, ничего не менялось', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    srv.clearCalls()
    const run = srv.run(['restore', name ?? '', '--yes'], { restoreFailsInto: 'verify-container' })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('рабочие база и медиатека не тронуты')
    expect(srv.calls().join('\n')).not.toContain('stop api')
    expect(srv.migrations('ext')).toBe('17')
    expect(keptDumps(srv)).toEqual([])
  })

  it('API не поднялся на восстановленной базе — страховочный дамп возвращается той же транзакцией', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    rmSync(join(srv.fake, 'data', 'media', 'site', 'original.jpg'))
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], { unhealthy: ['0.6.0'] })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('прежние база и медиатека на месте')
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.media()).toEqual(['site/after-backup.jpg'])
    const loads = srv.calls().filter((line) => line.includes('--single-transaction'))
    expect(loads).toHaveLength(2)
    expect(keptDumps(srv)).toHaveLength(1)
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'failed',
      dbRestored: false,
      error: 'API не поднялся на восстановленной базе — прежние база и медиатека на месте',
    })
  })

  it('восстановление убито посреди загрузки — база не пустая, страховочный дамп и команда в выводе', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    const run = srv.run(['restore', name ?? '', '--yes'], { killSelfOn: '--single-transaction' })
    expect(run.status).not.toBe(0)
    // Транзакция не дошла до конца — база прежняя, а не пустая и не наполовину
    expect(srv.migrations('ext')).toBe('17')
    const [safety] = keptDumps(srv)
    expect(safety).toMatch(/^before-restore-\d{8}-\d{6}\.dump$/)
    expect(dumpFile(srv, safety ?? '')).toBe('DUMP 17')
    // Путь назад напечатан до загрузки
    expect(run.stdout).toMatch(
      new RegExp(String.raw`averra\.sh restore-dump \S+/averra/backups/${safety} --yes`),
    )
    expect(srv.running()).toBe('stopped')
    expect(srv.state('restore-last.json')).toMatchObject({
      kind: 'backup',
      source: name,
      result: 'in-progress',
      finishedAt: null,
      dbRestored: false,
      safetyDump: safety,
    })
    // API лежит: status без него говорит, что восстановление оборвалось и как вернуть базу
    const json = JSON.parse(srv.run(['status', '--json']).stdout)
    expect(json).toMatchObject({
      apiDown: true,
      restore: 'interrupted',
      restoreLast: { result: 'in-progress', safetyDump: safety },
      keptDumps: { files: [safety] },
    })
    const text = srv.run(['status']).stdout
    expect(text).toContain(`Восстановление базы из ${name} оборвалось во время загрузки`)
    expect(text).toMatch(
      new RegExp(String.raw`averra\.sh restore-dump \S+/averra/backups/${safety} --yes`),
    )
    expect(text).toContain(`Страховочные дампы в `)
    // Замок занят — восстановление ещё идёт, а не оборвалось
    expect(JSON.parse(srv.run(['status', '--json'], { lockHeld: true }).stdout)).toMatchObject({
      restore: 'running',
    })

    // Человек возвращает страховочный дамп: база из него, API работает, дамп-файл цел
    writeFileSync(join(srv.fake, 'db-ext'), '0\n')
    const back = srv.run(['restore-dump', join(srv.dir, 'backups', safety ?? ''), '--yes'])
    expect(back.status, back.output).toBe(0)
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.running()).toBe('0.6.0')
    expect(keptDumps(srv)).toEqual([safety])
    expect(srv.state('restore-last.json')).toMatchObject({
      kind: 'dump',
      source: safety,
      result: 'ok',
      dbRestored: true,
    })
  })

  it('восстановление убито сразу после загрузки — база из бэкапа, медиатека прежняя, путь назад есть', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], {
      killSelfAfterOn: '--single-transaction',
    })
    expect(run.status).not.toBe(0)
    // Транзакция зафиксирована до обрыва: база из бэкапа, медиатека не подменена, API остановлен
    expect(srv.migrations('ext')).toBe('15')
    // Распакованная медиатека бэкапа — во временной папке тома, рабочая не тронута
    expect(srv.media()).toEqual([
      '.averra-restore/media/site/original.jpg',
      'site/after-backup.jpg',
      'site/original.jpg',
    ])
    expect(srv.running()).toBe('stopped')
    const [safety] = keptDumps(srv)
    expect(dumpFile(srv, safety ?? '')).toBe('DUMP 17')
    // Обрыв пришёл после COMMIT, но до записи итога: состояние честно не знает, чем кончилась
    // загрузка, и путь назад тот же — страховочный дамп
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'in-progress',
      dbRestored: false,
      safetyDump: safety,
    })
    const text = srv.run(['status']).stdout
    expect(text).toContain(`Восстановление базы из ${name} оборвалось во время загрузки`)
    expect(text).toMatch(new RegExp(String.raw`restore-dump \S+/averra/backups/${safety} --yes`))

    // Вернуть прежнюю базу — страховочный дамп; медиатека и так прежняя, временная папка убрана
    const back = srv.run(['restore-dump', join(srv.dir, 'backups', safety ?? ''), '--yes'])
    expect(back.status, back.output).toBe(0)
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
    expect(srv.running()).toBe('0.6.0')
  })

  it('сервисы не запустились (up -d с ошибкой) — страховочный дамп и прежняя медиатека возвращаются', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], { upFailsOnce: true })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('прежние база и медиатека на месте')
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
    expect(srv.running()).toBe('0.6.0')
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'failed',
      dbRestored: false,
      error: 'API не поднялся на восстановленной базе — прежние база и медиатека на месте',
    })
    // Следующее восстановление не упирается в .averra-before-restore
    const again = srv.run(['restore', name ?? '', '--yes'])
    expect(again.status, again.output).toBe(0)
    expect(srv.migrations('ext')).toBe('15')
  })

  it('восстановление убито после подмены медиатеки — restore-dump возвращает и базу, и прежнюю медиатеку', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    writeFileSync(join(srv.fake, 'data', 'sites', 'built.html'), 'собранный сайт')
    // Обрыв на очистке сайтов: база и медиатека уже из бэкапа, прежние картинки — рядом
    const run = srv.run(['restore', name ?? '', '--yes'], { killSelfOn: 'find /data/sites' })
    expect(run.status).not.toBe(0)
    expect(srv.migrations('ext')).toBe('15')
    expect(srv.media()).toEqual([
      '.averra-before-restore/site/after-backup.jpg',
      '.averra-before-restore/site/original.jpg',
      '.averra-restore-names',
      'site/original.jpg',
    ])
    const [safety] = keptDumps(srv)
    srv.clearCalls()
    const back = srv.run(['restore-dump', join(srv.dir, 'backups', safety ?? ''), '--yes'])
    expect(back.status, back.output).toBe(0)
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
    expect(srv.running()).toBe('0.6.0')
    // Медиатека и сайты возвращаются, пока API остановлен; прежний API собрал сайт из прежних картинок
    const steps = srv.calls()
    const unswap = steps.findIndex((line) => line.includes('rm -rf "./$name"'))
    expect(unswap).toBeGreaterThan(steps.findIndex((line) => line.endsWith('stop api')))
    expect(unswap).toBeLessThan(steps.findIndex((line) => line.endsWith('up -d')))
    expect(existsSync(join(srv.fake, 'data', 'sites', 'built.html'))).toBe(false)
    expect(srv.builds().at(-1)).toBe('build 0.6.0: site/after-backup.jpg site/original.jpg ')
    // Следующее восстановление не упирается в .averra-before-restore
    expect(srv.run(['restore', name ?? '', '--yes']).status).toBe(0)
  })

  it('restore-dump оборвался до возврата медиатеки — повтор той же команды возвращает и её', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], { killSelfOn: 'find /data/sites' })
    expect(run.status).not.toBe(0)
    const [safety] = keptDumps(srv)
    const file = join(srv.dir, 'backups', safety ?? '')
    // Второй обрыв: база уже из страховочного дампа, медиатека ещё из бэкапа
    rmSync(join(srv.fake, 'killed'))
    const cut = srv.run(['restore-dump', file, '--yes'], { killSelfOn: 'while IFS= read' })
    expect(cut.status).not.toBe(0)
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.media()).toContain('.averra-before-restore/site/after-backup.jpg')
    expect(srv.state('restore-last.json')).toMatchObject({
      kind: 'dump',
      result: 'in-progress',
      mediaDump: safety,
    })
    const again = srv.run(['restore-dump', file, '--yes'])
    expect(again.status, again.output).toBe(0)
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
    expect(srv.state('restore-last.json')).toMatchObject({ result: 'ok', mediaDump: null })
    expect(srv.run(['restore', name ?? '', '--yes']).status).toBe(0)
  })

  it('подмену медиатеки оборвали на первой фазе — restore-dump не удаляет прежнее, что не успело отойти', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], {
      killSelfOn: 'mkdir .averra-before-restore',
    })
    expect(run.status).not.toBe(0)
    // Том — как после обрыва посреди первой фазы подмены: имена из бэкапа записаны, часть прежнего
    // уже отошла в .averra-before-restore, а site ещё в корне и ещё в распакованной медиатеке
    const root = join(srv.fake, 'data', 'media')
    mkdirSync(join(root, '.averra-before-restore', 'other'), { recursive: true })
    writeFileSync(join(root, '.averra-before-restore', 'other', 'moved.jpg'), 'прежняя')
    writeFileSync(join(root, '.averra-restore-names'), 'site\n')
    expect(srv.media()).toContain('.averra-restore/media/site/original.jpg')
    const [safety] = keptDumps(srv)
    const back = srv.run(['restore-dump', join(srv.dir, 'backups', safety ?? ''), '--yes'])
    expect(back.status, back.output).toBe(0)
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.media()).toEqual(['other/moved.jpg', 'site/after-backup.jpg', 'site/original.jpg'])
  })

  it('восстановление убито при подмене медиатеки — состояние: база уже из бэкапа', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    const run = srv.run(['restore', name ?? '', '--yes'], {
      killSelfOn: 'mkdir .averra-before-restore',
    })
    expect(run.status).not.toBe(0)
    expect(srv.migrations('ext')).toBe('15')
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'in-progress',
      dbRestored: true,
    })
    const text = srv.run(['status']).stdout
    expect(text).toContain(
      `Восстановление базы из ${name} оборвалось после загрузки: база уже из него`,
    )
    expect(text).toContain('restore-dump')
  })

  it('restore-dump в ту же секунду сохраняет исходный дамп и соседние страховочные копии', () => {
    const srv = server({ external: true })
    const backups = join(srv.dir, 'backups')
    mkdirSync(backups)
    const source = 'before-restore-20261117-120000.dump'
    const neighbor = 'before-restore-20261117-120001.dump'
    const partial = 'before-restore-20261117-120002.dump.tmp'
    writeFileSync(join(backups, source), 'DUMP 17\n')
    writeFileSync(join(backups, neighbor), 'DUMP 19\n')
    writeFileSync(join(backups, partial), 'оборванный дамп')
    for (const migrations of [15, 16]) {
      writeFileSync(join(srv.fake, 'db-ext'), `${migrations}\n`)
      const run = srv.run(['restore-dump', join(backups, source), '--yes'], {
        now: '2026-11-17 12:00:00 UTC',
      })
      expect(run.status, run.output).toBe(0)
      expect(srv.migrations('ext')).toBe('17')
      expect(readFileSync(join(backups, source), 'utf8')).toBe('DUMP 17\n')
      expect(readFileSync(join(backups, neighbor), 'utf8')).toBe('DUMP 19\n')
      expect(readFileSync(join(backups, partial), 'utf8')).toBe('оборванный дамп')
      expect(run.stdout).toContain('before-restore-20261117-120003.dump')
      expect(keptDumps(srv)).toEqual([source, neighbor])
    }
  })

  it('restore-dump — только для внешней базы и только с подтверждением', () => {
    const own = server()
    const dump = join(own.dir, 'x.dump')
    writeFileSync(dump, 'DUMP 15\n')
    const refused = own.run(['restore-dump', dump, '--yes'])
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('restore-dump — для внешней базы')
    const srv = server({ external: true })
    writeFileSync(join(srv.dir, 'x.dump'), 'DUMP 15\n')
    const noYes = srv.run(['restore-dump', join(srv.dir, 'x.dump')])
    expect(noYes.status).toBe(1)
    expect(noYes.stderr).toContain('добавьте --yes')
  })

  it('обновление: compose.external.yaml из образа новой версии', () => {
    const srv = server({ external: true })
    const run = srv.run(['update', '--version', '0.7.0', '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(srv.calls().join('\n')).toContain('/app/deploy/compose.external.yaml')
    expect(readFileSync(join(srv.dir, 'compose.yaml'), 'utf8')).toBe(
      '# compose external ghcr.io/midhey/averra-api:0.7.0\n',
    )
  })

  it('откат после миграций — база из бэкапа в ту же базу, данные новой версии — в страховочном дампе', () => {
    const srv = server({ external: true })
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
      unhealthy: ['0.7.0'],
      migratesOn: '0.7.0',
    })
    expect(run.status, run.output).toBe(1)
    expect(run.output).toContain('работает прежняя версия 0.6.0')
    expect(srv.migrations('ext')).toBe('15')
    const [kept] = keptDumps(srv)
    expect(kept).toMatch(/^rolled-back-\d{8}-\d{6}\.dump$/)
    expect(dumpFile(srv, kept ?? '')).toBe('DUMP 16')
    expect(srv.calls().join('\n')).not.toMatch(/RENAME|createdb|exec -T postgres/)
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'rolled-back',
      dbRestored: true,
      keptDatabase: null,
      keptDump: kept,
    })
    expect(srv.state('kept-dumps.json')).toEqual({ files: [kept] })
    expectNoPassword(srv, run.output)
  })

  it('откат убит посреди загрузки — повтор не снимает страховочный дамп заново и доводит откат', () => {
    const srv = server({ external: true })
    const first = srv.run(['update', '--version', '0.7.0', '--yes'], {
      unhealthy: ['0.7.0'],
      migratesOn: '0.7.0',
      killOn: '--single-transaction',
    })
    expect(first.status, first.output).toBe(3)
    // Транзакция не прошла: база на миграциях новой версии, не пустая
    expect(srv.migrations('ext')).toBe('16')
    const [kept] = keptDumps(srv)
    expect(dumpFile(srv, kept ?? '')).toBe('DUMP 16')
    const dumps = () => srv.calls().filter((line) => line.endsWith('pg_dump -Fc')).length
    const before = dumps()
    const again = srv.run(['update', '--version', '0.7.0', '--yes'], { unhealthy: ['0.7.0'] })
    expect(again.status, again.output).toBe(1)
    expect(srv.migrations('ext')).toBe('15')
    expect(dumps()).toBe(before)
    expect(keptDumps(srv)).toEqual([kept])
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'rolled-back',
      dbRestored: true,
      keptDump: kept,
    })
  })

  it('откат убит сразу после загрузки — повтор видит, что база уже из бэкапа, и не грузит её снова', () => {
    const srv = server({ external: true })
    const first = srv.run(['update', '--version', '0.7.0', '--yes'], {
      unhealthy: ['0.7.0'],
      migratesOn: '0.7.0',
      killAfterOn: '--single-transaction',
    })
    expect(first.status, first.output).toBe(3)
    // Транзакция прошла до обрыва: база снова на миграциях бэкапа
    expect(srv.migrations('ext')).toBe('15')
    const [kept] = keptDumps(srv)
    expect(dumpFile(srv, kept ?? '')).toBe('DUMP 16')
    const count = (needle: string) => srv.calls().filter((line) => line.includes(needle)).length
    const dumps = count('pg_dump -Fc')
    const loads = count('--single-transaction')
    const again = srv.run(['update', '--version', '0.7.0', '--yes'], { unhealthy: ['0.7.0'] })
    expect(again.status, again.output).toBe(1)
    expect(srv.migrations('ext')).toBe('15')
    // Ни нового страховочного дампа (он затёр бы данные новой версии), ни второй загрузки
    expect(count('pg_dump -Fc')).toBe(dumps)
    expect(count('--single-transaction')).toBe(loads)
    expect(keptDumps(srv)).toEqual([kept])
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'rolled-back',
      dbRestored: true,
      keptDump: kept,
    })
  })

  it('провайдер поднял версию сервера — бэкап не удался с понятной причиной', () => {
    const srv = server({ external: true })
    const run = srv.run(['backup'], { dumpFails: true, extServerVersion: '190002' })
    expect(run.status).toBe(1)
    expect(srv.state('backup-last.json')).toMatchObject({
      ok: false,
      error:
        'pg_dump не прошёл: сервер базы — PostgreSQL 19, а клиент бэкапов — 18. Запустите install.sh ещё раз: он возьмёт клиент версии сервера',
    })
    // Версия та же — причина прежняя
    const same = srv.run(['backup'], { dumpFails: true })
    expect(same.status).toBe(1)
    expect(srv.state('backup-last.json')).toMatchObject({
      error: 'pg_dump не прошёл: база не ответила',
    })
  })

  it('срок хранения удаляет старые страховочные дампы, свежие остаются', () => {
    const srv = server({ external: true, env: ['BACKUP_KEEP=3'] })
    mkdirSync(join(srv.dir, 'backups'), { recursive: true })
    const old = `before-restore-${stampAgo(5)}.dump`
    const fresh = `rolled-back-${stampAgo(1)}.dump`
    for (const file of [old, fresh]) writeFileSync(join(srv.dir, 'backups', file), 'DUMP 1\n')
    const run = srv.run(['backup'])
    expect(run.status, run.output).toBe(0)
    expect(keptDumps(srv)).toEqual([fresh])
    expect(srv.state('kept-dumps.json')).toEqual({ files: [fresh] })
  })

  it('страховочные дампы восстановления и отката — с правами 600 (umask 077)', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    rmSync(join(srv.fake, 'dump-umask.log'))
    const restore = srv.run(['restore', name ?? '', '--yes'], {
      killSelfOn: '--single-transaction',
    })
    expect(restore.status).not.toBe(0)
    expect(keptDumps(srv)).toHaveLength(1)
    expect(srv.log('dump-umask.log')).toBe('0077\n')
    const rollback = server({ external: true })
    const update = rollback.run(['update', '--version', '0.7.0', '--yes'], {
      unhealthy: ['0.7.0'],
      migratesOn: '0.7.0',
    })
    expect(update.status, update.output).toBe(1)
    expect(keptDumps(rollback).some((file) => file.startsWith('rolled-back-'))).toBe(true)
    // Бэкап перед обновлением и страховочный дамп отката
    expect(rollback.log('dump-umask.log').split('\n').filter(Boolean)).toEqual(['0077', '0077'])
  })

  it('срок хранения не удаляет страховочный дамп незавершённого обновления: из него доводится откат', () => {
    const srv = server({ external: true, env: ['BACKUP_KEEP=3'] })
    mkdirSync(join(srv.dir, 'backups'), { recursive: true })
    const pending = `rolled-back-${stampAgo(5)}.dump`
    const other = `before-restore-${stampAgo(5)}.dump`
    for (const file of [pending, other]) writeFileSync(join(srv.dir, 'backups', file), 'DUMP 16\n')
    writeFileSync(
      join(srv.dir, '.update-run'),
      `FROM=0.6.0\nTO=0.7.0\nPHASE=rollback\nBEFORE=15\nKEPT_DUMP=${pending}\n`,
    )
    const run = srv.run(['backup', '--kind', 'scheduled'])
    expect(run.status, run.output).toBe(0)
    expect(keptDumps(srv)).toEqual([pending])
    // Обновление доведено — дальше срок хранения как обычно
    rmSync(join(srv.dir, '.update-run'))
    expect(srv.run(['backup']).status).toBe(0)
    expect(keptDumps(srv)).toEqual([])
  })

  it('verify: дамп — во временный контейнер без сети, сверка с манифестом, контейнер и том удалены', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    srv.clearCalls()
    const run = srv.run(['verify', name ?? ''])
    expect(run.status, run.output).toBe(0)
    expect(run.stdout).toContain(`Бэкап ${name} в порядке`)
    const calls = srv.calls().join('\n')
    expect(calls).toMatch(
      /docker run -d --rm --name averra-verify-\S+ --label averra\.verify=1 --network none /,
    )
    expect(calls).toMatch(/docker rm -fv averra-verify-/)
    // Рабочая база не тронута: ни загрузки, ни дампа, ни своей базы
    expect(calls).not.toMatch(/--single-transaction|exec -T postgres|pg_dump/)
    expect(containers(srv)).toEqual([])
    // В дампе не то число миграций, что в манифесте (суммы при этом сходятся) — проверка не
    // прошла, контейнер и том всё равно удалены
    const dir = join(srv.dir, 'backups', name ?? '')
    writeFileSync(join(dir, 'db.dump'), 'DUMP 14\n')
    const digest = createHash('sha256').update('DUMP 14\n').digest('hex')
    writeFileSync(
      join(dir, 'SHA256SUMS'),
      readFileSync(join(dir, 'SHA256SUMS'), 'utf8').replace(
        /^\S+(\s+\*?db\.dump)$/m,
        `${digest}$1`,
      ),
    )
    const wrong = srv.run(['verify', name ?? ''])
    expect(wrong.status).toBe(1)
    expect(wrong.stderr).toContain('дамп не восстановился во временную базу')
    expect(containers(srv)).toEqual([])
  })

  it('оборванное восстановление можно оставить как есть: restore-dump --dismiss', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    // Закрывать нечего — отказ
    const nothing = srv.run(['restore-dump', '--dismiss'])
    expect(nothing.status).toBe(1)
    expect(nothing.stderr).toContain('незаконченного восстановления нет')
    const run = srv.run(['restore', name ?? '', '--yes'], { killSelfOn: '--single-transaction' })
    expect(run.status).not.toBe(0)
    const [safety] = keptDumps(srv)
    expect(srv.run(['status']).stdout).toMatch(
      /оставить как есть — \S+\/averra\.sh restore-dump --dismiss/,
    )
    expect(srv.run(['restore-dump', 'x.dump', '--dismiss']).status).toBe(1)
    // Пока восстановление идёт (замок занят), закрыть его нельзя
    expect(srv.run(['restore-dump', '--dismiss'], { lockHeld: true }).status).not.toBe(0)
    expect(srv.state('restore-last.json')).toMatchObject({ result: 'in-progress' })

    const dismiss = srv.run(['restore-dump', '--dismiss'])
    expect(dismiss.status, dismiss.output).toBe(0)
    // База как есть, API поднят, страховочный дамп остался — его удалит срок хранения
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.running()).toBe('0.6.0')
    expect(keptDumps(srv)).toEqual([safety])
    expect(srv.state('kept-dumps.json')).toEqual({ files: [safety] })
    expect(srv.state('restore-last.json')).toMatchObject({
      kind: 'backup',
      source: name,
      result: 'failed',
      dbRestored: false,
      safetyDump: null,
      error: 'оборвалось; на сервере решено оставить базу как есть',
    })
    expect(srv.state('restore-last.json').finishedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    // Повторно — закрывать уже нечего
    expect(srv.run(['restore-dump', '--dismiss']).status).toBe(1)
  })

  it('--dismiss после подмены медиатеки удаляет прежнюю: следующее восстановление не упирается в неё', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], { killSelfOn: 'find /data/sites' })
    expect(run.status).not.toBe(0)
    expect(srv.state('restore-last.json')).toMatchObject({ dbRestored: true })

    const dismiss = srv.run(['restore-dump', '--dismiss'])
    expect(dismiss.status, dismiss.output).toBe(0)
    expect(dismiss.stdout).toContain('Прежняя медиатека удалена')
    // База и картинки — из бэкапа, прежних картинок и служебного списка имён нет
    expect(srv.migrations('ext')).toBe('15')
    expect(srv.media()).toEqual(['site/original.jpg'])
    expect(srv.state('restore-last.json')).toMatchObject({ result: 'failed', mediaDump: null })
    expect(srv.run(['restore', name ?? '', '--yes']).status).toBe(0)
  })

  it('--dismiss после оборванной подмены медиатеки прежние картинки не трогает', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], { killSelfOn: 'find /data/sites' })
    expect(run.status).not.toBe(0)
    const [safety] = keptDumps(srv)
    // Подмену оборвали на второй фазе: часть медиатеки бэкапа ещё во временной папке
    const stage = join(srv.fake, 'data', 'media', '.averra-restore', 'media', 'late')
    mkdirSync(stage, { recursive: true })
    writeFileSync(join(stage, 'x.jpg'), 'x')

    const dismiss = srv.run(['restore-dump', '--dismiss'])
    expect(dismiss.status, dismiss.output).toBe(0)
    expect(dismiss.stdout).toContain('Прежние картинки остались')
    expect(dismiss.stdout).toMatch(new RegExp(String.raw`restore-dump \S+/backups/${safety} --yes`))
    expect(srv.media()).toContain('.averra-before-restore/site/after-backup.jpg')
    expect(srv.state('restore-last.json')).toMatchObject({ result: 'failed', mediaDump: safety })
  })

  it('оборванное восстановление, а страховочного дампа уже нет — status не зовёт вернуть его', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    expect(
      srv.run(['restore', name ?? '', '--yes'], { killSelfOn: '--single-transaction' }).status,
    ).not.toBe(0)
    const [safety] = keptDumps(srv)
    rmSync(join(srv.dir, 'backups', safety ?? ''))
    const text = srv.run(['status']).stdout
    expect(text).toContain(`Страховочного дампа ${safety} уже нет`)
    expect(text).not.toMatch(/restore-dump \S+\.dump --yes/)
    expect(text).toContain('restore-dump --dismiss')
  })

  it('состояние без API: база внешняя и отвечает ли она', () => {
    const srv = server({ external: true })
    writeFileSync(join(srv.fake, 'running'), 'stopped\n')
    const up = srv.run(['status', '--json'])
    expect(up.status).toBe(1)
    expect(JSON.parse(up.stdout)).toMatchObject({ apiDown: true, database: 'external', dbUp: true })
    const down = srv.run(['status'], { extDown: true })
    expect(down.stdout).toContain('База: внешняя, НЕ отвечает')
    const own = server()
    writeFileSync(join(own.fake, 'running'), 'stopped\n')
    expect(JSON.parse(own.run(['status', '--json']).stdout)).toMatchObject({
      database: 'own',
      dbUp: null,
    })
  })
})
