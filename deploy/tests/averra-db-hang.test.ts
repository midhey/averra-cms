import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { server } from './averra-server'

// Скрипт deploy/averra.sh: база принимает соединение, но запрос не отвечает (ждёт блокировку, связь
// пропала после подключения). Срок ожидания базы ограничивает и такой запрос, а не только повторы

describe('откат обновления: запрос к базе завис', () => {
  it.each([
    ['своя база', false],
    ['внешняя база', true],
  ])('%s: выход 3 по сроку, отметка цела, повтор доводит откат', (_name, external) => {
    const srv = server({ external })
    // Новая версия применила миграции и не поднялась: дальше только откат
    expect(
      srv.run(['update', '--version', '0.7.0', '--yes'], {
        migratesOn: '0.7.0',
        killOn: 'exec -T api node -e',
      }).status,
    ).toBe(3)
    const db = external ? 'ext' : 'averra'
    const resume = srv.run(['update-resume'], {
      unhealthy: ['0.7.0'],
      dbHangsFrom: '__drizzle_migrations',
      dbTimeout: 1,
    })
    expect(resume.status, resume.output).toBe(3)
    // Запрос прерван, а не дождался своего конца
    expect(srv.log('db-hang-finished')).toBe('')
    expect(existsSync(join(srv.dir, '.update-run'))).toBe(true)
    expect(srv.migrations(db)).toBe('16')
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'in-progress',
      error: 'база не ответила: откат не закончен',
    })
    // Предел — и у самой базы: брошенный запрос в ней не остаётся, а чужих запросов он не касается
    expect(srv.calls().filter((line) => line.includes('set local statement_timeout'))).not.toEqual(
      [],
    )
    const again = srv.run(['update-resume'], { unhealthy: ['0.7.0'] })
    expect(again.status, again.output).toBe(0)
    expect(srv.migrations(db)).toBe('15')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.state('update-last.json')).toMatchObject({ result: 'rolled-back', dbRestored: true })
  })
})

// База отвечает, но одну таблицу держит чужая незакрытая транзакция. У страховочного дампа и у
// загрузки свой предел ожидания: PostgreSQL обрывает их сам
describe('внешняя база: таблицу держит другой сеанс', () => {
  it.each([
    ['страховочный дамп', 'dump'],
    ['загрузка бэкапа', 'load'],
  ] as const)('откат, %s: выход 3 без зависания, повтор доводит откат', (_step, dbLockedOn) => {
    const srv = server({ external: true })
    expect(
      srv.run(['update', '--version', '0.7.0', '--yes'], {
        migratesOn: '0.7.0',
        killOn: 'exec -T api node -e',
      }).status,
    ).toBe(3)
    const resume = srv.run(['update-resume'], { unhealthy: ['0.7.0'], dbLockedOn })
    expect(resume.status, resume.output).toBe(3)
    expect(srv.log('db-hang-finished')).toBe('')
    // Вывод службы — в update.log
    expect(readFileSync(join(srv.dir, 'update.log'), 'utf8')).toContain(
      'Ошибка: таблицу базы держит другой сеанс PostgreSQL',
    )
    expect(existsSync(join(srv.dir, '.update-run'))).toBe(true)
    expect(srv.migrations('ext')).toBe('16')
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'in-progress',
      error: 'таблицу базы держит другой сеанс: откат не закончен',
    })
    const again = srv.run(['update-resume'], { unhealthy: ['0.7.0'] })
    expect(again.status, again.output).toBe(0)
    expect(srv.migrations('ext')).toBe('15')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.state('update-last.json')).toMatchObject({ result: 'rolled-back', dbRestored: true })
  })

  it.each(['dump', 'load'] as const)('восстановление (%s): база и медиатека прежние', (on) => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    const run = srv.run(['restore', name, '--yes'], { dbLockedOn: on })
    expect(run.status, run.output).toBe(1)
    expect(srv.log('db-hang-finished')).toBe('')
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.state('restore-last.json')).toMatchObject({ result: 'failed', dbRestored: false })
  })
})

it.each([
  ['повторная проверка базы', false, "datname = 'averra_rolled_back_"],
  ['страховочный дамп', true, 'pg_dump -Fc'],
  ['загрузка дампа', true, '--single-transaction'],
])('ограничено ожидание при откате: %s', (_step, external, dbHangsOnce) => {
  const srv = server({ external })
  expect(
    srv.run(['update', '--version', '0.7.0', '--yes'], {
      migratesOn: '0.7.0',
      killOn: 'exec -T api node -e',
    }).status,
  ).toBe(3)
  const run = srv.run(['update-resume'], {
    unhealthy: ['0.7.0'],
    dbHangsOnce,
    dbTimeout: 1,
    dbTransferTimeout: 2,
  })
  expect(existsSync(join(srv.fake, 'hung-once'))).toBe(true)
  expect(srv.log('db-hang-finished')).toBe('')
  if (run.status === 3) expect(srv.run(['update-resume']).status).toBe(0)
  else expect(run.status).toBe(0)
  expect(srv.migrations(external ? 'ext' : 'averra')).toBe('15')
})
it('ограничено ожидание списка файлов после остановки API', () => {
  const srv = server({ external: true })
  const run = srv.run(['update', '--version', '0.7.0', '--yes'], {
    dbHangsOnce: 'from media m',
    dbTimeout: 1,
  })
  expect(run.status, run.output).toBe(1)
  expect(existsSync(join(srv.fake, 'hung-once'))).toBe(true)
  expect(srv.log('db-hang-finished')).toBe('')
  expect(srv.running()).toBe('0.6.0')
})
