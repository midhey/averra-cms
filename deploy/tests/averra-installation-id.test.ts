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

  it('записывается с первым бэкапом и дальше не перечитывается', () => {
    const srv = server({ external })
    expect(srv.run(['backup']).status).toBe(0)
    expect(saved(srv)).toBe(SITE_ID)
    // База под другим сайтом: бэкап записанный id не меняет — иначе сверять было бы не с чем
    writeFileSync(join(srv.fake, 'site-id'), `${OTHER_ID}\n`)
    expect(srv.run(['backup']).status).toBe(0)
    expect(saved(srv)).toBe(SITE_ID)
  })

  it('после восстановления — сайт из восстановленной базы', () => {
    const srv = server({ external })
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    writeFileSync(join(srv.fake, 'site-id'), `${OTHER_ID}\n`)
    const run = srv.run(['restore', name, '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(saved(srv)).toBe(OTHER_ID)
  })

  it('отметку установщика заменяет; база не назвала сайт — бэкап всё равно удачный', () => {
    const srv = server({ external })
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
