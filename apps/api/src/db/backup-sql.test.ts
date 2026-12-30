import { readdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { learnAudioFileKey, mediaKey } from '../media/storage'

// Запросы deploy/averra.sh и install.sh к базе установки. Подделка docker в тестах deploy SQL не
// выполняет — здесь он идёт на настоящей PostgreSQL (PGlite) после всех миграций: разошлись бы имена
// файлов с API, каждый бэкап считал бы медиатеку потерянной, а настоящую потерю не заметил бы

const read = (name: string) =>
  readFileSync(new URL(`../../../../deploy/${name}`, import.meta.url), 'utf8')

/** Значение переменной с запросом: NAME="…" или NAME='…' */
function sqlOf(text: string, name: string) {
  const match = new RegExp(`^${name}=(["'])(.*)\\1$`, 'm').exec(text)
  if (!match?.[2]) throw new Error(`нет запроса ${name}`)
  return match[2]
}

const averra = read('averra.sh')
const folder = new URL('../../drizzle/', import.meta.url)
const SITE = '0b3f2c4e-1d2a-4c5b-8e9f-0a1b2c3d4e5f'
const LATER = '00000000-0000-4000-8000-000000000001'
const MEDIA = '1b3f2c4e-1d2a-4c5b-8e9f-0a1b2c3d4e5f'
const HASH = 'a'.repeat(64)
let client: PGlite

beforeAll(async () => {
  client = new PGlite()
  for (const name of readdirSync(folder)
    .filter((file) => file.endsWith('.sql'))
    .sort()) {
    const sql = readFileSync(new URL(name, folder), 'utf8')
    for (const statement of sql.split('--> statement-breakpoint')) await client.exec(statement)
  }
  await client.exec(`
    INSERT INTO sites (id, name, theme, created_at) VALUES
      ('${LATER}', 'Второй', '{}', '2026-02-01'), ('${SITE}', 'Первый', '{}', '2026-01-01');
    INSERT INTO media (id, site_id, original_name, mime_type, width, height, size, variants, original_file)
      VALUES ('${MEDIA}', '${SITE}', 'Фото', 'image/jpeg', 10, 10, 10,
        '[{"file":"480.avif"},{"file":"480.webp"}]', 'original.jpg');
    INSERT INTO learn_audio (site_id, key, phrase_hash, voice, language, speed, text, file, mime_type, duration_ms, bytes)
      VALUES ('${SITE}', '${HASH}', 'h', 'af_heart', 'en', 1, 'Hi', '${learnAudioFileKey(SITE, HASH, 'audio/ogg')}', 'audio/ogg', 1, 1);
  `)
})
afterAll(async () => client?.close())

async function column(sql: string) {
  const { rows } = await client.query<unknown[]>(sql, [], { rowMode: 'array' })
  return rows.map(([value]) => value)
}

it('файлы, которых требует база, — теми же путями, что пишет API: варианты и оригинал, озвучка', async () => {
  const files = await column(sqlOf(averra, 'MEDIA_FILES_SQL'))
  expect(files.sort()).toEqual(
    ['480.avif', '480.webp', 'original.jpg'].map((file) => `media/${mediaKey(SITE, MEDIA, file)}`),
  )
  expect(await column(sqlOf(averra, 'AUDIO_FILES_SQL'))).toEqual([
    `media/${learnAudioFileKey(SITE, HASH, 'audio/ogg')}`,
  ])
})

it('сайт установки — созданный первым, одним запросом в averra.sh и install.sh', async () => {
  const sql = sqlOf(averra, 'INSTALLATION_SQL')
  expect(sqlOf(read('install.sh'), 'INSTALLATION_SQL')).toBe(sql)
  expect(await column(sql)).toEqual([SITE])
})
