import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { requestLine, script, server } from './averra-server'

// Скрипт deploy/averra.sh: обновление (обрыв посреди — в averra-update-interrupt.test.ts).
// Подделки и server() — в averra-server.ts

describe('обновление', () => {
  it('удачное: образы, конфигурация из образа, API стоит на время бэкапа, новая версия, Caddy, новый averra.sh', () => {
    const srv = server()
    const run = srv.run(['update', '--version', '0.7.0', '--yes'], { migratesOn: '0.7.0' })
    expect(run.status, run.output).toBe(0)
    // Без запросов к базе и вопроса о служебных папках медиатеки (echo none)
    const calls = srv
      .calls()
      .filter((line) => !/postgres (psql|dropdb|createdb|pg_restore)|echo none/.test(line))
    expect(calls).toEqual([
      'docker compose pull api caddy',
      'docker run --rm --entrypoint cat ghcr.io/midhey/averra-api:0.7.0 /app/deploy/compose.yaml',
      'docker run --rm --entrypoint cat ghcr.io/midhey/averra-api:0.7.0 /app/deploy/averra.sh',
      // Остальные образы — по compose.yaml новой версии, до остановки API
      expect.stringMatching(/^docker compose -f \S+\/\.next\/compose\.yaml pull$/),
      // Прежний API остановлен до дампа: всё, что он принял, есть в бэкапе
      'docker compose stop api',
      expect.stringMatching(/^docker compose run --rm .* api -c cd \/data\/ && find media /),
      'docker compose exec -T postgres pg_dump -U averra -d averra -Fc',
      expect.stringMatching(/^docker compose run --rm --no-deps -T --entrypoint sh api -c tar /),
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
      'docker images --format {{.Tag}} ghcr.io/midhey/averra-voice',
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
        'ghcr.io/midhey/averra-voice:0.5.0',
        'ghcr.io/midhey/averra-voice:0.4.1',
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
    // Только вопрос о служебных папках медиатеки: не закончено ли восстановление
    expect(srv.calls().filter((line) => !line.includes('echo none'))).toEqual([])
    expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'failed',
      error: expect.stringContaining('мало места на диске'),
    })
  })

  it('с озвучкой на сервере место считается и под её образ', () => {
    for (const [env, status] of [
      [[], 0],
      [['COMPOSE_PROFILES=monitoring,voice'], 1],
    ] as const) {
      const srv = server({ env: [...env] })
      mkdirSync(join(srv.dir, 'state'), { recursive: true })
      writeFileSync(
        join(srv.dir, 'state', 'backup-last-ok.json'),
        JSON.stringify({ name: '20261201-030000-scheduled', dbBytes: 1024, mediaBytes: 1024 }),
      )
      const run = srv.run(['update', '--version', '0.7.0', '--yes'], { freeKb: 2 * 1024 * 1024 })
      expect(run.status, run.output).toBe(status)
    }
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

  describe('озвучка на сервере включена', () => {
    const remove = 'docker compose --profile voice rm -sf voice'
    const installed = () => {
      const srv = server({ env: ['COMPOSE_PROFILES=voice'] })
      // Строка образа, как в настоящем compose.yaml: по ней скрипт узнаёт, есть ли озвучка
      writeFileSync(join(srv.dir, 'compose.yaml'), 'image: \x24{AVERRA_VOICE_IMAGE}\n')
      return srv
    }

    it('версия без озвучки: контейнер voice убирается до запуска', () => {
      const srv = installed()
      const run = srv.run(['update', '--version', '0.7.0', '--yes'])
      expect(run.status, run.output).toBe(0)
      const calls = srv.calls()
      expect(calls).toContain(remove)
      expect(calls.indexOf(remove)).toBeLessThan(calls.indexOf('docker compose up -d api'))
      // Настройка остаётся: следующая версия с озвучкой поднимет контейнер сама
      expect(srv.env()).toMatch(/^COMPOSE_PROFILES=voice$/m)
    })

    it('откат с версии без озвучки поднимает контейнер voice снова', () => {
      const srv = installed()
      srv.run(['update', '--version', '0.7.0', '--yes'], { unhealthy: ['0.7.0'] })
      const calls = srv.calls()
      expect(calls).toContain(remove)
      expect(calls.lastIndexOf('docker compose up -d')).toBeGreaterThan(calls.indexOf(remove))
      expect(readFileSync(join(srv.dir, 'compose.yaml'), 'utf8')).toContain('AVERRA_VOICE_IMAGE')
    })

    it('в новой версии озвучка есть — контейнер voice не трогаем', () => {
      const srv = installed()
      const run = srv.run(['update', '--version', '0.7.0', '--yes'], { nextVoice: true })
      expect(run.status, run.output).toBe(0)
      expect(srv.calls()).not.toContain(remove)
    })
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
      / -d averra .*select count\(\*\) from drizzle\.__drizzle_migrations$/.test(line),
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
