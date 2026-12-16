import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { server } from './averra-server'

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
