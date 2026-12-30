import { existsSync } from 'node:fs'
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
