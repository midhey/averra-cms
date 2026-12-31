import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { server, stampAgo } from './averra-server'

// Скрипт deploy/averra.sh: восстановление.
// Подделки и server() — в averra-server.ts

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
    const run = srv.run(['restore', name ?? '', '--yes'], { now: '2026-12-17T10:00:00Z' })
    expect(run.status, run.output).toBe(0)
    expect(srv.migrations()).toBe('15')
    const steps = srv.calls().map((line) => line.replace(/ -U averra/g, ''))
    const index = (needle: string) => steps.findIndex((line) => line.includes(needle))
    // Дамп встаёт в отдельную базу раньше, чем останавливается API
    expect(index('pg_restore -d averra_restore')).toBeLessThan(index('stop api'))
    expect(index('stop api')).toBeLessThan(index('RENAME TO averra_before_restore_20261217_100000'))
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
    // Медиатека — как в бэкапе; прежняя — рядом, в папке со временем (в бэкапы не попадает);
    // сайты собраны заново из восстановленной
    expect(srv.media()).toEqual([
      '.averra-before-restore-20261217-100000/site/after-backup.jpg',
      '.averra-before-restore-20261217-100000/site/original.jpg',
      'site/original.jpg',
    ])
    expect(existsSync(join(srv.fake, 'data', 'sites', 'built.html'))).toBe(false)
    expect(srv.builds().at(-1)).toBe('build 0.6.0: site/original.jpg ')
    // Прежние база и медиатека не удаляются сразу (ошибку в выборе бэкапа можно исправить): база —
    // под именем со временем, медиатека — в списке для срока хранения
    expect(srv.migrations('averra_before_restore_20261217_100000')).toBe('17')
    expect(readFileSync(join(srv.dir, 'backups', 'kept-media.list'), 'utf8')).toBe(
      '20261217-100000\n',
    )
    expect(srv.state('restore-last.json')).toMatchObject({
      kind: 'backup',
      source: name,
      result: 'ok',
      dbRestored: true,
      safetyDump: null,
      keptDatabase: 'averra_before_restore_20261217_100000',
      error: null,
    })
    expect(run.stdout).toContain('Опубликованные сайты собираются заново')
    expect(run.stdout).toContain('Прежние данные сохранены на 7 дн.')

    // Следующее восстановление не упирается в прежнюю медиатеку прошлого и не вкладывает её в свою
    const again = srv.run(['restore', name ?? '', '--yes'], { now: '2026-12-17T11:00:00Z' })
    expect(again.status, again.output).toBe(0)
    expect(srv.media()).toEqual([
      '.averra-before-restore-20261217-100000/site/after-backup.jpg',
      '.averra-before-restore-20261217-100000/site/original.jpg',
      '.averra-before-restore-20261217-110000/site/original.jpg',
      'site/original.jpg',
    ])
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
    expect(run.stderr).toContain(`База из бэкапа — ${failed[0]}`)
    // Прежняя база вернулась на место: под служебным именем её нет
    expect(
      readdirSync(srv.fake).filter((file) => file.startsWith('db-averra_before_restore')),
    ).toEqual([])
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'failed',
      dbRestored: false,
      keptDatabase: null,
      error: 'API не поднялся на восстановленной базе — прежние база и медиатека на месте',
    })
    // Медиатека — прежняя, файлы бэкапа отложены; прежний API собрал сайт из неё
    expect(srv.media()).toEqual([
      expect.stringMatching(/^\.averra-before-restore-\d{8}-\d{6}\/site\/original\.jpg$/),
      'site/after-backup.jpg',
    ])
    expect(srv.builds().at(-1)).toBe('build 0.6.0: site/after-backup.jpg ')
    // Медиатека и сайты возвращаются, пока API остановлен
    const steps = srv.calls()
    const unswap = steps.findIndex((line) => line.includes('mv -t .averra-restore-aside'))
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
    expect(srv.media()).toEqual([
      expect.stringMatching(/^\.averra-before-restore-\d{8}-\d{6}\/site\/original\.jpg$/),
      'site/after-backup.jpg',
      'site/original.jpg',
    ])
    expect(existsSync(join(srv.fake, 'db-averra_before_restore'))).toBe(false)
    expect(srv.running()).toBe('0.6.0')
    // Ничего не мешает повторить восстановление
    const again = srv.run(['restore', name ?? '', '--yes'])
    expect(again.status, again.output).toBe(0)
    expect(srv.migrations()).toBe('15')
    // Прежняя медиатека хранится рядом сроком бэкапов (решение №10), сайт видит только восстановленную
    const kept = '.averra-before-restore-'
    expect(srv.media().filter((file) => !file.startsWith(kept))).toEqual(['site/original.jpg'])
    expect(
      srv.media().some((file) => file.startsWith(kept) && file.endsWith('/site/after-backup.jpg')),
    ).toBe(true)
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
    expect(srv.media()).toEqual(
      expect.arrayContaining(['.averra-before-restore/site/original.jpg', 'other/after.jpg']),
    )
    // API на этой половине медиатеки не запускался
    expect(srv.running()).toBe('stopped')
    // Место освободили — откат собирает медиатеку и возвращает базу
    const back = srv.run(['restore', '--rollback'])
    expect(back.status, back.output).toBe(0)
    expect(srv.media()).toEqual(['other/after.jpg', 'site/original.jpg'])
    expect(srv.running()).toBe('0.6.0')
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
      renameFailsFrom: ['averra_restore', 'averra_before_restore_20261217_100000'],
      now: '2026-12-17T10:00:00Z',
    })
    expect(broken.status).toBe(1)
    expect(broken.stdout).toContain(
      'Рабочей базы averra сейчас нет: прежняя лежит под именем averra_before_restore_20261217_100000',
    )
    expect(broken.stderr).toContain('рабочая база не на своём месте')
    expect(broken.stderr).not.toContain('не тронут')
  })

  it('уже есть averra_before_restore прежней версии — отказ, ни одна база не удаляется', () => {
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

  it('прервано сигналом (Ctrl+C, обрыв SSH) после замены базы — trap возвращает прежние базу и медиатеку и поднимает API', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], {
      signalSelfOn: 'mkdir .averra-before-restore',
      now: '2026-12-17T10:00:00Z',
    })
    // 143 — SIGTERM: восстановление не закончено, но установка в прежнем виде
    expect(run.status).toBe(143)
    expect(run.output).toContain('Восстановление прервано (сигнал TERM)')
    expect(srv.migrations()).toBe('17')
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
    expect(srv.running()).toBe('0.6.0')
    // База из бэкапа отошла под именем неподнявшейся — её удалит срок хранения
    expect(srv.migrations('averra_failed_restore_20261217_100000')).toBe('15')
    expect(existsSync(join(srv.fake, 'db-averra_before_restore_20261217_100000'))).toBe(false)
    expect(existsSync(join(srv.fake, 'db-averra_restore'))).toBe(false)
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'failed',
      dbRestored: false,
      keptDatabase: null,
      error: 'прервано (сигнал TERM): прежние база и медиатека возвращены, API запущен',
    })
    // Ничего не мешает повторить
    const again = srv.run(['restore', name ?? '', '--yes'])
    expect(again.status, again.output).toBe(0)
    expect(srv.migrations()).toBe('15')
  })

  it('прервано до замены базы — API снова запущен, база не тронута, сайты не пересобираются', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'sites', 'built.html'), 'собранный сайт')
    const run = srv.run(['restore', name ?? '', '--yes'], {
      signalSelfOn: 'RENAME TO averra_before',
    })
    expect(run.status).toBe(143)
    expect(srv.migrations()).toBe('17')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.media()).toEqual(['site/original.jpg'])
    expect(existsSync(join(srv.fake, 'data', 'sites', 'built.html'))).toBe(true)
    expect(existsSync(join(srv.fake, 'db-averra_restore'))).toBe(false)
    expect(srv.state('restore-last.json')).toMatchObject({ result: 'failed', dbRestored: false })
  })

  it('убито (kill -9) после замены базы — status говорит, что делать; restore --rollback возвращает прежнее', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name] = srv.backups()
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    writeFileSync(join(srv.fake, 'data', 'media', 'site', 'after-backup.jpg'), 'новая')
    const run = srv.run(['restore', name ?? '', '--yes'], {
      killSelfOn: 'mkdir .averra-before-restore',
      now: '2026-01-01T10:00:00Z',
    })
    expect(run.status).not.toBe(0)
    expect(srv.running()).toBe('stopped')
    expect(srv.state('restore-last.json')).toMatchObject({
      kind: 'backup',
      source: name,
      result: 'in-progress',
      finishedAt: null,
      dbRestored: true,
      keptDatabase: 'averra_before_restore_20260101_100000',
    })
    // API лежит: status без него знает об оборванном восстановлении
    expect(JSON.parse(srv.run(['status', '--json']).stdout)).toMatchObject({
      apiDown: true,
      database: 'own',
      restore: 'interrupted',
      restoreLast: { result: 'in-progress', keptDatabase: 'averra_before_restore_20260101_100000' },
    })
    const text = srv.run(['status']).stdout
    expect(text).toContain(`Восстановление базы из ${name} оборвалось после замены базы`)
    expect(text).toContain('averra.sh restore --rollback')
    expect(text).not.toContain('restore-dump')
    // Бэкапа поверх половины данных нет, а с ним и чистки по сроку: прежняя база, даже старая, — путь
    // назад
    writeFileSync(join(srv.dir, '.env'), `${srv.env()}BACKUP_KEEP=1\n`)
    expect(srv.run(['backup']).status).toBe(1)
    expect(srv.migrations('averra_before_restore_20260101_100000')).toBe('17')

    const back = srv.run(['restore', '--rollback'])
    expect(back.status, back.output).toBe(0)
    expect(srv.migrations()).toBe('17')
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
    expect(srv.running()).toBe('0.6.0')
    expect(srv.migrations('averra_failed_restore_20260101_100000')).toBe('15')
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'failed',
      keptDatabase: null,
      error:
        'оборвалось; на сервере прежние база и медиатека возвращены (averra.sh restore --rollback)',
    })
    const twice = srv.run(['restore', '--rollback'])
    expect(twice.status).toBe(1)
    expect(twice.stderr).toContain('незаконченного восстановления нет')
    expect(srv.run(['restore', name ?? '', '--rollback']).stderr).toContain('без бэкапа')
  })

  it('срок хранения удаляет прежние базу и медиатеку восстановлений старше BACKUP_KEEP дней', () => {
    const srv = server()
    const old = stampAgo(9)
    const fresh = stampAgo(2)
    writeFileSync(join(srv.fake, `db-averra_before_restore_${old.replace('-', '_')}`), '14\n')
    writeFileSync(join(srv.fake, `db-averra_before_restore_${fresh.replace('-', '_')}`), '14\n')
    for (const stamp of [old, fresh]) {
      mkdirSync(join(srv.fake, 'data', 'media', `.averra-before-restore-${stamp}`, 'site'), {
        recursive: true,
      })
      writeFileSync(
        join(srv.fake, 'data', 'media', `.averra-before-restore-${stamp}`, 'site', 'old.jpg'),
        'прежняя',
      )
    }
    mkdirSync(join(srv.dir, 'backups'), { recursive: true })
    writeFileSync(join(srv.dir, 'backups', 'kept-media.list'), `${old}\n${fresh}\n`)
    const run = srv.run(['backup'])
    expect(run.status, run.output).toBe(0)
    expect(existsSync(join(srv.fake, `db-averra_before_restore_${old.replace('-', '_')}`))).toBe(
      false,
    )
    expect(srv.migrations(`averra_before_restore_${fresh.replace('-', '_')}`)).toBe('14')
    expect(srv.media()).toEqual([
      `.averra-before-restore-${fresh}/site/old.jpg`,
      'site/original.jpg',
    ])
    expect(readFileSync(join(srv.dir, 'backups', 'kept-media.list'), 'utf8')).toBe(`${fresh}\n`)
    expect(run.stdout).toContain(`Удалена прежняя медиатека восстановлений от ${old}`)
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
    // Признак конца выгрузки лежит только в хранилище: в папку бэкапа он не попадает
    writeFileSync(join(srv.fake, 'remote', name, 'COMPLETE'), 'суммы')
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    srv.clearCalls()
    const run = srv.run(['restore', '--from-s3', name, '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(srv.backups()).toEqual([name])
    expect(existsSync(join(srv.dir, 'backups', name, 'COMPLETE'))).toBe(false)
    expect(srv.migrations()).toBe('15')
    const copy = srv.calls().find((line) => line.includes(` copy averra:${name} /restore`))
    expect(copy).toContain('-e RCLONE_CONFIG_AVERRA_TYPE=crypt')
    expect(srv.calls().join('\n')).not.toContain('YCP-секрет-хранилища')
    // Ничего временного не осталось: только копия и список сроков прежней медиатеки (решение №10)
    expect(readdirSync(join(srv.dir, 'backups')).sort()).toEqual([name, 'kept-media.list'].sort())
  })

  it('--from-s3: недописанная выгрузка — отказ, в папку бэкапов она не попадает', () => {
    const srv = server({
      env: [
        'BACKUP_S3_BUCKET=studio-backups',
        'BACKUP_S3_ACCESS_KEY_ID=ключ',
        'BACKUP_S3_SECRET_ACCESS_KEY=секрет',
      ],
    })
    const name = '20261016-033000-scheduled'
    mkdirSync(join(srv.fake, 'remote', name), { recursive: true })
    writeFileSync(join(srv.fake, 'remote', name, 'db.dump'), 'DUMP 15\n')
    writeFileSync(join(srv.fake, 'remote', name, 'manifest.json'), '{"migrations":15}')
    const run = srv.run(['restore', '--from-s3', name, '--yes'])
    expect(run.status).toBe(1)
    expect(run.stderr).toContain(`копия ${name} в хранилище неполная`)
    expect(readdirSync(join(srv.dir, 'backups'))).toEqual([])
    expect(srv.calls().join('\n')).not.toContain('stop api')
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
    // Только вопрос о служебных папках медиатеки: не закончено ли восстановление
    expect(srv.calls().filter((line) => !line.includes('echo none'))).toEqual([])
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

it.each([true, false])(
  '--from-s3 проверяет скачанное и сохраняет отличающуюся копию, местные суммы есть %s',
  (hasSums) => {
    const srv = server({
      env: [
        'BACKUP_S3_BUCKET=studio',
        'BACKUP_S3_ACCESS_KEY_ID=ключ',
        'BACKUP_S3_SECRET_ACCESS_KEY=секрет',
      ],
    })
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    const local = join(srv.dir, 'backups', name)
    const remote = join(srv.fake, 'remote', name)
    cpSync(local, remote, { recursive: true })
    const dump = join(remote, 'db.dump')
    writeFileSync(join(local, 'db.dump'), 'локальная')
    if (hasSums) writeFileSync(join(local, 'SHA256SUMS'), 'другие суммы')
    else rmSync(join(local, 'SHA256SUMS'))
    writeFileSync(dump, 'повреждённая')
    const args = ['restore', '--from-s3', name, '--yes']
    expect(srv.run(args).status).toBe(1)
    expect(readFileSync(join(local, 'db.dump'), 'utf8')).toBe('локальная')
    writeFileSync(dump, 'DUMP 15\n')
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    const run = srv.run(args)
    expect(run.status, run.output).toBe(0)
    expect(srv.calls().filter((line) => line.includes(' copy averra:'))).toHaveLength(2)
    expect(srv.migrations()).toBe('15')
    expect(
      srv
        .backups()
        .filter((n) => n !== name)
        .map((n) => readFileSync(join(srv.dir, 'backups', n, 'db.dump'), 'utf8')),
    ).toContain('локальная')
  },
)

it('--from-s3 повторно заменяет копию с теми же суммами без накопления дублей', () => {
  const srv = server({
    env: [
      'BACKUP_S3_BUCKET=studio',
      'BACKUP_S3_ACCESS_KEY_ID=ключ',
      'BACKUP_S3_SECRET_ACCESS_KEY=секрет',
    ],
  })
  expect(srv.run(['backup']).status).toBe(0)
  const [name = ''] = srv.backups()
  const local = join(srv.dir, 'backups', name)
  cpSync(local, join(srv.fake, 'remote', name), { recursive: true })
  for (let i = 0; i < 2; i++) {
    writeFileSync(join(local, 'db.dump'), 'повреждён')
    const run = srv.run(['restore', '--from-s3', name, '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(readFileSync(join(local, 'db.dump'), 'utf8')).toBe('DUMP 15\n')
    expect(srv.backups()).toEqual([name])
  }
})

it('--from-s3: на месте копии ссылка — отказ, расшифрованное рядом не остаётся', () => {
  const srv = server({
    env: [
      'BACKUP_S3_BUCKET=studio',
      'BACKUP_S3_ACCESS_KEY_ID=ключ',
      'BACKUP_S3_SECRET_ACCESS_KEY=секрет',
    ],
  })
  expect(srv.run(['backup']).status).toBe(0)
  const [name = ''] = srv.backups()
  const backups = join(srv.dir, 'backups')
  cpSync(join(backups, name), join(srv.fake, 'remote', name), { recursive: true })
  const elsewhere = join(srv.dir, 'elsewhere')
  renameSync(join(backups, name), elsewhere)
  symlinkSync(elsewhere, join(backups, name))
  const run = srv.run(['restore', '--from-s3', name, '--yes'])
  expect(run.status, run.output).toBe(1)
  expect(run.output).toContain('ничего не менялось')
  expect(readdirSync(backups)).toEqual([name])
  expect(readFileSync(join(elsewhere, 'db.dump'), 'utf8')).toBe('DUMP 15\n')
})
