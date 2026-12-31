import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { script } from './averra-server'
import { bash, posix, tempDir } from './bash'

// Отдельные функции deploy/averra.sh, без остального скрипта

const shellFunction = (name: string) =>
  new RegExp(`^${name}\\(\\) \\{[\\s\\S]*?^\\}`, 'm').exec(readFileSync(script, 'utf8'))?.[0]

const kvSet = shellFunction('kv_set')

/** kv_set внутри if — там set -e не действует, как и в части вызовов скрипта */
function setValue(file: string, stubs = '') {
  return spawnSync(
    bash,
    [
      '-c',
      `set -euo pipefail\n${kvSet}\n${stubs}\nif kv_set "$1" KEY new; then echo ok; else echo failed; fi`,
      'bash',
      posix(file),
    ],
    { encoding: 'utf8' },
  )
}

describe('запись .env', () => {
  const before = 'FIRST=1\nKEY=old\nSECRET=значение\n'

  it('меняет одно значение, остальные строки как есть; нет файла — создаёт', () => {
    const dir = tempDir('averra-env')
    const file = join(dir, '.env')
    writeFileSync(file, before)
    expect(setValue(file).stdout).toBe('ok\n')
    expect(readFileSync(file, 'utf8')).toBe('FIRST=1\nSECRET=значение\nKEY=new\n')
    // Единственная строка файла — та, что меняется
    writeFileSync(file, 'KEY=old\n')
    expect(setValue(file).stdout).toBe('ok\n')
    expect(readFileSync(file, 'utf8')).toBe('KEY=new\n')
    expect(setValue(join(dir, 'new')).stdout).toBe('ok\n')
    expect(readFileSync(join(dir, 'new'), 'utf8')).toBe('KEY=new\n')
  })

  it.each([
    // grep сообщает об ошибке записи кодом 2, printf — ненулевым кодом
    ['копирование строк', 'grep() { command grep "$@" | head -n 1; return 2; }'],
    ['новое значение', 'printf() { [[ "$1" != *=* ]] || return 1; command printf "$@"; }'],
    ['подмена файла', 'mv() { return 1; }'],
  ])('не записалось (%s) — прежний файл цел, временного не осталось', (_what, stubs) => {
    const dir = tempDir('averra-env')
    const file = join(dir, '.env')
    writeFileSync(file, before)
    const run = setValue(file, stubs)
    expect(run.stdout, run.stderr).toBe('failed\n')
    expect(run.stderr).toContain('не записался')
    expect(readFileSync(file, 'utf8')).toBe(before)
    expect(readdirSync(dir)).toEqual(['.env'])
  })
})

describe('клиент внешней базы', () => {
  it('негодный адрес в .env — подсказка с настоящей папкой установки', () => {
    const run = spawnSync(
      bash,
      [
        '-c',
        `db_client_env() { return 1; }\n${shellFunction('pg_client')}\nAVERRA_DIR=/opt/averra\npg_client psql`,
      ],
      { encoding: 'utf8' },
    )
    expect(run.status).toBe(97)
    expect(run.stderr).toContain('sudo bash install.sh --dir /opt/averra --env-only --external-db')
  })
})

it('путь к сертификату при разборе адреса совпадает с точкой монтирования', () => {
  const run = spawnSync(
    bash,
    [
      '-c',
      `
    set -e
    DB_CA_MOUNT=/run/test-db
    pct_decode() { printf '%s' "$1"; }
    ${shellFunction('db_url_parse')}
    db_url_parse 'postgres://user:pass@db:5432/site' ca.pem
    db_url_parse "$DBU_URL"
    echo "$DBU_CA"
  `,
    ],
    { encoding: 'utf8' },
  )
  expect(run.stdout.trim(), run.stderr).toBe('ca.pem')
})
