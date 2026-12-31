import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Fakes, server } from './averra-server'

// Скрипт deploy/averra.sh: собранные сайты после восстановления. API при старте собирает только
// сайты без готовой версии на диске: не очистились — на домене остался бы сайт из других данных

const refused: Fakes = { shRefusesOn: 'find /data/sites' }

/** Установка с бэкапом: после него база ушла вперёд (15 → 17), на диске — сайт, собранный из неё */
function restorable(external: boolean) {
  const srv = server({ external })
  expect(srv.run(['backup']).status).toBe(0)
  const db = external ? 'ext' : 'averra'
  const built = join(srv.fake, 'data', 'sites', 'built.html')
  writeFileSync(join(srv.fake, `db-${db}`), '17\n')
  writeFileSync(built, 'сайт из прежних данных')
  return {
    ...srv,
    name: srv.backups()[0] ?? '',
    db,
    built: () => existsSync(built),
    stale: () => existsSync(join(srv.dir, '.sites-stale')),
  }
}

describe.each([
  ['своя база', false],
  ['внешняя база', true],
])('собранные сайты после восстановления: %s', (_name, external) => {
  it('очистка не проходит — успеха нет: прежние данные на месте, пересборка назначена', () => {
    const srv = restorable(external)
    const run = srv.run(['restore', srv.name, '--yes'], refused)
    expect(run.status, run.output).toBe(1)
    expect(run.stdout).not.toContain('Готово')
    expect(run.stderr).toContain('averra.sh rebuild-sites')
    expect(srv.migrations(srv.db)).toBe('17')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'failed',
      dbRestored: false,
      error: expect.stringContaining('собранные сайты не очистились'),
    })
    expect(srv.stale()).toBe(true)
    expect(srv.run(['status']).stdout).toContain('Собранные сайты не очищены')

    // Данные целы: бэкапам это не мешает, а пересборка доводится отдельной командой
    expect(srv.run(['backup']).status).toBe(0)
    const rebuild = srv.run(['rebuild-sites'])
    expect(rebuild.status, rebuild.output).toBe(0)
    expect(srv.built()).toBe(false)
    expect(srv.stale()).toBe(false)
    expect(srv.running()).toBe('0.6.0')
  })

  it('Docker споткнулся один раз — очистка повторяется, восстановление проходит', () => {
    const srv = restorable(external)
    const run = srv.run(['restore', srv.name, '--yes'], { ...refused, shRefusesTimes: 1 })
    expect(run.status, run.output).toBe(0)
    expect(srv.migrations(srv.db)).toBe('15')
    expect(srv.built()).toBe(false)
    expect(srv.stale()).toBe(false)
  })
})

describe('собранные сайты после отката восстановления', () => {
  it('своя база: restore --rollback вернул данные, но сайты не очистились — это не «готово»', () => {
    const srv = restorable(false)
    srv.run(['restore', srv.name, '--yes'], { killSelfOn: 'exec -T api node -e' })
    writeFileSync(join(srv.fake, 'data', 'sites', 'built.html'), 'сайт из бэкапа')
    const back = srv.run(['restore', '--rollback'], refused)
    expect(back.status, back.output).toBe(1)
    expect(back.stderr).toContain('прежние база и медиатека на месте')
    expect(srv.migrations()).toBe('17')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.stale()).toBe(true)
    expect(srv.run(['rebuild-sites']).status).toBe(0)
    expect(srv.built()).toBe(false)
  })

  it('своя база: откат оборвался после возврата базы — повтор всё равно очищает сайты', () => {
    const srv = restorable(false)
    srv.run(['restore', srv.name, '--yes'], { killSelfOn: 'exec -T api node -e' })
    writeFileSync(join(srv.fake, 'data', 'sites', 'built.html'), 'сайт из бэкапа')
    // Первый откат убит на очистке: база и картинки уже прежние
    rmSync(join(srv.fake, 'killed'))
    const killed = srv.run(['restore', '--rollback'], { killSelfOn: 'find /data/sites' })
    expect(killed.status).not.toBe(0)
    const again = srv.run(['restore', '--rollback'])
    expect(again.status, again.output).toBe(0)
    expect(srv.migrations()).toBe('17')
    expect(srv.built()).toBe(false)
  })

  it('внешняя база: restore-dump любого дампа пересобирает сайты; не очистились — код 1', () => {
    const srv = restorable(true)
    const dump = join(srv.dir, 'backups', srv.name, 'db.dump').replaceAll('\\', '/')
    const failed = srv.run(['restore-dump', dump, '--yes'], refused)
    expect(failed.status, failed.output).toBe(1)
    expect(srv.migrations('ext')).toBe('15')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'failed',
      dbRestored: true,
      error: expect.stringContaining('rebuild-sites'),
    })
    expect(srv.built()).toBe(true)
    const ok = srv.run(['restore-dump', dump, '--yes'])
    expect(ok.status, ok.output).toBe(0)
    expect(srv.built()).toBe(false)
    expect(srv.stale()).toBe(false)
  })
})

it('обрыв автоотката после возврата медиатеки — повтор очищает сборку', () => {
  const srv = restorable(false)
  const run = srv.run(['restore', srv.name, '--yes'], {
    unhealthy: ['0.6.0'],
    killSelfAfterOn: 'bring_back',
  })
  expect(run.status).not.toBe(0)
  expect(srv.migrations()).toBe('17')
  writeFileSync(join(srv.fake, 'data/sites/built.html'), 'сайт из бэкапа')
  const again = srv.run(['restore', '--rollback'])
  expect(again.status, again.output).toBe(0)
  expect(srv.built()).toBe(false)
})

it('restore-dump без отметки пересборки оставляет базу прежней и возвращает API', () => {
  const srv = restorable(true)
  mkdirSync(join(srv.dir, '.sites-stale'))
  const dump = join(srv.dir, 'backups', srv.name, 'db.dump').replaceAll('\\', '/')
  const run = srv.run(['restore-dump', dump, '--yes'])
  expect(run.status, run.output).toBe(1)
  expect(srv.migrations('ext')).toBe('17')
  expect(srv.running()).toBe('0.6.0')
  expect(srv.calls().join('\n')).not.toContain('--single-transaction')
  expect(srv.state('restore-last.json')).toMatchObject({
    result: 'failed',
    dbRestored: false,
    error: expect.stringContaining('база не тронута'),
  })
})

it.each([true, false])(
  'отметка пересборки не записывается и при возврате, внешняя база %s',
  (external) => {
    const srv = restorable(external)
    mkdirSync(join(srv.dir, '.sites-stale'))
    const run = srv.run(['restore', srv.name, '--yes'])
    expect(run.status, run.output).toBe(1)
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'failed',
      dbRestored: true,
      error: expect.stringContaining('прежнюю базу вернуть не вышло'),
    })
    expect(run.stderr).toContain(
      external ? 'averra.sh restore-dump' : 'averra.sh restore --rollback',
    )
    expect(srv.migrations(srv.db)).toBe('15')
    expect(srv.built()).toBe(true)
  },
)
