import { existsSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Fakes, server } from './averra-server'

// Скрипт deploy/averra.sh: возврат прежней медиатеки после оборванного восстановления. Возврат сам
// может оборваться (перезагрузка, кончилось место), и его повторяют: в корне тома тогда уже лежат
// единственные экземпляры прежних файлов. У своей базы возвращает restore --rollback, у внешней —
// restore-dump страховочного дампа; медиатека у них общая

const root = (srv: ReturnType<typeof server>) => join(srv.fake, 'data', 'media')

/** Рабочие файлы медиатеки — без служебных папок и отложенного до срока хранения */
const working = (srv: ReturnType<typeof server>) =>
  Object.fromEntries(
    Object.entries(srv.mediaContent()).filter(([path]) => !path.startsWith('.averra-')),
  )

/** Восстановление, оборванное после подмены медиатеки: рядом лежат прежняя и пришедшая из бэкапа */
function interrupted(external: boolean, fakes: Fakes = { killSelfOn: 'find /data/sites' }) {
  const srv = server({ external })
  srv.putMedia('learn-audio/site/old.ogg', 'запись')
  srv.putMedia('gone/deleted.jpg', 'сайт, который потом удалили')
  expect(srv.run(['backup']).status).toBe(0)
  const [name = ''] = srv.backups()
  // После бэкапа: новые картинки и озвучка, новый сайт, одного сайта уже нет
  writeFileSync(join(srv.fake, external ? 'db-ext' : 'db-averra'), '17\n')
  rmSync(join(root(srv), 'gone'), { recursive: true })
  srv.putMedia('site/after-backup.jpg', 'новая')
  srv.putMedia('learn-audio/site/new.ogg', 'новая запись')
  srv.putMedia('second/only-now.jpg', 'второй сайт')
  const before = srv.mediaContent()
  expect(srv.run(['restore', name, '--yes'], fakes).status).not.toBe(0)
  const back = (more: Fakes = {}) => {
    if (!external) return srv.run(['restore', '--rollback'], more)
    const dumps = readdirSync(join(srv.dir, 'backups')).filter((file) => file.endsWith('.dump'))
    return srv.run(['restore-dump', join(srv.dir, 'backups', dumps[0] ?? ''), '--yes'], more)
  }
  return { srv, name, before, back }
}

describe.each([
  ['своя база', false],
  ['внешняя база', true],
])('повтор возврата прежней медиатеки: %s', (_title, external) => {
  it('часть папок уже вернулась — повтор их не трогает и возвращает остальные', () => {
    const { srv, name, before, back } = interrupted(external)
    // learn-audio вернулась, на second возврат кончился сбоем
    const cut = back({ mvBackFailsOn: 'second' })
    expect(cut.status).toBe(1)
    expect(srv.mediaContent()).toMatchObject({
      'learn-audio/site/new.ogg': 'новая запись',
      '.averra-before-restore/second/only-now.jpg': 'второй сайт',
    })
    const again = back()
    expect(again.status, again.output).toBe(0)
    expect(working(srv)).toEqual(before)
    expect(srv.migrations(external ? 'ext' : 'averra')).toBe('17')
    expect(srv.running()).toBe('0.6.0')
    // Служебных папок не осталось: следующее восстановление в них не упирается
    expect(srv.run(['restore', name, '--yes']).status).toBe(0)
  })

  it('вернулось всё, оборвалось на уборке — повтор ничего не удаляет', () => {
    const { srv, before, back } = interrupted(external)
    expect(back({ rmdirFails: true }).status).toBe(1)
    const again = back()
    expect(again.status, again.output).toBe(0)
    expect(working(srv)).toEqual(before)
    // Служебного не осталось — разве что отложенное до срока хранения (папка со временем)
    expect(
      readdirSync(root(srv)).filter(
        (entry) => entry.startsWith('.averra-') && !/^\.averra-before-restore-\d/.test(entry),
      ),
    ).toEqual([])
  })

  it('оборвалось, пока из корня уходило содержимое бэкапа, — повтор доводит', () => {
    const { srv, before, back } = interrupted(external)
    expect(back({ mvAsideFailsOn: 'site' }).status).toBe(1)
    // Прежнее ещё целиком рядом, бэкап — частью в корне, частью отложен
    expect(existsSync(join(root(srv), '.averra-before-restore', 'site', 'after-backup.jpg'))).toBe(
      true,
    )
    const again = back()
    expect(again.status, again.output).toBe(0)
    expect(working(srv)).toEqual(before)
  })

  it('возврат начал averra.sh прежней версии (отметок нет) — вернувшееся не удаляется', () => {
    const { srv, before, back } = interrupted(external)
    // Прежний скрипт удалил из корня пришедшее из бэкапа, вернул site и оборвался: остались
    // .averra-before-restore со вторым сайтом и озвучкой и список имён из бэкапа
    rmSync(join(root(srv), '.averra-before-names'), { force: true })
    rmSync(join(root(srv), 'site'), { recursive: true })
    renameSync(join(root(srv), '.averra-before-restore', 'site'), join(root(srv), 'site'))
    const run = back()
    expect(run.status, run.output).toBe(0)
    // gone — из бэкапа, но доказать это без списка прежних имён нельзя: папка остаётся
    expect(working(srv)).toEqual({
      ...before,
      'gone/deleted.jpg': 'сайт, который потом удалили',
    })
    expect(run.output).toContain('В томе медиатеки осталась папка gone')
  })
})

describe('возврат медиатеки после неудачи, когда API уже работал', () => {
  it('своя база: restore --rollback складывает прежние картинки с принятыми после неудачи', () => {
    // API не поднялся на восстановленной базе; прежняя база вернулась, а медиатека — нет
    const { srv, before, back } = interrupted(false, { upFailsOnce: true, mvBackFailsOn: 'site' })
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'failed',
      dbRestored: false,
      keptDatabase: expect.stringMatching(/^averra_before_restore_/),
    })
    expect(srv.running()).toBe('0.6.0')
    expect(srv.migrations()).toBe('17')
    srv.putMedia('site/uploaded-later.jpg', 'принята после неудачи')
    const again = back()
    expect(again.status, again.output).toBe(0)
    expect(working(srv)).toEqual({ ...before, 'site/uploaded-later.jpg': 'принята после неудачи' })
    // Содержимое бэкапа отложено до срока хранения, а не удалено
    expect(Object.keys(srv.mediaContent())).toContainEqual(
      expect.stringMatching(/^\.averra-before-restore-\d{8}-\d{6}\/gone\/deleted\.jpg$/),
    )
    expect(srv.state('restore-last.json')).toMatchObject({ result: 'failed', keptDatabase: null })
    expect(back().stderr).toContain('незаконченного восстановления нет')
  })

  it('внешняя база: подмена разделила медиатеку — повтор restore-dump собирает её', () => {
    // Прежнее не переехало целиком и не вернулось: код 5, ничего не удалено
    const { srv, before, back } = interrupted(true, {
      mvFailsOn: 'site',
      mvBackFailsOn: 'second',
    })
    expect(srv.state('restore-last.json')).toMatchObject({ result: 'failed', dbRestored: true })
    expect(srv.running()).toBe('stopped')
    const again = back()
    expect(again.status, again.output).toBe(0)
    expect(working(srv)).toEqual(before)
    expect(srv.migrations('ext')).toBe('17')
  })

  it('оборванный restore-dump закрыли --dismiss — прежние картинки не удаляются', () => {
    const { srv, back } = interrupted(true)
    // База уже из страховочного дампа, медиатека ещё из бэкапа: прежние картинки — к этой базе
    rmSync(join(srv.fake, 'killed'))
    expect(back({ killSelfOn: 'while IFS= read' }).status).not.toBe(0)
    const run = srv.run(['restore-dump', '--dismiss'])
    expect(run.status, run.output).toBe(0)
    expect(srv.media()).toContain('.averra-before-restore/site/after-backup.jpg')
  })
})
