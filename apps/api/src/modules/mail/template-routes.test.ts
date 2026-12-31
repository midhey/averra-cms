import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { mailOutbox, mailTemplateTexts, sites } from '../../db/schema'
import { memoryMailer } from '../../mail/memory-mailer'
import { enqueueMail } from '../../mail/outbox'
import { mailTemplates } from '../../mail/templates'
import { processOutbox } from '../../mail/worker'
import { createTestApi } from '../../testing'

const api = await createTestApi()
afterAll(api.close)
const owner = await api.loginAs('owner')
const client = await api.loginAs('client')
const editor = await api.loginAs('editor')
const { token } = await api.createToken(api.demoSiteId, 'Помощник')
const tokenHeaders = { authorization: `Bearer ${token}` }
const base = `/api/sites/${api.demoSiteId}/mail-templates`
const custom = {
  subject: 'Мы приняли заявку — {siteName}',
  preheader: 'Спасибо',
  body: 'Спасибо!\n\nМы свяжемся с вами.',
}
const request = (
  path: string,
  method: string,
  headers: Record<string, string> = owner.headers,
  body?: unknown,
) =>
  api.app.request(path, {
    method,
    headers: { ...headers, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

async function reset(at: string, headers = owner.headers) {
  const base = at.slice(0, at.lastIndexOf('/'))
  const rows = (await (await request(base, 'GET', headers)).json()) as {
    id: string
    version: string
  }[]
  const version = rows.find((row) => at === `${base}/${row.id}`)?.version
  return request(`${at}?version=${version}`, 'DELETE', headers)
}

describe('шаблоны писем: права и уровни', () => {
  it('владелец и администратор сайта читают и публикуют; редактору недоступно', async () => {
    for (const headers of [owner.headers, client.headers]) {
      const res = await request(base, 'GET', headers)
      expect(res.status).toBe(200)
      expect(((await res.json()) as { id: string }[]).map((row) => row.id)).toEqual([
        'lead-new',
        'lead-received',
        'account-login',
      ])
      expect((await request(`${base}/lead-received/publish`, 'POST', headers, custom)).status).toBe(
        200,
      )
      expect((await reset(`${base}/lead-received`, headers)).status).toBe(200)
    }
    for (const [path, method] of [
      [base, 'GET'],
      [`${base}/lead-received/draft`, 'PUT'],
      [`${base}/lead-received/publish`, 'POST'],
      [`${base}/lead-received/preview`, 'POST'],
    ]) {
      expect(
        (
          await request(
            path ?? '',
            method ?? 'GET',
            editor.headers,
            method === 'GET' ? undefined : custom,
          )
        ).status,
      ).toBe(403)
    }
  })

  it('токен с ролью editor пишет и отменяет черновик, смотрит только пример; публикует человек', async () => {
    // Токен пишет черновик только с версией из чтения (иначе 428)
    const rows = (await (await request(base, 'GET', tokenHeaders)).json()) as {
      id: string
      version: string
    }[]
    const version = rows.find((item) => item.id === 'lead-received')?.version ?? ''
    expect(
      (await request(`${base}/lead-received/draft?version=${version}`, 'PUT', tokenHeaders, custom))
        .status,
    ).toBe(200)
    const res = await request(base, 'GET', tokenHeaders)
    expect(await res.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'lead-received',
          draft: custom,
          draftUpdatedBy: 'токен «Помощник»',
        }),
      ]),
    )
    const preview = await request(`${base}/lead-received/preview`, 'POST', tokenHeaders, custom)
    expect(preview.status).toBe(200)
    expect(((await preview.json()) as { subject: string }).subject).toContain('Мы приняли заявку')
    expect(
      (await request(`${base}/lead-received/publish`, 'POST', tokenHeaders, custom)).status,
    ).toBe(403)
    expect((await request(`${base}/lead-received`, 'DELETE', tokenHeaders)).status).toBe(403)
    const saved = (await (await request(base, 'GET', tokenHeaders)).json()) as {
      id: string
      version: string
    }[]
    const current = saved.find((item) => item.id === 'lead-received')?.version ?? ''
    const discard = `${base}/lead-received/draft?version=${current}`
    expect((await request(discard, 'DELETE', tokenHeaders)).status).toBe(200)
    expect(
      (
        await request(`${base}/lead-received/preview`, 'POST', tokenHeaders, {
          ...custom,
          data: { fields: [] },
        })
      ).status,
    ).toBe(400)
  })

  it('токен не видит имён людей: кто правил и публиковал — «Участник сайта»', async () => {
    expect(
      (await request(`${base}/lead-received/publish`, 'POST', owner.headers, custom)).status,
    ).toBe(200)
    expect(
      (await request(`${base}/lead-received/draft`, 'PUT', client.headers, custom)).status,
    ).toBe(200)
    const row = async (headers: Record<string, string>) =>
      ((await (await request(base, 'GET', headers)).json()) as Record<string, unknown>[]).find(
        (item) => item.id === 'lead-received',
      )
    expect(await row(tokenHeaders)).toMatchObject({
      draftUpdatedBy: 'Участник сайта',
      publishedBy: 'Участник сайта',
    })
    // Человеку — имена коллег, как раньше
    expect(await row(owner.headers)).toMatchObject({
      draftUpdatedBy: client.user.name,
      publishedBy: owner.user.name,
    })
    expect((await reset(`${base}/lead-received`, owner.headers)).status).toBe(200)
  })

  it('служебные — только владельцу; неверный уровень — 404; чужой сайт токену не виден', async () => {
    const res = await request('/api/mail/templates', 'GET')
    expect((await res.json()) as unknown[]).toHaveLength(6)
    for (const headers of [client.headers, editor.headers, tokenHeaders]) {
      expect((await request('/api/mail/templates', 'GET', headers)).status).toBe(403)
      expect(
        (await request('/api/mail/templates/password-reset/draft', 'PUT', headers, custom)).status,
      ).toBe(403)
      expect(
        (await request('/api/mail/templates/password-reset/preview', 'POST', headers, custom))
          .status,
      ).toBe(403)
    }
    expect(
      (await request(`${base}/password-reset/draft`, 'PUT', owner.headers, custom)).status,
    ).toBe(404)
    expect(
      (await request('/api/mail/templates/lead-new/publish', 'POST', owner.headers, custom)).status,
    ).toBe(404)
    expect(
      (await request(`/api/sites/${crypto.randomUUID()}/mail-templates`, 'GET', tokenHeaders))
        .status,
    ).toBe(404)
  })

  it('ошибка у поля, и обязательный блок не теряется', async () => {
    for (const [text, field] of [
      [{ ...custom, body: 'Без полей' }, 'body'],
      [{ ...custom, subject: '{unknown}', body: '{fields}' }, 'subject'],
    ] as const) {
      const res = await request(`${base}/lead-new/draft`, 'PUT', owner.headers, text)
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({
        error: {
          code: 'validation',
          issues: expect.arrayContaining([expect.objectContaining({ path: field })]),
        },
      })
    }
  })
})

describe('шаблоны писем: версия черновика', () => {
  it('черновик токена после чтения не затирается ни сохранением, ни публикацией', async () => {
    await reset(`${base}/lead-received`)
    type Row = { id: string; version: string; draft: { subject: string } | null }
    const read = async () => {
      const rows = (await (await request(base, 'GET')).json()) as Row[]
      const row = rows.find((item) => item.id === 'lead-received')
      if (!row) throw new Error('Нет шаблона lead-received')
      return row
    }
    const opened = (await read()).version
    const agent = { ...custom, subject: 'Тема от агента — {siteName}' }
    // Без версии токен черновик не пишет; с версией из чтения — пишет
    const blind = await request(`${base}/lead-received/draft`, 'PUT', tokenHeaders, agent)
    expect(blind.status).toBe(428)
    const saved = await request(
      `${base}/lead-received/draft?version=${opened}`,
      'PUT',
      tokenHeaders,
      agent,
    )
    expect(saved.status).toBe(200)
    expect(((await saved.json()) as { version: string }).version).toBe((await read()).version)

    const draftAt = `${base}/lead-received/draft?version=${opened}`
    const stale = await request(draftAt, 'PUT', owner.headers, custom)
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: { code: 'draft_changed' } })
    const publishAt = `${base}/lead-received/publish?version=${opened}`
    expect((await request(publishAt, 'POST', owner.headers, custom)).status).toBe(409)
    expect((await read()).draft?.subject).toBe(agent.subject)

    const current = (await read()).version
    const published = `${base}/lead-received/publish?version=${current}`
    expect((await request(published, 'POST', owner.headers, custom)).status).toBe(200)
    await reset(`${base}/lead-received`)
  })

  it.each([
    [base, 'lead-received'],
    ['/api/mail/templates', 'password-reset'],
  ] as const)('отмена и сброс без версии сохраняют свежий черновик в %s', async (list, id) => {
    const at = `${list}/${id}`
    const fresh = { ...mailTemplates[id].defaultText, subject: 'Новая тема' }
    expect((await request(`${at}/draft`, 'PUT', owner.headers, fresh)).status).toBe(200)
    for (const path of [`${at}/draft`, at]) {
      const res = await request(path, 'DELETE')
      expect(res.status).toBe(428)
      expect(await res.json()).toMatchObject({
        error: {
          code: 'draft_version_required',
          message: expect.stringMatching(/обновите страницу/i),
        },
      })
      expect(await (await request(list, 'GET')).json()).toContainEqual(
        expect.objectContaining({ id, draft: fresh }),
      )
    }
    expect((await reset(at)).status).toBe(200)
  })

  it('отмена и сброс из старой вкладки не стирают свежий текст коллеги', async () => {
    const at = `${base}/lead-received`
    const read = async () => {
      const rows = (await (await request(base, 'GET')).json()) as {
        id: string
        version: string
        draft: { subject: string } | null
      }[]
      const row = rows.find((item) => item.id === 'lead-received')
      if (!row) throw new Error('нет письма lead-received')
      return row
    }
    await request(`${at}/draft`, 'PUT', owner.headers, custom)
    const opened = (await read()).version
    const fresh = { ...custom, subject: 'Свежая тема коллеги' }
    await request(`${at}/draft?version=${opened}`, 'PUT', client.headers, fresh)

    for (const path of [`${at}/draft?version=${opened}`, `${at}?version=${opened}`]) {
      const stale = await request(path, 'DELETE')
      expect(stale.status).toBe(409)
      expect(await stale.json()).toMatchObject({ error: { code: 'draft_changed' } })
    }
    expect((await read()).draft?.subject).toBe(fresh.subject)

    const reset = await request(`${at}?version=${(await read()).version}`, 'DELETE')
    expect(await reset.json()).toEqual({ ok: true, version: (await read()).version })
    expect((await read()).draft).toBeNull()
    // Ответ потерялся, и сброс повторили: своего текста уже нет — это не ошибка
    expect((await request(`${at}?version=${opened}`, 'DELETE')).status).toBe(200)
  })

  it.each(['публикация', 'сброс'])(
    '%s из старой вкладки сохраняет публикацию и совпавший со старым текстом черновик',
    async (action) => {
      const at = `${base}/lead-received`
      const published = await request(`${at}/publish`, 'POST', owner.headers, custom)
      const { version } = (await published.json()) as { version: string }
      const fresh = { ...custom, subject: 'Мы получили вашу заявку' }
      await request(`${at}/publish`, 'POST', client.headers, fresh)
      await request(`${at}/draft`, 'PUT', client.headers, custom)
      const stale =
        action === 'сброс'
          ? await request(`${at}?version=${version}`, 'DELETE')
          : await request(`${at}/publish?version=${version}`, 'POST', owner.headers, {
              ...custom,
              subject: 'Спасибо за заявку',
            })
      expect(stale.status).toBe(409)
      const rows = await (await request(base, 'GET')).json()
      expect(rows).toContainEqual(
        expect.objectContaining({ id: 'lead-received', draft: custom, published: fresh }),
      )
      await reset(at)
    },
  )

  it.each([
    [base, 'lead-received'],
    ['/api/mail/templates', 'password-reset'],
  ] as const)(
    'повторный черновик не разрешает сбросить или заменить новую публикацию в %s',
    async (list, id) => {
      const at = `${list}/${id}`
      const text = mailTemplates[id].defaultText
      const draft = { ...text, subject: 'Тема Б' }
      const fresh = { ...text, subject: 'Тема В' }
      await request(`${at}/publish`, 'POST', owner.headers, { ...text, subject: 'Тема А' })
      const saved = await request(`${at}/draft`, 'PUT', owner.headers, draft)
      const { version } = (await saved.json()) as { version: string }
      await request(`${at}/publish`, 'POST', owner.headers, fresh)
      await request(`${at}/draft`, 'PUT', owner.headers, draft)
      expect((await request(`${at}?version=${version}`, 'DELETE')).status).toBe(409)
      expect(
        (await request(`${at}/publish?version=${version}`, 'POST', owner.headers, draft)).status,
      ).toBe(409)
      expect(await (await request(list, 'GET')).json()).toContainEqual(
        expect.objectContaining({ id, draft, published: fresh }),
      )
      await reset(at)
    },
  )

  it('отмена уже опубликованного черновика возвращает то, что на сайте сейчас', async () => {
    const at = `${base}/lead-received`
    await request(`${at}/publish`, 'POST', owner.headers, { ...custom, subject: 'Тема А' })
    const draft = { ...custom, subject: 'Тема Б' }
    const saved = await request(`${at}/draft`, 'PUT', owner.headers, draft)
    const { version } = (await saved.json()) as { version: string }
    // Вторая вкладка открыта на том же черновике, а первая его опубликовала
    const published = await request(
      `${at}/publish?version=${version}`,
      'POST',
      client.headers,
      draft,
    )
    const live = ((await published.json()) as { version: string }).version
    expect(live).not.toBe(version)
    const discarded = await request(`${at}/draft?version=${version}`, 'DELETE')
    expect(await discarded.json()).toMatchObject({
      version: live,
      published: { subject: 'Тема Б' },
      publishedBy: client.user.name,
      publishedAt: expect.any(String),
    })
    await reset(at)
  })

  it('публикация из старой вкладки не затирает свежую, повтор той же публикации проходит', async () => {
    await reset(`${base}/lead-received`)
    const version = async () => {
      const rows = (await (await request(base, 'GET')).json()) as { id: string; version: string }[]
      return rows.find((item) => item.id === 'lead-received')?.version ?? ''
    }
    const publish = async (from: string, subject: string) => {
      const path = `${base}/lead-received/publish?version=${from}`
      const response = await request(path, 'POST', owner.headers, { ...custom, subject })
      return { status: response.status, body: (await response.json()) as { version?: string } }
    }
    // Две первые публикации разом: строки в базе ещё нет, но проходит одна
    const blank = await version()
    const first = await Promise.all([publish(blank, 'Тема А'), publish(blank, 'Тема Б')])
    expect(first.map(({ status }) => status).sort()).toEqual([200, 409])

    // Обе вкладки открыли опубликованный текст; вторая публикует поверх первой
    const opened = await version()
    const fresh = await publish(opened, 'Свежая тема')
    expect(fresh).toEqual({ status: 200, body: { ok: true, version: await version() } })
    expect((await publish(opened, 'Тема из старой вкладки')).status).toBe(409)
    // Ответ первой потерялся, и человек нажал ещё раз
    expect(await publish(opened, 'Свежая тема')).toEqual(fresh)

    // Черновик отменили — на экране снова опубликованный текст, и версия его же
    const draft = `${base}/lead-received/draft`
    expect((await request(draft, 'PUT', owner.headers, custom)).status).toBe(200)
    const discarded = await request(`${draft}?version=${await version()}`, 'DELETE', owner.headers)
    expect(await discarded.json()).toMatchObject({
      version: fresh.body.version,
      published: { subject: 'Свежая тема' },
    })
    await reset(`${base}/lead-received`)
  })

  it('токен отменяет черновик только той версии, которую читал', async () => {
    const draftAt = `${base}/lead-received/draft`
    const read = async () => {
      const rows = (await (await request(base, 'GET')).json()) as {
        id: string
        version: string
        draft: { subject: string } | null
      }[]
      const row = rows.find((item) => item.id === 'lead-received')
      if (!row) throw new Error('Нет шаблона lead-received')
      return row
    }
    const opened = (await read()).version
    expect((await request(draftAt, 'PUT', owner.headers, custom)).status).toBe(200)

    const blind = await request(draftAt, 'DELETE', tokenHeaders)
    expect(blind.status).toBe(428)
    expect(await blind.json()).toMatchObject({ error: { code: 'draft_version_required' } })
    const stale = await request(`${draftAt}?version=${opened}`, 'DELETE', tokenHeaders)
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: { code: 'draft_changed' } })
    expect((await read()).draft?.subject).toBe(custom.subject)

    const current = (await read()).version
    expect((await request(`${draftAt}?version=${current}`, 'DELETE', tokenHeaders)).status).toBe(
      200,
    )
    expect((await read()).draft).toBeNull()

    expect((await request(draftAt, 'PUT', owner.headers, custom)).status).toBe(200)
    expect(
      (await request(`${draftAt}?version=${(await read()).version}`, 'DELETE', owner.headers))
        .status,
    ).toBe(200)
    expect((await read()).draft).toBeNull()
  })
})

describe('публикация и снимок в очереди', () => {
  it('сайт изолирован; черновик не отправляется; снимок остаётся после новой публикации и сброса', async () => {
    const secondId = await api.createSite('Второй сайт')
    const [second] = await api.db.select().from(sites).where(eq(sites.id, secondId))
    if (!second) throw new Error('Нет сайта')
    await reset(`${base}/lead-received`)
    await request(`${base}/lead-received/draft`, 'PUT', tokenHeaders, custom)
    const standard = await enqueueMail(api.db, {
      template: 'lead-received',
      siteId: api.demoSiteId,
      data: { siteName: 'Первый' },
      to: 'a@example.ru',
    })
    const first = await api.db.select().from(mailOutbox).where(eq(mailOutbox.id, standard.id))
    expect(first[0]?.custom).toBeNull()
    await request(`${base}/lead-received/publish`, 'POST', owner.headers, custom)
    const queued = await api.db.transaction((tx) =>
      enqueueMail(tx, {
        template: 'lead-received',
        siteId: api.demoSiteId,
        data: { siteName: 'Первый' },
        to: 'b@example.ru',
      }),
    )
    const other = await enqueueMail(api.db, {
      template: 'lead-received',
      siteId: second.id,
      data: { siteName: second.name },
      to: 'c@example.ru',
    })
    expect(
      (await api.db.select().from(mailOutbox).where(eq(mailOutbox.id, other.id)))[0]?.custom,
    ).toBeNull()
    const preview = await request('/api/mail/templates/lead-received/preview', 'GET')
    expect(((await preview.json()) as { subject: string }).subject).toContain('Мы приняли заявку')
    await request(`${base}/lead-received/publish`, 'POST', owner.headers, {
      ...custom,
      subject: 'Новая версия',
    })
    await reset(`${base}/lead-received`)
    expect(await api.db.select().from(mailTemplateTexts)).toHaveLength(0)
    const mailer = memoryMailer()
    const result = await processOutbox({ db: api.db, mailer, maxAttempts: 3, retentionDays: 30 })
    expect(result.sent).toBe(3)
    expect(mailer.sent.find((mail) => mail.to === 'b@example.ru')?.subject).toBe(
      'Мы приняли заявку — Первый',
    )
    expect(
      (await api.db.select().from(mailOutbox).where(eq(mailOutbox.id, queued.id)))[0]?.status,
    ).toBe('sent')
  })

  it('свой текст, который не собирается с данными письма, не роняет действие: уходит стандартный', async () => {
    // На примере (короткое название) тема влезает в 200 символов, с названием в 80 — уже нет
    const long = { ...custom, subject: `${'Я'.repeat(170)} {siteName}` }
    expect(
      (await request(`${base}/lead-received/publish`, 'POST', owner.headers, long)).status,
    ).toBe(200)
    const queued = await enqueueMail(api.db, {
      template: 'lead-received',
      siteId: api.demoSiteId,
      data: { siteName: 'С'.repeat(80) },
      to: 'long@example.ru',
    })
    expect(
      (await api.db.select().from(mailOutbox).where(eq(mailOutbox.id, queued.id)))[0]?.custom,
    ).toBeNull()
    await reset(`${base}/lead-received`)
    // Письмо — только для проверки снимка: следующий тест считает отправленные
    await api.db.delete(mailOutbox).where(eq(mailOutbox.id, queued.id))
  })

  it('служебный опубликованный текст общий; кривые снимки уходят стандартным текстом с записью в лог', async () => {
    const text = { ...mailTemplates['password-reset'].defaultText, subject: 'Ваш новый пароль' }
    expect(
      (await request('/api/mail/templates/password-reset/publish', 'POST', owner.headers, text))
        .status,
    ).toBe(200)
    const queued = await enqueueMail(api.db, {
      template: 'password-reset',
      data: mailTemplates['password-reset'].example,
      to: 'd@example.ru',
    })
    expect(
      (await api.db.select().from(mailOutbox).where(eq(mailOutbox.id, queued.id)))[0]?.custom,
    ).toEqual(text)
    await api.db
      .update(mailOutbox)
      .set({ custom: { ...text, body: 'Ссылка потеряна' } })
      .where(eq(mailOutbox.id, queued.id))
    const log: string[] = []
    const mailer = memoryMailer()
    expect(
      (
        await processOutbox({
          db: api.db,
          mailer,
          maxAttempts: 3,
          retentionDays: 30,
          log: (line) => log.push(line),
        })
      ).sent,
    ).toBe(1)
    expect(mailer.sent[0]?.subject).toBe('Сброс пароля в Averra CMS')
    expect(log.join('\n')).toContain('снимок текста не прошёл проверку')
    await reset('/api/mail/templates/password-reset')
  })
})
