import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BACKUP_NAME, requestLine, server, stampAgo } from './averra-server'
import { bash, posix } from './bash'

// Скрипт deploy/averra.sh: бэкап, внешнее хранилище, состояние и службы systemd.
// Подделки и server() — в averra-server.ts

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
    const liveDb =
      "docker compose exec -T postgres psql -d averra -qtAc set local lock_timeout = '30s';"
    const verifyDb =
      "docker compose exec -T postgres psql -d averra_verify -qtAc set local lock_timeout = '30s';"
    expect(steps).toEqual([
      // Не осталось ли в томе служебных папок незаконченного восстановления
      expect.stringContaining('echo none'),
      // Каких файлов требует рабочая база и какие лежат на диске — до дампа: по ним видно, что
      // картинку удалили, пока снималась копия
      `${liveDb} select to_regclass('public.media') is not null`,
      expect.stringContaining(`${liveDb} select 'media/' || m.site_id`),
      `${liveDb} select to_regclass('public.learn_audio') is not null`,
      `${liveDb} select 'media/' || file from learn_audio`,
      expect.stringMatching(
        /^docker compose run --rm --no-deps -T --entrypoint sh api -c cd \/data\/ && find media /,
      ),
      'docker compose exec -T postgres pg_dump -d averra -Fc',
      'docker compose exec -T postgres psql -d averra -tAc select count(*) from drizzle.__drizzle_migrations',
      "docker compose exec -T postgres psql -d averra -tAc select count(*) from information_schema.tables where table_schema = 'public'",
      // Медиатека — отдельным контейнером с томом: бэкап не зависит от того, запущен ли API
      expect.stringMatching(/^docker compose run --rm --no-deps -T --entrypoint sh api -c tar /),
      'docker compose exec -T postgres dropdb --if-exists averra_verify',
      'docker compose exec -T postgres createdb averra_verify',
      'docker compose exec -T postgres pg_restore -d averra_verify --no-owner --exit-on-error',
      'docker compose exec -T postgres psql -d averra_verify -tAc select count(*) from drizzle.__drizzle_migrations',
      "docker compose exec -T postgres psql -d averra_verify -tAc select count(*) from information_schema.tables where table_schema = 'public'",
      // Каких файлов требует база из дампа — их ищут в архиве
      `${verifyDb} select to_regclass('public.media') is not null`,
      expect.stringContaining(`${verifyDb} select 'media/' || m.site_id`),
      `${verifyDb} select to_regclass('public.learn_audio') is not null`,
      `${verifyDb} select 'media/' || file from learn_audio`,
      'docker compose exec -T postgres dropdb --if-exists averra_verify',
      // Срок хранения: базы, отложенные при откате обновления, — только когда рабочая на месте
      "docker compose exec -T postgres psql -d postgres -tAc select count(*) from pg_database where datname = 'averra'",
      "docker compose exec -T postgres psql -d postgres -tAc select datname from pg_database where datname ~ '^averra_(rolled_back|failed_restore|before_restore)_'",
      // id сайта установки: записывается один раз (averra-installation-id.test.ts)
      expect.stringMatching(/ -d averra -qtAc set local .*; select id from sites order by /),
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
      [{ mediaTarCode: 2 }, 'архив медиатеки не записался'],
      // Тот же код 1, но не от tar: архив мог и не начаться
      [{ mediaRunCode: 1 }, 'архив медиатеки не записался'],
    ] as const) {
      const run = srv.run(['backup'], fakes)
      expect(run.status, error).toBe(1)
      expect(srv.state('backup-last.json')).toMatchObject({ ok: false, verified: false, error })
      expect(srv.state('backup-last-ok.json')).toEqual(good)
      // Только удачный бэкап, без временных папок с персональными данными
      expect(srv.backups()).toEqual([good.name])
    }
  })

  it('в медиатеку писали во время архивации (tar кончился кодом 1) — архив годен, бэкап удался', () => {
    const srv = server()
    const run = srv.run(['backup', '--kind', 'scheduled'], { mediaTarCode: 1 })
    expect(run.status, run.output).toBe(0)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true, verified: true, error: null })
    expect(srv.backups()).toHaveLength(1)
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
    // Только вопрос о служебных папках медиатеки: не закончено ли восстановление
    expect(srv.calls().filter((line) => !line.includes('echo none'))).toEqual([])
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
    // Прежняя медиатека удачного восстановления лежит до срока хранения: бэкапу она не мешает
    const kept = join(media, '.averra-before-restore-20261201-030000', 'site')
    mkdirSync(kept, { recursive: true })
    writeFileSync(join(kept, 'old.jpg'), 'прежняя')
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
    // Самая свежая целая копия остаётся при любом сроке: старая удаляется, пока есть она
    const last = `${stampAgo(4)}-scheduled`
    const failed = srv.run(['backup'], { dumpFails: true, remote: [`${old}/`, `${last}/`] })
    expect(failed.status).toBe(1)
    expect(srv.calls().some((line) => line.endsWith(` purge averra:${old}`))).toBe(true)
    expect(srv.calls().some((line) => line.endsWith(` purge averra:${last}`))).toBe(false)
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

  const purged = (srv: ReturnType<typeof server>) =>
    srv
      .calls()
      .filter((line) => line.includes(' purge '))
      .map((line) => line.split(' ').at(-1)?.replace('averra:', ''))

  it('признак COMPLETE выгружается последним, имя выгруженной копии запоминается отдельно', () => {
    const srv = server({ env: s3 })
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    const calls = srv.calls().filter((line) => line.includes('/backup:ro'))
    expect(calls.map((line) => line.replace(/^.*--config {2}/, ''))).toEqual([
      `copyto /backup/SHA256SUMS averra:${name}/FORMAT-2`,
      `copy /backup averra:${name}`,
      `copyto /backup/SHA256SUMS averra:${name}/COMPLETE`,
    ])
    expect(srv.state('remote-last.json')).toMatchObject({ name })
    // Следующий бэкап не выгрузился: последней выгруженной остаётся прежняя
    expect(srv.run(['backup'], { rcloneFails: true }).status).toBe(0)
    expect(srv.state('remote-last.json')).toMatchObject({ name })
  })

  it('перед первым обновлением проверенная копия отложена до запуска старого backup', () => {
    const guide =
      readFileSync(
        new URL('../../apps/docs/src/content/docs/install/updates.md', import.meta.url),
        'utf8',
      )
        .split('### Первое обновление')[1]
        ?.split('## Что происходит')[0] ?? ''
    const old = spawnSync('git', ['show', 'v0.21.0:deploy/averra.sh'], { encoding: 'utf8' })
    // В неглубокой копии без тега проверяем только порядок действий в инструкции.
    if (old.status === 0) {
      const srv = server({ env: [...s3, 'BACKUP_KEEP=1'] })
      writeFileSync(join(srv.dir, 'averra.sh'), old.stdout)
      const first = srv.run(['backup'], { now: '2020-01-01 UTC' })
      expect(first.status, first.output).toBe(0)
      const [name = ''] = srv.backups()
      expect(srv.run(['verify', name]).status).toBe(0)
      const saved = join(srv.fake, 'saved')
      cpSync(join(srv.dir, 'backups', name), saved, { recursive: true })
      expect(srv.run(['backup'], { rclonePartial: true }).status).toBe(0)
      expect(purged(srv)).toContain(name)
      expect(srv.backups()).not.toContain(name)
      expect(readFileSync(join(saved, 'db.dump'), 'utf8')).toBe('DUMP 15\n')
      expect(existsSync(join(saved, 'media.tar.gz'))).toBe(true)
    }
    expect(guide.indexOf('sudo cp -a')).toBeGreaterThan(0)
    expect(guide.indexOf('sudo cp -a')).toBeLessThan(guide.indexOf('averra.sh backup'))
  })

  it.each([
    ['COMPLETE без архива', /^.*media.tar.gz\n/m],
    ['новая выгрузка без COMPLETE', /^.*\/COMPLETE\n/m],
  ])('%s не вытесняет целую копию', (_title, lost) => {
    const srv = server({ env: [...s3, 'BACKUP_KEEP=1'] })
    expect(srv.run(['backup'], { now: '2020-01-02 UTC' }).status).toBe(0)
    const name = srv.state('remote-last.json').name
    const list = join(srv.fake, 'remote.list')
    writeFileSync(list, readFileSync(list, 'utf8').replace(lost, ''))
    const full = '20200101-000000-manual'
    expect(srv.run(['backup'], { remote: [full], rcloneFails: true }).status).toBe(0)
    expect(purged(srv)).not.toContain(full)
    expect(purged(srv)).not.toContain(name)
  })

  it('в бакет нельзя писать, но можно удалять — последняя целая копия остаётся, даже старше срока', () => {
    const srv = server({ env: [...s3, 'BACKUP_KEEP=1'] })
    const [older, last] = [6, 5].map((days) => `${stampAgo(days)}-scheduled`)
    // Рядом — оборванная выгрузка свежее целой: за бэкап она не считается
    const broken = `${stampAgo(0.5)}-scheduled`
    const run = srv.run(['backup'], {
      rcloneFails: true,
      remote: [`${older}/`, `${last}/`],
      remotePartial: [`${broken}/`],
    })
    expect(run.status, run.output).toBe(0)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true, remote: 'failed' })
    expect(purged(srv)).toEqual([older])
  })

  it('выгрузка оборвалась — недописанная копия не вытесняет подтверждённую', () => {
    const srv = server({ env: [...s3, 'BACKUP_KEEP=1'] })
    expect(srv.run(['backup']).status).toBe(0)
    const [first = ''] = srv.backups()
    srv.clearCalls()
    const run = srv.run(['backup'], { rclonePartial: true })
    expect(run.status, run.output).toBe(0)
    expect(run.stdout).toContain(`Последняя подтверждённая выгрузка — ${first}`)
    expect(purged(srv)).toEqual([])
    const [second = ''] = srv.backups()
    // Третья выгрузилась: лишние — и прежняя целая, и недописанная
    expect(srv.run(['backup']).status).toBe(0)
    expect(purged(srv)).toEqual([first, second])
    expect(srv.state('backup-last.json')).toMatchObject({ remote: 'uploaded' })
  })

  it('недописанные выгрузки копятся не больше одной, и без единой целой последняя остаётся', () => {
    const srv = server({ env: [...s3, 'BACKUP_KEEP=3'] })
    const [a = '', b = ''] = [9, 8].map((days) => `${stampAgo(days)}-scheduled`)
    expect(srv.run(['backup'], { rcloneFails: true, remotePartial: [a, b] }).status).toBe(0)
    expect(purged(srv)).toEqual([a])
  })

  it('сбой выгрузки — бэкап удачный (локальный проверен), но копия видна как не выгрузившаяся', () => {
    const srv = server({ env: s3 })
    const run = srv.run(['backup'], { rcloneFails: true })
    expect(run.status, run.output).toBe(0)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true, remote: 'failed' })
    expect(srv.state('backup-last-ok.json')).toMatchObject({ remote: 'failed' })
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
