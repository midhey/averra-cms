import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BACKUP_NAME, EXT_PASSWORD, EXT_URL, server, stampAgo } from './averra-server'

// Скрипт deploy/averra.sh: внешняя база.
// Подделки и server() — в averra-server.ts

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
        /^docker run --rm -i --cap-drop ALL --security-opt no-new-privileges:true -v \S+\/averra\/db-tls:\/run\/averra-db:ro (--init )?-e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE -e PGSSLROOTCERT -e PGCONNECT_TIMEOUT postgres:18\.6-alpine3\.24 /,
      )
    }
    expect(client.map((line) => line.replace(/^.*alpine3\.24 /, ''))).toEqual([
      // Каких файлов требует база до копии
      "psql -X -qtAc set local lock_timeout = '30s'; select to_regclass('public.media') is not null",
      expect.stringContaining(
        "psql -X -qtAc set local lock_timeout = '30s'; select 'media/' || m.site_id",
      ),
      "psql -X -qtAc set local lock_timeout = '30s'; select to_regclass('public.learn_audio') is not null",
      "psql -X -qtAc set local lock_timeout = '30s'; select 'media/' || file from learn_audio",
      'pg_dump -Fc',
      'psql -X -tAc select count(*) from drizzle.__drizzle_migrations',
      "psql -X -tAc select count(*) from information_schema.tables where table_schema = 'public'",
      // id сайта установки: записывается один раз (averra-installation-id.test.ts)
      expect.stringMatching(/^psql -X -qtAc set local .*; select id from sites order by /),
    ])
    const verify = calls.filter(
      (line) => line.includes('averra-verify-') || line.includes('label='),
    )
    const query =
      "docker exec NAME psql -X -h 127.0.0.1 -U postgres -d averra_verify -qtAc set local lock_timeout = '30s';"
    expect(verify.map((line) => line.replace(/averra-verify-[\d-]+/g, 'NAME'))).toEqual([
      'docker ps -aq --filter label=averra.verify=1',
      'docker run -d --rm --name NAME --label averra.verify=1 --network none -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=averra_verify postgres:18.6-alpine3.24 postgres -c fsync=off -c shared_buffers=32MB -c max_connections=10',
      'docker exec NAME pg_isready -h 127.0.0.1 -U postgres -d averra_verify',
      'docker exec -i NAME pg_restore -h 127.0.0.1 -U postgres -d averra_verify --no-owner --no-privileges --exit-on-error',
      'docker exec NAME psql -X -h 127.0.0.1 -U postgres -d averra_verify -tAc select count(*) from drizzle.__drizzle_migrations',
      "docker exec NAME psql -X -h 127.0.0.1 -U postgres -d averra_verify -tAc select count(*) from information_schema.tables where table_schema = 'public'",
      `${query} select to_regclass('public.media') is not null`,
      expect.stringContaining(`${query} select 'media/' || m.site_id`),
      `${query} select to_regclass('public.learn_audio') is not null`,
      `${query} select 'media/' || file from learn_audio`,
      'docker rm -fv NAME',
    ])
    expect(containers(srv)).toEqual([])
    // Своей базы нет: ни compose exec postgres, ни служебных баз и их поиска
    expect(calls.join('\n')).not.toMatch(/exec -T postgres|createdb|dropdb|pg_database/)
    // Пароль со знаками @ $ # % : дошёл до клиента раскодированным — переменной окружения
    expect(srv.log('pg-env.log').split('\n').filter(Boolean)).toEqual(
      Array(client.length).fill(
        `host=db.example.test port=6432 user=averra_app password=${EXT_PASSWORD} db=averra_site sslmode=verify-full rootcert=system`,
      ),
    )
    expectNoPassword(srv, run.output)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true, verified: true })
  })

  it.each(['ca.pem', `ca-${'a'.repeat(64)}.pem`])(
    'CA провайдера в адресе — клиент проверяет сертификат по нему (%s)',
    (ca) => {
      const url = EXT_URL.replace('verify-full', `verify-full&sslrootcert=/run/averra-db/${ca}`)
      const srv = server({ external: true, env: [`DATABASE_URL='${url}'`] })
      expect(srv.run(['backup']).status).toBe(0)
      expect(srv.log('pg-env.log')).toContain(`rootcert=/run/averra-db/${ca}\n`)
      expect(srv.log('pg-env.log')).not.toContain('rootcert=system')
    },
  )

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
    const run = srv.run(['restore', name ?? '', '--yes'], { now: '2026-12-17T10:00:00Z' })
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
      'psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose --single-transaction -f /tmp/averra-clean.sql -f /tmp/averra.sql',
    )
    // Прежняя медиатека — рядом, в папке с тем же временем, что у страховочного дампа
    expect(srv.media()).toEqual([
      '.averra-before-restore-20261217-100000/site/after-backup.jpg',
      '.averra-before-restore-20261217-100000/site/original.jpg',
      'site/original.jpg',
    ])
    expect(containers(srv)).toEqual([])
    // Удачно — страховочный дамп не удаляется сразу (ошибку в выборе бэкапа можно исправить): его и
    // прежнюю медиатеку удалит срок хранения бэкапов
    expect(keptDumps(srv)).toEqual(['before-restore-20261217-100000.dump'])
    expect(dumpFile(srv, 'before-restore-20261217-100000.dump')).toBe('DUMP 17')
    expect(srv.state('kept-dumps.json')).toEqual({
      files: ['before-restore-20261217-100000.dump'],
    })
    expect(readFileSync(join(srv.dir, 'backups', 'kept-media.list'), 'utf8')).toBe(
      '20261217-100000\n',
    )
    expect(run.stdout).toContain('Прежние данные сохранены на 7 дн.')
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
    expect(srv.media()).toEqual([
      expect.stringMatching(/^\.averra-before-restore-\d{8}-\d{6}\/site\/original\.jpg$/),
      'site/after-backup.jpg',
    ])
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
    expect(srv.media()).toEqual([
      expect.stringMatching(/^\.averra-before-restore-\d{8}-\d{6}\/site\/original\.jpg$/),
      'site/after-backup.jpg',
      'site/original.jpg',
    ])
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
      '.averra-before-names',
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
    expect(srv.media()).toEqual([
      expect.stringMatching(/^\.averra-before-restore-\d{8}-\d{6}\/site\/original\.jpg$/),
      'site/after-backup.jpg',
      'site/original.jpg',
    ])
    expect(srv.running()).toBe('0.6.0')
    // Медиатека и сайты возвращаются, пока API остановлен; прежний API собрал сайт из прежних картинок
    const steps = srv.calls()
    const unswap = steps.findIndex((line) => line.includes('mv -t .averra-restore-aside'))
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
    expect(srv.media()).toEqual([
      expect.stringMatching(/^\.averra-before-restore-\d{8}-\d{6}\/site\/original\.jpg$/),
      'site/after-backup.jpg',
      'site/original.jpg',
    ])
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

  it('связь с базой пропала во время обновления — откат ждёт её, а не сдаётся', () => {
    const srv = server({ external: true })
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
      unhealthy: ['0.7.0'],
      dbDownFrom: ' up -d api$',
      dbDownCalls: 5,
    })
    expect(run.status, run.output).toBe(1)
    expect(srv.running()).toBe('0.6.0')
    // Миграций новая версия не применила: восстанавливать нечего
    expect(srv.migrations('ext')).toBe('15')
    expect(keptDumps(srv)).toEqual([])
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'rolled-back',
      dbRestored: false,
    })
  })

  it.each([
    ['страховочном дампе', ' pg_dump -Fc --lock', 1],
    ['страховочном дампе', ' pg_dump -Fc --lock', 6],
    ['загрузке бэкапа', '--single-transaction', 1],
    ['загрузке бэкапа', '--single-transaction', 6],
  ])(
    'связь пропала ненадолго на %s (%s, отказов %i) — откат повторяет шаг',
    (_on, dbDownFrom, dbDownCalls) => {
      const srv = server({ external: true })
      expect(
        srv.run(['update', '--version', '0.7.0', '--yes'], {
          migratesOn: '0.7.0',
          killOn: 'exec -T api node -e',
        }).status,
      ).toBe(3)
      const run = srv.run(['update-resume'], { unhealthy: ['0.7.0'], dbDownFrom, dbDownCalls })
      expect(run.status, run.output).toBe(0)
      expect(srv.migrations('ext')).toBe('15')
      expect(srv.running()).toBe('0.6.0')
      expect(keptDumps(srv).map((file) => dumpFile(srv, file))).toEqual(['DUMP 16'])
      expect(srv.state('update-last.json')).toMatchObject({
        result: 'rolled-back',
        dbRestored: true,
      })
      expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
    },
  )

  it.each([
    ['сразу', ' up -d$'],
    ['на страховочном дампе', ' pg_dump -Fc --lock'],
    ['на загрузке бэкапа', '--single-transaction'],
  ])('база пропала надолго (%s) — откат не закончен, повтор доводит его', (_when, dbDownFrom) => {
    const srv = server({ external: true })
    // Обновление дошло до запуска новой версии: дальше откат, и база пропадает уже в нём
    expect(
      srv.run(['update', '--version', '0.7.0', '--yes'], {
        migratesOn: '0.7.0',
        killOn: 'exec -T api node -e',
      }).status,
    ).toBe(3)
    const run = srv.run(['update-resume'], {
      unhealthy: ['0.7.0'],
      dbDownFrom,
      dbDownCalls: 10_000,
      dbTimeout: 1,
    })
    expect(run.status, run.output).toBe(3)
    expect(existsSync(join(srv.dir, '.update-run'))).toBe(true)
    expect(srv.state('update-last.json')).toMatchObject({ result: 'in-progress' })
    const again = srv.run(['update', '--version', '0.7.0', '--yes'], { unhealthy: ['0.7.0'] })
    expect(again.status, again.output).toBe(1)
    expect(srv.migrations('ext')).toBe('15')
    expect(keptDumps(srv).map((file) => dumpFile(srv, file))).toEqual(['DUMP 16'])
    expect(srv.state('update-last.json')).toMatchObject({ result: 'rolled-back', dbRestored: true })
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
    const dumps = () => srv.calls().filter((line) => line.includes(' pg_dump -Fc --lock')).length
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
        'pg_dump не прошёл: сервер базы — PostgreSQL 19, а клиент бэкапов — 18; клиента PostgreSQL 19 эта версия Averra не знает (поддерживаются 16–18): нужна версия Averra с его поддержкой (averra.sh update)',
    })
    // Сервер 18, клиент 17 — клиента ставит install.sh --env-only: полный повтор на работающей
    // установке отказывает
    const older = server({ external: true, env: ['AVERRA_PG_IMAGE=postgres:17.11-alpine3.24'] })
    expect(older.run(['backup'], { dumpFails: true, extServerVersion: '180006' }).status).toBe(1)
    expect(older.state('backup-last.json').error).toMatch(
      /^pg_dump не прошёл: сервер базы — PostgreSQL 18, а клиент бэкапов — 17\. Запустите install\.sh --env-only --dir \S+\/averra: он проверит базу и возьмёт клиент версии сервера$/,
    )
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

  it.each([
    ['база уже прежняя, а медиатека ещё нет', { killSelfOn: 'KEEP_ASIDE=' }],
    ['загрузка не ответила', { dbDownFrom: ' up -d$', dbDownCalls: 10_000 }],
  ])(
    'обрыв посреди возврата прежних данных (%s) — --dismiss прежнюю медиатеку не удаляет',
    (_when, fakes) => {
      const srv = server({ external: true })
      expect(srv.run(['backup']).status).toBe(0)
      const [name] = srv.backups()
      writeFileSync(join(srv.fake, 'db-ext'), '17\n')
      srv.putMedia('site/after-backup.jpg', 'новая')
      // Сервисы не запустились: averra.sh сам возвращает прежние базу и медиатеку
      const run = srv.run(['restore', name ?? '', '--yes'], { upFailsOnce: true, ...fakes })
      expect(run.status).not.toBe(0)
      expect(srv.state('restore-last.json')).toMatchObject({ dbRestored: true })
      const [safety] = keptDumps(srv)
      // И второй раз тоже: решение «как есть» не отменяет того, что прежние картинки могут быть нужны
      for (let i = 0; i < 2; i++) {
        const dismiss = srv.run(['restore-dump', '--dismiss'])
        expect(dismiss.status, dismiss.output).toBe(0)
        expect(dismiss.stdout).toMatch(
          new RegExp(String.raw`restore-dump \S+/backups/${safety} --yes`),
        )
        expect(srv.media()).toContain('.averra-before-restore/site/after-backup.jpg')
      }
      expect(srv.run(['backup']).status).toBe(1)
      const back = srv.run(['restore-dump', join(srv.dir, 'backups', safety ?? ''), '--yes'])
      expect(back.status, back.output).toBe(0)
      expect(srv.migrations('ext')).toBe('17')
      expect(srv.media()).toContain('site/after-backup.jpg')
      expect(srv.run(['backup']).status).toBe(0)
    },
  )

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

it.each(['restore', 'restore-dump'])('%s: потерян ответ после записи базы', (command) => {
  const srv = server({ external: true })
  expect(srv.run(['backup']).status).toBe(0)
  const [name = ''] = srv.backups()
  writeFileSync(join(srv.fake, 'db-ext'), '17\n')
  const source = command === 'restore' ? name : join(srv.dir, 'backups', name, 'db.dump')
  const run = srv.run([command, source, '--yes'], { lostCommit: true })
  expect(run.status).not.toBe(0)
  expect(srv.migrations('ext')).toBe('15')
  expect(srv.running()).toBe('stopped')
  const state = srv.state('restore-last.json')
  expect(state.result).toBe('in-progress')
  expect(readFileSync(join(srv.dir, 'backups', state.safetyDump), 'utf8')).toContain('DUMP 17')
  expect(run.output).toContain('restore-dump')
  expect(srv.run(['backup']).status).toBe(1)
  expect(
    srv.run(['restore-dump', join(srv.dir, 'backups', state.safetyDump), '--yes']).status,
  ).toBe(0)
  expect(srv.migrations('ext')).toBe('17')
})

it.each([true, false])('отказ остановки при откате обновления, внешняя база %s', (external) => {
  const srv = server({ external })
  const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
    stopFailsAfterStart: true,
    caddyDown: ['0.7.0'],
    migratesOn: '0.7.0',
  })
  expect(run.status, run.output).toBe(3)
  expect(srv.running()).toBe('0.7.0')
  expect(srv.migrations(external ? 'ext' : 'averra')).toBe('16')
  expect(srv.calls().join('\n')).not.toMatch(/--single-transaction|RENAME TO/)
  expect(existsSync(join(srv.dir, '.update-run'))).toBe(true)
  expect(srv.run(['update-resume']).status).toBe(0)
  expect(srv.running()).toBe('0.6.0')
})

it.each([true, false])('отказ остановки при откате восстановления, внешняя база %s', (external) => {
  const srv = server({ external })
  expect(srv.run(['backup']).status).toBe(0)
  const [name = ''] = srv.backups()
  srv.putMedia('site/new.jpg', 'после копии')
  const run = srv.run(['restore', name, '--yes'], {
    stopFailsAfterStart: true,
    unhealthy: ['0.6.0'],
  })
  expect(run.status, run.output).toBe(3)
  expect(srv.state('restore-last.json').result).toBe('in-progress')
  expect(srv.mediaContent()['.averra-before-restore/site/new.jpg']).toBe('после копии')
  expect(srv.calls().join('\n').split('stop api').at(-1)).not.toMatch(
    /--single-transaction|RENAME TO|bring_back/,
  )
})
