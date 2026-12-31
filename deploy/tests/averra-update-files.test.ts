import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { script, server } from './averra-server'

// Скрипт deploy/averra.sh: обновление, когда файлы установки не пишутся (кончилось место). Рабочий
// compose.yaml не бывает наполовину, а API не остаётся остановленным

const update = ['update', '--version', '0.7.0', '--yes']
const compose = (srv: ReturnType<typeof server>) =>
  readFileSync(join(srv.dir, 'compose.yaml'), 'utf8')

describe('обновление: файлы установки не записались', () => {
  it('новый compose.yaml — отказ до остановки API, рабочий файл цел', () => {
    const srv = server()
    const run = srv.run(update, { writeFailsOn: 'install .*compose\\.yaml' })
    expect(run.status, run.output).toBe(1)
    expect(run.output).toContain('файлы новой версии не записались')
    expect(compose(srv)).toBe('# compose прежний\n')
    expect(srv.calls().join('\n')).not.toContain('stop api')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.env()).toMatch(/^AVERRA_VERSION=0\.6\.0$/m)
    expect(srv.state('update-last.json')).toMatchObject({ result: 'failed' })
    for (const file of ['.update-run', '.next', 'compose.yaml.next', 'averra.sh.new']) {
      expect(existsSync(join(srv.dir, file)), file).toBe(false)
    }
  })

  it('.env после остановки API — откат: прежние compose.yaml и версия, API работает', () => {
    const srv = server()
    const run = srv.run(update, { writeFailsOn: 'mktemp .*/\\.env\\.' })
    expect(run.status, run.output).toBe(1)
    expect(compose(srv)).toBe('# compose прежний\n')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.migrations()).toBe('15')
    expect(srv.state('update-last.json')).toMatchObject({
      result: 'rolled-back',
      error: expect.stringContaining('не записались'),
    })
    expect(existsSync(join(srv.dir, '.update-run'))).toBe(false)
  })

  it('отметка обновления после бэкапа — прежняя версия снова запущена', () => {
    const srv = server()
    // Место кончилось на бэкапе: отметка пишется, пока API ещё работает, и не пишется после него
    const run = srv.run(update, {
      writeFailsOn: 'mktemp .*/\\.update-run\\.',
      writeFailsFrom: 'pg_dump',
    })
    expect(srv.calls().join('\n')).toMatch(/stop api[\s\S]+pg_dump[\s\S]+up -d api/)
    expect(run.status, run.output).toBe(1)
    expect(srv.running()).toBe('0.6.0')
    expect(compose(srv)).toBe('# compose прежний\n')
  })

  it('откат возвращает прежний compose.yaml переименованием: место на диске ему не нужно', () => {
    const srv = server()
    const run = srv.run(update, {
      unhealthy: ['0.7.0'],
      migratesOn: '0.7.0',
      writeFailsOn: '(cp|install) .*compose\\.yaml\\.prev \\S+/compose\\.yaml$',
    })
    expect(run.status, run.output).toBe(1)
    expect(compose(srv)).toBe('# compose прежний\n')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.migrations()).toBe('15')
    expect(srv.state('update-last.json')).toMatchObject({ result: 'rolled-back', dbRestored: true })
  })

  it('обрыв прежнего averra.sh на записи compose.yaml — повтор возвращает целый', () => {
    const srv = server()
    expect(srv.run(update, { killOn: 'exec -T api node -e' }).status).toBe(3)
    // Как оставил бы averra.sh 0.21.0: рабочий файл обрезан, в .env прежняя версия
    writeFileSync(join(srv.dir, 'compose.yaml'), '# com')
    writeFileSync(
      join(srv.dir, '.env'),
      srv.env().replace(/^AVERRA_VERSION=0\.7\.0$/m, 'AVERRA_VERSION=0.6.0'),
    )
    const again = srv.run(update)
    expect(again.status, again.output).toBe(1)
    expect(compose(srv)).toBe('# compose прежний\n')
    expect(srv.running()).toBe('0.6.0')
  })
})

describe('обновление: обрыв на записи итога', () => {
  it('шаг finishing без итога (писал прежний averra.sh) — итог восстановлен по версии', () => {
    const srv = server()
    expect(srv.run(update, { killOn: '^images --format' }).status).toBe(3)
    const mark = join(srv.dir, '.update-run')
    const text = readFileSync(mark, 'utf8')
    expect(text).toMatch(/^PHASE=finishing$/m)
    writeFileSync(mark, text.replace(/^RESULT=.*\n/m, ''))
    const last = join(srv.dir, 'state', 'update-last.json')
    writeFileSync(last, readFileSync(last, 'utf8').replace('"updated"', '"in-progress"'))
    // Доводит уже averra.sh новой версии: в образе теста вместо него заглушка
    copyFileSync(script, join(srv.dir, 'averra.sh'))
    const resume = srv.run(['update-resume'])
    expect(resume.status, resume.output).toBe(0)
    expect(srv.state('update-last.json')).toMatchObject({ result: 'updated', to: '0.7.0' })
    expect(existsSync(mark)).toBe(false)
  })

  it('убит между итогом и «Состоянием» после отката — «Состояние» не остаётся «идёт обновление»', () => {
    const srv = server()
    // Итог записан, дальше — внешняя копия и отметка: обрыв прямо перед ними
    expect(
      srv.run(update, { unhealthy: ['0.7.0'], killOn: 'from pg_database where datname ~' }).status,
    ).toBe(3)
    const last = join(srv.dir, 'state', 'update-last.json')
    writeFileSync(last, readFileSync(last, 'utf8').replace('"rolled-back"', '"in-progress"'))
    const resume = srv.run(['update-resume'])
    expect(resume.status, resume.output).toBe(0)
    expect(srv.state('update-last.json')).toMatchObject({ result: 'rolled-back' })
  })
})

it('первая запись обновления не удалась — повтор начинает обновление заново', () => {
  const srv = server()
  expect(srv.run(update, { writeFailsOn: 'mktemp .*/\\.update-run\\.' }).status).toBe(1)
  const again = srv.run(update)
  expect(again.status, again.output).toBe(0)
  expect(srv.running()).toBe('0.7.0')
})
it('повреждённый журнал не считается успешным откатом', () => {
  const srv = server()
  writeFileSync(join(srv.dir, '.update-run'), 'FROM=0.6.0\n')
  expect(srv.run(['update-resume']).status).toBe(3)
  expect(existsSync(join(srv.dir, '.update-run'))).toBe(true)
})
