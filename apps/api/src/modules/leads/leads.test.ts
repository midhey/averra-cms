import { FORM_MAX_FIELDS, form, PAGE_PATH_MAX, PageContent } from '@averra/schema'
import { and, eq, sql } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { leads, mailOutbox, pages, type StoredLeadField, sites } from '../../db/schema'
import { dailyMailLimits } from '../../mail/daily-limits'
import { mailboxKey } from '../../mail/mailbox-key'
import { memoryMailer } from '../../mail/memory-mailer'
import { createTestApi, sendQueue, type TestApi } from '../../testing'
import { LEAD_BODY_LIMIT } from './public-routes'
import { LEADS_EXPORT_BATCH, leadsRepo } from './repo'
import { exportLeads } from './routes'

// Заявки с форм: открытый приём по опубликованной версии, антиспам, письма через очередь
// в той же транзакции и раздел «Заявки» в админке. Всё — настоящими запросами, как их шлёт
// браузер посетителя (urlencoded-форма без JS) и админка

const mailer = memoryMailer()
const api = await createTestApi({ mail: mailer })
afterAll(api.close)

type Headers = Record<string, string>
const json = (headers: Headers) => ({ ...headers, 'content-type': 'application/json' })

const owner = await api.loginAs('owner')

const SITE_ORIGIN = 'https://remont.example.ru'

/** Поля формы для тестов: имя и телефон обязательны, почта и комментарий — нет */
const formProps = {
  title: 'Оставьте заявку',
  fields: [
    { name: 'name', type: 'name', label: 'Имя', required: true },
    { name: 'phone', type: 'phone', label: 'Телефон', required: true },
    { name: 'email', type: 'email', label: 'Почта' },
    { name: 'comment', type: 'textarea', label: 'Комментарий' },
    {
      name: 'service',
      type: 'select',
      label: 'Услуга',
      options: [{ label: 'Ремонт' }, { label: 'Дизайн' }],
    },
    { name: 'call_me', type: 'checkbox', label: 'Перезвоните мне' },
  ],
  policyUrl: '/privacy',
}

const formBlock = (props: Record<string, unknown> = formProps) => ({
  id: 'lead',
  type: 'form',
  props,
})

let siteCount = 0

/**
 * Новый сайт владельца с опубликованной главной, на которой стоит форма. Подтверждение
 * посетителю включено, как его включает владелец в «Заявках»: у нового сайта оно выключено
 * (это проверяет тест настроек заявок), а тесты здесь проверяют само письмо
 */
async function siteWithForm(testApi: TestApi = api, headers: Headers = owner.headers) {
  siteCount += 1
  // API сайтов не создаёт (одна установка — один сайт): сайт кладётся напрямую (testing.ts)
  const id = await testApi.createSite(`Ремонт ${siteCount}`)
  await testApi.db.update(sites).set({ leadConfirmation: true }).where(eq(sites.id, id))
  await saveDraft(testApi, id, [formBlock()], headers)
  await publish(testApi, id, headers)
  return id
}

async function saveDraft(
  testApi: TestApi,
  siteId: string,
  blocks: unknown[],
  headers: Headers = owner.headers,
  slug = 'index',
) {
  const res = await testApi.app.request(`/api/sites/${siteId}/pages/${slug}`, {
    method: 'PUT',
    headers: json(headers),
    body: JSON.stringify({ title: 'Главная', content: { blocks } }),
  })
  if (res.status !== 200)
    throw new Error(`Черновик не сохранился: ${res.status} ${await res.text()}`)
}

async function publish(
  testApi: TestApi,
  siteId: string,
  headers: Headers = owner.headers,
  slug = 'index',
) {
  const res = await testApi.app.request(`/api/sites/${siteId}/pages/${slug}/publish`, {
    method: 'POST',
    headers,
  })
  if (res.status !== 200) throw new Error(`Не опубликовалось: ${res.status}`)
}

let visitorCount = 0
const freshEmail = () => `visitor-${++visitorCount}@example.ru`

const validFields = (overrides: Record<string, string> = {}) => ({
  name: 'Анна',
  phone: '+7 900 123-45-67',
  consent: 'yes',
  ...overrides,
})

type SubmitOptions = {
  testApi?: TestApi
  headers?: Headers
  slug?: string
  blockId?: string
  /** Время публикации версии, которую видел посетитель: ?v= в адресе формы (formActionFor) */
  pageId?: string
  seenAt?: string
}

/**
 * Отправка формы так, как её шлёт браузер: urlencoded и Origin сайта. Referer — как по умолчанию
 * (strict-origin-when-cross-origin): в чужой источник (API) только «https://сайт/», без пути
 */
function submit(siteId: string, fields: Record<string, string>, options: SubmitOptions = {}) {
  const { testApi = api, headers = {}, slug = 'index', blockId = 'lead', seenAt } = options
  const query = new URLSearchParams()
  if (seenAt !== undefined) query.set('v', seenAt)
  if (options.pageId) query.set('p', options.pageId)
  return testApi.app.request(`/api/forms/${siteId}/${slug}/${blockId}?${query}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'text/html,application/xhtml+xml',
      origin: SITE_ORIGIN,
      referer: `${SITE_ORIGIN}/`,
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  })
}

async function leadsOf(testApi: TestApi, siteId: string) {
  return testApi.db.select().from(leads).where(eq(leads.siteId, siteId))
}

async function outboxOf(testApi: TestApi, siteId: string) {
  return testApi.db
    .select({
      template: mailOutbox.template,
      recipient: mailOutbox.recipient,
      data: mailOutbox.data,
      createdAt: mailOutbox.createdAt,
    })
    .from(mailOutbox)
    .where(eq(mailOutbox.siteId, siteId))
}

/** Отправить всю очередь: почта в памяти */
const sendAll = (testApi: TestApi = api) => sendQueue(testApi)

const leadsUrl = (siteId: string) => `/api/sites/${siteId}/leads`

describe('приём заявки', () => {
  it('сохраняет проверенные метки отдельно от полей посетителя; без JS читает Referer', async () => {
    const siteId = await siteWithForm()
    expect(
      (
        await submit(
          siteId,
          validFields({
            _av_utm_source: ' ya ',
            _av_utm_medium: 'cpc',
            _av_utm_campaign: 'x',
            _av_utm_content: 'a'.repeat(300),
            _av_utm_term: 'a\nb',
            _av_referrer: 'https://search.test/private?email=secret',
            _av_page_url: `${SITE_ORIGIN}/?secret=1#top`,
            extra: 'не сохранять',
          }),
        )
      ).status,
    ).toBe(303)
    const [lead] = await leadsOf(api, siteId)
    expect(lead?.attribution).toEqual({
      utm_source: 'ya',
      utm_medium: 'cpc',
      utm_campaign: 'x',
      utm_content: 'a'.repeat(200),
      utm_term: '',
      pageUrl: `${SITE_ORIGIN}/`,
      referrerDomain: 'search.test',
    })
    expect(JSON.stringify(lead)).not.toContain('secret')
    expect(JSON.stringify(lead)).not.toContain('не сохранять')
    await submit(siteId, validFields(), { headers: { referer: `${SITE_ORIGIN}/?utm_source=nojs` } })
    expect((await leadsOf(api, siteId)).some((row) => row.attribution.utm_source === 'nojs')).toBe(
      true,
    )
    const csv = await api.app.request(`${leadsUrl(siteId)}/export`, { headers: owner.headers })
    expect(await csv.text()).toContain('"ya";"cpc";"x"')
  })

  it('повтор отправки с тем же ключом и содержимым — успех без второй заявки и писем', async () => {
    const siteId = await siteWithForm()
    const key = crypto.randomUUID()
    const fields = validFields({ email: freshEmail(), _submission: key })
    // Двойной клик: два запроса сразу, и повтор после обрыва связи — позже
    const [first, second] = await Promise.all([submit(siteId, fields), submit(siteId, fields)])
    expect(first?.status).toBe(303)
    expect(second?.status).toBe(303)
    const json = await submit(siteId, fields, { headers: { accept: 'application/json' } })
    expect(json.status).toBe(200)
    const [lead, ...rest] = await leadsOf(api, siteId)
    expect(rest).toEqual([])
    expect(lead?.submissionKey).toBe(key)
    // Письма «Новая заявка» — по одному на владельца, а не на каждый повтор
    const newLeadMails = async () =>
      (await outboxOf(api, siteId)).filter((mail) => mail.template === 'lead-new').length
    const once = await newLeadMails()
    expect(once).toBeGreaterThan(0)

    // Тот же ключ, но поправленные поля («Назад» в браузере) — новая заявка
    expect((await submit(siteId, { ...fields, name: 'Анна Петрова' })).status).toBe(303)
    expect(await newLeadMails()).toBe(once * 2)
    // Другой ключ — другая отправка, даже с тем же содержимым
    expect((await submit(siteId, { ...fields, _submission: crypto.randomUUID() })).status).toBe(303)
    expect(await leadsOf(api, siteId)).toHaveLength(3)
  })

  it('без ключа или с неверным ключом заявки сохраняются как раньше, ключ не пишется', async () => {
    const siteId = await siteWithForm()
    expect((await submit(siteId, validFields())).status).toBe(303)
    expect((await submit(siteId, validFields())).status).toBe(303)
    expect((await submit(siteId, validFields({ _submission: 'not-a-key' }))).status).toBe(303)
    expect((await submit(siteId, validFields({ _submission: 'not-a-key' }))).status).toBe(303)
    const rows = await leadsOf(api, siteId)
    expect(rows).toHaveLength(4)
    expect(rows.every((row) => row.submissionKey === null)).toBe(true)
  })

  it('согласие — из версии страницы, которую видел посетитель, а не из опубликованной позже', async () => {
    const siteId = await siteWithForm()
    const publishedAt = async () => {
      const [page] = await api.db
        .select({ publishedAt: pages.publishedAt })
        .from(pages)
        .where(and(eq(pages.siteId, siteId), eq(pages.slug, 'index')))
      if (!page?.publishedAt) throw new Error('Главная не опубликована')
      return page.publishedAt.toISOString()
    }
    const firstSeen = await publishedAt()
    // Пока вкладка с первой версией открыта, форму переопубликовали с новым согласием
    await saveDraft(api, siteId, [
      formBlock({ ...formProps, consentText: 'Новое согласие', policyUrl: '/policy-2' }),
    ])
    await publish(api, siteId)
    const secondSeen = await publishedAt()
    expect(secondSeen).not.toBe(firstSeen)

    const consentOf = async (seenAt?: string, status = 303) => {
      await api.db.delete(leads).where(eq(leads.siteId, siteId))
      expect((await submit(siteId, validFields(), { seenAt })).status).toBe(status)
      const [lead] = await leadsOf(api, siteId)
      return {
        text: lead?.consentText,
        policy: lead?.consentPolicyUrl,
        version: lead?.pageVersion,
      }
    }
    expect(await consentOf(firstSeen)).toEqual({
      text: 'Я согласен на обработку персональных данных',
      policy: '/privacy',
      version: 1,
    })
    const current = { text: 'Новое согласие', policy: '/policy-2', version: 2 }
    expect(await consentOf(secondSeen)).toEqual(current)
    expect(await consentOf()).toEqual(current)
    for (const unknown of ['вчера', '2001-01-01T00:00:00.000Z']) {
      expect(await consentOf(unknown, 200)).toMatchObject({ version: null, policy: '' })
    }
  })

  it('после пересоздания страницы сохраняет ответы с пометкой без согласия новой формы', async () => {
    const siteId = await siteWithForm()
    const slug = 'zapis'
    await saveDraft(api, siteId, [formBlock()], owner.headers, slug)
    await publish(api, siteId, owner.headers, slug)
    const [old] = await api.db
      .delete(pages)
      .where(and(eq(pages.siteId, siteId), eq(pages.slug, slug)))
      .returning()
    if (!old?.publishedAt) throw new Error('Нет публикации')
    const seenAt = old.publishedAt.toISOString()
    const replacement = formBlock({
      ...formProps,
      fields: formProps.fields.slice(0, 2),
      consentText: 'Новое согласие',
    })
    await saveDraft(api, siteId, [replacement], owner.headers, slug)
    await publish(api, siteId, owner.headers, slug)
    const fields = validFields({ email: freshEmail(), comment: 'После 19', _av_utm_source: 'ya' })
    for (const headers of [{ accept: 'text/html' }, { accept: 'application/json' }]) {
      const res = await submit(siteId, fields, {
        slug,
        seenAt,
        headers,
        ...(headers.accept === 'text/html' ? { pageId: old.id } : {}),
      })
      expect(res.status).toBe(200)
      if (headers.accept === 'text/html') {
        const page = await res.text()
        expect(page).toContain('Заявка принята')
        // Обратно на страницу сайта, а не к форме: её якоря в новой публикации может не быть
        expect(page).toContain(`<a href="${SITE_ORIGIN}/${slug}">Вернуться на сайт</a>`)
      } else expect(await res.json()).toEqual({ status: 'accepted' })
    }
    const saved = await leadsOf(api, siteId)
    expect(saved).toHaveLength(2)
    for (const lead of saved) {
      expect(lead).toMatchObject({
        pageId: null,
        pageSlug: slug,
        pageVersion: null,
        consentPolicyUrl: '',
        formTitle: 'Неизвестная версия формы',
        consentText: expect.stringContaining('неизвестен'),
      })
      expect(lead.data).toHaveLength(4)
      expect(lead.data).toContainEqual(
        expect.objectContaining({ name: 'comment', value: 'После 19' }),
      )
    }
    const mails = await outboxOf(api, siteId)
    expect(mails.length).toBeGreaterThan(0)
    for (const mail of mails)
      expect(mail.data).toMatchObject({ formTitle: 'Неизвестная версия формы' })
    expect((await submit(siteId, { ...fields, consent: '' }, { slug, seenAt })).status).toBe(400)
  })

  it('вкладка со старой формой: ответы ложатся под её подписями, новых полей не требуем', async () => {
    const siteId = await siteWithForm()
    const [seen] = await api.db.select().from(pages).where(eq(pages.siteId, siteId))
    const seenAt = seen?.publishedAt?.toISOString() ?? ''
    // Пока вкладка открыта, поле переименовали, а другое добавили обязательным
    const [name, phone] = formProps.fields
    const wish = { name: 'wish', type: 'textarea', label: 'Пожелания' }
    const city = { name: 'city', type: 'text', label: 'Город', required: true }
    await saveDraft(api, siteId, [
      formBlock({
        ...formProps,
        title: 'Платный курс',
        successText: 'Курс заказан',
        fields: [name, phone, wish, city],
      }),
    ])
    await publish(api, siteId)

    const fields = validFields({ comment: 'Нужен ремонт', extra: 'чужое' })
    expect((await submit(siteId, fields, { seenAt })).status).toBe(303)
    const [lead] = await leadsOf(api, siteId)
    expect(lead?.formTitle).toBe(formProps.title)
    const mail = (await outboxOf(api, siteId)).find((row) => row.template === 'lead-new')
    expect(mail?.data).toMatchObject({ formTitle: formProps.title })
    const html = await submit(siteId, fields, { seenAt, headers: { origin: '', referer: '' } })
    expect(await html.text()).toContain('Спасибо! Заявка отправлена')
    expect(lead?.data).toHaveLength(formProps.fields.length)
    expect(lead?.data).toContainEqual({
      name: 'comment',
      label: 'Комментарий',
      type: 'textarea',
      value: 'Нужен ремонт',
    })
    expect((await submit(siteId, fields)).status).toBe(400)
  })

  it('блок с id текста успеха рядом с формой не опубликовать', async () => {
    const siteId = await siteWithForm()
    const text = { id: 'lead-sent', type: 'text', props: { body: 'Текст' } }
    await saveDraft(api, siteId, [text, formBlock()])
    const res = await api.app.request(`/api/sites/${siteId}/pages/index/publish`, {
      method: 'POST',
      headers: owner.headers,
    })
    expect(res.status).toBe(409)
    expect(await res.text()).toContain('«lead-sent»')
  })

  it('на старой странице с занятым якорем возвращает к подтверждению отправки', async () => {
    const siteId = await siteWithForm()
    const published = PageContent.parse({
      blocks: [{ id: 'lead-sent', type: 'text', props: { body: 'Текст' } }, formBlock()],
    })
    await api.db.update(pages).set({ published }).where(eq(pages.siteId, siteId))
    const res = await submit(siteId, validFields())
    expect(res.headers.get('location')).toBe(`${SITE_ORIGIN}/?sent=lead#~sent-lead`)
  })

  it('принимает форму и возвращает на страницу с якорем успеха (303)', async () => {
    const siteId = await siteWithForm()
    const res = await submit(siteId, validFields({ comment: 'Нужен\r\nремонт', call_me: 'yes' }))
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe(`${SITE_ORIGIN}/?sent=lead#lead-sent`)

    const [lead] = await leadsOf(api, siteId)
    expect(lead).toMatchObject({
      pageSlug: 'index',
      blockId: 'lead',
      formTitle: 'Оставьте заявку',
      status: 'new',
      consentText: 'Я согласен на обработку персональных данных',
      consentPolicyUrl: '/privacy',
      pageVersion: 1,
      attribution: {
        utm_source: '',
        utm_campaign: '',
        pageUrl: `${SITE_ORIGIN}/`,
        referrerDomain: 'remont.example.ru',
      },
    })
    expect(lead?.consentedAt).toBeInstanceOf(Date)
    expect(lead?.data).toEqual([
      { name: 'name', label: 'Имя', type: 'name', value: 'Анна' },
      { name: 'phone', label: 'Телефон', type: 'phone', value: '+7 900 123-45-67' },
      { name: 'email', label: 'Почта', type: 'email', value: '' },
      { name: 'comment', label: 'Комментарий', type: 'textarea', value: 'Нужен\nремонт' },
      { name: 'service', label: 'Услуга', type: 'select', value: '' },
      { name: 'call_me', label: 'Перезвоните мне', type: 'checkbox', value: true },
    ])
  })

  it('с неглавной страницы — обратно на неё: путь из адреса приёма, а не из Referer', async () => {
    const siteId = await siteWithForm()
    await saveDraft(api, siteId, [formBlock()], owner.headers, 'o-nas')
    await publish(api, siteId, owner.headers, 'o-nas')
    const fromPage = (referer: string, fields = validFields()) =>
      submit(siteId, fields, { slug: 'o-nas', headers: { referer } })

    // Настоящие заголовки браузера: Referer без пути — всё равно страница «о нас», не главная
    const real = await fromPage(`${SITE_ORIGIN}/`)
    expect(real.status).toBe(303)
    expect(real.headers.get('location')).toBe(`${SITE_ORIGIN}/o-nas?sent=lead#lead-sent`)
    // Без Referer — так же
    expect((await fromPage('')).headers.get('location')).toBe(
      `${SITE_ORIGIN}/o-nas?sent=lead#lead-sent`,
    )
    // Полный Referer этой страницы (политика сайта мягче) — её точный вид со слешем или .html
    expect((await fromPage(`${SITE_ORIGIN}/o-nas/?utm=1`)).headers.get('location')).toBe(
      `${SITE_ORIGIN}/o-nas/?sent=lead#lead-sent`,
    )
    expect((await fromPage(`${SITE_ORIGIN}/o-nas.html`)).headers.get('location')).toBe(
      `${SITE_ORIGIN}/o-nas.html?sent=lead#lead-sent`,
    )
    // Referer другой страницы того же сайта не уводит с этой
    expect((await fromPage(`${SITE_ORIGIN}/kontakty`)).headers.get('location')).toBe(
      `${SITE_ORIGIN}/o-nas?sent=lead#lead-sent`,
    )
    // Ссылка «назад» со страницы ошибки — тоже на эту страницу
    const bad = await fromPage(`${SITE_ORIGIN}/`, validFields({ phone: '12' }))
    expect(bad.status).toBe(400)
    expect(await bad.text()).toContain(`href="${SITE_ORIGIN}/o-nas#lead"`)
  })

  it('Referer чужого источника не берём; без Origin и Referer — своя страница «Заявка отправлена»', async () => {
    const siteId = await siteWithForm()
    // Возвращаем туда, откуда пришла форма (Origin), а не на чужой Referer
    const foreign = await submit(siteId, validFields(), {
      headers: { referer: 'https://evil.example/page' },
    })
    expect(foreign.headers.get('location')).toBe(`${SITE_ORIGIN}/?sent=lead#lead-sent`)

    const blind = await submit(siteId, validFields(), {
      headers: { origin: 'null', referer: '' },
    })
    expect(blind.status).toBe(200)
    expect(blind.headers.get('content-type')).toContain('text/html')
    expect(blind.headers.get('content-security-policy')).toContain("default-src 'none'")
    const page = await blind.text()
    expect(page).toContain('Заявка отправлена')
    expect(page).toContain('Спасибо! Заявка отправлена, мы скоро свяжемся с вами.')
    expect(await leadsOf(api, siteId)).toHaveLength(2)
  })

  it('скрипту, который просит JSON, — JSON', async () => {
    const siteId = await siteWithForm()
    const res = await submit(siteId, validFields(), { headers: { accept: 'application/json' } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'accepted' })
    // Форма в окне dev-сайта шлёт заявку на API с другого порта: ответ читается отовсюду, cookie
    // запрос не несёт
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(res.headers.get('access-control-allow-credentials')).toBeNull()
    const bad = await submit(siteId, validFields({ phone: '' }), {
      headers: { accept: 'application/json' },
    })
    expect(bad.status).toBe(400)
    expect(bad.headers.get('access-control-allow-origin')).toBe('*')
    expect(await bad.json()).toMatchObject({
      error: {
        code: 'validation',
        issues: [{ path: 'phone', message: 'Телефон — Заполните поле' }],
      },
    })
  })

  it('проверяет по опубликованной версии: черновик на приём не влияет', async () => {
    const siteId = await siteWithForm()
    // В черновике — новое обязательное поле и другая подпись. Не опубликовано — не действует
    const draftProps = {
      ...formProps,
      fields: [
        { name: 'name', type: 'name', label: 'Как вас зовут', required: true },
        { name: 'city', type: 'text', label: 'Город', required: true },
      ],
    }
    await saveDraft(api, siteId, [formBlock(draftProps)])
    const res = await submit(siteId, validFields({ city: 'Москва' }))
    expect(res.status).toBe(303)
    const [lead] = await leadsOf(api, siteId)
    expect(lead?.data.map((field) => field.name)).toEqual([
      'name',
      'phone',
      'email',
      'comment',
      'service',
      'call_me',
    ])
    expect(lead?.data[0]?.label).toBe('Имя')

    // Опубликовали — теперь действует новая форма
    await publish(api, siteId)
    const old = await submit(siteId, validFields(), { headers: { accept: 'application/json' } })
    expect(old.status).toBe(400)
    expect(await old.json()).toMatchObject({ error: { issues: [{ path: 'city' }] } })
  })

  it('нет формы на опубликованном сайте — 404', async () => {
    const siteId = await siteWithForm()
    // Страница только в черновике
    await saveDraft(api, siteId, [formBlock()], owner.headers, 'draft-only')
    const cases: [string, SubmitOptions][] = [
      ['неопубликованная страница', { slug: 'draft-only' }],
      ['нет такого блока', { blockId: 'other' }],
      ['кривой адрес', { slug: 'Кривой' }],
    ]
    for (const [what, options] of cases) {
      const res = await submit(siteId, validFields(), options)
      expect(res.status, what).toBe(404)
      expect(await res.text(), what).toContain('Форма не найдена')
    }
    // Блок с таким id есть, но это не форма
    await saveDraft(api, siteId, [
      { id: 'lead', type: 'cta', props: { title: 'Звоните', button: { label: 'Да', href: '#' } } },
    ])
    await publish(api, siteId)
    expect((await submit(siteId, validFields())).status).toBe(404)
    expect((await submit(crypto.randomUUID(), validFields())).status).toBe(404)
    expect(await leadsOf(api, siteId)).toEqual([])
  })

  it('скрытая на сайте форма после публикации не принимает заявки — 404, как удалённая', async () => {
    const siteId = await siteWithForm()
    await saveDraft(api, siteId, [{ ...formBlock(), hidden: true }])
    await publish(api, siteId)
    const res = await submit(siteId, validFields({ email: freshEmail() }))
    expect(res.status).toBe(404)
    expect(await res.text()).toContain('Форма не найдена')
    // Ни заявки, ни писем о ней
    expect(await leadsOf(api, siteId)).toEqual([])
    expect(await outboxOf(api, siteId)).toEqual([])

    // Показали снова — заявки снова принимаются
    await saveDraft(api, siteId, [formBlock()])
    await publish(api, siteId)
    expect((await submit(siteId, validFields())).status).toBe(303)
    expect(await leadsOf(api, siteId)).toHaveLength(1)
  })

  it('ошибки — понятная страница с подписями полей и ссылкой назад', async () => {
    const siteId = await siteWithForm()
    const res = await submit(siteId, { name: 'Анна', phone: '12' })
    expect(res.status).toBe(400)
    expect(res.headers.get('content-type')).toContain('text/html')
    const page = await res.text()
    expect(page).toContain('Заявка не отправлена')
    expect(page).toContain('Телефон — Телефон: цифры, +, пробелы, скобки и дефис, не меньше 5 цифр')
    expect(page).toContain(
      'Согласие на обработку персональных данных — Нужно согласие на обработку персональных данных',
    )
    expect(page).toContain(`href="${SITE_ORIGIN}/#lead"`)
    expect(page).not.toContain('<script')
    // Страница в теме сайта: переменные темы и ссылка цвета текста, а не синяя ссылка Averra.
    // Акцент темы по умолчанию тоже синий, поэтому проверяем правило ссылки, а не цвет
    expect(page).toContain('--color-background:')
    expect(page).toContain('a{color:var(--color-text)')
    expect(await leadsOf(api, siteId)).toEqual([])
  })

  it('контакт проверяется по выбранному способу связи: «Telegram» и «ab» — 400, заявки нет', async () => {
    const props = {
      title: 'Запись на урок',
      fields: [
        { name: 'name', type: 'name', label: 'Как тебя зовут', required: true },
        {
          name: 'channel',
          type: 'select',
          label: 'Где удобнее общаться',
          required: true,
          options: [
            { label: 'Telegram', contact: 'telegram' },
            { label: 'Телефон', contact: 'phone' },
          ],
        },
        {
          name: 'contact',
          type: 'text',
          label: 'Как с тобой связаться',
          required: true,
          contactBy: 'channel',
        },
      ],
      policyUrl: '/privacy',
    }
    siteCount += 1
    const siteId = await api.createSite(`Урок ${siteCount}`)
    await saveDraft(api, siteId, [formBlock(props)])
    await publish(api, siteId)
    const fields = (channel: string, contact: string) => ({
      name: 'Аня',
      channel,
      contact,
      consent: 'yes',
    })

    const bad = await submit(siteId, fields('Telegram', 'ab'))
    expect(bad.status).toBe(400)
    const page = await bad.text()
    expect(page).toContain(
      'Как с тобой связаться — Напишите ник вроде @nickname или номер телефона',
    )
    expect((await submit(siteId, fields('Телефон', '@nickname'))).status).toBe(400)
    expect(await leadsOf(api, siteId)).toEqual([])

    expect((await submit(siteId, fields('Telegram', '@nickname'))).status).toBe(303)
    expect((await submit(siteId, fields('Телефон', '+7 900 123-45-67'))).status).toBe(303)
    expect(await leadsOf(api, siteId)).toHaveLength(2)
  })

  it('перевод строки в однострочном поле — 400, в многострочном — можно', async () => {
    const siteId = await siteWithForm()
    for (const field of ['name', 'phone', 'email', 'service']) {
      const value = field === 'phone' ? '+7 900\r\n1234567' : 'a@b.ru\r\nBcc: x@evil.ru'
      const res = await submit(siteId, validFields({ [field]: value }))
      expect(res.status, field).toBe(400)
      expect(await res.text(), field).toContain('Без переводов строки')
    }
    expect((await submit(siteId, validFields({ comment: 'а\nб\r\nв' }))).status).toBe(303)
    expect(await leadsOf(api, siteId)).toHaveLength(1)
  })

  it('без согласия — 400, заявки нет', async () => {
    const siteId = await siteWithForm()
    const { consent: _, ...withoutConsent } = validFields()
    expect((await submit(siteId, withoutConsent)).status).toBe(400)
    expect(await leadsOf(api, siteId)).toEqual([])
  })

  it('согласие — только значение флажка: no, 0, false и пустое — 400, заявки нет', async () => {
    const siteId = await siteWithForm()
    for (const consent of ['no', '0', 'false', '', 'on']) {
      const res = await submit(siteId, validFields({ consent }))
      expect(res.status, consent).toBe(400)
      expect(await res.text()).toContain(
        'Согласие на обработку персональных данных — Нужно согласие на обработку персональных данных',
      )
      const json = await submit(siteId, validFields({ consent }), {
        headers: { accept: 'application/json' },
      })
      expect(await json.json()).toMatchObject({
        error: { code: 'validation', issues: [{ path: 'consent' }] },
      })
    }
    expect(await leadsOf(api, siteId)).toEqual([])
    expect((await submit(siteId, validFields({ consent: 'yes' }))).status).toBe(303)
    const [lead] = await leadsOf(api, siteId)
    expect(lead?.consentText).toBeTruthy()
  })

  it('флажок формы: yes — «да», без поля — «нет», другое значение — 400', async () => {
    const siteId = await siteWithForm()
    expect((await submit(siteId, validFields({ call_me: 'no' }))).status).toBe(400)
    expect((await submit(siteId, validFields({ call_me: 'true' }))).status).toBe(400)
    expect(await leadsOf(api, siteId)).toEqual([])
    expect((await submit(siteId, validFields({ call_me: 'yes', name: 'Да' }))).status).toBe(303)
    expect((await submit(siteId, validFields({ name: 'Нет' }))).status).toBe(303)
    const checked = (await leadsOf(api, siteId)).map((lead) => [
      lead.data[0]?.value,
      lead.data.find((field) => field.name === 'call_me')?.value,
    ])
    expect(checked.sort()).toEqual([
      ['Да', true],
      ['Нет', false],
    ])
  })

  it('неизвестные поля отбрасываются: в заявке только поля формы', async () => {
    const siteId = await siteWithForm()
    const res = await submit(siteId, validFields({ admin: 'true', password: 'secret' }))
    expect(res.status).toBe(303)
    const [lead] = await leadsOf(api, siteId)
    expect(JSON.stringify(lead?.data)).not.toContain('secret')
    expect(lead?.data.map((field) => field.name)).not.toContain('admin')
  })

  it('только application/x-www-form-urlencoded', async () => {
    const siteId = await siteWithForm()
    const res = await api.app.request(`/api/forms/${siteId}/index/lead`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: SITE_ORIGIN },
      body: JSON.stringify(validFields()),
    })
    expect(res.status).toBe(415)
  })

  it('тело больше предела — 413, заявки нет; честная форма до maxlength проходит', async () => {
    const siteId = await siteWithForm()
    const res = await submit(siteId, validFields({ comment: 'ж'.repeat(50_000) }))
    expect(res.status).toBe(413)
    expect(await res.text()).toContain('Слишком длинная заявка')
    expect(await leadsOf(api, siteId)).toEqual([])

    // Худший честный случай: все поля многострочные и заполнены до maxlength символами,
    // которые urlencoded раздувает сильнее всего (… — 9 байт). Это не 413
    const fields = Array.from({ length: FORM_MAX_FIELDS }, (_, index) => ({
      name: `long_${index}`,
      type: 'textarea',
      label: `Поле ${index}`,
    }))
    await saveDraft(api, siteId, [formBlock({ ...formProps, fields })])
    await publish(api, siteId)
    const full = Object.fromEntries(fields.map((field) => [field.name, '…'.repeat(2000)]))
    const body = new URLSearchParams({ ...full, consent: 'yes' }).toString()
    expect(body.length).toBeGreaterThan(200_000)
    expect(body.length).toBeLessThanOrEqual(LEAD_BODY_LIMIT)
    expect((await submit(siteId, { ...full, consent: 'yes' })).status).toBe(303)
  })

  it('управляющие символы в многострочном поле — 400, а не ошибка сервера', async () => {
    const siteId = await siteWithForm()
    for (const value of ['a\u0000b', 'a\u0007b', 'a\u001bb']) {
      const res = await submit(siteId, validFields({ comment: value }))
      expect(res.status, JSON.stringify(value)).toBe(400)
      expect(await res.text()).toContain('Комментарий — Без управляющих символов')
    }
    // Табуляция и переводы строки — можно
    expect((await submit(siteId, validFields({ comment: 'а\tб\r\nв' }))).status).toBe(303)
    expect(await leadsOf(api, siteId)).toHaveLength(1)
  })

  it('поле с ключом constructor работает: тело разбирается без прототипа Object', async () => {
    const siteId = await siteWithForm()
    const fields = [
      { name: 'constructor', type: 'text', label: 'Компания', required: true },
      { name: 'tostring', type: 'text', label: 'Город' },
    ]
    await saveDraft(api, siteId, [formBlock({ ...formProps, fields })])
    await publish(api, siteId)
    const res = await submit(siteId, { constructor: 'ООО Ромашка', consent: 'yes' })
    expect(res.status).toBe(303)
    const [lead] = await leadsOf(api, siteId)
    expect(lead?.data).toEqual([
      { name: 'constructor', label: 'Компания', type: 'text', value: 'ООО Ромашка' },
      { name: 'tostring', label: 'Город', type: 'text', value: '' },
    ])
    // Не заполнено обязательное constructor — обычная ошибка «Заполните поле»
    const empty = await submit(
      siteId,
      { consent: 'yes' },
      { headers: { accept: 'application/json' } },
    )
    expect(await empty.json()).toMatchObject({
      error: { issues: [{ path: 'constructor', message: 'Компания — Заполните поле' }] },
    })
  })

  it('почта на кириллическом домене и в punycode принимается, как и в браузере', async () => {
    const siteId = await siteWithForm()
    for (const email of ['anna@пример.рф', 'anna@xn--e1afmkfd.xn--p1ai']) {
      expect((await submit(siteId, validFields({ email }))).status, email).toBe(303)
    }
    for (const email of ['a..b@example.ru', 'anna@example.r', 'a!b@example.ru']) {
      expect((await submit(siteId, validFields({ email }))).status, email).toBe(400)
    }
    const replyTo = (await outboxOf(api, siteId))
      .filter((mail) => mail.template === 'lead-new')
      .map((mail) => (mail.data as { replyTo?: string }).replyTo)
    expect(replyTo).toContain('anna@пример.рф')
    await sendAll()
    expect(mailer.sent.some((mail) => mail.to === 'anna@пример.рф')).toBe(true)
  })
})

describe('антиспам', () => {
  it('ловушка: ответ как при успехе, но заявки и писем нет', async () => {
    const siteId = await siteWithForm()
    const res = await submit(
      siteId,
      validFields({ website: 'https://spam.example', email: freshEmail() }),
    )
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe(`${SITE_ORIGIN}/?sent=lead#lead-sent`)
    expect(await leadsOf(api, siteId)).toEqual([])
    expect(await outboxOf(api, siteId)).toEqual([])
  })

  it('лимит по IP — на все отправки, лимит сайта — только на сохраняемые заявки', async () => {
    const limited = await createTestApi({
      leadLimits: {
        perIp: { max: 2, windowMs: 60_000 },
        perSite: { max: 2, windowMs: 60_000 },
        perSiteDailyBytes: 1024 * 1024 * 1024,
        smallLeadBytes: 8 * 1024,
      },
    })
    try {
      const limitedOwner = await limited.loginAs('owner')
      const siteId = await siteWithForm(limited, limitedOwner.headers)
      const from = (ip: string) => ({ testApi: limited, headers: { 'x-forwarded-for': ip } })
      // Ловушка и неверная форма тратят лимит своего IP…
      expect((await submit(siteId, validFields({ website: 'x' }), from('10.0.0.1'))).status).toBe(
        303,
      )
      expect((await submit(siteId, { name: 'Анна' }, from('10.0.0.1'))).status).toBe(400)
      const blocked = await submit(siteId, validFields(), from('10.0.0.1'))
      expect(blocked.status).toBe(429)
      expect(blocked.headers.get('retry-after')).not.toBeNull()
      expect(await blocked.text()).toContain('Слишком много заявок')

      // …но не лимит сайта: бот с многих IP, который заполняет ловушку, не выбьет его
      // у настоящих посетителей
      for (let ip = 10; ip < 20; ip += 1) {
        const res = await submit(siteId, validFields({ website: 'x' }), from(`10.0.1.${ip}`))
        expect(res.status).toBe(303)
      }
      expect((await submit(siteId, validFields(), from('10.0.0.2'))).status).toBe(303)
      expect((await submit(siteId, validFields(), from('10.0.0.3'))).status).toBe(303)
      // Лимит сайта (2 за окно) кончился на сохранённых заявках
      expect((await submit(siteId, validFields(), from('10.0.0.4'))).status).toBe(429)
      expect(await leadsOf(limited, siteId)).toHaveLength(2)
    } finally {
      await limited.close()
    }
  })

  it('дневной предел объёма: крупные — 429 со страницей, маленькие проходят, другой сайт принимает, через сутки — снова', async () => {
    const logs: string[] = []
    const limited = await createTestApi({
      log: (message) => logs.push(message),
      leadLimits: {
        perIp: { max: 1000, windowMs: 60_000 },
        perSite: { max: 1000, windowMs: 60_000 },
        // Две заявки с комментарием в 1000 кириллических символов (~2,2 КБ в базе) — и хватит
        perSiteDailyBytes: 3000,
        // Обычная заявка без комментария (~0,4 КБ) — маленькая, крупная — нет
        smallLeadBytes: 1000,
      },
    })
    try {
      const limitedOwner = await limited.loginAs('owner')
      const siteId = await siteWithForm(limited, limitedOwner.headers)
      const other = await siteWithForm(limited, limitedOwner.headers)
      const big = validFields({ comment: 'ж'.repeat(1000) })
      expect((await submit(siteId, big, { testApi: limited })).status).toBe(303)
      expect((await submit(siteId, big, { testApi: limited })).status).toBe(303)

      const full = await submit(siteId, big, { testApi: limited })
      expect(full.status).toBe(429)
      expect(full.headers.get('retry-after')).toBe('3600')
      expect(await full.text()).toContain('Форма сейчас не принимает заявки')
      expect(await leadsOf(limited, siteId)).toHaveLength(2)
      expect(logs.some((line) => line.includes('исчерпан дневной предел объёма'))).toBe(true)
      // Маленькая (честная) заявка проходит и сверх предела: спамер, набивший его крупными
      // заявками, не закрывает форму для всех. И с ней предел остаётся выбранным
      for (let index = 0; index < 3; index += 1) {
        expect((await submit(siteId, validFields(), { testApi: limited })).status).toBe(303)
      }
      expect(await leadsOf(limited, siteId)).toHaveLength(5)
      expect((await submit(siteId, big, { testApi: limited })).status).toBe(429)
      // В логе нет данных посетителя
      expect(logs.join('\n')).not.toContain('Анна')

      // Предел — у каждого сайта свой
      expect((await submit(other, big, { testApi: limited })).status).toBe(303)

      // Сутки прошли — заявки снова принимаются
      await limited.db
        .update(leads)
        .set({ createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })
        .where(eq(leads.siteId, siteId))
      expect((await submit(siteId, big, { testApi: limited })).status).toBe(303)
    } finally {
      await limited.close()
    }
  })
})

describe('письма о заявке', () => {
  it('владельцам: все поля экранированы, Reply-To посетителя, тема без его ввода', async () => {
    const siteId = await siteWithForm()
    const email = freshEmail()
    await submit(
      siteId,
      validFields({ name: '<script>alert(1)</script>', email, comment: 'Строка 1\nСтрока 2' }),
    )
    const queued = (await outboxOf(api, siteId)).filter((mail) => mail.template === 'lead-new')
    // По умолчанию — всем владельцам админки
    expect(queued.map((mail) => mail.recipient)).toContain(owner.user.email)

    await sendAll()
    const sent = mailer.sent.find((mail) => mail.to === owner.user.email && mail.replyTo === email)
    expect(sent?.subject).toMatch(/^Новая заявка с сайта «Ремонт \d+»$/)
    expect(sent?.html).not.toContain('<script>')
    expect(sent?.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(sent?.text).toContain('Комментарий: Строка 1\n  Строка 2')
    // Ссылка на заявку — в админку без id сайта: в установке сайт один
    expect(sent?.text).toMatch(/http:\/\/localhost:5173\/leads\/[0-9a-f-]{36}/)
  })

  it('адреса уведомлений из модуля уведомлений вместо владельцев', async () => {
    const siteId = await siteWithForm()
    const emails = await api.app.request(`/api/sites/${siteId}/notifications/email`, {
      method: 'PUT',
      headers: json(owner.headers),
      body: JSON.stringify({ addresses: ['Manager@Example.ru', 'boss@example.ru'] }),
    })
    expect(emails.status).toBe(200)
    await submit(siteId, validFields())
    const recipients = (await outboxOf(api, siteId))
      .filter((mail) => mail.template === 'lead-new')
      .map((mail) => mail.recipient)
      .sort()
    expect(recipients).toEqual(['boss@example.ru', 'manager@example.ru'])
  })

  it('смена адресов уведомлений: письмо владельцам и прежним адресам; без смены — нет', async () => {
    const siteId = await siteWithForm()
    const client = await api.loginAs('client', siteId)
    const put = (headers: Headers, addresses: string[]) =>
      api.app.request(`/api/sites/${siteId}/notifications/email`, {
        method: 'PUT',
        headers: json(headers),
        body: JSON.stringify({ addresses }),
      })
    const notices = async () =>
      (await outboxOf(api, siteId)).filter((mail) => mail.template === 'lead-recipients-changed')

    expect((await put(owner.headers, ['old@example.ru'])).status).toBe(200)
    expect((await notices()).map((mail) => mail.recipient)).toContain(owner.user.email)

    // Клиент перенаправляет заявки: узнают владельцы и прежний адрес. Письма о второй смене
    // узнаём по данным, а не по порядку строк: без ORDER BY база его не обещает
    expect((await put(client.headers, ['new@example.ru'])).status).toBe(200)
    const after = (await notices()).filter(
      (mail) => (mail.data as { targets?: string[] }).targets?.[0] === 'new@example.ru',
    )
    expect(after.map((mail) => mail.recipient)).toEqual(
      expect.arrayContaining([owner.user.email, 'old@example.ru']),
    )
    expect(after.map((mail) => mail.recipient)).not.toContain('new@example.ru')
    expect(after[0]?.data).toMatchObject({
      changedByEmail: client.user.email,
      targets: ['new@example.ru'],
    })

    // Те же адреса (в другом регистре) — писем нет
    const count = (await notices()).length
    expect((await put(client.headers, ['NEW@example.ru'])).status).toBe(200)
    expect(await notices()).toHaveLength(count)

    await sendAll()
    const mail = mailer.sent.find(
      (sent) => sent.to === 'old@example.ru' && sent.subject.startsWith('Получатели уведомлений'),
    )
    expect(mail?.text).toContain('Теперь заявки приходят: new@example.ru')
  })

  it('подтверждение посетителю: фиксированный текст, раз в сутки на адрес и сайт', async () => {
    const siteId = await siteWithForm()
    const email = freshEmail()
    await submit(siteId, validFields({ name: 'Купите слонов: spam.example', email }))
    await submit(siteId, validFields({ email: email.toUpperCase() }))
    const confirmations = (await outboxOf(api, siteId)).filter(
      (mail) => mail.template === 'lead-received',
    )
    expect(confirmations).toHaveLength(1)
    // В данных письма — только название сайта
    expect(confirmations[0]?.data).toEqual({ siteName: expect.stringMatching(/^Ремонт \d+$/) })

    await sendAll()
    const mail = mailer.sent.find((sent) => sent.to === email)
    expect(mail?.subject).toMatch(/^Заявка получена — Ремонт \d+$/)
    expect(`${mail?.text}${mail?.html}`).not.toContain('слонов')
    expect(mail?.replyTo).toBeUndefined()

    // Сутки прошли — снова можно. Двигаем время постановки прежнего письма назад
    await api.db
      .update(mailOutbox)
      .set({ createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })
      .where(and(eq(mailOutbox.siteId, siteId), eq(mailOutbox.template, 'lead-received')))
    await submit(siteId, validFields({ email }))
    const again = (await outboxOf(api, siteId)).filter((row) => row.template === 'lead-received')
    expect(again).toHaveLength(2)
  })

  it('подтверждение — раз в сутки на ящик: адреса с плюсом и gmail с точками не обходят лимит', async () => {
    const siteId = await siteWithForm()
    const user = `vasya${++visitorCount}`
    const sameBox = [
      `${user}+spam1@example.ru`,
      `${user}+spam2@example.ru`,
      `${user.toUpperCase()}@EXAMPLE.RU`,
      `${user}@example.ru`,
    ]
    for (const email of sameBox) {
      expect((await submit(siteId, validFields({ email }))).status, email).toBe(303)
    }
    const gmail = `pe.tya${visitorCount}`
    for (const email of [
      `${gmail}+a@gmail.com`,
      `${gmail.replace('.', '')}@googlemail.com`,
      `${gmail.replace('.', '')}+b@gmail.com`,
    ]) {
      expect((await submit(siteId, validFields({ email }))).status, email).toBe(303)
    }
    // Другой ящик того же домена — своё подтверждение
    await submit(siteId, validFields({ email: `other${visitorCount}@example.ru` }))

    const confirmations = (await outboxOf(api, siteId))
      .filter((mail) => mail.template === 'lead-received')
      .map((mail) => mail.recipient)
    // Письмо уходит на адрес, который ввели первым, а не на сведённый ящик
    expect(confirmations.sort()).toEqual(
      [
        `${user}+spam1@example.ru`,
        `${gmail}+a@gmail.com`,
        `other${visitorCount}@example.ru`,
      ].sort(),
    )
    // Заявки при этом все на месте: лимит только на подтверждения
    expect(await leadsOf(api, siteId)).toHaveLength(8)
  })

  it('подтверждения нет без почты, при выключенном подтверждении и тому же адресу с другого сайта — есть', async () => {
    const siteId = await siteWithForm()
    await submit(siteId, validFields())
    expect((await outboxOf(api, siteId)).some((mail) => mail.template === 'lead-received')).toBe(
      false,
    )

    const quiet = await siteWithForm()
    await api.db.update(sites).set({ leadConfirmation: false }).where(eq(sites.id, quiet))
    const email = freshEmail()
    await submit(quiet, validFields({ email }))
    expect((await outboxOf(api, quiet)).map((mail) => mail.template)).not.toContain('lead-received')

    const other = await siteWithForm()
    await submit(other, validFields({ email }))
    expect((await outboxOf(api, other)).map((mail) => mail.template)).toContain('lead-received')
  })

  it('суточный потолок подтверждений сайта: заявка и письмо владельцам есть, письма посетителю нет', async () => {
    const logs: string[] = []
    const logged = await createTestApi({ mail: memoryMailer(), log: (line) => logs.push(line) })
    try {
      const loggedOwner = await logged.loginAs('owner')
      const siteId = await siteWithForm(logged, loggedOwner.headers)
      // Подтверждения, ушедшие за сутки: счёт — по очереди писем, он переживает перезапуск API
      const max = dailyMailLimits.leadConfirmations.max
      await logged.db.insert(mailOutbox).values(
        Array.from({ length: max }, (_, i) => ({
          template: 'lead-received',
          recipient: `sent-${i}@example.ru`,
          recipientKey: mailboxKey(`sent-${i}@example.ru`),
          siteId,
          status: 'sent' as const,
          sentAt: new Date(),
        })),
      )
      for (const email of [freshEmail(), freshEmail()]) {
        const res = await submit(siteId, validFields({ email }), { testApi: logged })
        expect(res.status).toBe(303)
      }
      expect(await leadsOf(logged, siteId)).toHaveLength(2)
      const queued = (await outboxOf(logged, siteId)).map((mail) => mail.template)
      expect(queued.filter((template) => template === 'lead-received')).toHaveLength(max)
      expect(queued.filter((template) => template === 'lead-new')).toHaveLength(2)
      // В журнале — одна строка, а не на каждую заявку
      expect(logs.filter((line) => line.includes('суточный предел подтверждений'))).toHaveLength(1)

      // Потолок у каждого сайта свой
      const other = await siteWithForm(logged, loggedOwner.headers)
      await submit(other, validFields({ email: freshEmail() }), { testApi: logged })
      expect((await outboxOf(logged, other)).map((mail) => mail.template)).toContain(
        'lead-received',
      )
    } finally {
      await logged.close()
    }
  })

  it('почта выключена: заявка сохраняется, писем нет, раздел говорит об этом', async () => {
    const off = await createTestApi({ mail: 'off' })
    try {
      const offOwner = await off.loginAs('owner')
      const siteId = await siteWithForm(off, offOwner.headers)
      const res = await submit(siteId, validFields({ email: freshEmail() }), { testApi: off })
      expect(res.status).toBe(303)
      expect(await leadsOf(off, siteId)).toHaveLength(1)
      expect(await outboxOf(off, siteId)).toEqual([])
      const list = await off.app.request(leadsUrl(siteId), { headers: offOwner.headers })
      expect(await list.json()).toMatchObject({
        notifications: {
          enabled: false,
          reason: 'Почта не настроена (тест)',
          recipients: 'owners',
        },
      })
    } finally {
      await off.close()
    }
  })

  it('одна транзакция: не записалось письмо — нет и заявки', async () => {
    const broken = await createTestApi()
    try {
      const brokenOwner = await broken.loginAs('owner')
      const siteId = await siteWithForm(broken, brokenOwner.headers)
      await broken.db.execute(sql`CREATE FUNCTION fail_outbox() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'очередь писем сломана (тест)'; END $$ LANGUAGE plpgsql`)
      await broken.db.execute(
        sql`CREATE TRIGGER fail_outbox BEFORE INSERT ON mail_outbox FOR EACH ROW EXECUTE FUNCTION fail_outbox()`,
      )
      const res = await submit(siteId, validFields(), { testApi: broken })
      expect(res.status).toBe(500)
      expect(await res.text()).toContain('Заявка не сохранена')
      expect(await leadsOf(broken, siteId)).toEqual([])
      expect(await outboxOf(broken, siteId)).toEqual([])
    } finally {
      await broken.close()
    }
  })
})

describe('раздел «Заявки» в админке', () => {
  it('новые сверху, фильтр по статусу, «обработана», возврат в новые и удаление', async () => {
    const siteId = await siteWithForm()
    await submit(siteId, validFields({ name: 'Первая' }))
    await submit(siteId, validFields({ name: 'Вторая' }))
    const list = async (query = '') => {
      const res = await api.app.request(`${leadsUrl(siteId)}${query}`, { headers: owner.headers })
      expect(res.status).toBe(200)
      return ((await res.json()) as { items: { id: string; data: { value: unknown }[] }[] }).items
    }
    const [second, first] = await list()
    expect(second?.data[0]?.value).toBe('Вторая')
    expect(first?.data[0]?.value).toBe('Первая')

    const patch = (id: string, status: string) =>
      api.app.request(`${leadsUrl(siteId)}/${id}`, {
        method: 'PATCH',
        headers: json(owner.headers),
        body: JSON.stringify({ status }),
      })
    const processed = await patch(first?.id ?? '', 'processed')
    expect(processed.status).toBe(200)
    expect(await processed.json()).toMatchObject({
      status: 'processed',
      processedAt: expect.any(String),
    })
    expect((await list('?status=new')).map((lead) => lead.id)).toEqual([second?.id])
    expect((await list('?status=processed')).map((lead) => lead.id)).toEqual([first?.id])
    expect((await patch(first?.id ?? '', 'new')).status).toBe(200)
    expect(await list('?status=processed')).toEqual([])

    const card = await api.app.request(`${leadsUrl(siteId)}/${second?.id}`, {
      headers: owner.headers,
    })
    expect(await card.json()).toMatchObject({ id: second?.id, formTitle: 'Оставьте заявку' })

    const removed = await api.app.request(`${leadsUrl(siteId)}/${second?.id}`, {
      method: 'DELETE',
      headers: owner.headers,
    })
    expect(removed.status).toBe(204)
    expect((await list()).map((lead) => lead.id)).toEqual([first?.id])
    const again = await api.app.request(`${leadsUrl(siteId)}/${second?.id}`, {
      method: 'DELETE',
      headers: owner.headers,
    })
    expect(again.status).toBe(404)
  })

  it('последние заявки для обзора: limit штук, новые сверху, только поля карточки', async () => {
    const siteId = await siteWithForm()
    for (const name of ['Первая', 'Вторая', 'Третья', 'Четвёртая']) {
      await submit(siteId, validFields({ name }))
    }
    const recent = async (query = '') =>
      api.app.request(`${leadsUrl(siteId)}/recent${query}`, { headers: owner.headers })

    const byDefault = await recent()
    expect(byDefault.status).toBe(200)
    const { items } = (await byDefault.json()) as { items: Record<string, unknown>[] }
    expect(items.map((lead) => (lead.data as { value: unknown }[])[0]?.value)).toEqual([
      'Четвёртая',
      'Третья',
      'Вторая',
    ])
    expect(Object.keys(items[0] ?? {}).sort()).toEqual(
      [
        'createdAt',
        'data',
        'formTitle',
        'id',
        'pageId',
        'pageSlug',
        'recordTitle',
        'source',
        'status',
      ].sort(),
    )

    const one = (await (await recent('?limit=1')).json()) as { items: unknown[] }
    expect(one.items).toHaveLength(1)
    for (const bad of ['?limit=0', '?limit=21', '?limit=abc', '?limit=-1', '?limit=1.5']) {
      expect((await recent(bad)).status, bad).toBe(400)
    }
  })

  it('счётчик новых заявок — в данных сайта (null, если роли заявки не видны)', async () => {
    const siteId = await siteWithForm()
    await submit(siteId, validFields())
    await submit(siteId, validFields())
    const site = await api.app.request(`/api/sites/${siteId}`, { headers: owner.headers })
    expect(await site.json()).toMatchObject({ newLeads: 2 })

    const editor = await api.loginAs('editor', siteId)
    const editorView = await api.app.request(`/api/sites/${siteId}`, { headers: editor.headers })
    expect(await editorView.json()).toMatchObject({ newLeads: null })
    const { token } = await api.createToken(siteId)
    const tokenView = await api.app.request(`/api/sites/${siteId}`, {
      headers: { authorization: `Bearer ${token}` },
    })
    expect(await tokenView.json()).toMatchObject({ newLeads: null })
  })

  it('права: владелец и клиент — да, редактор — 403, чужой сайт — 404, токен MCP — 403', async () => {
    const siteId = await siteWithForm()
    await submit(siteId, validFields())
    const [lead] = await leadsOf(api, siteId)
    const client = await api.loginAs('client', siteId)
    const editor = await api.loginAs('editor', siteId)
    const stranger = await api.loginAs('client') // клиент демо-сайта: этот сайт ему чужой
    const { token } = await api.createToken(siteId)
    const bearer = { authorization: `Bearer ${token}` }
    const settingsBody = JSON.stringify({ retentionDays: 30, confirmToVisitor: false })

    const requests = (headers: Headers) => [
      api.app.request(leadsUrl(siteId), { headers }),
      api.app.request(`${leadsUrl(siteId)}/recent`, { headers }),
      api.app.request(`${leadsUrl(siteId)}/summary`, { headers }),
      api.app.request(`${leadsUrl(siteId)}/export`, { headers }),
      api.app.request(`${leadsUrl(siteId)}/settings`, { headers }),
      api.app.request(`${leadsUrl(siteId)}/${lead?.id}`, { headers }),
      api.app.request(`${leadsUrl(siteId)}/settings`, {
        method: 'PUT',
        headers: json(headers),
        body: settingsBody,
      }),
      api.app.request(`${leadsUrl(siteId)}/${lead?.id}`, {
        method: 'PATCH',
        headers: json(headers),
        body: JSON.stringify({ status: 'processed' }),
      }),
    ]
    for (const res of await Promise.all(requests(client.headers))) expect(res.status).toBe(200)
    for (const res of await Promise.all(requests(editor.headers))) expect(res.status).toBe(403)
    for (const res of await Promise.all(requests(stranger.headers))) expect(res.status).toBe(404)
    for (const res of await Promise.all(requests(bearer))) {
      expect(res.status).toBe(403)
      expect(await res.json()).toMatchObject({
        error: { message: expect.stringContaining('Токену API заявки недоступны') },
      })
    }
    // Удаляет и клиент: это его заявки (в том числе по просьбе посетителя)
    const removed = await api.app.request(`${leadsUrl(siteId)}/${lead?.id}`, {
      method: 'DELETE',
      headers: client.headers,
    })
    expect(removed.status).toBe(204)
  })

  it('CSV: формулы обезврежены, BOM, разделитель «;», файл для скачивания', async () => {
    const siteId = await siteWithForm()
    await submit(
      siteId,
      validFields({ name: '=HYPERLINK("https://evil.example")', comment: '@SUM(1)' }),
    )
    const res = await api.app.request(`${leadsUrl(siteId)}/export`, { headers: owner.headers })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="leads-.+\.csv"$/)
    const bytes = new Uint8Array(await res.arrayBuffer())
    // BOM: иначе Excel прочтёт UTF-8 как Windows-1251
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const csv = new TextDecoder().decode(bytes)
    const [header, row] = csv.split('\r\n')
    expect(header).toBe(
      '"Дата (МСК)";"Статус";"Страница";"Форма";"Имя";"Телефон";"Почта";"Комментарий";"Услуга";"Перезвоните мне";"utm_source";"utm_medium";"utm_campaign";"utm_content";"utm_term";"Адрес страницы";"Домен Referer"',
    )
    expect(row).toContain(`"'=HYPERLINK(""https://evil.example"")"`)
    expect(row).toContain(`"'@SUM(1)"`)
    expect(row).toContain('"новая";"/";"Оставьте заявку"')
    expect(row).toContain('"нет"')
  })

  it('CSV потоком: заявка, поступившая после расчёта колонок, целиком остаётся до следующей выгрузки', async () => {
    const siteId = await siteWithForm()
    await submit(siteId, validFields())
    const exportCsv = () =>
      api.app.request(`${leadsUrl(siteId)}/export`, { headers: owner.headers })
    const res = await exportCsv()
    // Второй ответ начнём читать только после вставки. До чтения он не держит снимок.
    const pending = await exportCsv()
    const reader = res.body?.getReader()
    if (!reader) throw new Error('Нет потока CSV')
    const header = await reader.read()
    expect(new TextDecoder().decode(header.value)).not.toContain('Телефон (2)')
    // Заголовок уже сформирован. Вставку ставим перед чтением первой порции,
    // не дожидаясь её завершения на единственном соединении PGlite.
    const inserted = api.db
      .insert(leads)
      .values({
        siteId,
        pageSlug: 'index',
        blockId: 'new',
        formTitle: 'Два телефона',
        data: [
          { name: 'phone', label: 'Телефон', type: 'phone', value: '11111' },
          { name: 'phone2', label: 'Телефон', type: 'phone', value: '22222' },
        ],
        consentText: 'Согласен',
        consentPolicyUrl: '/privacy',
        consentedAt: new Date(),
      })
      .execute()
    const csv = new TextDecoder().decode((await reader.read()).value)
    expect((await reader.read()).done).toBe(true)
    await inserted
    expect(csv).toContain('Анна')
    expect(csv).not.toContain('Два телефона')
    const next = await pending.text()
    expect(next).toContain('Телефон (2)')
    expect(next).toContain('"11111";"22222"')
  })

  it('CSV потоком: отмена скачивания освобождает соединение', async () => {
    const siteId = await siteWithForm()
    await submit(siteId, validFields())
    const res = await api.app.request(`${leadsUrl(siteId)}/export`, { headers: owner.headers })
    const reader = res.body?.getReader()
    expect((await reader?.read())?.done).toBe(false)
    await reader?.cancel()
    expect(await leadsOf(api, siteId)).toHaveLength(1)
  })

  it('CSV потоком: остановленное скачивание само отпускает соединение', async () => {
    const siteId = await siteWithForm()
    await submit(siteId, validFields())
    const reader = exportLeads(api.db, siteId, 20).getReader()
    expect((await reader.read()).done).toBe(false)
    // Клиент больше не читает. Пока снимок открыт, PGlite не ответил бы и на этот запрос
    expect(await leadsOf(api, siteId)).toHaveLength(1)
    await expect(reader.read()).rejects.toThrow('выгрузка прервана')
  })

  it('CSV потоком: заявки больше одной порции — все, по одному разу, новые сверху', async () => {
    const siteId = await siteWithForm()
    // Больше двух порций, а время повторяется тройками: граница порции попадает внутрь
    // одинакового created_at, и курсор должен развести строки по id
    const total = LEADS_EXPORT_BATCH * 2 + 7
    const base = Date.now()
    await api.db.insert(leads).values(
      Array.from({ length: total }, (_, index) => {
        // У заявки с «Городом» своё, самое старое время: id случайные, и при общем времени
        // она не всегда была бы последней
        const group = index === total - 1 ? Math.floor(index / 3) + 1 : Math.floor(index / 3)
        const at = new Date(base - group * 1000)
        return {
          siteId,
          pageSlug: 'index',
          blockId: 'lead',
          formTitle: 'Оставьте заявку',
          data: [
            { name: 'name', label: 'Имя', type: 'name' as const, value: `Заявка ${index}` },
            ...(index === total - 1
              ? [{ name: 'city', label: 'Город', type: 'text' as const, value: 'Тверь' }]
              : []),
          ],
          consentText: 'Согласен',
          consentPolicyUrl: '/privacy',
          consentedAt: at,
          createdAt: at,
        }
      }),
    )
    const res = await api.app.request(`${leadsUrl(siteId)}/export`, { headers: owner.headers })
    expect(res.status).toBe(200)
    const [header, ...rows] = (await res.text()).split('\r\n')
    // Подписи всех заявок, свежая форма слева: «Город» есть только у самой старой
    expect(header).toBe(
      '"Дата (МСК)";"Статус";"Страница";"Форма";"Имя";"Город";"utm_source";"utm_medium";"utm_campaign";"utm_content";"utm_term";"Адрес страницы";"Домен Referer"',
    )
    expect(rows.at(-1)).toBe('')
    const indexes = rows.slice(0, -1).map((row) => Number(/"Заявка (\d+)"/.exec(row)?.[1]))
    expect(indexes).toHaveLength(total)
    expect(new Set(indexes).size).toBe(total)
    // Новые сверху: время (номер тройки) не растёт
    const groups = indexes.map((index) =>
      index === total - 1 ? Math.floor(index / 3) + 1 : Math.floor(index / 3),
    )
    expect(groups).toEqual([...groups].sort((a, b) => a - b))
    expect(rows.at(-2)).toContain('"Тверь"')
  })

  it('CSV потоком: сбой посреди выгрузки рвёт ответ, а не отдаёт обрезанный файл', async () => {
    const siteId = await siteWithForm()
    const base = Date.now()
    // Первая порция целая, а самая старая заявка во второй порции не читается: так выглядит
    // сбой базы посреди выгрузки, когда заголовки и статус 200 уже ушли
    await api.db.insert(leads).values(
      Array.from({ length: LEADS_EXPORT_BATCH + 1 }, (_, index) => ({
        siteId,
        pageSlug: 'index',
        blockId: 'lead',
        formTitle: 'Оставьте заявку',
        data: [
          {
            name: 'name',
            label: 'Имя',
            type: 'name' as const,
            value: (index === LEADS_EXPORT_BATCH ? {} : `Заявка ${index}`) as string,
          },
        ],
        consentText: 'Согласен',
        consentPolicyUrl: '/privacy',
        consentedAt: new Date(base - index * 1000),
        createdAt: new Date(base - index * 1000),
      })),
    )
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const res = await api.app.request(`${leadsUrl(siteId)}/export`, { headers: owner.headers })
      expect(res.status).toBe(200)
      // Тело не дочитывается: браузер (fetch и blob в админке) видит сбой, а не «скачан»
      await expect(res.text()).rejects.toThrow()
      expect(errors).toHaveBeenCalledWith(
        `Выгрузка CSV заявок сайта ${siteId} оборвалась`,
        expect.anything(),
      )
      expect(JSON.stringify(errors.mock.calls)).not.toContain('Заявка 1')
    } finally {
      errors.mockRestore()
    }
  })

  it('CSV потоком: удалили граничную заявку между порциями — выгрузка не обрывается', async () => {
    const siteId = await siteWithForm()
    const base = Date.now()
    await api.db.insert(leads).values(
      Array.from({ length: 5 }, (_, index) => ({
        siteId,
        pageSlug: 'index',
        blockId: 'lead',
        formTitle: 'Оставьте заявку',
        data: [{ name: 'name', label: 'Имя', type: 'name' as const, value: `Заявка ${index}` }],
        consentText: 'Согласен',
        consentPolicyUrl: '/privacy',
        consentedAt: new Date(base - index * 1000),
        createdAt: new Date(base - index * 1000),
      })),
    )
    const repo = leadsRepo(api.db)
    const first = await repo.exportBatch(siteId, undefined, 2)
    const last = first.at(-1)
    if (!last) throw new Error('Пустая порция')
    // Граничную заявку удалили (руками или чисткой по сроку), пока выгрузка шла
    await repo.remove(siteId, last.id)
    const rest = await repo.exportBatch(siteId, { at: last.cursorAt, id: last.id }, 10)
    expect([...first, ...rest].map((lead) => lead.data[0]?.value)).toEqual([
      'Заявка 0',
      'Заявка 1',
      'Заявка 2',
      'Заявка 3',
      'Заявка 4',
    ])
  })

  it('заявка со страницы с самым длинным адресом принимается: письмо о ней собирается', async () => {
    const siteId = await siteWithForm()
    const part = (length: number) => 'a'.repeat(length)
    const longest = [part(49), part(49), part(49), part(50)].join('/')
    expect(longest).toHaveLength(PAGE_PATH_MAX)
    for (const address of [`${part(34)}/${part(34)}`, `${part(34)}/${part(35)}`, longest]) {
      await api.publishPage(address, siteId)
      await api.db
        .update(pages)
        .set({ published: PageContent.parse({ blocks: [formBlock()] }) })
        .where(and(eq(pages.siteId, siteId), eq(pages.slug, address)))
      const res = await submit(siteId, validFields(), { slug: encodeURIComponent(address) })
      expect(res.status, `${address.length} знаков`).toBe(303)
      const [lead] = await api.db.select().from(leads).where(eq(leads.pageSlug, address))
      expect(lead?.siteId).toBe(siteId)
      const mails = await api.db
        .select()
        .from(mailOutbox)
        .where(eq(mailOutbox.leadId, lead?.id ?? ''))
      expect(mails.map(({ data }) => data)).toContainEqual(
        expect.objectContaining({ pagePath: `/${address}` }),
      )
    }
  })

  it('CSV: переставили поля в форме — колонки идут как в самой свежей заявке', async () => {
    const siteId = await siteWithForm()
    const name = (value: string): StoredLeadField => ({
      name: 'name',
      label: 'Имя',
      type: 'name',
      value,
    })
    const phone = (value: string): StoredLeadField => ({
      name: 'phone',
      label: 'Телефон',
      type: 'phone',
      value,
    })
    const base = Date.now()
    const lead = (data: StoredLeadField[], ageMs: number) => ({
      siteId,
      pageSlug: 'index',
      blockId: 'lead',
      formTitle: 'Оставьте заявку',
      data,
      consentText: 'Согласен',
      consentPolicyUrl: '/privacy',
      consentedAt: new Date(base - ageMs),
      createdAt: new Date(base - ageMs),
    })
    await api.db
      .insert(leads)
      .values([
        lead([name('Старая'), phone('+7 900 000-00-01')], 2000),
        lead([phone('+7 900 000-00-02'), name('Новая')], 1000),
      ])
    expect(await leadsRepo(api.db).exportColumns(siteId)).toEqual([
      { label: 'Телефон', nth: 1 },
      { label: 'Имя', nth: 1 },
    ])

    // Второе поле с той же подписью — своя колонка, и перестановка полей значения не путает
    const second = (value: string) => ({ ...phone(value), name: 'phone2' })
    await api.db
      .insert(leads)
      .values([
        lead([phone('111'), second('222')], 500),
        lead([second('444'), name('Анна'), phone('333')], 100),
      ])
    const res = await api.app.request(`${leadsUrl(siteId)}/export`, { headers: owner.headers })
    const rows = (await res.text()).trim().split('\r\n')
    const cells = rows.map((row) => row.split(';').slice(4, 7))
    expect(cells).toEqual([
      ['"Телефон (2)"', '"Имя"', '"Телефон"'],
      ['"444"', '"Анна"', '"333"'],
      ['"222"', '""', '"111"'],
      ['""', '"Новая"', `"'+7 900 000-00-02"`],
      ['""', '"Старая"', `"'+7 900 000-00-01"`],
    ])
  })

  it('CSV: готовый суффикс подписи и служебное название не дублируют колонки', async () => {
    const siteId = await siteWithForm()
    await api.db.insert(leads).values({
      siteId,
      pageSlug: 'index',
      blockId: 'lead',
      formTitle: 'Заявка',
      data: ['Телефон', 'Телефон', 'Телефон (2)', 'Статус'].map((label, i) => ({
        name: `field${i}`,
        type: 'text' as const,
        label,
        value: String(i + 1),
      })),
      consentText: 'Согласен',
      consentPolicyUrl: '/privacy',
      consentedAt: new Date(),
    })
    const res = await api.app.request(`${leadsUrl(siteId)}/export`, { headers: owner.headers })
    const [header, row] = (await res.text())
      .trim()
      .split('\r\n')
      .map((line) => line.split(';'))
    expect(new Set(header).size).toBe(header?.length)
    expect(header?.slice(4, 8)).toEqual([
      '"Телефон"',
      '"Телефон (3)"',
      '"Телефон (2)"',
      '"Статус (2)"',
    ])
    expect(row?.slice(4, 8)).toEqual(['"1"', '"2"', '"3"', '"4"'])
  })

  it('опубликованная форма, которая не проходит нынешнюю схему: 404 и строка в лог', async () => {
    const logs: string[] = []
    const logged = await createTestApi({ log: (message) => logs.push(message) })
    try {
      const loggedOwner = await logged.loginAs('owner')
      const siteId = await siteWithForm(logged, loggedOwner.headers)
      // Так выглядит форма, опубликованная до запрета переносов в вариантах: вариант с табуляцией
      // из Excel
      const [page] = await logged.db
        .select({ id: pages.id, published: pages.published })
        .from(pages)
        .where(and(eq(pages.siteId, siteId), eq(pages.slug, 'index')))
      if (!page?.published) throw new Error('Страница не опубликована')
      const broken = structuredClone(page.published)
      const block = broken.blocks.find((candidate) => candidate.id === 'lead')
      const props = block?.props as { fields: Array<{ name: string }> }
      props.fields = props.fields.map((field) =>
        field.name === 'service' ? { ...field, options: [{ label: 'Ремонт\tванной' }] } : field,
      )
      await logged.db.update(pages).set({ published: broken }).where(eq(pages.id, page.id))

      const res = await submit(siteId, validFields(), { testApi: logged })
      expect(res.status).toBe(404)
      expect(logs.some((line) => line.includes('не проходит схему') && line.includes(siteId))).toBe(
        true,
      )
      expect(logs.join('\n')).not.toContain('Анна')
    } finally {
      await logged.close()
    }
  })

  it('настройки заявок: схема, сохранение и чтение; у нового сайта подтверждение выключено', async () => {
    // Подтверждение — письмо на адрес, который вводит аноним: новый сайт без него, владелец
    // включает его сам
    const siteId = await api.createSite('Новый сайт')
    const url = `${leadsUrl(siteId)}/settings`
    const initial = await api.app.request(url, { headers: owner.headers })
    expect(await initial.json()).toEqual({ retentionDays: 180, confirmToVisitor: false })
    // Адресов в настройках заявок больше нет: их ведёт модуль уведомлений
    const bad = await api.app.request(url, {
      method: 'PUT',
      headers: json(owner.headers),
      body: JSON.stringify({
        recipients: ['m@example.ru'],
        retentionDays: 30,
        confirmToVisitor: true,
      }),
    })
    expect(bad.status).toBe(400)
    const saved = await api.app.request(url, {
      method: 'PUT',
      headers: json(owner.headers),
      body: JSON.stringify({ retentionDays: 30, confirmToVisitor: false }),
    })
    expect(await saved.json()).toEqual({ retentionDays: 30, confirmToVisitor: false })
    const before = await api.app.request(leadsUrl(siteId), { headers: owner.headers })
    expect(await before.json()).toMatchObject({
      notifications: { enabled: true, recipients: 'owners', targets: [] },
    })
    await api.app.request(`/api/sites/${siteId}/notifications/email`, {
      method: 'PUT',
      headers: json(owner.headers),
      body: JSON.stringify({ addresses: ['m@example.ru'] }),
    })
    const list = await api.app.request(leadsUrl(siteId), { headers: owner.headers })
    expect(await list.json()).toMatchObject({
      notifications: { enabled: true, recipients: 'custom', targets: ['m@example.ru'] },
    })
  })
})

describe('удаление заявки и письма о ней', () => {
  it('удалили заявку — удалились и её письма в очереди: копия полей и почта посетителя', async () => {
    const siteId = await siteWithForm()
    const email = freshEmail()
    await submit(siteId, validFields({ email, comment: 'Секретный комментарий' }))
    await submit(siteId, validFields({ name: 'Другая' }))
    const all = await leadsOf(api, siteId)
    const first = all.find((lead) => lead.data[0]?.value === 'Анна')
    const second = all.find((lead) => lead.data[0]?.value === 'Другая')
    const ofLead = (leadId: string | undefined) =>
      api.db
        .select({ template: mailOutbox.template, recipient: mailOutbox.recipient })
        .from(mailOutbox)
        .where(eq(mailOutbox.leadId, leadId ?? crypto.randomUUID()))
    expect((await ofLead(first?.id)).map((mail) => mail.template)).toContain('lead-received')

    const res = await api.app.request(`${leadsUrl(siteId)}/${first?.id}`, {
      method: 'DELETE',
      headers: owner.headers,
    })
    expect(res.status).toBe(204)
    expect(await ofLead(first?.id)).toEqual([])
    const left = await outboxOf(api, siteId)
    expect(left.map((mail) => mail.recipient)).not.toContain(email)
    expect(JSON.stringify(left)).not.toContain('Секретный комментарий')
    // Письма другой заявки на месте
    expect((await ofLead(second?.id)).length).toBeGreaterThan(0)
  })
})

describe('срок хранения', () => {
  it('чистка удаляет заявки старше срока своего сайта, остальные остаются', async () => {
    const short = await siteWithForm()
    const long = await siteWithForm()
    await api.db.update(sites).set({ leadRetentionDays: 7 }).where(eq(sites.id, short))
    await api.db.update(sites).set({ leadRetentionDays: 30 }).where(eq(sites.id, long))
    for (const siteId of [short, long]) {
      await submit(siteId, validFields({ name: 'Старая' }))
      await submit(siteId, validFields({ name: 'Свежая' }))
    }
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000)
    await api.db
      .update(leads)
      .set({ createdAt: tenDaysAgo })
      .where(sql`${leads.data}->0->>'value' = 'Старая'`)

    const removed = await leadsRepo(api.db).cleanup(new Date())
    expect(removed).toBeGreaterThanOrEqual(1)
    // Письма о старой заявке ушли вместе с ней
    const oldMail = await api.db
      .select({ id: mailOutbox.id })
      .from(mailOutbox)
      .where(sql`${mailOutbox.data}::text like '%Старая%' and ${mailOutbox.siteId} = ${short}`)
    expect(oldMail).toEqual([])
    const names = async (siteId: string) =>
      (await leadsOf(api, siteId)).map((lead) => lead.data[0]?.value).sort()
    expect(await names(short)).toEqual(['Свежая'])
    expect(await names(long)).toEqual(['Свежая', 'Старая'])
  })
})

describe('каталог', () => {
  it('пример блока формы проходит схему страницы в API', async () => {
    const siteId = await siteWithForm()
    await saveDraft(api, siteId, [{ id: 'example', type: 'form', props: form.example }])
  })

  it('вариант выбора с переводом строки не сохранить: сервер такой выбор не принял бы', async () => {
    const siteId = await siteWithForm()
    const fields = formProps.fields.map((field) =>
      field.name === 'service' ? { ...field, options: [{ label: 'Ремонт\nванной' }] } : field,
    )
    const res = await api.app.request(`/api/sites/${siteId}/pages/index`, {
      method: 'PUT',
      headers: json(owner.headers),
      body: JSON.stringify({
        title: 'Главная',
        content: { blocks: [formBlock({ ...formProps, fields })] },
      }),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('Без переводов строки и управляющих символов')
  })
})
