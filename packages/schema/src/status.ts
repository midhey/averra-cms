import { z } from 'zod'
import { Uuid } from './id'
import { SiteBuildStatus } from './publish'

// Состояние установки: что видит владелец в админке и студия в `pnpm fleet status`.
// Итоги бэкапа и обновления пишет скрипт сервера deploy/averra.sh в папку состояния, API их
// читает и проверяет этими схемами: файл чужой процессу, верить ему на слово нельзя

/** Время в ISO 8601 с зоной: так его пишет averra.sh (date -u +%Y-%m-%dT%H:%M:%SZ) */
const IsoTime = z.iso.datetime({ offset: true })

/**
 * Причина сбоя — фиксированная строка скрипта, не вывод команд: в нём бывают параметры подключения
 */
const RunError = z.string().max(500).nullable()

/** Откуда бэкап: по расписанию (таймер), руками или перед обновлением */
export const BackupKind = z.enum(['scheduled', 'manual', 'pre-update'])
export type BackupKind = z.infer<typeof BackupKind>

/**
 * Копия во внешнем хранилище: не настроено, выгружена, не выгрузилась; выгружена, но старые копии
 * там не удалились (их срок хранения — 152-ФЗ — нарушается, пока чистка не пройдёт)
 */
export const BackupRemote = z.enum(['off', 'uploaded', 'failed', 'cleanup-failed'])
export type BackupRemote = z.infer<typeof BackupRemote>

/** Один бэкап: state/backup-last.json — последний, state/backup-last-ok.json — последний удачный */
export const BackupRun = z.object({
  name: z.string().regex(/^[0-9]{8}-[0-9]{6}-[a-z-]+$/),
  kind: BackupKind,
  startedAt: IsoTime,
  finishedAt: IsoTime,
  /** Дамп и архив записаны и прошли проверку восстановлением */
  ok: z.boolean(),
  /** Дамп восстановился во временную базу, архив медиа прочитался целиком */
  verified: z.boolean(),
  dbBytes: z.number().int().nonnegative().nullable(),
  mediaBytes: z.number().int().nonnegative().nullable(),
  /**
   * Сколько файлов медиатеки и озвучки, на которые ссылается база, не было на диске ещё до бэкапа:
   * в копии их нет. Прежний averra.sh этого не проверял и поля не пишет
   */
  missingFiles: z.number().int().nonnegative().nullable().optional(),
  remote: BackupRemote,
  error: RunError,
})
export type BackupRun = z.infer<typeof BackupRun>

/**
 * Итог обновления: идёт (или оборвалось на полпути — его доведёт повтор update); обновлено; не
 * начато (не скачались образы или не удался бэкап — ничего не менялось); откат на прежнюю версию;
 * откат не удался (нужен человек)
 */
export const UpdateResult = z.enum([
  'in-progress',
  'updated',
  'failed',
  'rolled-back',
  'rollback-failed',
])
export type UpdateResult = z.infer<typeof UpdateResult>

/** Итог обновления словами: одни для админки и команды состояния на сервере (status.js) */
export const UPDATE_RESULT_LABELS: Record<UpdateResult, string> = {
  'in-progress': 'идёт (если давно — оборвалось: повторите averra.sh update)',
  updated: 'обновлено',
  failed: 'не начато, версия прежняя',
  'rolled-back': 'не прошло проверку, вернулась прежняя версия',
  'rollback-failed': 'не прошло, и откат не удался — нужен человек на сервере',
}

/**
 * Шаг обновления — в порядке скрипта: загрузка образов (API ещё работает), бэкап (API
 * остановлен), запуск новой версии и миграции, проверка API и Caddy; откат — если проверка не
 * прошла. Только для показа хода в админке
 */
export const UpdateStep = z.enum(['pull', 'backup', 'migrate', 'verify', 'rollback'])
export type UpdateStep = z.infer<typeof UpdateStep>

/**
 * Страховочный дамп внешней базы в папке бэкапов (deploy/averra.sh): перед восстановлением
 * (before-restore) и откатом обновления (rolled-back). Удаляется вместе со старыми бэкапами
 */
export const KEPT_DUMP = /^(before-restore|rolled-back)-[0-9]{8}-[0-9]{6}\.dump$/

/**
 * Прежняя рабочая база своей базы после восстановления (deploy/averra.sh): живёт срок хранения
 * бэкапов, чтобы ошибку в выборе бэкапа можно было исправить
 */
export const BEFORE_RESTORE_DATABASE = /^averra_before_restore_[0-9]{8}_[0-9]{6}$/

/**
 * Восстановление (averra.sh restore своей и внешней базы, restore-dump): state/restore-last.json.
 * in-progress — идёт или оборвалось (API на это время остановлен, так что в «Состоянии» это обычно
 * обрыв); dbRestored — база уже заменена (из бэкапа или дампа); safetyDump — страховочный дамп
 * прежней внешней базы, пока он путь назад; keptDatabase — своя база: имя, под которым отходит
 * прежняя рабочая база. Нет — внешняя база или файл прежнего averra.sh
 */
export const RestoreRun = z.object({
  kind: z.enum(['backup', 'dump']),
  /** Имя бэкапа или файла дампа */
  source: z.string().min(1).max(256),
  startedAt: IsoTime,
  finishedAt: IsoTime.nullable(),
  result: z.enum(['in-progress', 'ok', 'failed']),
  dbRestored: z.boolean(),
  safetyDump: z.string().regex(KEPT_DUMP).nullable(),
  keptDatabase: z.string().regex(BEFORE_RESTORE_DATABASE).nullable().optional(),
  error: RunError,
})
export type RestoreRun = z.infer<typeof RestoreRun>

/** Итог восстановления словами — одни для админки и команды status.js */
export function restoreResultText(run: RestoreRun) {
  if (run.result === 'ok') return 'восстановлено'
  if (run.result === 'in-progress') return 'не закончилось (идёт или оборвалось)'
  return `не удалось${run.error ? `: ${run.error}` : ''}`
}

/** Последнее обновление: файл state/update-last.json */
export const UpdateRun = z.object({
  from: z.string().min(1).max(128),
  to: z.string().min(1).max(128),
  startedAt: IsoTime,
  /** Нет, пока обновление идёт (in-progress) */
  finishedAt: IsoTime.nullable(),
  result: UpdateResult,
  /**
   * Шаг, на котором обновление сейчас или кончилось. Нет — файл записан averra.sh до шагов; шаг,
   * которого эта версия не знает (новый averra.sh), — тоже нет, а не «файл не читается»
   */
  step: UpdateStep.nullable().default(null).catch(null),
  /**
   * Откат: шаг, на котором новая версия не прошла (запуск и миграции или проверка). Нет — файл
   * прежнего averra.sh: тогда считается проверка
   */
  failedStep: UpdateStep.exclude(['rollback']).nullable().default(null).catch(null),
  /**
   * При откате база восстановлена из бэкапа перед обновлением: миграции новой версии успели пройти
   */
  dbRestored: z.boolean(),
  /**
   * База, которая работала до восстановления при откате: в ней данные, принятые после бэкапа
   * (заявки). Не удаляется молча — лежит под этим именем, пока не уйдёт по сроку бэкапов
   */
  keptDatabase: z
    .string()
    .regex(/^averra_rolled_back_[0-9]{8}_[0-9]{6}$/)
    .nullable()
    .default(null),
  /**
   * То же у внешней базы (install.sh --external-db): баз на её сервере не создать, поэтому данные,
   * принятые после бэкапа, — в страховочном дампе в папке бэкапов. Нет — файл прежнего averra.sh
   */
  keptDump: z.string().regex(KEPT_DUMP).nullable().optional(),
  error: RunError,
})
export type UpdateRun = z.infer<typeof UpdateRun>

/**
 * Итог обновления словами с причиной: у «не начато» и «откат не удался» причины разные (образы,
 * бэкап, обрыв, откат), и без неё непонятно, что чинить. У отката причина повторяла бы подпись
 */
export function updateResultText(run: Pick<UpdateRun, 'result' | 'error'>) {
  const label = UPDATE_RESULT_LABELS[run.result]
  const withReason = run.result === 'failed' || run.result === 'rollback-failed'
  return withReason && run.error ? `${label}: ${run.error}` : label
}

// ── Новая версия и обновление из админки ───────────────────────────────────────────────────
// Доступную версию узнаёт хост (averra.sh check-update), заявку на обновление API кладёт файлом
// в папку заявок, а разбирает и обновляет хост (averra.sh update-request). Документация:
// Установка и сопровождение → Обновления

/** Версия релиза: X.Y.Z, как их выпускает release-please. Тот же белый список — у averra.sh */
export const ReleaseVersion = z
  .string()
  .regex(/^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$/, 'Версия — вида 0.2.0')
export type ReleaseVersion = z.infer<typeof ReleaseVersion>

/**
 * candidate новее current: обе — X.Y.Z, сравнение по числам. Иначе (dev, свой тег) — «не новее»:
 * обновлять из админки установку не с релиза не предлагаем
 */
export function isNewerVersion(candidate: string, current: string) {
  const a = ReleaseVersion.safeParse(candidate)
  const b = ReleaseVersion.safeParse(current)
  if (!a.success || !b.success) return false
  const left = a.data.split('.').map(Number)
  const right = b.data.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((left[i] ?? 0) !== (right[i] ?? 0)) return (left[i] ?? 0) > (right[i] ?? 0)
  }
  return false
}

/** Сколько знаков заметок к релизу хранится и показывается: дальше — «…» */
export const RELEASE_NOTES_MAX = 4000

/** Последняя попытка проверки новой версии: state/release-check.json */
export const ReleaseCheck = z.object({
  checkedAt: IsoTime,
  /** Версия в .env установки на момент проверки */
  current: z.string().max(128).nullable(),
  ok: z.boolean(),
  /** Почему не удалось — фиксированная строка скрипта */
  error: RunError,
  /** Обновление из админки включено на сервере (не ADMIN_UPDATE=off) */
  adminUpdate: z.boolean(),
  /**
   * Заявки есть кому забирать: включён path-юнит averra-update-request (systemd). Без него заявка
   * пролежала бы вечно — кнопки нет
   */
  requestsWatched: z.boolean(),
  checksWatched: z.boolean().optional(),
})
export type ReleaseCheck = z.infer<typeof ReleaseCheck>

/**
 * Последний найденный релиз: state/release-latest.json. Пишет его разбор ответа источника
 * (cli/release-info.ts в образе API); при сбое сети он не стирается
 */
export const ReleaseLatest = z.object({
  version: ReleaseVersion,
  publishedAt: IsoTime.nullable(),
  /**
   * У этого или пропущенного релиза (между установленной версией и этой) есть раздел BREAKING
   * CHANGES: обновление требует шага на сервере (новая строка .env, ручная команда). Ещё — когда
   * промежуток виден не целиком. Такое обновляет студия по SSH, кнопки в админке нет
   */
  breaking: z.boolean().default(false),
  /**
   * Сколько релизов в заметках: все, что новее установленной на момент проверки (пропущенные
   * версии тоже). Файл прежней версии без поля — один
   */
  releases: z.number().int().min(1).max(1000).default(1),
  /**
   * Заметки к релизу простым текстом: без разметки и HTML, за все релизы новее установленной
   * (новые сверху), обрезаны до RELEASE_NOTES_MAX
   */
  notes: z.string().max(RELEASE_NOTES_MAX + 1),
})
export type ReleaseLatest = z.infer<typeof ReleaseLatest>

/** Заявка на обновление: файл requests/update.json, пишет API, читает и удаляет хост */
export const UpdateRequestFile = z.strictObject({
  version: ReleaseVersion,
  requestedAt: IsoTime,
  /** id владельца, нажавшего «Обновить»: имя и почта — в журнале API и в уведомлении студии */
  requestedBy: Uuid(),
})
export type UpdateRequestFile = z.infer<typeof UpdateRequestFile>

/** Что хост сделал с последней заявкой: state/update-request.json */
export const UpdateRequestDecision = z.object({
  at: IsoTime,
  /** Только прошедшая белый список: текст кривой заявки сюда не попадает */
  version: ReleaseVersion.nullable(),
  requestedAt: IsoTime.nullable(),
  result: z.enum(['accepted', 'rejected']),
  error: RunError,
})
export type UpdateRequestDecision = z.infer<typeof UpdateRequestDecision>

/** «Обновить до X» из админки: вход POST /api/status/update */
export const UpdateRequestInput = z.strictObject({ version: ReleaseVersion })
export type UpdateRequestInput = z.infer<typeof UpdateRequestInput>

/**
 * Можно ли обновлять из админки: ready — да; no-host — нет хостовой части (разработка или сервер
 * не через install.sh: averra.sh ещё ни разу не проверял версию); disabled — ADMIN_UPDATE=off на
 * сервере; no-watcher — заявки некому забирать (нет systemd или служба заявок выключена);
 * no-requests — у API нет папки заявок или права писать в неё
 */
export const AdminUpdateMode = z.enum(['ready', 'no-host', 'disabled', 'no-watcher', 'no-requests'])
export type AdminUpdateMode = z.infer<typeof AdminUpdateMode>

export const ReleaseState = z.object({
  mode: AdminUpdateMode,
  checkAvailable: z.boolean().optional(),
  checkPending: IsoTime.nullable().optional(),
  check: ReleaseCheck.nullable(),
  latest: ReleaseLatest.nullable(),
  /** Версия новее установленной, если есть: на неё — кнопка «Обновить» */
  available: ReleaseVersion.nullable(),
  /** Заявка лежит в папке заявок: хост её ещё не забрал */
  pending: UpdateRequestFile.pick({ version: true, requestedAt: true }).nullable(),
  /** Что хост сделал с последней заявкой */
  request: UpdateRequestDecision.nullable(),
  /** Какой-то из файлов есть, но не читается */
  unreadable: z.boolean(),
})
export type ReleaseState = z.infer<typeof ReleaseState>

/** Хостовой части нет: так у API в разработке и у установок без install.sh */
export const NO_RELEASE_STATE: ReleaseState = {
  mode: 'no-host',
  check: null,
  latest: null,
  available: null,
  pending: null,
  request: null,
  unreadable: false,
}

/**
 * Сколько ждать, пока хост заберёт заявку или запустит принятую (запишет update-last.json):
 * дольше — заявка, видимо, потерялась (служба заявок на сервере не работает), и кнопка
 * возвращается. Обычно хост забирает заявку за секунды
 */
export const UPDATE_START_TIMEOUT_MS = 10 * 60 * 1000

/**
 * Заявка лежит дольше UPDATE_START_TIMEOUT_MS: хост её не забрал. Новая заявка её заменяет, а
 * админка говорит, что служба заявок на сервере, похоже, не работает
 */
export function pendingStale(release: Pick<ReleaseState, 'pending'>, now: Date) {
  return (
    release.pending !== null &&
    now.getTime() - Date.parse(release.pending.requestedAt) >= UPDATE_START_TIMEOUT_MS
  )
}

/**
 * Почему обновлять из админки нельзя, хотя новая версия есть: breaking — релиз требует шага на
 * сервере; rollback-failed — прошлое обновление кончилось неудачным откатом, установку сначала
 * чинит человек, а дальше обновляет по SSH (averra.sh update запишет новый итог); rolled-back —
 * обновление до этой же версии уже откатилось: повтор — та же минута-две без админки и ещё одна
 * отложенная база, поэтому до следующей версии (или до обновления студией по SSH) кнопки нет. Хост
 * (averra.sh update-request) проверяет то же
 */
export function updateBlock(facts: {
  update: UpdateRun | null
  release: ReleaseState
}): 'breaking' | 'rollback-failed' | 'rolled-back' | null {
  const { update, release } = facts
  if (update?.result === 'rollback-failed') return 'rollback-failed'
  if (!release.available) return null
  if (release.latest?.breaking) return 'breaking'
  if (update?.result === 'rolled-back' && update.to === release.available) return 'rolled-back'
  return null
}

/**
 * Что сейчас с обновлением: idle — ничего; queued — заявка ждёт хост; starting — хост принял
 * заявку, процесс запускается; running — идёт (update-last.json in-progress, ещё не «оборвалось»).
 * Одно правило для API (409 на вторую заявку) и админки (опрос, кнопка)
 */
export function updateActivity(
  facts: { update: UpdateRun | null; release: ReleaseState },
  now: Date,
): 'idle' | 'queued' | 'starting' | 'running' {
  const { update, release } = facts
  if (
    update?.result === 'in-progress' &&
    now.getTime() - Date.parse(update.startedAt) <= STATUS_LIMITS.updateStaleMs
  ) {
    return 'running'
  }
  if (release.pending && !pendingStale(release, now)) return 'queued'
  const request = release.request
  if (request?.result === 'accepted') {
    const at = Date.parse(request.at)
    // Обновление этой заявки началось (время — с точностью до секунды у обоих) — её итог в update
    const started = update !== null && Date.parse(update.startedAt) >= at - 1000
    if (!started && now.getTime() - at < UPDATE_START_TIMEOUT_MS) return 'starting'
  }
  return 'idle'
}

/**
 * Служебные базы с копиями данных, которые оставляют откат обновления и восстановление
 * (deploy/averra.sh): averra_rolled_back_<время>, averra_failed_restore_<время> и
 * averra_before_restore_<время> (прежняя рабочая база после восстановления) — их удаляет срок
 * хранения бэкапов; averra_before_restore без времени — от прежних версий averra.sh, прежняя
 * рабочая база неразобранного восстановления, её разбирает человек
 */
export const SERVICE_DATABASE =
  /^averra_(rolled_back_[0-9]{8}_[0-9]{6}|failed_restore_[0-9]{8}_[0-9]{6}|before_restore(_[0-9]{8}_[0-9]{6})?)$/

export const StatusProblemCode = z.enum([
  'db_down',
  'backup_missing',
  'backup_stale',
  'backup_failed',
  'backup_remote_failed',
  'backup_remote_cleanup_failed',
  'backup_files_missing',
  'backup_unreadable',
  'update_rolled_back',
  'update_rollback_failed',
  'update_kept_database',
  'update_interrupted',
  'update_unreadable',
  'restore_interrupted',
  'restore_failed',
  'db_service_databases',
  'mail_disabled',
  'mail_failed',
  'mail_failing',
  'build_failed',
  'disk_low',
  'public_down',
  'certificate_invalid',
  'certificate_expiring',
])

export const StatusProblem = z.object({ code: StatusProblemCode, message: z.string() })
export type StatusProblem = z.infer<typeof StatusProblem>

export const DiskSpace = z.object({
  /** Что на этом диске — словами, без путей */
  label: z.string(),
  freeBytes: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
})
export type DiskSpace = z.infer<typeof DiskSpace>

/** Последняя проверка публичного HTTPS-адреса; неизвестный TLS не означает плохой сертификат */
export const PublicCheck = z.object({
  target: z.enum(['site', 'admin']),
  checkedAt: IsoTime,
  available: z.boolean(),
  status: z.number().int().nullable(),
  failures: z.number().int().nonnegative(),
  certificate: z.object({
    state: z.enum(['valid', 'invalid', 'unknown']),
    expiresAt: IsoTime.nullable(),
  }),
})
export type PublicCheck = z.infer<typeof PublicCheck>

/** Состояние установки без списка проблем: из него проблемы и считаются */
export const InstallationFacts = z.object({
  /** Версия из образа (AVERRA_VERSION), dev — разработка */
  version: z.string(),
  checkedAt: IsoTime,
  db: z.object({
    up: z.boolean(),
    migrations: z.number().int().nonnegative().nullable(),
    /** Служебные базы с копиями данных (SERVICE_DATABASE): персональные данные вне рабочей базы */
    serviceDatabases: z.array(z.string().regex(SERVICE_DATABASE)).default([]),
    /** База на другом сервере (install.sh --external-db). Нет — ответ прежней версии: своя */
    external: z.boolean().optional(),
    /** Страховочные дампы внешней базы (KEPT_DUMP): копии данных вне рабочей базы */
    keptDumps: z.array(z.string().regex(KEPT_DUMP)).optional(),
    /** Последнее восстановление внешней базы. Нет — не было или ответ прежней версии */
    restore: RestoreRun.nullable().optional(),
  }),
  backup: z.object({
    /** Установка ведёт бэкапы (есть папка состояния): в разработке их нет, и это не проблема */
    enabled: z.boolean(),
    /** Файл состояния есть, но не читается (обрезан, чужой формат) */
    unreadable: z.boolean(),
    last: BackupRun.nullable(),
    lastOk: BackupRun.nullable(),
  }),
  update: UpdateRun.nullable(),
  /** Файл состояния обновления есть, но не читается (обрезан, записан более новым averra.sh) */
  updateUnreadable: z.boolean().default(false),
  /** Новая версия и обновление из админки. Нет у ответов прежних версий — как без хоста */
  release: ReleaseState.default(NO_RELEASE_STATE),
  publish: z.object({
    enabled: z.boolean(),
    /** Последняя сборка по всем сайтам установки */
    last: z.object({ siteName: z.string(), status: SiteBuildStatus, at: IsoTime }).nullable(),
    /** Сколько сайтов сейчас с упавшей последней сборкой */
    failedSites: z.number().int().nonnegative(),
  }),
  mail: z.object({
    enabled: z.boolean(),
    reason: z.string().nullable(),
    /** Писем, которые окончательно не ушли за последние 7 дней */
    failedRecent: z.number().int().nonnegative(),
    /** Ждут отправки или отправляются */
    pending: z.number().int().nonnegative(),
    /**
     * Из ждущих — с ошибкой последней попытки: сервер не принял письмо или адрес отправителя,
     * не дал войти. Такие письма повторяются и в failed могут не уйти никогда
     */
    failing: z.number().int().nonnegative(),
    /** Когда поставлено в очередь самое старое из писем с ошибкой */
    failingSince: IsoTime.nullable(),
  }),
  disk: z.array(DiskSpace),
  /** Нет у прежних API; пусто — проверки ещё не было или публичные HTTPS-домены не заданы */
  publicChecks: z.array(PublicCheck).optional(),
  publicMonitoringEnabled: z.boolean().optional(),
})
export type InstallationFacts = z.infer<typeof InstallationFacts>

export const InstallationStatus = InstallationFacts.extend({ problems: z.array(StatusProblem) })
export type InstallationStatus = z.infer<typeof InstallationStatus>

/**
 * Пороги проблем. Бэкап раз в сутки, поэтому «старый» — больше двух суток: один пропуск не тревога
 */
export const STATUS_LIMITS = {
  backupMaxAgeMs: 48 * 60 * 60 * 1000,
  /** Сколько дней показывать откат при обновлении: дальше это история, а не проблема */
  updateNoticeMs: 7 * 24 * 60 * 60 * 1000,
  /**
   * Обновление «идёт» дольше этого — значит, процесс оборвался (перезагрузка): обычно оно
   * занимает минуты, а бэкап перед ним — меньше получаса и у больших медиатек
   */
  updateStaleMs: 60 * 60 * 1000,
  diskMinFreeBytes: 1024 ** 3,
  diskMinFreeShare: 0.1,
  /**
   * Письмо с ошибкой в очереди дольше этого — проблема. Раньше — ещё обычный повтор после
   * разового сбоя сервера почты
   */
  mailFailingMs: 15 * 60 * 1000,
} as const

/**
 * Письма с ошибкой лежат в очереди дольше порога: почта не работает. Раньше — обычный повтор после
 * разового сбоя. Одно правило для проблем, админки и команды status.js
 */
export function mailStuck(
  mail: Pick<InstallationFacts['mail'], 'failing' | 'failingSince'>,
  now: Date,
) {
  return (
    mail.failing > 0 &&
    mail.failingSince !== null &&
    now.getTime() - Date.parse(mail.failingSince) >= STATUS_LIMITS.mailFailingMs
  )
}

const hoursAgo = (iso: string, now: Date) =>
  Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 3_600_000))

/**
 * На что смотреть: одна функция для админки, команды status.js и обзора студии. Порядок — от
 * самого срочного. Сообщения короткие и без путей и адресов: их видит владелец в админке
 */
export function statusProblems(facts: InstallationFacts, now: Date): StatusProblem[] {
  const problems: StatusProblem[] = []
  const add = (code: StatusProblem['code'], message: string) => problems.push({ code, message })

  if (facts.publicMonitoringEnabled !== false) {
    for (const check of facts.publicChecks ?? []) {
      const name = check.target === 'site' ? 'Сайт' : 'Админка'
      if (!check.available && check.failures >= 2)
        add('public_down', `${name} не отвечает по HTTPS`)
      if (check.certificate.state === 'invalid') {
        add('certificate_invalid', `${name}: сертификат истёк или недействителен`)
      } else if (check.certificate.state === 'valid' && check.certificate.expiresAt) {
        const days = Math.ceil(
          (Date.parse(check.certificate.expiresAt) - now.getTime()) / 86_400_000,
        )
        if (Date.parse(check.certificate.expiresAt) <= now.getTime()) {
          add('certificate_invalid', `${name}: сертификат истёк или недействителен`)
        } else if (days <= 14) {
          add('certificate_expiring', `${name}: сертификат истекает через ${days} дн.`)
        }
      }
    }
  }

  if (!facts.db.up) {
    add(
      'db_down',
      facts.db.external
        ? 'Внешняя база не отвечает: проверьте сервер базы у провайдера и доступ к нему с этого сервера'
        : 'База не отвечает',
    )
  }

  const { update } = facts
  if (facts.updateUnreadable) {
    add(
      'update_unreadable',
      'Файл состояния обновления не читается: итог последнего обновления неизвестен',
    )
  }
  if (
    update?.result === 'in-progress' &&
    now.getTime() - Date.parse(update.startedAt) > STATUS_LIMITS.updateStaleMs
  ) {
    add(
      'update_interrupted',
      `Обновление до ${update.to} не закончилось за час — похоже, оборвалось: повторите averra.sh update --version ${update.to}, он доведёт прерванное (закончит или откатит)`,
    )
  }
  const recentUpdate =
    update &&
    update.finishedAt !== null &&
    now.getTime() - Date.parse(update.finishedAt) < STATUS_LIMITS.updateNoticeMs
  if (recentUpdate) {
    if (update.result === 'rollback-failed') {
      add(
        'update_rollback_failed',
        `Обновление до ${update.to} не прошло, и откат не удался: нужен человек на сервере`,
      )
    } else if (update.result === 'rolled-back') {
      add(
        'update_rolled_back',
        `Обновление до ${update.to} не прошло проверку — вернулась версия ${update.from}` +
          (update.dbRestored ? ', база восстановлена из бэкапа перед обновлением' : ''),
      )
    }
  }

  if (recentUpdate && update.keptDatabase) {
    add(
      'update_kept_database',
      `После отката обновления до ${update.to} данные, принятые после бэкапа, сохранены в базе ${update.keptDatabase}: перенесите нужное (заявки) — база удалится вместе со старыми бэкапами`,
    )
  }
  if (recentUpdate && update.keptDump) {
    add(
      'update_kept_database',
      `После отката обновления до ${update.to} данные, принятые после бэкапа, сохранены в страховочном дампе ${update.keptDump}: перенесите нужное (заявки) — дамп удалится вместе со старыми бэкапами`,
    )
  }
  // Восстановление: незаконченное — всегда, не удавшееся — неделю, как откат. Своя база пишет имя
  // прежней базы (keptDatabase), путь назад у неё один — averra.sh restore --rollback
  const restore = facts.db.restore ?? null
  const ownRestore = Boolean(restore?.keptDatabase)
  // Страховочный дамп называем, пока он лежит: срок хранения бэкапов удаляет и его. Списка нет
  // (прежний averra.sh) — не знаем, считаем, что лежит
  const safetyDump = restore?.safetyDump ?? null
  const dumpKept =
    safetyDump !== null &&
    (facts.db.keptDumps === undefined || facts.db.keptDumps.includes(safetyDump))
  const restoreDump = dumpKept ? ` Прежняя база — в страховочном дампе ${safetyDump}.` : ''
  if (restore?.result === 'in-progress' && ownRestore) {
    add(
      'restore_interrupted',
      `Восстановление базы из ${restore.source} не закончилось — похоже, оборвалось. Прежняя база — ${restore.keptDatabase}. Вернуть прежние базу и медиатеку и поднять API — averra.sh restore --rollback на сервере, потом восстановление можно повторить.`,
    )
  } else if (restore?.result === 'in-progress') {
    const way = dumpKept
      ? 'вернуть прежнюю базу — averra.sh restore-dump, оставить как есть — averra.sh restore-dump --dismiss'
      : safetyDump !== null
        ? `страховочного дампа ${safetyDump} уже нет, прежнюю базу вернёт только бэкап (averra.sh restore); оставить как есть — averra.sh restore-dump --dismiss`
        : 'оставить как есть — averra.sh restore-dump --dismiss'
    add(
      'restore_interrupted',
      `Восстановление базы из ${restore.source} не закончилось — похоже, оборвалось.${restoreDump} Что сделать, покажет averra.sh status на сервере: ${way}.`,
    )
  } else if (
    restore?.result === 'failed' &&
    restore.finishedAt !== null &&
    now.getTime() - Date.parse(restore.finishedAt) < STATUS_LIMITS.updateNoticeMs
  ) {
    add(
      'restore_failed',
      `Восстановление базы из ${restore.source} не удалось: ${restore.error ?? 'причина неизвестна'}.${restore.dbRestored ? restoreDump : ''}`,
    )
  }
  // Дамп, о котором уже сказали откат или восстановление, — не повторять
  const restoreNamed = restore && restore.result !== 'ok' ? restore.safetyDump : null
  const dumps = (facts.db.keptDumps ?? []).filter(
    (name) => !(recentUpdate && name === update.keptDump) && name !== restoreNamed,
  )
  if (dumps.length > 0) {
    add(
      'db_service_databases',
      `В папке бэкапов лежат страховочные дампы с копиями данных: ${dumps.join(', ')}. Если восстановление или откат прервались, вернуть базу из дампа — averra.sh restore-dump; иначе они удалятся вместе со старыми бэкапами.`,
    )
  }

  // Базу от отката уже назвало update_kept_database, прежнюю базу незаконченного восстановления
  // своей базы — restore_interrupted: здесь остальные
  const service = facts.db.serviceDatabases.filter(
    (name) =>
      !(recentUpdate && name === update.keptDatabase) &&
      !(restore?.result === 'in-progress' && name === restore.keptDatabase),
  )
  if (service.length > 0) {
    const manual = service.includes('averra_before_restore')
      ? ' averra_before_restore — прежняя рабочая база неразобранного восстановления: перенесите нужное и удалите её руками.'
      : ''
    const timed = service.some((name) => name !== 'averra_before_restore')
      ? ' Базы с временем в имени удалятся вместе со старыми бэкапами.'
      : ''
    const before = service.some((name) => BEFORE_RESTORE_DATABASE.test(name))
      ? ' averra_before_restore_<время> — данные до восстановления из бэкапа: пока они лежат, их можно вернуть.'
      : ''
    add(
      'db_service_databases',
      `На сервере лежат служебные базы с копиями данных: ${service.join(', ')}.${manual}${before}${timed}`,
    )
  }

  const { backup } = facts
  if (backup.enabled) {
    if (backup.unreadable) add('backup_unreadable', 'Файл состояния бэкапов не читается')
    if (!backup.lastOk) {
      add('backup_missing', 'Удачных бэкапов ещё не было')
    } else if (
      now.getTime() - Date.parse(backup.lastOk.finishedAt) >
      STATUS_LIMITS.backupMaxAgeMs
    ) {
      add(
        'backup_stale',
        `Последний удачный бэкап — ${hoursAgo(backup.lastOk.finishedAt, now)} ч назад`,
      )
    }
    if (backup.last && !backup.last.ok) {
      add(
        'backup_failed',
        `Последний бэкап не удался${backup.last.error ? `: ${backup.last.error}` : ''}`,
      )
    }
    if (backup.last?.remote === 'failed') {
      add('backup_remote_failed', 'Копия последнего бэкапа не выгрузилась во внешнее хранилище')
    }
    if (backup.last?.remote === 'cleanup-failed') {
      add(
        'backup_remote_cleanup_failed',
        'Старые копии бэкапов во внешнем хранилище не удалились: срок хранения нарушается',
      )
    }
    if (backup.last?.ok && backup.last.missingFiles) {
      add(
        'backup_files_missing',
        `В медиатеке нет файлов, на которые ссылается база: ${backup.last.missingFiles}. В бэкап они не попали; список — в файле missing-files.txt этого бэкапа на сервере. Удалите такие картинки из медиатеки, а нужные загрузите заново`,
      )
    }
  }

  if (!facts.mail.enabled) add('mail_disabled', facts.mail.reason ?? 'Почта выключена')
  if (mailStuck(facts.mail, now)) {
    add(
      'mail_failing',
      `Письма не уходят: в очереди с ошибкой ${facts.mail.failing} — проверьте настройки почты`,
    )
  }
  if (facts.mail.failedRecent > 0) {
    add('mail_failed', `Писем не ушло за неделю: ${facts.mail.failedRecent}`)
  }
  if (facts.publish.failedSites > 0) {
    add('build_failed', `Сайтов с упавшей сборкой: ${facts.publish.failedSites}`)
  }
  for (const disk of facts.disk) {
    const low =
      disk.freeBytes < STATUS_LIMITS.diskMinFreeBytes ||
      (disk.totalBytes > 0 && disk.freeBytes / disk.totalBytes < STATUS_LIMITS.diskMinFreeShare)
    if (low) {
      add('disk_low', `Мало места: ${disk.label} — свободно ${formatGigabytes(disk.freeBytes)}`)
    }
  }
  return problems
}

/** Гигабайты с одним знаком: для места на диске и размеров бэкапов */
export function formatGigabytes(bytes: number) {
  return `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} ГБ`
}

/** Заявка только на проверку релизов, без команды или версии из запроса */
export const ReleaseCheckRequest = z.strictObject({ requestedAt: IsoTime, requestedBy: Uuid() })
export type ReleaseCheckRequest = z.infer<typeof ReleaseCheckRequest>
export const RELEASE_CHECK_INTERVAL_MS = 5 * 60 * 1000
