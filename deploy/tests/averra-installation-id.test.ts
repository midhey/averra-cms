import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SITE_ID, server } from './averra-server'

// id сайта установки на сервере (.installation-id): по нему install.sh --env-only проверяет, что
// новый адрес внешней базы ведёт в базу этой установки. Записывает его averra.sh

const OTHER_ID = '7c1d2e3f-4a5b-4c6d-9e8f-001122334455'

describe.each([
  ['своя база', false],
  ['внешняя база', true],
])('id сайта установки: %s', (_name, external) => {
  const saved = (srv: ReturnType<typeof server>) => {
    const file = join(srv.dir, '.installation-id')
    return existsSync(file) ? readFileSync(file, 'utf8').trim() : null
  }

  it('записывается с первым бэкапом и не меняется при смене сайта', () => {
    const srv = server({ external })
    expect(srv.run(['backup']).status).toBe(0)
    expect(saved(srv)).toBe(SITE_ID)
    // База под другим сайтом: бэкап записанный id не меняет — иначе сверять было бы не с чем
    writeFileSync(join(srv.fake, 'site-id'), `${OTHER_ID}\n`)
    expect(srv.run(['backup']).status).toBe(external ? 1 : 0)
    expect(saved(srv)).toBe(SITE_ID)
  })

  it('после восстановления — сайт из восстановленной базы', () => {
    const srv = server({ external })
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    const run = srv.run(['restore', name, '--yes'], { restoredSite: OTHER_ID })
    expect(run.status, run.output).toBe(0)
    expect(saved(srv)).toBe(OTHER_ID)
  })

  it('отметку установщика заменяет; база не назвала сайт — бэкап всё равно удачный', () => {
    const srv = server({ external })
    writeFileSync(join(srv.dir, '.env'), `${srv.env()}OWNER_EMAIL=owner@example.test\n`)
    const mark = 'pending db.example.test:6432/averra_site'
    writeFileSync(join(srv.dir, '.installation-id'), `${mark}\n`)
    writeFileSync(join(srv.fake, 'site-id'), '')
    expect(srv.run(['backup']).status).toBe(0)
    expect(saved(srv)).toBe(mark)
    writeFileSync(join(srv.fake, 'site-id'), `${SITE_ID}\n`)
    expect(srv.run(['install-units']).status).toBe(0)
    expect(saved(srv)).toBe(SITE_ID)
  })
})

it('внешняя база сменила сайт до восстановления — замена данных запрещена', () => {
  const srv = server({ external: true })
  expect(srv.run(['backup']).status).toBe(0)
  const [name = ''] = srv.backups()
  writeFileSync(join(srv.fake, 'site-id'), OTHER_ID)
  srv.clearCalls()
  for (const args of [
    ['restore', name],
    ['restore-dump', join(srv.dir, 'backups', name, 'db.dump')],
  ]) {
    const run = srv.run([...args, '--yes'])
    expect(run.status, run.output).toBe(1)
    expect(run.output).toContain('сайт')
  }
  expect(srv.calls().join('\n')).not.toContain('--single-transaction')
})
it('внешняя база сменила сайт до отката — журнал остаётся, замены нет', () => {
  const srv = server({ external: true })
  expect(srv.run(['backup']).status).toBe(0)
  expect(
    srv.run(['update', '--version', '0.7.0', '--yes'], {
      migratesOn: '0.7.0',
      killOn: 'exec -T api node -e',
    }).status,
  ).toBe(3)
  writeFileSync(join(srv.fake, 'site-id'), OTHER_ID)
  srv.clearCalls()
  const run = srv.run(['update-resume'], { unhealthy: ['0.7.0'] })
  expect(run.status, run.output).toBe(3)
  expect(srv.calls().join('\n')).not.toContain('--single-transaction')
  expect(srv.calls().join('\n')).not.toContain('pg_dump')
  expect(existsSync(join(srv.dir, '.update-run'))).toBe(true)
  expect(srv.state('update-last.json')).toMatchObject({
    result: 'in-progress',
    error: expect.stringContaining('сайт установки'),
  })
  expect(readFileSync(join(srv.dir, 'update.log'), 'utf8')).toContain('averra.sh update --version')
})

it('обрыв переноса после загрузки другого сайта не мешает вернуть страховочный дамп', () => {
  const srv = server({ external: true })
  expect(srv.run(['backup']).status).toBe(0)
  const [name = ''] = srv.backups()
  const run = srv.run(['restore', name, '--yes'], { restoredSite: OTHER_ID, lostCommit: true })
  expect(run.status).toBe(3)
  expect(srv.log('site-id').trim()).toBe(OTHER_ID)
  const safety = join(srv.dir, 'backups', srv.state('restore-last.json').safetyDump)
  const back = srv.run(['restore-dump', safety, '--yes'], { restoredSite: SITE_ID })
  expect(back.status, back.output).toBe(0)
  expect(srv.log('site-id').trim()).toBe(SITE_ID)
})

function interrupted(killOn: string) {
  const srv = server({ external: true })
  writeFileSync(join(srv.dir, '.installation-id'), SITE_ID)
  const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
    migratesOn: '0.7.0',
    unhealthy: ['0.7.0'],
    killOn,
  })
  expect(run.status, run.output).toBe(3)
  srv.clearCalls()
  return srv
}

it('откат с записанным id ждёт ответа базы и продолжается после сбоя связи', () => {
  const srv = interrupted('exec -T api node -e')
  const run = srv.run(['update-resume'], { unhealthy: ['0.7.0'], extDown: true, dbTimeout: 1 })
  expect(run.status, run.output).toBe(3)
  expect(srv.state('update-last.json')).toMatchObject({
    result: 'in-progress',
    error: 'база не ответила: откат не закончен',
  })
  expect(readFileSync(join(srv.dir, 'update.log'), 'utf8')).toContain('база не ответила за 1 с')
  expect(srv.calls().join('\n')).not.toContain('--single-transaction')
  expect(srv.run(['update-resume']).status).toBe(0)
  expect(srv.migrations('ext')).toBe('15')
  expect(srv.state('update-last.json').result).toBe('rolled-back')
})

it.each([
  ['на бэкапе', 'pg_dump -Fc', 'PHASE=backup'],
  ['после возврата базы', ' up -d$', 'RESTORED=1'],
])('обрыв %s — прежняя версия запускается и без ответа базы', (_step, killOn, mark) => {
  const srv = interrupted(killOn)
  expect(readFileSync(join(srv.dir, '.update-run'), 'utf8')).toContain(mark)
  const run = srv.run(['update-resume'], { extDown: true, dbTimeout: 1 })
  expect(srv.running(), run.output).toBe('0.6.0')
  expect(srv.calls().join('\n')).not.toMatch(/select id from sites|--single-transaction/)
})

it.each([
  ['сайт сменился', false, 'сайт установки'],
  ['база не отвечает', true, 'база не ответила'],
] as const)('ночной бэкап: %s — ошибка видна, прежние копии целы', (_why, extDown, error) => {
  const srv = server({
    external: true,
    env: [
      'BACKUP_S3_BUCKET=studio',
      'BACKUP_S3_ACCESS_KEY_ID=ключ',
      'BACKUP_S3_SECRET_ACCESS_KEY=секрет',
    ],
  })
  expect(srv.run(['backup']).status).toBe(0)
  const before = srv.backups()
  if (!extDown) writeFileSync(join(srv.fake, 'site-id'), OTHER_ID)
  srv.clearCalls()
  const run = srv.run(['backup', '--kind', 'scheduled'], { extDown })
  expect(run.status, run.output).toBe(1)
  expect(srv.state('backup-last.json')).toMatchObject({
    kind: 'scheduled',
    ok: false,
    error: expect.stringContaining(error),
  })
  expect(srv.backups()).toEqual(before)
  expect(srv.calls().join('\n')).not.toMatch(/rclone|pg_dump/)
})

it.each([false, true])(
  'после переноса id берётся из дампа при сбое чтения, обрыв %s',
  (interrupt) => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    const args = ['restore', name, '--yes']
    const outage = { dbDownFrom: 'exec -T api node -e', dbDownCalls: 1 }
    if (interrupt) {
      expect(
        srv.run(args, { restoredSite: OTHER_ID, killSelfOn: 'exec -T api node -e' }).status,
      ).not.toBe(0)
    }
    const run = interrupt
      ? srv.run(['restore-dump', '--dismiss'], { dbDownFrom: ' up -d$', dbDownCalls: 1 })
      : srv.run(args, { restoredSite: OTHER_ID, ...outage })
    expect(run.status, run.output).toBe(0)
    expect(srv.log('db-down-calls')).toBe('x')
    expect(readFileSync(join(srv.dir, '.installation-id'), 'utf8').trim()).toBe(OTHER_ID)
    expect(srv.run(['backup']).status).toBe(0)
  },
)

it('при возврате базы сверка не ответила — записаны отказ и страховочный дамп', () => {
  const srv = server({ external: true })
  expect(srv.run(['backup']).status).toBe(0)
  const [name = ''] = srv.backups()
  const run = srv.run(['restore', name, '--yes'], {
    unhealthy: ['0.6.0'],
    dbDownFrom: 'exec -T api node -e',
    dbDownCalls: 1,
  })
  const last = srv.state('restore-last.json')
  expect(last).toMatchObject({ result: 'failed', dbRestored: true, returning: true })
  expect(run.stderr).toContain('averra.sh restore-dump')
  expect(run.stderr).toContain(last.safetyDump)
  expect(srv.calls().filter((line) => line.includes('--single-transaction'))).toHaveLength(1)
})

it('краткий сбой связи не отменяет сверку перед бэкапом другого сайта', () => {
  const srv = server({ external: true })
  writeFileSync(join(srv.dir, '.installation-id'), SITE_ID)
  writeFileSync(join(srv.fake, 'site-id'), OTHER_ID)
  const run = srv.run(['backup'], { dbDownCalls: 1 })
  expect(run.status, run.output).toBe(1)
  expect(srv.state('backup-last.json').error).toContain('сайт установки')
  expect(srv.calls().join('\n')).not.toContain('pg_dump')
})

it('повреждённая отметка сайта останавливает бэкап с записью причины', () => {
  const srv = server({ external: true })
  writeFileSync(join(srv.dir, '.installation-id'), 'не читается')
  expect(srv.run(['backup']).status).toBe(1)
  expect(srv.state('backup-last.json').error).toContain('сайт установки')
  expect(srv.calls().join('\n')).not.toContain('pg_dump')
})

it('связь пропала на сверке после подсчёта миграций — откат отложен', () => {
  const srv = interrupted('exec -T api node -e')
  const run = srv.run(['update-resume'], {
    unhealthy: ['0.7.0'],
    dbDownFrom: 'select id from sites',
    dbDownCalls: 1,
  })
  expect(run.status, run.output).toBe(3)
  expect(srv.state('update-last.json').error).toBe('база не ответила: откат не закончен')
  expect(srv.calls().join('\n')).not.toMatch(/pg_dump|--single-transaction/)
})
