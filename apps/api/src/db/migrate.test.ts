import { readdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, describe, expect, it } from 'vitest'

// Проверяем SQL миграций на базе со старыми данными: migrateDb применил бы всё разом
// на пустую базу, и перенос данных остался бы непроверенным
async function applyMigration(client: PGlite, name: string) {
  const sql = readFileSync(new URL(`../../drizzle/${name}.sql`, import.meta.url), 'utf8')
  for (const statement of sql.split('--> statement-breakpoint')) await client.exec(statement)
}

let client: PGlite | undefined
afterEach(async () => {
  await client?.close()
})

describe('миграция 0001_page_published_title', () => {
  it('считает текущий заголовок уже опубликованных страниц опубликованным', async () => {
    client = new PGlite()
    await applyMigration(client, '0000_init')
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('00000000-0000-4000-8000-000000000001', 'Сайт', '{}');
      INSERT INTO pages (site_id, slug, title, draft, published) VALUES
        ('00000000-0000-4000-8000-000000000001', 'index', 'На сайте', '{"blocks":[]}', '{"blocks":[]}'),
        ('00000000-0000-4000-8000-000000000001', 'draft', 'Черновик', '{"blocks":[]}', NULL);
    `)

    await applyMigration(client, '0001_page_published_title')

    const { rows } = await client.query<{ slug: string; published_title: string | null }>(
      'SELECT slug, published_title FROM pages ORDER BY slug',
    )
    expect(rows).toEqual([
      { slug: 'draft', published_title: null },
      { slug: 'index', published_title: 'На сайте' },
    ])
  })
})

describe('миграция 0002_page_published_with_title', () => {
  const siteId = '00000000-0000-4000-8000-000000000001'

  it('дозаполняет заголовок опубликованных страниц и запрещает публикацию без него', async () => {
    client = new PGlite()
    await applyMigration(client, '0000_init')
    await applyMigration(client, '0001_page_published_title')
    // Такую строку могла оставить 0001 без переноса данных или ручная правка
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO pages (site_id, slug, title, draft, published) VALUES
        ('${siteId}', 'index', 'На сайте', '{"blocks":[]}', '{"blocks":[]}');
    `)

    await applyMigration(client, '0002_page_published_with_title')

    const { rows } = await client.query<{ published_title: string | null }>(
      'SELECT published_title FROM pages',
    )
    expect(rows).toEqual([{ published_title: 'На сайте' }])
    await expect(client.exec(`UPDATE pages SET published_title = NULL`)).rejects.toThrow(
      /pages_published_with_title/,
    )
    await expect(
      client.exec(`
        INSERT INTO pages (site_id, slug, title, draft, published_title)
        VALUES ('${siteId}', 'half', 'Без содержимого', '{"blocks":[]}', 'Заголовок');
      `),
    ).rejects.toThrow(/pages_published_with_title/)
  })

  it('заголовок без опубликованного содержимого сбрасывает, а не падает на проверке', async () => {
    client = new PGlite()
    await applyMigration(client, '0000_init')
    await applyMigration(client, '0001_page_published_title')
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO pages (site_id, slug, title, draft, published, published_title) VALUES
        ('${siteId}', 'half', 'Черновик', '{"blocks":[]}', NULL, 'Осталось от правки');
    `)

    await applyMigration(client, '0002_page_published_with_title')

    const { rows } = await client.query<{ published_title: string | null }>(
      'SELECT published_title FROM pages',
    )
    expect(rows).toEqual([{ published_title: null }])
  })
})

describe('миграция 0003_auth', () => {
  const siteId = '00000000-0000-4000-8000-000000000001'

  it('ложится на базу с контентом и держит роли проверками в базе', async () => {
    client = new PGlite()
    for (const name of [
      '0000_init',
      '0001_page_published_title',
      '0002_page_published_with_title',
    ]) {
      await applyMigration(client, name)
    }
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO pages (site_id, slug, title, draft) VALUES ('${siteId}', 'index', 'Главная', '{"blocks":[]}');
    `)

    await applyMigration(client, '0003_auth')

    const { rows } = await client.query<{ slug: string }>('SELECT slug FROM pages')
    expect(rows).toEqual([{ slug: 'index' }])
    const { rows: users } = await client.query<{ id: string; role: string }>(
      `INSERT INTO users (name, email) VALUES ('Новый', 'new@example.test') RETURNING id, role`,
    )
    // Роль по умолчанию — участник без доступа: владельцем делают явно
    expect(users[0]?.role).toBe('member')
    await expect(client.exec(`UPDATE users SET role = 'admin'`)).rejects.toThrow(/users_role_valid/)
    await expect(
      client.exec(
        `INSERT INTO site_members (site_id, user_id, role) VALUES ('${siteId}', '${users[0]?.id}', 'owner')`,
      ),
    ).rejects.toThrow(/site_members_role_valid/)
    await expect(
      client.exec(`INSERT INTO users (name, email) VALUES ('Дубль', 'new@example.test')`),
    ).rejects.toThrow(/users_email_unique/)
  })
})

describe('миграция 0004_page_revisions', () => {
  const siteId = '00000000-0000-4000-8000-000000000001'

  it('даёт опубликованным страницам версию 1, неопубликованные не трогает', async () => {
    client = new PGlite()
    for (const name of [
      '0000_init',
      '0001_page_published_title',
      '0002_page_published_with_title',
      '0003_auth',
    ]) {
      await applyMigration(client, name)
    }
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO pages (site_id, slug, title, draft, published, published_title, published_at) VALUES
        ('${siteId}', 'index', 'Черновой', '{"blocks":[{"id":"a"}]}', '{"blocks":[]}', 'На сайте', '2026-10-01T10:00:00Z'),
        ('${siteId}', 'draft', 'Черновик', '{"blocks":[]}', NULL, NULL, NULL);
    `)

    await applyMigration(client, '0004_page_revisions')

    const { rows } = await client.query<Record<string, unknown>>(`
      SELECT p.slug, r.site_id, r.version, r.title, r.content, r.published_by, r.published_by_token,
        r.published_at = p.published_at AS same_time
      FROM page_revisions r JOIN pages p ON p.id = r.page_id
    `)
    expect(rows).toEqual([
      {
        slug: 'index',
        site_id: siteId,
        version: 1,
        title: 'На сайте',
        content: { blocks: [] },
        published_by: null,
        published_by_token: null,
        same_time: true,
      },
    ])

    const { rows: page } = await client.query<{ id: string }>(
      `SELECT id FROM pages WHERE slug = 'index'`,
    )
    const pageId = page[0]?.id
    const insert = (version: number) => `
      INSERT INTO page_revisions (site_id, page_id, version, title, content)
      VALUES ('${siteId}', '${pageId}', ${version}, 'Т', '{"blocks":[]}')`
    await expect(client.exec(insert(1))).rejects.toThrow(/page_revisions_page_version_unique/)
    await expect(client.exec(insert(0))).rejects.toThrow(/page_revisions_version_positive/)

    // Автор версии — человек или токен, но не оба сразу
    const { rows: authors } = await client.query<{ user_id: string; token_id: string }>(`
      WITH u AS (INSERT INTO users (name, email) VALUES ('Автор', 'a@example.test') RETURNING id)
      INSERT INTO api_tokens (site_id, name, token_hash, created_by)
      SELECT '${siteId}', 'mcp', 'hash', id FROM u RETURNING created_by AS user_id, id AS token_id
    `)
    const author = authors[0]
    await expect(
      client.exec(`
        INSERT INTO page_revisions (site_id, page_id, version, title, content, published_by, published_by_token)
        VALUES ('${siteId}', '${pageId}', 2, 'Т', '{"blocks":[]}', '${author?.user_id}', '${author?.token_id}')`),
    ).rejects.toThrow(/page_revisions_one_author/)

    // Удаление страницы уносит её историю
    await client.exec(`DELETE FROM pages WHERE id = '${pageId}'`)
    const { rows: left } = await client.query('SELECT id FROM page_revisions')
    expect(left).toEqual([])
  })

  it('опубликованной странице без даты публикации ставит время её последней правки', async () => {
    client = new PGlite()
    for (const name of [
      '0000_init',
      '0001_page_published_title',
      '0002_page_published_with_title',
      '0003_auth',
    ]) {
      await applyMigration(client, name)
    }
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO pages (site_id, slug, title, draft, published, published_title, published_at, updated_at) VALUES
        ('${siteId}', 'index', 'Т', '{"blocks":[]}', '{"blocks":[]}', 'Т', NULL, '2026-09-01T08:00:00Z');
    `)

    await applyMigration(client, '0004_page_revisions')

    const { rows } = await client.query<{ published_at: Date }>(
      'SELECT published_at FROM page_revisions',
    )
    expect(rows.map((row) => row.published_at.toISOString())).toEqual(['2026-09-01T08:00:00.000Z'])
  })
})

describe('миграция 0005_media', () => {
  const siteId = '00000000-0000-4000-8000-000000000001'

  it('ложится на базу с контентом и держит тип и размеры проверками', async () => {
    client = new PGlite()
    for (const name of [
      '0000_init',
      '0001_page_published_title',
      '0002_page_published_with_title',
      '0003_auth',
      '0004_page_revisions',
    ]) {
      await applyMigration(client, name)
    }
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO pages (site_id, slug, title, draft) VALUES ('${siteId}', 'index', 'Главная', '{"blocks":[]}');
    `)

    await applyMigration(client, '0005_media')

    const insert = (values: { mime?: string; width?: number }) => `
      INSERT INTO media (site_id, original_name, mime_type, width, height, size, variants, original_file)
      VALUES ('${siteId}', 'a.jpg', '${values.mime ?? 'image/jpeg'}', ${values.width ?? 100}, 50, 1000, '[]', 'original.jpg')`
    await client.exec(insert({}))
    await expect(client.exec(insert({ mime: 'image/svg+xml' }))).rejects.toThrow(
      /media_mime_type_valid/,
    )
    await expect(client.exec(insert({ width: 0 }))).rejects.toThrow(/media_size_positive/)

    // Автор — человек или токен, но не оба сразу
    const { rows: users } = await client.query<{ id: string }>(
      `INSERT INTO users (name, email) VALUES ('Автор', 'author@example.test') RETURNING id`,
    )
    const { rows: tokens } = await client.query<{ id: string }>(
      `INSERT INTO api_tokens (site_id, name, token_hash) VALUES ('${siteId}', 'mcp', 'hash') RETURNING id`,
    )
    await expect(
      client.exec(`
        INSERT INTO media (site_id, original_name, mime_type, width, height, size, variants, original_file, uploaded_by, uploaded_by_token)
        VALUES ('${siteId}', 'b.jpg', 'image/jpeg', 10, 10, 10, '[]', 'original.jpg', '${users[0]?.id}', '${tokens[0]?.id}')`),
    ).rejects.toThrow(/media_one_author/)

    // Удаление сайта уносит его медиатеку
    await client.exec(`DELETE FROM sites WHERE id = '${siteId}'`)
    const { rows } = await client.query('SELECT id FROM media')
    expect(rows).toEqual([])
  })
})

describe('миграция 0006_mail_outbox', () => {
  it('держит статус, попытки и время отправки; письма сайта уходят вместе с ним', async () => {
    client = new PGlite()
    for (const name of [
      '0000_init',
      '0001_page_published_title',
      '0002_page_published_with_title',
      '0003_auth',
      '0004_page_revisions',
      '0005_media',
      '0006_mail_outbox',
    ]) {
      await applyMigration(client, name)
    }
    const siteId = '00000000-0000-4000-8000-000000000001'
    await client.exec(`INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}')`)

    const insert = (values: string) => `
      INSERT INTO mail_outbox (site_id, template, data, recipient, status, attempts, sent_at)
      VALUES (${values})`
    await client.exec(insert(`'${siteId}', 'mail-test', '{}', 'a@b.ru', 'pending', 0, NULL`))
    await client.exec(insert(`NULL, 'mail-test', '{}', 'a@b.ru', 'sent', 1, now()`))
    await expect(
      client.exec(insert(`NULL, 'mail-test', '{}', 'a@b.ru', 'queued', 0, NULL`)),
    ).rejects.toThrow(/mail_outbox_status_valid/)
    await expect(
      client.exec(insert(`NULL, 'mail-test', '{}', 'a@b.ru', 'pending', -1, NULL`)),
    ).rejects.toThrow(/mail_outbox_attempts_valid/)
    // Отправленное знает, когда ушло, а ждущее не притворяется отправленным
    await expect(
      client.exec(insert(`NULL, 'mail-test', '{}', 'a@b.ru', 'sent', 1, NULL`)),
    ).rejects.toThrow(/mail_outbox_sent_at_valid/)
    await expect(
      client.exec(insert(`NULL, 'mail-test', '{}', 'a@b.ru', 'pending', 0, now()`)),
    ).rejects.toThrow(/mail_outbox_sent_at_valid/)

    await client.exec(`DELETE FROM sites WHERE id = '${siteId}'`)
    const { rows } = await client.query<{ site_id: string | null }>(
      'SELECT site_id FROM mail_outbox',
    )
    expect(rows).toEqual([{ site_id: null }])
  })
})

describe('миграция 0007_mail_outbox_data_lifetime', () => {
  it('стирает данные отправленных писем и писем со ссылкой и держит это проверкой', async () => {
    client = new PGlite()
    for (const name of [
      '0000_init',
      '0001_page_published_title',
      '0002_page_published_with_title',
      '0003_auth',
      '0004_page_revisions',
      '0005_media',
      '0006_mail_outbox',
    ]) {
      await applyMigration(client, name)
    }
    const insert = (template: string, status: string, sentAt = 'NULL') => `
      INSERT INTO mail_outbox (template, data, recipient, status, sent_at)
      VALUES ('${template}', '{"url":"https://admin.example.ru/reset?token=SECRET"}', 'a@b.ru', '${status}', ${sentAt})`
    await client.exec(insert('mail-test', 'pending'))
    await client.exec(insert('mail-test', 'sent', 'now()'))
    await client.exec(insert('mail-test', 'failed'))
    await client.exec(insert('password-reset', 'failed'))

    await applyMigration(client, '0007_mail_outbox_data_lifetime')

    const { rows } = await client.query<{ template: string; status: string; has_data: boolean }>(
      'SELECT template, status, data IS NOT NULL AS has_data FROM mail_outbox ORDER BY template, status',
    )
    expect(rows).toEqual([
      // Неотправленное письмо без секрета хранит данные: его можно повторить
      { template: 'mail-test', status: 'failed', has_data: true },
      { template: 'mail-test', status: 'pending', has_data: true },
      { template: 'mail-test', status: 'sent', has_data: false },
      { template: 'password-reset', status: 'failed', has_data: false },
    ])
    // Отправленное письмо с данными и ждущее без данных база не примет
    await expect(client.exec(insert('mail-test', 'sent', 'now()'))).rejects.toThrow(
      /mail_outbox_data_lifetime/,
    )
    await expect(
      client.exec(
        `INSERT INTO mail_outbox (template, data, recipient, status) VALUES ('mail-test', NULL, 'a@b.ru', 'pending')`,
      ),
    ).rejects.toThrow(/mail_outbox_data_lifetime/)
  })
})

describe('миграция 0008_user_invitations', () => {
  it('держит роль, почту, срок и один исход; открытое приглашение адреса на сайт одно', async () => {
    client = new PGlite()
    for (const name of [
      '0000_init',
      '0001_page_published_title',
      '0002_page_published_with_title',
      '0003_auth',
      '0004_page_revisions',
      '0005_media',
      '0006_mail_outbox',
      '0007_mail_outbox_data_lifetime',
      '0008_user_invitations',
    ]) {
      await applyMigration(client, name)
    }
    const siteId = '00000000-0000-4000-8000-000000000001'
    await client.exec(`INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}')`)

    const insert = (values: string) => `
      INSERT INTO user_invitations (site_id, email, role, token_hash, expires_at, accepted_at, revoked_at)
      VALUES ('${siteId}', ${values})`
    const week = `now() + interval '7 days'`
    await client.exec(insert(`'a@b.ru', 'client', 'h1', ${week}, NULL, NULL`))
    await expect(
      client.exec(insert(`'c@b.ru', 'owner', 'h', ${week}, NULL, NULL`)),
    ).rejects.toThrow(/user_invitations_role_valid/)
    await expect(
      client.exec(insert(`'C@b.ru', 'client', 'h', ${week}, NULL, NULL`)),
    ).rejects.toThrow(/user_invitations_email_lower/)
    await expect(
      client.exec(insert(`'d@b.ru', 'client', 'h', now() - interval '1 day', NULL, NULL`)),
    ).rejects.toThrow(/user_invitations_expires_valid/)
    await expect(
      client.exec(insert(`'e@b.ru', 'editor', 'h', ${week}, now(), now()`)),
    ).rejects.toThrow(/user_invitations_one_outcome/)
    // Второе открытое приглашение того же адреса — нет; принятое или отозванное рядом — можно
    await expect(
      client.exec(insert(`'a@b.ru', 'editor', 'h2', ${week}, NULL, NULL`)),
    ).rejects.toThrow(/user_invitations_open_unique/)
    await client.exec(insert(`'a@b.ru', 'editor', 'h3', ${week}, NULL, now()`))
    await client.exec(insert(`'a@b.ru', 'editor', 'h4', ${week}, now(), NULL`))

    await client.exec(`DELETE FROM sites WHERE id = '${siteId}'`)
    const { rows } = await client.query('SELECT id FROM user_invitations')
    expect(rows).toEqual([])
  })
})

describe('миграция 0009_mail_settings', () => {
  const migrations = [
    '0000_init',
    '0001_page_published_title',
    '0002_page_published_with_title',
    '0003_auth',
    '0004_page_revisions',
    '0005_media',
    '0006_mail_outbox',
    '0007_mail_outbox_data_lifetime',
    '0008_user_invitations',
    '0009_mail_settings',
  ]
  // Запись в формате aesGcmSecretBox: v1.<версия ключа>.<iv>.<тег>.<шифротекст>
  const sealed = `v1.0123456789abcdef.${'A'.repeat(16)}.${'B'.repeat(22)}.Q0lQSEVS`

  const insert = (values: { port?: number; security?: string; password?: string; site?: string }) =>
    `INSERT INTO mail_settings (site_id, host, port, security, username, password_encrypted, from_address, from_name)
     VALUES (${values.site ? `'${values.site}'` : 'NULL'}, 'smtp.example.ru', ${values.port ?? 465},
       '${values.security ?? 'tls'}', 'noreply@example.ru', '${values.password ?? sealed}',
       'noreply@example.ru', 'Averra CMS')`

  it('пускает только 465 с TLS и 587 со STARTTLS и только зашифрованный пароль', async () => {
    client = new PGlite()
    for (const name of migrations) await applyMigration(client, name)

    await client.exec(insert({ port: 587, security: 'starttls' }))
    await client.exec('DELETE FROM mail_settings')
    for (const [port, security] of [
      [465, 'starttls'],
      [587, 'tls'],
      [25, 'starttls'],
      [2525, 'tls'],
      [465, 'none'],
    ] as const) {
      await expect(client.exec(insert({ port, security })), `${port} ${security}`).rejects.toThrow(
        /mail_settings_mode_valid/,
      )
    }
    for (const password of [
      'smtp-secret-password',
      'v1.plain-text-password',
      `v2${sealed.slice(2)}`,
      `${sealed} `,
      '',
    ]) {
      await expect(client.exec(insert({ password })), password).rejects.toThrow(
        /mail_settings_password_sealed/,
      )
    }
  })

  it('строка на всю установку одна; на сайт — потом, тоже не больше одной', async () => {
    client = new PGlite()
    for (const name of migrations) await applyMigration(client, name)
    const siteId = '00000000-0000-4000-8000-000000000001'
    await client.exec(`INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}')`)

    await client.exec(insert({}))
    await expect(client.exec(insert({}))).rejects.toThrow(/mail_settings_site_unique/)
    await client.exec(insert({ site: siteId }))
    await expect(client.exec(insert({ site: siteId }))).rejects.toThrow(/mail_settings_site_unique/)

    // Удалили сайт — его настройки ушли с ним, настройки установки остались
    await client.exec(`DELETE FROM sites WHERE id = '${siteId}'`)
    const { rows } = await client.query('SELECT site_id FROM mail_settings')
    expect(rows).toEqual([{ site_id: null }])
  })
})

describe('миграция 0012_outbox_recipient_key', () => {
  it('дозаполняет ключ ящика у старых писем: нижний регистр и без метки «+»', async () => {
    client = new PGlite()
    for (const name of [
      '0000_init',
      '0001_page_published_title',
      '0002_page_published_with_title',
      '0003_auth',
      '0004_page_revisions',
      '0005_media',
      '0006_mail_outbox',
      '0007_mail_outbox_data_lifetime',
      '0008_user_invitations',
      '0009_mail_settings',
      '0010_leads',
      '0011_outbox_lead_link',
    ]) {
      await applyMigration(client, name)
    }
    for (const recipient of ['Vasya+spam@Example.RU', 'anna@example.ru', 'a+b+c@mail.ru']) {
      await client.exec(
        `INSERT INTO mail_outbox (template, data, recipient) VALUES ('mail-test', '{}', '${recipient}')`,
      )
    }

    await applyMigration(client, '0012_outbox_recipient_key')

    const { rows } = await client.query<{ recipient: string; recipient_key: string }>(
      'SELECT recipient, recipient_key FROM mail_outbox ORDER BY recipient',
    )
    expect(rows).toEqual([
      { recipient: 'Vasya+spam@Example.RU', recipient_key: 'vasya@example.ru' },
      { recipient: 'a+b+c@mail.ru', recipient_key: 'a@mail.ru' },
      { recipient: 'anna@example.ru', recipient_key: 'anna@example.ru' },
    ])
  })
})

describe('миграция 0013_lead_data_bytes', () => {
  it('дозаполняет размер данных у старых заявок', async () => {
    client = new PGlite()
    for (const name of [
      '0000_init',
      '0001_page_published_title',
      '0002_page_published_with_title',
      '0003_auth',
      '0004_page_revisions',
      '0005_media',
      '0006_mail_outbox',
      '0007_mail_outbox_data_lifetime',
      '0008_user_invitations',
      '0009_mail_settings',
      '0010_leads',
      '0011_outbox_lead_link',
      '0012_outbox_recipient_key',
    ]) {
      await applyMigration(client, name)
    }
    const siteId = '00000000-0000-4000-8000-000000000013'
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO leads (site_id, page_slug, block_id, form_title, data, consent_text, consent_policy_url, consented_at)
      VALUES ('${siteId}', 'index', 'lead', 'Форма', '[{"name":"name","label":"Имя","type":"name","value":"Анна"}]', 'Согласен', '/privacy', now());
    `)

    await applyMigration(client, '0013_lead_data_bytes')

    const { rows } = await client.query<{ data_bytes: number; expected: number }>(
      'SELECT data_bytes, octet_length(data::text) AS expected FROM leads',
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]?.data_bytes).toBeGreaterThan(40)
    expect(rows[0]?.data_bytes).toBe(rows[0]?.expected)
  })
})

describe('миграция 0016_notifications', () => {
  it('переносит адреса уведомлений о заявках в получателей «Новой заявки», колонку не трогает', async () => {
    client = new PGlite()
    const before = readdirSync(new URL('../../drizzle', import.meta.url))
      .filter((name) => name.endsWith('.sql') && name < '0016')
      .map((name) => name.replace(/\.sql$/, ''))
      .sort()
    for (const name of before) await applyMigration(client, name)
    const withRecipients = '00000000-0000-4000-8000-000000000016'
    const withoutRecipients = '00000000-0000-4000-8000-000000000017'
    await client.exec(`
      INSERT INTO sites (id, name, theme, lead_recipients) VALUES
        ('${withRecipients}', 'С адресами', '{}', '["boss@example.ru", "Manager@Example.ru"]'),
        ('${withoutRecipients}', 'Без адресов', '{}', '[]');
    `)

    await applyMigration(client, '0016_notifications')

    const { rows } = await client.query<{ site_id: string; address: string; events: string[] }>(
      `SELECT site_id, address, events FROM notification_recipients
       WHERE channel = 'email' ORDER BY address`,
    )
    expect(rows).toEqual([
      { site_id: withRecipients, address: 'boss@example.ru', events: ['lead.new'] },
      { site_id: withRecipients, address: 'manager@example.ru', events: ['lead.new'] },
    ])
    // Прежняя версия API читает колонку при откате: она на месте и с теми же адресами
    const { rows: sites } = await client.query<{ lead_recipients: string[] }>(
      `SELECT lead_recipients FROM sites WHERE id = '${withRecipients}'`,
    )
    expect(sites[0]?.lead_recipients).toEqual(['boss@example.ru', 'Manager@Example.ru'])
  })
})

describe('миграция 0023_token_rights', () => {
  it('старым токенам оставляет публикацию и удаление, право на черновики блоков — как было; новым по умолчанию — нет', async () => {
    client = new PGlite()
    const before = readdirSync(new URL('../../drizzle', import.meta.url))
      .filter((name) => name.endsWith('.sql') && name < '0023')
      .map((name) => name.replace(/\.sql$/, ''))
      .sort()
    for (const name of before) await applyMigration(client, name)
    const siteId = '00000000-0000-4000-8000-000000000023'
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO api_tokens (site_id, name, token_hash, blocks_draft) VALUES
        ('${siteId}', 'старый', 'a', false),
        ('${siteId}', 'старый с блоками', 'b', true);
    `)

    await applyMigration(client, '0023_token_rights')

    // Прежняя версия API вставляет токен без новых колонок: он получает DEFAULT
    await client.exec(
      `INSERT INTO api_tokens (site_id, name, token_hash) VALUES ('${siteId}', 'после отката', 'c')`,
    )
    const { rows } = await client.query<{
      name: string
      blocks_draft: boolean
      can_publish: boolean
      can_delete: boolean
    }>('SELECT name, blocks_draft, can_publish, can_delete FROM api_tokens ORDER BY token_hash')
    expect(rows).toEqual([
      { name: 'старый', blocks_draft: false, can_publish: true, can_delete: true },
      { name: 'старый с блоками', blocks_draft: true, can_publish: true, can_delete: true },
      { name: 'после отката', blocks_draft: false, can_publish: false, can_delete: false },
    ])
  })
})

describe('миграция 0029_service_events_monitoring', () => {
  it('подписанным на служебные события добавляет события доступности, остальных не трогает', async () => {
    client = new PGlite()
    const before = readdirSync(new URL('../../drizzle', import.meta.url))
      .filter((name) => name.endsWith('.sql') && name < '0029')
      .map((name) => name.replace(/\.sql$/, ''))
      .sort()
    for (const name of before) await applyMigration(client, name)
    const siteId = '00000000-0000-4000-8000-000000000029'
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO notification_recipients (site_id, channel, address, events) VALUES
        (NULL, 'email', 'studio@example.ru', '["backup.failed", "site.down"]'),
        (NULL, 'telegram', '42', '[]'),
        ('${siteId}', 'email', 'boss@example.ru', '["lead.new"]');
    `)

    await applyMigration(client, '0029_service_events_monitoring')

    const { rows } = await client.query<{ address: string; events: string[] }>(
      'SELECT address, events FROM notification_recipients ORDER BY address',
    )
    expect(rows).toEqual([
      { address: '42', events: [] },
      { address: 'boss@example.ru', events: ['lead.new'] },
      {
        address: 'studio@example.ru',
        events: ['backup.failed', 'site.down', 'certificate.expiring', 'certificate.invalid'],
      },
    ])
  })
})

describe('миграция 0030_token_design_draft', () => {
  it('старые токены и вставки после отката не получают новое право, остальные права сохранены', async () => {
    client = new PGlite()
    const before = readdirSync(new URL('../../drizzle', import.meta.url))
      .filter((name) => name.endsWith('.sql') && name < '0030')
      .map((name) => name.replace(/\.sql$/, ''))
      .sort()
    for (const name of before) await applyMigration(client, name)
    const siteId = '00000000-0000-4000-8000-000000000030'
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO api_tokens (site_id, name, token_hash, blocks_draft, can_publish, can_delete)
        VALUES ('${siteId}', 'старый', 'a', true, true, true);
    `)
    await applyMigration(client, '0030_token_design_draft')
    // После отката прежняя версия не знает колонки: безопасный DEFAULT действует и для неё
    await client.exec(`
      INSERT INTO api_tokens (site_id, name, token_hash)
        VALUES ('${siteId}', 'после отката', 'b');
    `)
    const { rows } = await client.query<{
      name: string
      blocks_draft: boolean
      design_draft: boolean
      can_publish: boolean
      can_delete: boolean
    }>(
      'SELECT name, blocks_draft, design_draft, can_publish, can_delete FROM api_tokens ORDER BY token_hash',
    )
    expect(rows).toEqual([
      {
        name: 'старый',
        blocks_draft: true,
        design_draft: false,
        can_publish: true,
        can_delete: true,
      },
      {
        name: 'после отката',
        blocks_draft: false,
        design_draft: false,
        can_publish: false,
        can_delete: false,
      },
    ])
  })
})

describe('миграция 0043_sessions_forget_ip', () => {
  it('стирает IP в сессиях админки и учеников, остальное в сессиях не трогает', async () => {
    client = new PGlite()
    const before = readdirSync(new URL('../../drizzle', import.meta.url))
      .filter((name) => name.endsWith('.sql') && name < '0043')
      .map((name) => name.replace(/\.sql$/, ''))
      .sort()
    for (const name of before) await applyMigration(client, name)
    const siteId = '00000000-0000-4000-8000-000000000043'
    const userId = '00000000-0000-4000-8000-000000000143'
    const studentId = '00000000-0000-4000-8000-000000000243'
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO users (id, name, email) VALUES ('${userId}', 'Анна', 'anna@example.ru');
      INSERT INTO sessions (token, expires_at, ip_address, user_agent, user_id)
        VALUES ('admin-token', now() + interval '1 day', '203.0.113.7', 'Firefox', '${userId}');
      INSERT INTO learn_students
          (id, site_id, email, name, consent_at, consent_text, consent_policy_url)
        VALUES ('${studentId}', '${siteId}', 'student@example.ru', '', now(), 'Согласие', '/privacy');
      INSERT INTO learn_sessions (user_id, token, expires_at, ip_address, user_agent)
        VALUES ('${studentId}', 'learn-token', now() + interval '1 day', '198.51.100.9', 'Safari');
    `)

    await applyMigration(client, '0043_sessions_forget_ip')

    const admin = await client.query('SELECT token, ip_address, user_agent FROM sessions')
    expect(admin.rows).toEqual([{ token: 'admin-token', ip_address: null, user_agent: 'Firefox' }])
    const learn = await client.query('SELECT token, ip_address, user_agent FROM learn_sessions')
    expect(learn.rows).toEqual([{ token: 'learn-token', ip_address: null, user_agent: 'Safari' }])
  })
})

describe('миграция 0050_site_users', () => {
  it('переносит учеников и сессии в аккаунты сайта, прогресс остаётся у ученика', async () => {
    client = new PGlite()
    const before = readdirSync(new URL('../../drizzle', import.meta.url))
      .filter((name) => name.endsWith('.sql') && name < '0050')
      .map((name) => name.replace(/\.sql$/, ''))
      .sort()
    for (const name of before) await applyMigration(client, name)
    const siteId = '00000000-0000-4000-8000-000000000050'
    const studentId = '00000000-0000-4000-8000-000000000250'
    await client.exec(`
      INSERT INTO sites (id, name, theme) VALUES ('${siteId}', 'Сайт', '{}');
      INSERT INTO learn_students
          (id, site_id, email, name, email_verified, consent_at, consent_text, consent_policy_url)
        VALUES ('${studentId}', '${siteId}', 'student@example.ru', 'Анна', true, now(), 'Согласие', '/privacy');
      INSERT INTO learn_stats (student_id, stats, courses) VALUES ('${studentId}', '{}', '{}');
      INSERT INTO learn_sessions (user_id, token, expires_at, user_agent)
        VALUES ('${studentId}', 'learn-token', now() + interval '1 day', 'Safari');
      INSERT INTO learn_verifications (identifier, value, expires_at)
        VALUES ('code', 'value', now() + interval '1 day');
    `)

    await applyMigration(client, '0050_site_users')

    const rows = async (query: string) => (await client?.query(query))?.rows
    expect(await rows('SELECT id, site_id, email, name, email_verified FROM site_users')).toEqual([
      {
        id: studentId,
        site_id: siteId,
        email: 'student@example.ru',
        name: 'Анна',
        email_verified: true,
      },
    ])
    expect(await rows('SELECT id, user_id FROM learn_students')).toEqual([
      { id: studentId, user_id: studentId },
    ])
    expect(await rows('SELECT user_id, token, user_agent FROM site_sessions')).toEqual([
      { user_id: studentId, token: 'learn-token', user_agent: 'Safari' },
    ])
    expect(await rows('SELECT identifier FROM site_verifications')).toEqual([
      { identifier: 'code' },
    ])
    expect(await rows('SELECT id FROM learn_sessions')).toEqual([])
    expect(await rows('SELECT student_id FROM learn_stats')).toEqual([{ student_id: studentId }])

    // Прежняя версия после отката образа пишет ученика по-старому
    await client.exec(`INSERT INTO learn_students
        (site_id, email, name, consent_at, consent_text, consent_policy_url)
      VALUES ('${siteId}', 'old@example.ru', '', now(), 'Согласие', '/privacy')`)

    // Удаление человека забирает ученика и сессии
    await client.exec(`DELETE FROM site_users WHERE id = '${studentId}'`)
    expect(await rows('SELECT id FROM site_sessions')).toEqual([])
    expect(await rows('SELECT student_id FROM learn_stats')).toEqual([])
  })
})
