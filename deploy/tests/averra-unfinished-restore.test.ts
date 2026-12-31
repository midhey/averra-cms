import { copyFileSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { requestLine, script, server } from './averra-server'

// Скрипт deploy/averra.sh: пока восстановление не закончено (или кончилось неудачей и прежние данные
// не на месте), бэкап с чисткой по сроку, обновление и voice отказывают — база и картинки могут быть
// из разных копий

const S3 = [
  'BACKUP_KEEP=1',
  'BACKUP_S3_BUCKET=studio-backups',
  'BACKUP_S3_ACCESS_KEY_ID=ключ',
  'BACKUP_S3_SECRET_ACCESS_KEY=секрет',
]
const PROBLEM = 'восстановление из бэкапа не закончено'

/**
 * Восстановление оборвалось между двумя переносами медиатеки: база уже из бэкапа, прежние картинки
 * отошли в .averra-before-restore, новые ещё не встали — корень тома пуст
 */
function halfway(options: { external?: boolean; env?: string[] } = {}) {
  const srv = server(options)
  expect(srv.run(['backup']).status).toBe(0)
  const [name = ''] = srv.backups()
  writeFileSync(join(srv.fake, options.external ? 'db-ext' : 'db-averra'), '17\n')
  srv.putMedia('site/after-backup.jpg', 'новая')
  const run = srv.run(['restore', name, '--yes'], { killSelfOn: 'mkdir .averra-before-restore' })
  expect(run.status).not.toBe(0)
  const root = join(srv.fake, 'data', 'media')
  writeFileSync(join(root, '.averra-restore-names'), 'site\n')
  writeFileSync(join(root, '.averra-before-names'), 'site\n')
  mkdirSync(join(root, '.averra-before-restore'))
  renameSync(join(root, 'site'), join(root, '.averra-before-restore', 'site'))
  const [safety = ''] = readdirSync(join(srv.dir, 'backups')).filter((file) =>
    file.startsWith('before-restore-'),
  )
  srv.clearCalls()
  return { srv, name, root, safety: join(srv.dir, 'backups', safety) }
}

describe('незаконченное восстановление', () => {
  it('ночной бэкап отказывает и не вытесняет прежние копии — ни здесь, ни в хранилище', () => {
    const { srv, name } = halfway({ env: S3 })
    // Прежний бэкап старше срока: чистка его бы удалила, как только появился бы новый
    const old = '20260101-033000-scheduled'
    renameSync(join(srv.dir, 'backups', name), join(srv.dir, 'backups', old))
    const run = srv.run(['backup', '--kind', 'scheduled'], { remote: [`${old}/`] })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('бэкап не сделан, прежние не тронуты')
    expect(run.stderr).toContain('averra.sh restore --rollback')
    expect(srv.backups()).toEqual([old])
    expect(srv.calls().join('\n')).not.toMatch(/pg_dump|rclone|dropdb/)
    // Причину видит владелец в «Состоянии»; последний удачный бэкап не переписан
    expect(srv.state('backup-last.json')).toMatchObject({
      kind: 'scheduled',
      ok: false,
      verified: false,
      error: expect.stringContaining(PROBLEM),
    })
    expect(srv.state('backup-last-ok.json')).toMatchObject({ ok: true, name })

    // Разобрали — бэкапы идут снова
    expect(srv.run(['restore', '--rollback']).status).toBe(0)
    const after = srv.run(['backup', '--kind', 'scheduled'])
    expect(after.status, after.output).toBe(0)
    expect(srv.state('backup-last.json')).toMatchObject({ ok: true })
  })

  it('состояние не записалось (нет места) — отказ всё равно называет причину и команду', () => {
    const { srv, name } = halfway({})
    const run = srv.run(['backup'], { writeFailsOn: 'mktemp .*/\\.state\\.' })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('бэкап не сделан, прежние не тронуты')
    expect(run.stderr).toContain('averra.sh restore --rollback')
    expect(srv.backups()).toEqual([name])
  })

  it.each([
    [['update', '--version', '0.7.0', '--yes'], 'обновление не начато'],
    [['voice', 'on'], 'озвучка не переключена'],
    [['voice', 'off'], 'озвучка не переключена'],
  ])('%j отказывает: API не поднимается поверх половины данных', (args, text) => {
    const { srv } = halfway({ env: ['LEARN_ENABLED=true'] })
    const run = srv.run(args)
    expect(run.status).toBe(1)
    expect(run.output).toContain(text)
    expect(srv.calls().join('\n')).not.toMatch(/ up -d| pull|stop api/)
    expect(srv.running()).toBe('stopped')
    expect(srv.env()).toContain('AVERRA_VERSION=0.6.0')
  })

  it('своя база: новое восстановление не переписывает итог незаконченного', () => {
    const { srv, name } = halfway()
    const before = srv.state('restore-last.json')
    const run = srv.run(['restore', name, '--yes'])
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('новое восстановление не начато')
    expect(srv.state('restore-last.json')).toEqual(before)
  })

  it('заявка из админки отклоняется с причиной', () => {
    const { srv } = halfway()
    writeFileSync(
      join(srv.dir, 'state', 'release-latest.json'),
      '{"version":"0.7.0","publishedAt":"2026-10-20T10:00:00Z","breaking":false,"notes":""}',
    )
    srv.request(requestLine())
    const run = srv.run(['update-request'])
    expect(run.status, run.output).toBe(0)
    expect(srv.state('update-request.json')).toMatchObject({
      result: 'rejected',
      error: expect.stringContaining(PROBLEM),
    })
    expect(srv.hasState('update-last.json')).toBe(false)
  })

  it('внешняя база: оставили как есть с оборванной медиатекой — бэкапов нет, пока папка лежит', () => {
    const { srv, name, root } = halfway({ external: true })
    const refused = srv.run(['backup'])
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('restore-dump --dismiss')
    const dismissed = srv.run(['restore-dump', '--dismiss'])
    expect(dismissed.status, dismissed.output).toBe(0)
    expect(dismissed.stdout).toContain('Пока папка лежит, бэкапы и обновления не идут')
    const still = srv.run(['backup'])
    expect(still.status).toBe(1)
    expect(still.stderr).toContain('удалите папку')
    expect(srv.backups()).toEqual([name])
    // Человек решил, что прежние картинки не нужны
    rmSync(join(root, '.averra-before-restore'), { recursive: true })
    rmSync(join(root, '.averra-restore'), { recursive: true })
    expect(srv.run(['backup']).status).toBe(0)
  })

  it('внешняя база: загрузили другой дамп — картинки всё ещё разделены, пара не забыта', () => {
    const { srv, name, safety } = halfway({ external: true })
    const other = join(srv.dir, 'other.dump')
    writeFileSync(other, 'DUMP 12\n')
    const run = srv.run(['restore-dump', other, '--yes'])
    expect(run.status, run.output).toBe(0)
    expect(run.stdout).toContain('Медиатека неполная')
    expect(srv.state('restore-last.json')).toMatchObject({
      result: 'ok',
      mediaDump: safety.split(/[\\/]/).at(-1),
    })
    expect(srv.run(['backup']).status).toBe(1)
    // Docker не ответил ровно на вопрос о папках тома: это не «всё в порядке»
    const silent = srv.run(['backup'], { shRefusesOn: 'echo none', shRefusesTimes: 1 })
    expect(silent.status, silent.output).toBe(1)
    expect(silent.stderr).toContain('том медиатеки не прочитался')
    expect(srv.backups()).toEqual([name])
    const back = srv.run(['restore-dump', safety, '--yes'])
    expect(back.status, back.output).toBe(0)
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
    expect(srv.run(['backup']).status).toBe(0)
  })

  it('неудача прежнего averra.sh: база вернулась, медиатека — нет, имени базы в итоге нет', () => {
    const { srv } = halfway()
    // Прежний скрипт вернул базу, поднял API и записал неудачу без имени прежней базы
    writeFileSync(join(srv.fake, 'db-averra'), '17\n')
    for (const file of readdirSync(srv.fake)) {
      if (file.startsWith('db-averra_before_restore_')) rmSync(join(srv.fake, file))
    }
    const last = srv.state('restore-last.json')
    writeFileSync(
      join(srv.dir, 'state', 'restore-last.json'),
      JSON.stringify({ ...last, result: 'failed', dbRestored: false, keptDatabase: null }),
    )
    expect(srv.run(['backup']).status).toBe(1)
    const back = srv.run(['restore', '--rollback'])
    expect(back.status, back.output).toBe(0)
    expect(srv.media()).toEqual(['site/after-backup.jpg', 'site/original.jpg'])
    expect(srv.migrations()).toBe('17')
    expect(srv.run(['backup']).status).toBe(0)
  })

  it.each([
    ['пропал', null],
    ['испорчен', '{"kind":"ba'],
  ])('итог восстановления %s — судим по служебным папкам тома', (_how, content) => {
    const { srv, name, root } = halfway({ env: ['BACKUP_KEEP=1'] })
    const file = join(srv.dir, 'state', 'restore-last.json')
    if (content === null) rmSync(file)
    else writeFileSync(file, content)
    const refused = srv.run(['backup', '--kind', 'scheduled'])
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('итог прошлого восстановления пропал')
    expect(srv.backups()).toEqual([name])
    // Человек вернул картинки сам
    renameSync(join(root, '.averra-before-restore', 'site'), join(root, 'site'))
    rmSync(join(root, '.averra-before-restore'), { recursive: true })
    const after = srv.run(['backup'])
    expect(after.status, after.output).toBe(0)
  })

  it('внешняя база: сорвался restore-dump — прошлое восстановление остаётся незаконченным', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    // База уже из бэкапа, медиатеку подменить не успели
    expect(
      srv.run(['restore', name, '--yes'], { killSelfAfterOn: '--single-transaction' }).status,
    ).not.toBe(0)
    const [safety = ''] = readdirSync(join(srv.dir, 'backups')).filter((f) => f.endsWith('.dump'))
    const back = ['restore-dump', join(srv.dir, 'backups', safety), '--yes']
    for (const fakes of [{ restoreFailsInto: 'verify-container' }, { loadFails: true }]) {
      expect(srv.run(back, fakes).status).toBe(1)
      expect(srv.state('restore-last.json')).toMatchObject({
        kind: 'backup',
        result: 'in-progress',
        safetyDump: safety,
      })
      expect(srv.run(['backup']).status).toBe(1)
      expect(srv.backups()).toEqual([name])
    }
    expect(srv.run(back).status).toBe(0)
    expect(srv.migrations('ext')).toBe('17')
    expect(srv.run(['backup']).status).toBe(0)
  })

  it('внешняя база: сорвался повторный restore — прошлое восстановление остаётся незаконченным', () => {
    const srv = server({ external: true })
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    writeFileSync(join(srv.fake, 'db-ext'), '17\n')
    // База уже из бэкапа, медиатеку подменить не успели
    expect(
      srv.run(['restore', name, '--yes'], { killSelfAfterOn: '--single-transaction' }).status,
    ).not.toBe(0)
    const [safety = ''] = readdirSync(join(srv.dir, 'backups')).filter((f) => f.endsWith('.dump'))
    const unfinished = { kind: 'backup', result: 'in-progress', safetyDump: safety }
    expect(srv.state('restore-last.json')).toMatchObject(unfinished)
    // Повтор, после которого база та же, что до него (не менялась или вернулась), итог прошлого не
    // переписывает: в нём имя страховочного дампа
    const again = ['restore', name, '--yes']
    const failures = [
      { restoreFailsInto: 'verify-container' },
      { loadFails: true },
      // API не поднялся на базе бэкапа — база вернулась из страховочного дампа этой попытки
      { upFailsOnce: true },
    ]
    for (const fakes of failures) {
      const run = srv.run(again, fakes)
      expect(run.status, run.output).toBe(1)
      expect(srv.state('restore-last.json')).toMatchObject(unfinished)
      const backup = srv.run(['backup'])
      expect(backup.status).toBe(1)
      expect(backup.stderr).toContain(PROBLEM)
      expect(srv.backups()).toEqual([name])
    }
    // Повтор, который дошёл до конца, — выход из незаконченного
    const done = srv.run(again)
    expect(done.status, done.output).toBe(0)
    expect(srv.state('restore-last.json')).toMatchObject({ kind: 'backup', result: 'ok' })
    expect(srv.run(['backup']).status).toBe(0)
  })

  it('обычная неудача с возвратом прежних данных ничему не мешает', () => {
    const srv = server()
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    expect(srv.run(['restore', name, '--yes'], { upFailsOnce: true }).status).toBe(1)
    expect(srv.state('restore-last.json')).toMatchObject({ result: 'failed' })
    expect(srv.run(['backup']).status).toBe(0)
    expect(srv.run(['restore', '--rollback']).stderr).toContain('незаконченного восстановления нет')
  })
})

describe('итог восстановления не записывается (нет места, папка только для чтения)', () => {
  const NO_STATE = { writeFailsOn: 'mktemp .*/\\.state\\.' }
  const FILES = ['site/after-backup.jpg', 'site/original.jpg']

  /** Есть бэкап, а после него — новые данные: база на 17 миграциях и картинка */
  function changed(external: boolean) {
    const srv = server({ external })
    expect(srv.run(['backup']).status).toBe(0)
    const [name = ''] = srv.backups()
    writeFileSync(join(srv.fake, external ? 'db-ext' : 'db-averra'), '17\n')
    srv.putMedia('site/after-backup.jpg', 'новая')
    const db = () => srv.migrations(external ? 'ext' : 'averra')
    return { srv, name, db }
  }

  it.each([
    ['своя база', false, undefined],
    ['внешняя база', true, undefined],
    ['внешняя база, не записалось имя страховочного дампа', true, ' pg_dump -Fc'],
  ])('%s: восстановление останавливается, ничего не меняя', (_title, external, writeFailsFrom) => {
    const { srv, name, db } = changed(external)
    const run = srv.run(['restore', name, '--yes'], { ...NO_STATE, writeFailsFrom })
    expect(run.status, run.output).toBe(1)
    expect(run.output).toContain('Итог восстановления не записался')
    expect(db()).toBe('17')
    expect(srv.media()).toEqual(FILES)
    expect(srv.running()).toBe('0.6.0')
  })

  it.each([
    ['сразу', undefined],
    ['после страховочного дампа', ' pg_dump -Fc'],
  ])('restore-dump (%s): база не заменяется', (_when, writeFailsFrom) => {
    const { srv, db } = changed(true)
    const other = join(srv.dir, 'other.dump')
    writeFileSync(other, 'DUMP 12\n')
    const run = srv.run(['restore-dump', other, '--yes'], { ...NO_STATE, writeFailsFrom })
    expect(run.status, run.output).toBe(1)
    expect(db()).toBe('17')
    expect(srv.running()).toBe('0.6.0')
  })

  it('своя база: не записался последний итог — прежняя медиатека остаётся, где её найдёт откат', () => {
    const { srv, name, db } = changed(false)
    const run = srv.run(['restore', name, '--yes'], { ...NO_STATE, writeFailsFrom: ' up -d$' })
    expect(run.status, run.output).toBe(1)
    expect(run.stderr).toContain('averra.sh restore --rollback')
    expect(srv.running()).toBe('0.6.0')
    expect(srv.media()).toContain('.averra-before-restore/site/after-backup.jpg')
    expect(srv.run(['backup']).status).toBe(1)
    const back = srv.run(['restore', '--rollback'])
    expect(back.status, back.output).toBe(0)
    expect(db()).toBe('17')
    expect(srv.media()).toEqual(expect.arrayContaining(FILES))
  })

  it('внешняя база: не записался последний итог — восстановление закрывает --dismiss', () => {
    const { srv, name, db } = changed(true)
    const run = srv.run(['restore', name, '--yes'], { ...NO_STATE, writeFailsFrom: ' up -d$' })
    expect(run.status, run.output).toBe(1)
    expect(srv.media()).toContain('.averra-before-restore/site/after-backup.jpg')
    expect(srv.run(['backup']).status).toBe(1)
    expect(srv.run(['restore-dump', '--dismiss']).status).toBe(0)
    expect(db()).toBe('15')
    expect(srv.media()).toEqual(['site/original.jpg'])
    expect(srv.run(['backup']).status).toBe(0)
  })

  it('внешняя база: начало возврата не записалось — страховочный дамп не грузится', () => {
    const { srv, name, db } = changed(true)
    const run = srv.run(['restore', name, '--yes'], {
      ...NO_STATE,
      writeFailsFrom: ' up -d$',
      upFailsOnce: true,
    })
    expect(run.status, run.output).toBe(1)
    // База из бэкапа и медиатека из бэкапа: --dismiss судил бы верно, но нужны прежние
    expect(db()).toBe('15')
    expect(srv.running()).toBe('stopped')
    const [safety = ''] = readdirSync(join(srv.dir, 'backups')).filter((f) => f.endsWith('.dump'))
    const back = srv.run(['restore-dump', join(srv.dir, 'backups', safety), '--yes'])
    expect(back.status, back.output).toBe(0)
    expect(db()).toBe('17')
    expect(srv.media()).toEqual(expect.arrayContaining(FILES))
  })
})

it('незавершённое обновление исключает восстановление', () => {
  const srv = server({ external: true })
  expect(srv.run(['backup']).status).toBe(0)
  const [name = ''] = srv.backups()
  writeFileSync(join(srv.dir, '.update-run'), 'PHASE=backup\n')
  srv.clearCalls()
  for (const args of [
    ['restore', name],
    ['restore-dump', join(srv.dir, 'backups', name, 'db.dump')],
  ]) {
    const run = srv.run([...args, '--yes'])
    expect(run.status, run.output).toBe(1)
    expect(run.stderr).toContain('обновление не закончено')
  }
  expect(srv.calls().join('\n')).not.toContain('--single-transaction')
})

it('два журнала после обрыва: доведение обновления ждёт возврата базы и сохраняет оба дампа', () => {
  const srv = server({ external: true, env: S3 })
  expect(
    srv.run(['update', '--version', '0.7.0', '--yes'], { killOn: 'copy /backup' }).status,
  ).toBe(3)
  copyFileSync(script, join(srv.dir, 'averra.sh'))
  const safetyDump = 'before-restore-20200101-000000.dump'
  const mediaDump = 'before-restore-20200101-000001.dump'
  for (const name of [safetyDump, mediaDump])
    writeFileSync(join(srv.dir, 'backups', name), 'DUMP 17\n')
  writeFileSync(join(srv.fake, 'running'), 'stopped\n')
  writeFileSync(
    join(srv.dir, 'state', 'restore-last.json'),
    JSON.stringify({ result: 'in-progress', kind: 'backup', safetyDump, mediaDump }),
  )
  const run = srv.run(['update-resume'])
  expect(readdirSync(join(srv.dir, 'backups'))).toEqual(
    expect.arrayContaining([safetyDump, mediaDump]),
  )
  expect(run.status).toBe(3)
  expect(srv.running()).toBe('stopped')
  expect(srv.run(['status']).stdout).toContain(`backups/${mediaDump} --yes`)
  expect(srv.run(['restore-dump', join(srv.dir, 'backups', mediaDump), '--yes']).status).toBe(0)
  expect(srv.run(['update-resume']).status).toBe(0)
})
