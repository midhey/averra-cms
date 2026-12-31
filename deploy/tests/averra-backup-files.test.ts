import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { server } from './averra-server'
import { bash, pathEntry } from './bash'

// Скрипт deploy/averra.sh: файлы медиатеки, на которые ссылается база из дампа, должны лежать в
// архиве. Дамп и архив снимаются по очереди с работающим API: между ними картинку могут удалить

const IMAGES = ['site/a/480.avif', 'site/a/original.jpg', 'site/b/480.avif']
const AUDIO = ['learn-audio/site/one.ogg', 'learn-audio/site/two.ogg']

function withFiles(external = false) {
  const srv = server({ external })
  for (const path of [...IMAGES, ...AUDIO]) srv.putMedia(path, path)
  srv.requireFiles({ media: IMAGES, audio: AUDIO })
  return srv
}

const dumps = (srv: ReturnType<typeof server>) =>
  srv.calls().filter((line) => line.includes('pg_dump ')).length

function archived(srv: ReturnType<typeof server>, name: string) {
  // «C:/…» tar принял бы за адрес другой машины
  const file = pathEntry(join(srv.dir, 'backups', name, 'media.tar.gz'))
  const list = spawnSync(bash, ['-c', 'tar -tzf "$1"', 'bash', file], { encoding: 'utf8' })
  return list.stdout.split('\n').filter((line) => line && !line.endsWith('/'))
}

describe('бэкап: файлы из базы и архив медиатеки', () => {
  it.each([
    ['картинку', 'site/a/480.avif', false],
    ['запись озвучки', 'learn-audio/site/one.ogg', false],
    ['картинку (внешняя база)', 'site/a/480.avif', true],
  ])('%s удалили между дампом и архивом — копия снимается заново', (_what, path, external) => {
    const srv = withFiles(external)
    const run = srv.run(['backup'], { deleteAfterDump: [path] })
    expect(run.status, run.output).toBe(0)
    expect(run.stdout).toContain('попытка 1 из 3')
    expect(run.stdout).toContain(`media/${path}`)
    expect(dumps(srv)).toBe(2)
    const [name = ''] = srv.backups()
    // В архиве — ровно то, чего требует база из второго дампа; временных списков не осталось
    expect(archived(srv, name)).not.toContain(`media/${path}`)
    expect(archived(srv, name)).toContain('media/site/b/480.avif')
    expect(readdirSync(join(srv.dir, 'backups')).filter((file) => file !== name)).toEqual([])
    expect(srv.state('backup-last.json')).toMatchObject({
      ok: true,
      verified: true,
      missingFiles: 0,
    })
  })

  it('удаляют при каждой попытке — бэкап не удался, прежний на месте, причина понятна', () => {
    const srv = withFiles()
    expect(srv.run(['backup']).status).toBe(0)
    const [first] = srv.backups()
    srv.clearCalls()
    writeFileSync(join(srv.fake, 'dumps-done'), '')
    const run = srv.run(['backup'], { deleteAfterDump: IMAGES })
    expect(run.status).toBe(1)
    expect(dumps(srv)).toBe(3)
    expect(srv.backups()).toEqual([first])
    expect(srv.state('backup-last.json')).toMatchObject({
      ok: false,
      verified: false,
      error: expect.stringContaining('файлы медиатеки удаляли, пока снималась копия'),
    })
  })

  it('файла не было на диске и до бэкапа — бэкап годен, потеря видна числом и списком', () => {
    const srv = withFiles()
    srv.requireFiles({ media: [...IMAGES, 'site/lost/480.avif'] })
    const run = srv.run(['backup'])
    expect(run.status, run.output).toBe(0)
    // Повтор её не вернёт: копия снята один раз
    expect(dumps(srv)).toBe(1)
    expect(run.stdout).toContain('в медиатеке нет файлов, на которые ссылается база (1)')
    expect(run.stdout).toContain('media/site/lost/480.avif')
    const [name = ''] = srv.backups()
    const folder = join(srv.dir, 'backups', name)
    expect(readFileSync(join(folder, 'missing-files.txt'), 'utf8')).toBe(
      'media/site/lost/480.avif\n',
    )
    expect(JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'))).toMatchObject({
      missingFiles: 1,
      verified: true,
    })
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true, missingFiles: 1 })
    // verify говорит о том же и не бракует бэкап
    const verify = srv.run(['verify', name])
    expect(verify.status, verify.output).toBe(0)
    expect(verify.stdout).toContain('в архиве нет файлов, на которые ссылается база бэкапа (1)')
  })

  it.each([
    ['своя база', false],
    ['внешняя база', true],
  ])(
    '%s: картинку загрузили и удалили, пока снималась копия, — это не старая потеря',
    (_name, external) => {
      const srv = withFiles(external)
      // На диске её не было ни до дампа, ни в архиве, а требует её только первый дамп
      const run = srv.run(['backup'], { briefFile: 'site/brief/480.avif' })
      expect(run.status, run.output).toBe(0)
      expect(run.stdout).toContain('попытка 1 из 3')
      expect(dumps(srv)).toBe(2)
      expect(srv.state('backup-last.json')).toMatchObject({ ok: true, missingFiles: 0 })
    },
  )

  it('старая потеря и удаление разом — удаление всё равно замечено', () => {
    const srv = withFiles()
    srv.requireFiles({ media: [...IMAGES, 'site/lost/480.avif'] })
    const run = srv.run(['backup'], { deleteAfterDump: ['site/b/480.avif'] })
    expect(run.status, run.output).toBe(0)
    expect(dumps(srv)).toBe(2)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true, missingFiles: 1 })
  })

  it('таблицы озвучки в базе ещё нет — сверяются только картинки', () => {
    const srv = withFiles()
    const run = srv.run(['backup'], { noAudioTable: true })
    expect(run.status, run.output).toBe(0)
    const [name = ''] = srv.backups()
    expect(existsSync(join(srv.dir, 'backups', name, 'missing-files.txt'))).toBe(false)
  })
})

it('пропуски не вытесняют последнюю копию со всеми файлами даже через несколько дней', () => {
  const srv = server({
    env: [
      'BACKUP_KEEP=1',
      'BACKUP_S3_BUCKET=studio-backups',
      'BACKUP_S3_ACCESS_KEY_ID=ключ',
      'BACKUP_S3_SECRET_ACCESS_KEY=секрет',
    ],
  })
  srv.requireFiles({ media: ['site/original.jpg'] })
  expect(srv.run(['backup'], { now: '2020-01-01 UTC' }).status).toBe(0)
  const [full = ''] = srv.backups()
  rmSync(join(srv.fake, 'data/media/site/original.jpg'))
  for (const day of ['02', '03']) {
    const run = srv.run(['backup'], { now: `2020-01-${day} UTC` })
    expect(run.status, run.output).toBe(0)
    expect(srv.backups()).toContain(full)
    expect(srv.calls().join('\n')).not.toContain(`purge averra:${full}`)
    expect(run.stdout).toContain('сверх срока')
  }
  const verify = srv.run(['verify', srv.state('backup-last.json').name])
  expect(verify.stdout).not.toContain('в порядке')
  srv.putMedia('site/original.jpg', 'на месте')
  expect(srv.run(['backup']).status).toBe(0)
  expect(srv.backups()).not.toContain(full)
  expect(srv.calls().join('\n')).toContain(`purge averra:${full}`)
})
