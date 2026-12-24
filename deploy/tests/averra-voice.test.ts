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
  return { ...srv, run }
}

describe('voice', () => {
  it('on скачивает образ до правки .env, включает профиль и адрес; off возвращает как было', () => {
    const srv = voiceServer()
    const on = srv.run(['on'])
    expect(on.status, on.output).toBe(0)
    expect(srv.calls().slice(0, 2)).toEqual([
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
