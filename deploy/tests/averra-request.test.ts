import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Fakes, requestLine, server } from './averra-server'
import { posix, tempDir } from './bash'

// Скрипт deploy/averra.sh: проверка новой версии и заявка из админки.
// Подделки и server() — в averra-server.ts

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

  it('озвучка на сервере включена — версия находится только вместе с её образом', () => {
    const noVoice = { noManifest: 'averra-voice:0.7.0' }
    const on = server({ env: ['COMPOSE_PROFILES=monitoring,voice'] })
    expect(on.run(['check-update'], noVoice).status).toBe(1)
    expect(on.state('release-check.json').error).toContain('образы версии 0.7.0')
    const off = server({ env: ['COMPOSE_PROFILES=monitoring'] })
    expect(off.run(['check-update'], noVoice).status).toBe(0)
    expect(off.calls().join('\n')).not.toContain('averra-voice')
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

  it('ADMIN_UPDATE=off сразу после проверки — кнопка пропадает, итог проверки прежний', () => {
    const srv = server()
    expect(srv.run(['check-update']).status).toBe(0)
    const before = srv.state('release-check.json')
    expect(before.adminUpdate).toBe(true)
    writeFileSync(join(srv.dir, '.env'), `${srv.env()}ADMIN_UPDATE=off\n`)
    const run = srv.run(['install-units'])
    expect(run.status, run.output).toBe(0)
    expect(srv.state('release-check.json')).toEqual({
      ...before,
      adminUpdate: false,
      requestsWatched: false,
      // Подделка systemctl отвечает за оба path-юнита разом
      checksWatched: expect.any(Boolean),
    })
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
