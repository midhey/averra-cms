import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { server } from './averra-server'
import { posix } from './bash'

// averra.sh voice on|off: голос уроков на сервере. Docker — подделка из averra-server.ts

function voiceServer({ memoryMb = 3900, learn = true } = {}) {
  const srv = server()
  appendFileSync(join(srv.dir, '.env'), `LEARN_ENABLED=${learn}\nCOMPOSE_PROFILES=monitoring\n`)
  const meminfo = join(srv.dir, 'meminfo')
  writeFileSync(meminfo, `MemTotal: ${memoryMb * 1024} kB\n`)
  const run = (args: string[], fakes: Parameters<typeof srv.run>[1] = {}) => {
    process.env.AVERRA_MEMINFO_FILE = posix(meminfo)
    try {
      return srv.run(['voice', ...args], fakes)
    } finally {
      delete process.env.AVERRA_MEMINFO_FILE
    }
  }
  const update = (fakes: Parameters<typeof srv.run>[1] = {}) =>
    srv.run(['update', '--version', '0.7.0', '--yes'], fakes)
  return { ...srv, run, update }
}

describe('voice', () => {
  it('on скачивает образ до правки .env, включает профиль и адрес; off возвращает как было', () => {
    const srv = voiceServer()
    const on = srv.run(['on'])
    expect(on.status, on.output).toBe(0)
    // Первым идёт вопрос о служебных папках медиатеки: восстановлений ещё не было
    expect(srv.calls()[0]).toContain('.averra-before-restore')
    expect(srv.calls().slice(1, 3)).toEqual([
      'docker compose --profile voice pull voice',
      'docker compose up -d',
    ])
    expect(srv.env()).toMatch(/^COMPOSE_PROFILES=monitoring,voice$/m)
    expect(srv.env()).toMatch(/^VOICE_URL=http:\/\/voice:4100$/m)

    // Повторный запуск профиль не удваивает
    expect(srv.run(['on']).status).toBe(0)
    expect(srv.env()).toMatch(/^COMPOSE_PROFILES=monitoring,voice$/m)

    const off = srv.run(['off'], { imageTags: ['0.6.0'] })
    expect(off.status, off.output).toBe(0)
    expect(srv.calls()).toContain('docker compose --profile voice rm -sf voice')
    expect(srv.env()).toMatch(/^COMPOSE_PROFILES=monitoring$/m)
    expect(srv.env()).toMatch(/^VOICE_URL=$/m)
    expect(srv.log('rmi.log')).toBe('ghcr.io/midhey/averra-voice:0.6.0\n')
  })

  it('on ждёт пробную фразу; не записалась — озвучка включена, но это не «готово»', () => {
    const srv = voiceServer()
    const ok = srv.run(['on'])
    expect(ok.status, ok.output).toBe(0)
    expect(ok.stdout).toContain('записала пробную фразу')
    expect(srv.calls()).toContain(
      'docker compose exec -T api node dist/server/voice-check.js --timeout 300',
    )

    const silent = voiceServer()
    const run = silent.run(['on'], { voiceCheckFails: true })
    expect(run.status, run.output).toBe(1)
    expect(run.stderr).toContain('Контейнер озвучки ответил 503')
    expect(run.stderr).toContain('не подтверждено')
    expect(run.stdout).not.toContain('выберите «Сервер»')
    // Модель могла просто загружаться дольше: настройка остаётся, сайт и админка работают
    expect(silent.env()).toMatch(/^COMPOSE_PROFILES=monitoring,voice$/m)
    expect(silent.running()).toBe('0.6.0')
  })

  it.each([
    ['контейнер не работает', { voiceDown: true }, true],
    ['контейнер работает, а модель не загрузилась', { voiceCheckFails: true }, true],
    ['озвучка в порядке', {}, false],
  ])('обновление с включённой озвучкой: %s', (_title, fakes, warns) => {
    const srv = voiceServer()
    expect(srv.run(['on']).status).toBe(0)
    srv.clearCalls()
    const run = srv.update({ nextVoice: true, ...fakes })
    // Предупреждение, а не ошибка: сайт и админка работают на новой версии
    expect(run.status, run.output).toBe(0)
    expect(srv.running()).toBe('0.7.0')
    expect(srv.state('update-last.json')).toMatchObject({ result: 'updated' })
    expect(srv.calls().filter((line) => line.includes('voice-check.js'))).toHaveLength(1)
    expect(run.output.includes('пробная фраза не записалась'), run.output).toBe(warns)
  })

  it('отказывает без изменений: мало памяти, места, нет образа или модуля обучения', () => {
    const cases = [
      { srv: voiceServer({ memoryMb: 1970 }), fakes: {}, text: 'для озвучки нужно 4 ГБ' },
      { srv: voiceServer(), fakes: { freeKb: 1024 * 1024 }, text: 'на диске свободно 1024 МБ' },
      { srv: voiceServer(), fakes: { pullFails: true }, text: 'образ озвучки не скачался' },
      { srv: voiceServer({ learn: false }), fakes: {}, text: 'модуль обучения выключен' },
    ]
    for (const { srv, fakes, text } of cases) {
      const before = srv.env()
      const run = srv.run(['on'], fakes)
      expect(run.status, text).toBe(1)
      expect(run.output).toContain(text)
      expect(srv.env()).toBe(before)
      expect(srv.calls().some((line) => line.includes('up -d'))).toBe(false)
    }
  })

  it('сервисы не запустились — .env и контейнеры возвращаются', () => {
    const srv = voiceServer()
    const run = srv.run(['on'], { upFailsOnce: true })
    expect(run.status).toBe(1)
    expect(run.output).toContain('вернул как было')
    expect(srv.env()).toMatch(/^COMPOSE_PROFILES=monitoring$/m)
    expect(srv.env()).toMatch(/^VOICE_URL=$/m)
    expect(srv.calls()).toContain('docker compose --profile voice rm -sf voice')
  })

  it('контейнер без интернета, секретов и прав, а пакеты совпадают с коннектором', () => {
    const read = (path: string) =>
      readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8').replaceAll('\r\n', '\n')
    const compose = read('../compose.yaml')
    const voice = compose.slice(compose.indexOf('\n  voice:\n'), compose.indexOf('\nvolumes:\n'))
    expect(voice).toContain('networks: [voice]')
    expect(voice).toContain('cap_drop: [ALL]')
    expect(voice).not.toMatch(/environment:|ports:|volumes:/)
    expect(compose).toContain('  voice:\n    internal: true\n')

    // Одна модель и одни версии: иначе голос сервера отличался бы от голоса компьютера
    const { packages } = JSON.parse(read('../voice/package-lock.json')) as {
      packages: Record<string, { version: string; integrity: string }>
    }
    const connector = read('../../apps/api/src/modules/learn/voice-connector/averra-voice.mjs')
    const { dependencies } = JSON.parse(read('../voice/package.json')) as {
      dependencies: Record<string, string>
    }
    for (const [name, version] of Object.entries(dependencies)) {
      const entry = packages[`node_modules/${name}`]
      expect(entry?.version, name).toBe(version)
      expect(connector, name).toContain(`'${version}',\n    '${entry?.integrity.slice(7)}'`)
    }
  })
})
