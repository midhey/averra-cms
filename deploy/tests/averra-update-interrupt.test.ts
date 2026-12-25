import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { script, server } from './averra-server'

// Скрипт deploy/averra.sh: обновление, обрыв посреди обновления.
// Подделки и server() — в averra-server.ts

describe('обновление', () => {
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

    it('сервер перезагрузили во время выгрузки копии — доведение ставит службы новой версии и убирает старые образы', () => {
      const srv = server({
        env: [
          'BACKUP_S3_BUCKET=studio-backups',
          'BACKUP_S3_ACCESS_KEY_ID=YCAJE-ключ',
          'BACKUP_S3_SECRET_ACCESS_KEY=YCP-секрет-хранилища',
        ],
      })
      const imageTags = ['0.7.0', '0.6.0', '0.5.0']
      const killed = srv.run(['update', '--version', '0.7.0', '--yes'], {
        killOn: 'copy /backup',
        imageTags,
      })
      expect(killed.status, killed.output).toBe(3)
      expect(readFileSync(join(srv.dir, '.update-run'), 'utf8')).toMatch(/^PHASE=finishing$/m)
      // При старте сервера доводит уже скрипт новой версии: в подделке на его месте — заглушка
      copyFileSync(script, join(srv.dir, 'averra.sh'))
      expect(existsSync(join(srv.systemd, 'averra-update-resume.service'))).toBe(false)
      const resume = srv.run(['update-resume'], { imageTags })
      expect(resume.status, resume.output).toBe(0)
      expect(existsSync(join(srv.systemd, 'averra-update-resume.service'))).toBe(true)
      expect(srv.log('rmi.log')).toContain('averra-api:0.5.0')
      expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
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

    // Обрыв посреди отката, до восстановления базы: у новой версии уже прошли миграции
    function killedInRollback() {
      const srv = server()
      const killed = srv.run(['update', '--version', '0.7.0', '--yes'], {
        unhealthy: ['0.7.0'],
        migratesOn: '0.7.0',
        killOn: "datname = 'averra_rolled_back_",
      })
      expect(killed.status, killed.output).toBe(3)
      expect(srv.migrations()).toBe('16')
      return srv
    }

    it('после перезагрузки база отвечает не сразу — откат ждёт её и доходит до конца', () => {
      const srv = killedInRollback()
      const resume = srv.run(['update-resume'], { unhealthy: ['0.7.0'], dbDownCalls: 5 })
      expect(resume.status, resume.output).toBe(0)
      expect(srv.migrations()).toBe('15')
      expect(srv.running()).toBe('0.6.0')
      expect(srv.state('update-last.json')).toMatchObject({
        result: 'rolled-back',
        dbRestored: true,
      })
      expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
    })

    it('база так и не ответила — откат не объявлен неудачным, повтор доводит его', () => {
      const srv = killedInRollback()
      const mark = join(srv.dir, '.update-run')
      const resume = srv.run(['update-resume'], { dbDownCalls: 10_000, dbTimeout: 1 })
      expect(resume.status, resume.output).toBe(3)
      expect(readFileSync(join(srv.dir, 'update.log'), 'utf8')).toContain('база не ответила за 1 с')
      expect(existsSync(mark)).toBe(true)
      expect(srv.migrations()).toBe('16')
      expect(srv.state('update-last.json')).toMatchObject({
        result: 'in-progress',
        step: 'rollback',
        finishedAt: null,
        error: 'база не ответила: откат не закончен',
      })

      const again = srv.run(['update', '--version', '0.7.0', '--yes'])
      expect(again.status, again.output).toBe(1)
      expect(srv.migrations()).toBe('15')
      expect(srv.running()).toBe('0.6.0')
      expect(srv.state('update-last.json')).toMatchObject({
        result: 'rolled-back',
        dbRestored: true,
      })
      expect(existsSync(mark)).toBe(false)
    })

    it.each([
      ['загрузке', 'pg_restore -U averra -d averra_restore', 1],
      ['загрузке', 'pg_restore -U averra -d averra_restore', 6],
      ['первом переименовании', 'ALTER DATABASE averra RENAME', 2],
      ['втором переименовании', 'ALTER DATABASE averra_restore RENAME', 2],
    ])(
      'база пропала ненадолго на %s (%s, отказов %i) — откат восстанавливает её заново',
      (_on, dbDownFrom, dbDownCalls) => {
        const srv = server()
        const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
          unhealthy: ['0.7.0'],
          migratesOn: '0.7.0',
          dbDownFrom,
          dbDownCalls,
        })
        expect(run.status, run.output).toBe(1)
        expect(srv.migrations()).toBe('15')
        expect(srv.running()).toBe('0.6.0')
        const last = srv.state('update-last.json') as { keptDatabase: string }
        expect(last).toMatchObject({ result: 'rolled-back', dbRestored: true })
        // Принятое новой версией не потерялось ни на одной попытке
        expect(srv.migrations(last.keptDatabase)).toBe('16')
        expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
      },
    )

    it('прежняя версия не готова из-за молчащей базы — сообщение говорит, что она запущена', () => {
      const srv = server()
      const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
        unhealthy: ['0.7.0', '0.6.0'],
        // Миграций нет: после их подсчёта к базе обращается только проверка готовности
        dbDownFrom: ' up -d$',
        dbDownCalls: 10_000,
        dbTimeout: 1,
      })
      expect(run.status, run.output).toBe(3)
      expect(run.output).toContain('прежняя версия 0.6.0 запущена и ждёт базу')
      expect(srv.running()).toBe('0.6.0')
      expect(srv.state('update-last.json')).toMatchObject({ result: 'in-progress' })
      const again = srv.run(['update-resume'])
      expect(again.status, again.output).toBe(0)
      expect(srv.state('update-last.json')).toMatchObject({ result: 'rolled-back' })
    })

    it('база пропала посреди восстановления — отметка остаётся, повтор восстанавливает заново', () => {
      const srv = server()
      const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
        unhealthy: ['0.7.0'],
        migratesOn: '0.7.0',
        dbDownFrom: 'pg_restore -U averra -d averra_restore',
        dbDownCalls: 10_000,
        dbTimeout: 1,
      })
      expect(run.status, run.output).toBe(3)
      expect(srv.migrations()).toBe('16')
      const again = srv.run(['update-resume'])
      expect(again.status, again.output).toBe(0)
      expect(srv.migrations()).toBe('15')
      expect(srv.running()).toBe('0.6.0')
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
})
