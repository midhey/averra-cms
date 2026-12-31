import { defaultHeader } from '@averra/schema'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { pages, recordMoves, records } from '../../db/schema'
import { recordsApi, type TestRecord } from './testing'
import { type RecordTypeView, restoreRecordTemplates } from './types-repo'

// Типы записей и записи: создание из предустановки, поля и значения, публикация, адреса, права

const api = await recordsApi()
afterAll(api.close)
beforeEach(api.reset)
const { base, send, ok, refusal, type, add, read, readType, saveType, savePage, pageUrl } = api

const text = (name: string, extra: Record<string, unknown> = {}) => ({
  type: 'text',
  name,
  label: name,
  ...extra,
})
const cards = { type: 'custom', key: 'komanda', title: 'Команда', accusative: 'человека' }
const custom = (createSection = true) =>
  type({
    preset: 'custom',
    key: cards.key,
    title: cards.title,
    accusative: cards.accusative,
    createSection,
  })
const saveRecord = (id: string, body: Record<string, unknown>, headers?: Record<string, string>) =>
  send('PUT', `${base}/records/${id}`, body, headers)
const moveRecord = (id: string, slug: string) =>
  send('POST', `${base}/records/${id}/move`, { slug })

describe('новый тип из предустановки', () => {
  it('«Услуги»: тип, черновик шаблона и черновик раздела; на сайте ничего не меняется', async () => {
    const { type: services, section } = await type({ preset: 'services' })
    expect(section).toEqual({ slug: 'uslugi', created: true })
    expect(services).toMatchObject({
      key: 'uslugi',
      title: 'Услуги',
      accusative: 'услугу',
      section: { slug: 'uslugi', published: false },
      ownPages: true,
      template: { slug: '-uslugi', published: false },
      records: 0,
      pagesLive: false,
    })
    expect(services.fields.map((field) => field.name)).toEqual([
      'photo',
      'price',
      'short',
      'included',
      'description',
    ])
    // Шаблон открывается в редакторе по своему адресу, но страницей в списке не считается
    const template = await ok<{ draft: { seo?: unknown } }>(await send('GET', pageUrl('-uslugi')))
    expect(template.draft.seo).toEqual({ noindex: true })
    const list = await ok<{ slug: string }[]>(await send('GET', `${base}/pages`))
    expect(list.map(({ slug }) => slug)).toContain('uslugi')
    expect(list.map(({ slug }) => slug)).not.toContain('-uslugi')
    expect(api.requested).toEqual([])
  })

  it('«Портфолио» связано с «Услугами», только если они уже есть', async () => {
    const { type: alone } = await type({ preset: 'portfolio' })
    expect(alone.fields.map((field) => field.name)).toEqual(['photos', 'year', 'story'])
    await api.reset()
    await type({ preset: 'services' })
    const { type: linked } = await type({ preset: 'portfolio' })
    expect(linked.fields.find((field) => field.name === 'service')).toMatchObject({
      type: 'relation',
      recordType: 'uslugi',
    })
  })

  it('адрес раздела занят страницей — она и становится разделом, как есть', async () => {
    await savePage('uslugi', { title: 'Наши услуги' })
    const { type: services, section } = await type({ preset: 'services' })
    expect(section).toEqual({ slug: 'uslugi', created: false })
    expect(services.section).toEqual({ slug: 'uslugi', title: 'Наши услуги', published: true })
    const page = await ok<{ title: string; draft: unknown }>(await send('GET', pageUrl('uslugi')))
    expect(page).toMatchObject({ title: 'Наши услуги', draft: { blocks: [] } })
  })

  it('без раздела, повторный ключ и страница, занятая другим типом', async () => {
    const { section } = await custom(false)
    expect(section).toBeNull()
    expect(
      await refusal(
        await send('POST', `${base}/record-types`, {
          preset: 'custom',
          key: 'komanda',
          title: 'Ещё',
          accusative: 'ещё',
        }),
      ),
    ).toMatchObject({ status: 409, message: 'Тип с ключом «komanda» уже есть' })
    // Раздел «Услуг» отдали «Команде»: предустановка не создаётся наполовину
    await savePage('uslugi')
    await ok(await saveType('komanda', { section: 'uslugi' }))
    const res = await refusal(await send('POST', `${base}/record-types`, { preset: 'services' }))
    expect(res).toMatchObject({ status: 409, issues: [{ path: 'section' }] })
    expect(await ok<unknown[]>(await send('GET', `${base}/record-types`))).toHaveLength(1)
    const templates = await api.db.select().from(pages).where(eq(pages.slug, '-uslugi'))
    expect(templates).toEqual([])
  })

  it('главная разделом не бывает, порядок типов меняется', async () => {
    await type({ preset: 'services' })
    await custom()
    expect((await saveType('komanda', { section: 'index' })).status).toBe(409)
    const list = await ok<RecordTypeView[]>(
      await send('PUT', `${base}/record-types/order`, { keys: ['komanda', 'uslugi'] }),
    )
    expect(list.map(({ key }) => key)).toEqual(['komanda', 'uslugi'])
    expect((await send('PUT', `${base}/record-types/order`, { keys: ['komanda'] })).status).toBe(
      409,
    )
  })
})

describe('поля типа', () => {
  it('удалённое поле не выходит наружу, возврат с тем же ключом возвращает значение', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont', {
      values: { price: 'от 5 000 ₽', short: 'Быстро' },
    })
    const { fields } = await readType('uslugi')
    await ok(await saveType('uslugi', { fields: fields.filter(({ name }) => name !== 'price') }))
    const without = await read(id)
    expect(without.content.values).toEqual({ short: 'Быстро', included: [] })
    expect(without.published?.content.values).toEqual({ short: 'Быстро', included: [] })
    expect(without.hasUnpublishedChanges).toBe(false)
    const { records: site } = await api.snapshot()
    expect(JSON.stringify(site)).not.toContain('5 000')

    // Правка и публикация без этого поля его значение не теряют
    await ok(
      await saveRecord(id, { title: 'Ремонт', content: { values: { short: 'Очень быстро' } } }),
    )
    await ok(await send('POST', `${base}/records/${id}/publish`))
    await ok(await saveType('uslugi', { fields }))
    expect((await read(id)).published?.content.values).toEqual({
      short: 'Очень быстро',
      price: 'от 5 000 ₽',
      included: [],
    })
  })

  it('поле вернули, пока запись открыта без него: сохранение не стирает значение', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont', { values: { price: '5 000 ₽' } })
    const other = await add('uslugi', 'uborka', { values: { short: 'Быстро' } })
    const { fields } = await readType('uslugi')
    await ok(await saveType('uslugi', { fields: fields.filter(({ name }) => name !== 'price') }))
    const open = await read(id)
    await ok(await saveType('uslugi', { fields }))
    const body = { title: 'Ремонт', content: { values: { short: 'Новое' } } }
    const res = await refusal(await saveRecord(id, { ...body, updatedAt: open.updatedAt }))
    expect(res.status).toBe(409)
    expect((await read(id)).content.values).toMatchObject({ price: '5 000 ₽' })
    // Запись, где в этом поле ничего нет, спора не получает
    await ok(await saveRecord(other.id, { ...body, updatedAt: other.updatedAt }))
  })

  it('снятый флажок убранного поля не меняет черновик', async () => {
    await custom()
    const field = { type: 'boolean', name: 'free', label: 'Бесплатно', inCard: true }
    await ok(await saveType('komanda', { fields: [field] }))
    const record = await add('komanda', 'a', { values: { free: true } })
    await ok(await saveType('komanda', { fields: [] }))
    const res = await saveRecord(record.id, {
      title: 'Правка',
      content: { values: { free: false } },
      updatedAt: record.updatedAt,
    })
    expect(res.status).toBe(409)
    expect((await read(record.id)).updatedAt).toBe(record.updatedAt)
    await ok(await saveType('komanda', { fields: [field] }))
    expect((await read(record.id)).content.values).toEqual({ free: true })
  })

  it('удалённое поле можно прислать без изменений, правка и очистка дают конфликт', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont', { values: { price: '5 000 ₽' } })
    const { fields } = await readType('uslugi')
    await ok(await saveType('uslugi', { fields: fields.filter(({ name }) => name !== 'price') }))
    const cleared = await saveRecord(id, {
      title: 'Правка',
      content: { values: {} },
      cleared: ['price'],
    })
    expect(cleared.status).toBe(409)
    for (const price of ['другое', '']) {
      const result = await saveRecord(id, { title: 'Правка', content: { values: { price } } })
      expect(result.status).toBe(409)
      expect((await refusal(result)).issues?.[0]?.path).toBe('content.values.price')
    }
    await ok(await saveRecord(id, { title: 'Ремонт', content: { values: { price: '5 000 ₽' } } }))
    const res = await refusal(
      await saveRecord(id, { title: 'Ремонт', content: { values: { net: 'x' } } }),
    )
    expect(res.status).toBe(400)
    expect(res.issues?.[0]?.path).toBe('content.values.net')
    await ok(await saveType('uslugi', { fields }))
    expect((await read(id)).content.values).toEqual({ price: '5 000 ₽', included: [] })
  })

  it('ключ удалённого поля с другим видом не вернуть: старый текст не выйдет на сайт', async () => {
    await custom()
    const note = { ...text('note'), type: 'textarea' }
    await ok(await saveType('komanda', { fields: [text('post'), note] }))
    const { id } = await add('komanda', 'anna', { values: { note: 'Звонить после шести' } })
    await ok(await saveType('komanda', { fields: [text('post')] }))
    await ok(await saveType('komanda', { fields: [text('post', { label: 'Должность' })] }))
    const res = await refusal(await saveType('komanda', { fields: [text('post'), text('note')] }))
    expect(res).toMatchObject({ status: 409, issues: [{ path: 'fields.1.name' }] })
    await ok(await saveType('komanda', { fields: [text('post'), note] }))
    expect((await read(id)).content.values).toEqual({ note: 'Звонить после шести' })
    // Записей не осталось — ключ снова свободен
    await ok(await saveType('komanda', { fields: [text('post')] }))
    await ok(await send('DELETE', `${base}/records/${id}`), 204)
    await ok(await saveType('komanda', { fields: [text('post')] }))
    await ok(await saveType('komanda', { fields: [text('post'), text('note')] }))
  })

  it('вид поля с тем же ключом не меняется, пока есть записи', async () => {
    await custom()
    await ok(await saveType('komanda', { fields: [text('post')] }))
    await ok(await saveType('komanda', { fields: [{ ...text('post'), type: 'textarea' }] }))
    await add('komanda', 'anna', { publish: false })
    const res = await refusal(await saveType('komanda', { fields: [text('post')] }))
    expect(res.status).toBe(409)
    expect(res.issues?.[0]?.path).toMatch(/^fields\.0/)
  })

  it('опубликованное значение не проходит новые правила — на сайт не выходит только это поле', async () => {
    await api.services()
    await add('uslugi', 'remont', { values: { price: 'очень длинная цена', short: 'Коротко' } })
    const { fields } = await readType('uslugi')
    await ok(
      await saveType('uslugi', {
        fields: fields.map((field) =>
          field.name === 'price' ? { ...field, maxLength: 5 } : field,
        ),
      }),
    )
    const { records: site } = await api.snapshot()
    expect(site.records[0]?.values).toEqual({ short: 'Коротко' })
  })

  it('настройки устарели — 409; связь на несуществующий тип не сохранить', async () => {
    await custom()
    const { updatedAt } = await readType('komanda')
    await ok(await saveType('komanda', { title: 'Люди', updatedAt }))
    expect(await refusal(await saveType('komanda', { title: 'Мы', updatedAt }))).toMatchObject({
      status: 409,
      code: 'draft_changed',
    })
    const relation = { type: 'relation', name: 'r', label: 'Связь', recordType: 'net-takogo' }
    const res = await refusal(await saveType('komanda', { fields: [relation] }))
    expect(res).toMatchObject({ status: 409, issues: [{ path: 'fields.0.recordType' }] })
  })
})

describe('черновик и публикация', () => {
  it('черновик не проверяет обязательное, публикация — проверяет и называет поле', async () => {
    await custom()
    await ok(
      await saveType('komanda', { fields: [text('post', { required: true, label: 'Должность' })] }),
    )
    const draft = await add('komanda', 'anna', { publish: false })
    const res = await refusal(await send('POST', `${base}/records/${draft.id}/publish`))
    expect(res.status).toBe(409)
    expect(res.issues?.[0]?.path).toBe('content.values.post')
    expect(res.message).toBe('Запись не опубликовать. Заполните «Должность»')
    expect(api.requested).toEqual([])
    await ok(await saveRecord(draft.id, { title: 'Анна', content: { values: { post: 'Мастер' } } }))
    const done = await ok<TestRecord>(await send('POST', `${base}/records/${draft.id}/publish`))
    expect(done.published).toMatchObject({ title: 'Анна', content: { values: { post: 'Мастер' } } })
    expect(api.requested).toEqual([api.demoSiteId])
  })

  it('правка опубликованного остаётся черновиком; снятие убирает с сайта сразу', async () => {
    await api.services()
    const record = await add('uslugi', 'remont', { title: 'Ремонт' })
    const edited = await ok<TestRecord>(
      await saveRecord(record.id, { title: 'Ремонт квартир', content: { values: {} } }),
    )
    expect(edited).toMatchObject({ hasUnpublishedChanges: true, published: { title: 'Ремонт' } })
    expect((await api.snapshot()).records.records[0]?.title).toBe('Ремонт')
    api.requested.length = 0
    const off = await ok<TestRecord>(await send('POST', `${base}/records/${record.id}/unpublish`))
    expect(off).toMatchObject({ published: null, title: 'Ремонт квартир', pageGaps: ['record'] })
    expect(api.requested).toEqual([api.demoSiteId])
    expect((await api.snapshot()).records.records).toEqual([])
  })

  it('версия черновика: чужая правка — 409, токен без версии — 428', async () => {
    await custom()
    const record = await add('komanda', 'anna', { publish: false })
    const body = { title: 'Анна', content: { values: {} } }
    await ok(await saveRecord(record.id, { ...body, updatedAt: record.updatedAt }))
    for (const res of [
      await saveRecord(record.id, { ...body, updatedAt: record.updatedAt }),
      await send('POST', `${base}/records/${record.id}/publish`, { updatedAt: record.updatedAt }),
      await send('POST', `${base}/records/${record.id}/move`, {
        slug: 'a',
        updatedAt: record.updatedAt,
      }),
    ]) {
      expect(await refusal(res)).toMatchObject({ status: 409, code: 'draft_changed' })
    }
    const token = await api.token({ publish: false, delete: false })
    expect((await saveRecord(record.id, body, token.headers)).status).toBe(428)
    const { updatedAt } = await read(record.id)
    await ok(await saveRecord(record.id, { ...body, updatedAt }, token.headers))
  })

  it('связь: чужой тип и незнакомая запись — ошибка, удалённая — молча уходит', async () => {
    await type({ preset: 'services' })
    await type({ preset: 'portfolio' })
    const service = await add('uslugi', 'remont')
    const work = await add('portfolio', 'dom', { values: { service: [service.id] } })
    for (const id of [work.id, crypto.randomUUID()]) {
      const res = await refusal(
        await saveRecord(work.id, { title: 'Дом', content: { values: { service: [id] } } }),
      )
      expect(res).toMatchObject({ status: 400, issues: [{ path: 'content.values.service' }] })
    }
    const list = await ok<{ related: Record<string, string>; records: { values: unknown }[] }>(
      await send('GET', `${base}/record-types/portfolio/records`),
    )
    expect(list.related).toEqual({ [service.id]: 'remont' })
    expect(list.records[0]?.values).toMatchObject({ service: [service.id] })
    await ok(await send('DELETE', `${base}/records/${service.id}`), 204)
    expect((await read(work.id)).content.values.service).toEqual([])
    // Вкладка, открытая до удаления, сохраняется
    await ok(
      await saveRecord(work.id, { title: 'Дом', content: { values: { service: [service.id] } } }),
    )
  })

  it('картинки в записи должны быть в медиатеке', async () => {
    await type({ preset: 'services' })
    const values = { photo: { mediaId: crypto.randomUUID(), alt: 'Фото' } }
    const res = await refusal(
      await send('POST', `${base}/record-types/uslugi/records`, {
        slug: 'remont',
        title: 'Ремонт',
        content: { values },
      }),
    )
    expect(res).toMatchObject({ status: 409 })
    expect(res.issues?.[0]?.path).toContain('photo')
    expect(await api.db.select().from(records)).toEqual([])
  })

  it('порядок меняет сайт сразу, устаревший список — 409', async () => {
    await api.services()
    const a = await add('uslugi', 'a')
    const b = await add('uslugi', 'b')
    const url = `${base}/record-types/uslugi/records/order`
    api.requested.length = 0
    await ok(await send('PUT', url, { ids: [b.id, a.id] }), 204)
    expect(api.requested).toEqual([api.demoSiteId])
    expect((await api.snapshot()).records.records.map(({ slug }) => slug)).toEqual([
      'uslugi/b',
      'uslugi/a',
    ])
    expect((await send('PUT', url, { ids: [b.id] })).status).toBe(409)
  })

  it('вторая вкладка со старым порядком чужую перестановку не затирает', async () => {
    await api.services()
    const [a, b, c] = [await add('uslugi', 'a'), await add('uslugi', 'b'), await add('uslugi', 'c')]
    const url = `${base}/record-types/uslugi/records/order`
    const before = [a.id, b.id, c.id]
    await ok(await send('PUT', url, { ids: [c.id, a.id, b.id], before }), 204)
    expect((await send('PUT', url, { ids: [b.id, a.id, c.id], before })).status).toBe(409)
    expect((await api.snapshot()).records.records.map(({ id }) => id)).toEqual([c.id, a.id, b.id])

    await custom()
    const types = `${base}/record-types/order`
    const seen = ['uslugi', 'komanda']
    await ok(await send('PUT', types, { keys: ['komanda', 'uslugi'], before: seen }))
    expect((await send('PUT', types, { keys: seen, before: seen })).status).toBe(409)
  })
})

describe('адреса', () => {
  it('записи и страницы делят одни адреса — в обе стороны', async () => {
    await api.services()
    const record = await add('uslugi', 'remont', { title: 'Ремонт' })
    for (const res of [
      await send('POST', `${base}/pages`, { slug: 'uslugi/remont', title: 'Т' }),
      await send('PUT', pageUrl('uslugi/remont'), { title: 'Т', content: { blocks: [] } }),
    ]) {
      const { status, message } = await refusal(res)
      expect(status).toBe(409)
      expect(message).toContain('занят записью')
    }
    await savePage('uslugi/okna', { title: 'Окна' })
    for (const res of [
      await send('POST', `${base}/record-types/uslugi/records`, { slug: 'okna', title: 'Т' }),
      await moveRecord(record.id, 'okna'),
    ]) {
      expect(await refusal(res)).toMatchObject({ status: 409, issues: [{ path: 'slug' }] })
    }
    // Страницу тоже нельзя перенести на адрес записи
    await savePage('remont')
    const moved = await send('POST', `${pageUrl('remont')}/move`, {
      parent: 'uslugi',
      segment: 'remont',
    })
    expect(moved.status).toBe(409)
    // И вложить страницу под запись: разделом бывает только страница
    expect(
      (await send('POST', `${base}/pages`, { slug: 'uslugi/remont/x', title: 'Т' })).status,
    ).toBe(409)
  })

  it('новый адрес записи: прежний — 301, ссылки ведут на новый, версия черновика та же', async () => {
    await api.services()
    const record = await add('uslugi', 'remont')
    const cta = (href: string) => ({
      id: 'cta',
      type: 'cta',
      props: { title: 'Т', button: { label: 'К', href } },
    })
    await savePage('o-nas', { blocks: [cta('/uslugi/remont')] })
    const preview = await ok<{ moves: unknown[] }>(
      await send('GET', `${base}/records/${record.id}/move?slug=remont-kvartir`),
    )
    const moves = [
      expect.objectContaining({
        from: 'uslugi/remont',
        to: 'uslugi/remont-kvartir',
        published: true,
      }),
    ]
    expect(preview.moves).toEqual(moves)
    const before = await read(record.id)
    const result = await ok<{ record: TestRecord; moves: unknown[] }>(
      await moveRecord(record.id, 'remont-kvartir'),
    )
    expect(result.moves).toEqual(moves)
    expect(result.record).toMatchObject({
      address: 'uslugi/remont-kvartir',
      updatedAt: before.updatedAt,
    })
    expect(await api.locationOf('/uslugi/remont/')).toBe('/uslugi/remont-kvartir/')
    const page = await ok<{ published: { blocks: unknown[] } }>(await send('GET', pageUrl('o-nas')))
    expect(JSON.stringify(page.published)).toContain('/uslugi/remont-kvartir')

    // Возврат: прежний адрес снова занят самой записью
    await ok(await moveRecord(record.id, 'remont'))
    expect(await api.locationOf('/uslugi/remont-kvartir/')).toBe('/uslugi/remont/')
    const rows = await api.db.select().from(recordMoves)
    expect(rows.map(({ from }) => from)).toEqual(['uslugi/remont-kvartir'])
  })

  it('раздел перенесли — записи едут с ним, а с удалением родителя поднимаются', async () => {
    await api.services()
    await add('uslugi', 'remont')
    await savePage('studiya')
    const moved = await ok<{ moves: { from: string; to: string }[] }>(
      await send('POST', `${pageUrl('uslugi')}/move`, { parent: 'studiya', segment: 'uslugi' }),
    )
    expect(moved.moves.map(({ to }) => to)).toEqual(['studiya/uslugi', 'studiya/uslugi/remont'])
    expect(await api.locationOf('/uslugi/remont/')).toBe('/studiya/uslugi/remont/')
    await ok(await api.removePage('studiya'), 204)
    expect(await api.locationOf('/studiya/uslugi/remont/')).toBe('/uslugi/remont/')
    expect(await api.locationOf('/uslugi/remont/')).toBe(404)
  })

  it('другой раздел у типа: адреса меняются вместе, прежние отвечают 301', async () => {
    await api.services()
    await add('uslugi', 'remont')
    await savePage('raboty')
    const { moves } = await ok<{ moves: { from: string; to: string }[] }>(
      await send('GET', `${base}/record-types/uslugi/move?section=raboty`),
    )
    expect(moves).toMatchObject([{ from: 'uslugi/remont', to: 'raboty/remont' }])
    await ok(await saveType('uslugi', { section: 'raboty' }))
    expect(await api.locationOf('/uslugi/remont/')).toBe('/raboty/remont/')
    // На новом месте занято — не переезжает никто
    await savePage('zanyato')
    await savePage('zanyato/remont')
    expect((await saveType('uslugi', { section: 'zanyato' })).status).toBe(409)
    expect((await readType('uslugi')).section?.slug).toBe('raboty')
  })

  it('страницу раздела с записями не удалить; без записей — удаляется, и раздела у типа нет', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont', { publish: false })
    const { status, message } = await refusal(await api.removePage('uslugi'))
    expect(status).toBe(409)
    expect(message).toContain('«Услуги»')
    await ok(await send('DELETE', `${base}/records/${id}`), 204)
    await ok(await api.removePage('uslugi'), 204)
    expect((await readType('uslugi')).section).toBeNull()
  })

  it('шаблон страницей не переносится и не удаляется, новых по его адресу не создать', async () => {
    await type({ preset: 'services' })
    expect((await api.removePage('-uslugi')).status).toBe(404)
    expect(
      (await send('POST', `${pageUrl('-uslugi')}/move`, { parent: null, segment: 'x' })).status,
    ).toBe(404)
    const res = await send('PUT', pageUrl('-net'), { title: 'Т', content: { blocks: [] } })
    expect([400, 404, 409]).toContain(res.status)
    const [row] = await api.db
      .select()
      .from(pages)
      .where(and(eq(pages.slug, '-net')))
    expect(row).toBeUndefined()
  })

  it('пункт меню держит запись на сайте: снять и удалить нельзя, пока он есть', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont', { title: 'Ремонт' })
    const menu = [{ label: 'Ремонт', page: 'uslugi/remont' }]
    await ok(await send('PUT', `${base}/header`, { ...defaultHeader, menu }))
    for (const refused of [
      await send('POST', `${base}/records/${id}/unpublish`),
      await send('DELETE', `${base}/records/${id}`),
      await saveType('uslugi', { ownPages: false }),
    ]) {
      const { status, message } = await refusal(refused)
      expect(status).toBe(409)
      expect(message).toContain('Ремонт')
    }
    // Новый адрес пункт меню переживает: его правит перенос
    await ok(await moveRecord(id, 'remont-kvartir'))
    const header = await ok<{ draft: { menu: { page?: string }[] } }>(
      await send('GET', `${base}/header`),
    )
    expect(header.draft.menu[0]?.page).toBe('uslugi/remont-kvartir')
  })
})

describe('удаление типа и права', () => {
  it('тип удаляется только без записей, вместе с шаблоном; раздел остаётся страницей', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont')
    expect((await send('DELETE', `${base}/record-types/uslugi`)).status).toBe(409)
    await ok(await send('DELETE', `${base}/records/${id}`), 204)
    await ok(await send('DELETE', `${base}/record-types/uslugi`), 204)
    const left = await api.db.select({ slug: pages.slug }).from(pages)
    expect(left.map(({ slug }) => slug).sort()).toEqual(['index', 'uslugi'])
  })

  it('шаблон удалили в прежней версии — при запуске он возвращается, записи на месте', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont')
    await api.db.delete(pages).where(eq(pages.slug, '-uslugi'))
    expect(await restoreRecordTemplates(api.db)).toBe(1)
    expect(await restoreRecordTemplates(api.db)).toBe(0)
    expect((await readType('uslugi')).template).toEqual({ slug: '-uslugi', published: false })
    expect((await read(id)).pageGaps).toEqual(['template'])
  })

  it('редактор ведёт записи, но не меняет типы; токен — только черновики', async () => {
    await api.services()
    const editor = await api.loginAs('editor')
    const token = await api.token({ publish: false, delete: false })
    const create = (slug: string, headers: Record<string, string>) =>
      send('POST', `${base}/record-types/uslugi/records`, { slug, title: 'Т' }, headers)
    const { id } = await ok<TestRecord>(await create('a', editor.headers), 201)
    await ok(await create('b', token.headers), 201)
    for (const { headers } of [editor, token]) {
      const types = [
        await send('POST', `${base}/record-types`, { preset: 'portfolio' }, headers),
        await send('DELETE', `${base}/record-types/uslugi`, undefined, headers),
        await send('PUT', `${base}/record-types/order`, { keys: ['uslugi'] }, headers),
      ]
      expect(types.map(({ status }) => status)).toEqual([403, 403, 403])
      await ok(await send('GET', `${base}/record-types`, undefined, headers))
    }
    for (const res of [
      await send('POST', `${base}/records/${id}/publish`, undefined, token.headers),
      await send('POST', `${base}/records/${id}/unpublish`, undefined, token.headers),
      await send('POST', `${base}/records/${id}/move`, { slug: 'c' }, token.headers),
      await send('DELETE', `${base}/records/${id}`, undefined, token.headers),
    ]) {
      expect(res.status).toBe(403)
    }
  })

  it('чужой сайт записей не видит', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont')
    const other = await api.createSite()
    expect((await send('GET', `/api/sites/${other}/records/${id}`)).status).toBe(404)
    expect((await send('GET', `/api/sites/${other}/record-types/uslugi`)).status).toBe(404)
  })
})
