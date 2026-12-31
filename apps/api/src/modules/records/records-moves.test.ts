import { defaultHeader } from '@averra/schema'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { recordMoves } from '../../db/schema'
import { whileWaiting } from '../../db/testing/while-waiting'
import { recordsApi } from './testing'

// Прежние адреса записей, которые уходили с сайта и возвращались, и всё, что держится за адрес:
// редиректы, ссылки, шапка, права на шаблон

const api = await recordsApi()
afterAll(api.close)
beforeEach(api.reset)
const { base, send, ok, refusal, type, add, read, saveType, savePage, publishPage, pageUrl } = api

const act = (id: string, action: 'publish' | 'unpublish') =>
  send('POST', `${base}/records/${id}/${action}`)
const moveRecord = (id: string, slug: string) =>
  send('POST', `${base}/records/${id}/move`, { slug })
const cta = (href: string) => ({
  id: 'cta',
  type: 'cta',
  props: { title: 'Т', button: { label: 'К', href } },
})
type Moves = { moves: { from: string; to: string }[] }

describe('запись уходила с сайта', () => {
  it('раздел сняли, потом выбрали другой: прежний адрес — 301, ссылки ведут на новый', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont')
    await savePage('o-nas', { blocks: [cta('/uslugi/remont')] })
    await savePage('catalog')
    const draft = await add('uslugi', 'novaya', { publish: false })
    await savePage('plany', { blocks: [cta('/uslugi/novaya')], publish: false })

    expect((await ok<Moves>(await saveType('uslugi', { section: null }))).moves).toEqual([])
    // Своей страницы нет ни у кого: вести некуда
    expect(await api.locationOf('/uslugi/remont/')).toBe(404)

    const expected = [
      { from: 'uslugi/remont', to: 'catalog/remont' },
      { from: 'uslugi/novaya', to: 'catalog/novaya' },
    ]
    const preview = await ok<Moves>(
      await send('GET', `${base}/record-types/uslugi/move?section=catalog`),
    )
    const { moves } = await ok<Moves>(await saveType('uslugi', { section: 'catalog' }))
    for (const list of [preview.moves, moves]) {
      expect(list).toHaveLength(2)
      expect(list).toEqual(
        expect.arrayContaining(expected.map((move) => expect.objectContaining(move))),
      )
    }
    expect(await api.locationOf('/uslugi/remont/')).toBe('/catalog/remont/')
    expect((await read(id)).address).toBe('catalog/remont')
    expect((await read(draft.id)).address).toBe('catalog/novaya')
    const page = async (slug: string) => JSON.stringify(await ok(await send('GET', pageUrl(slug))))
    expect(await page('o-nas')).toContain('/catalog/remont')
    expect(await page('o-nas')).not.toContain('/uslugi/remont')
    expect(await page('plany')).toContain('/catalog/novaya')
  })

  it('пока раздела не было, адрес заняла страница: ссылки и адрес теперь её', async () => {
    await api.services()
    await add('uslugi', 'remont')
    await savePage('catalog')
    await ok(await saveType('uslugi', { section: null }))
    await savePage('uslugi/remont', { title: 'Страница о ремонте' })
    await savePage('o-nas', { blocks: [cta('/uslugi/remont')] })
    expect((await ok<Moves>(await saveType('uslugi', { section: 'catalog' }))).moves).toEqual([])
    expect(JSON.stringify(await ok(await send('GET', pageUrl('o-nas'))))).toContain(
      '/uslugi/remont',
    )
    // Страницу перенесли: прежний адрес — у неё, она была по нему последней
    await ok(
      await send('POST', `${pageUrl('uslugi/remont')}/move`, {
        parent: null,
        segment: 'o-remonte',
      }),
    )
    expect(await api.locationOf('/uslugi/remont/')).toBe('/o-remonte/')
  })

  it('сняли, сменили адрес и опубликовали снова: старый адрес — 301', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont')
    await ok(await act(id, 'unpublish'))
    await ok(await moveRecord(id, 'remont-2'))
    expect(await api.locationOf('/uslugi/remont/')).toBe(404)
    await ok(await act(id, 'publish'))
    expect(await api.locationOf('/uslugi/remont/')).toBe('/uslugi/remont-2/')
  })

  it('сняли, перенесли раздел туда и обратно: адрес помнится до публикации', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont')
    await savePage('studiya')
    await ok(await act(id, 'unpublish'))
    const movePage = (from: string, parent: string | null) =>
      send('POST', `${pageUrl(from)}/move`, { parent, segment: 'uslugi' })
    await ok(await movePage('uslugi', 'studiya'))
    await ok(await movePage('studiya/uslugi', null))
    await ok(await moveRecord(id, 'novyy'))
    await ok(await act(id, 'publish'))
    expect(await api.locationOf('/uslugi/remont/')).toBe('/uslugi/novyy/')
    // Там запись не открывалась, но ссылка из старой вкладки доведёт и оттуда
    expect(await api.locationOf('/studiya/uslugi/remont/')).toBe('/uslugi/novyy/')
  })

  it('свои страницы выключили, сменили адрес и включили: старый адрес — 301', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont')
    await ok(await saveType('uslugi', { ownPages: false }))
    await ok(await moveRecord(id, 'novyy'))
    await ok(await saveType('uslugi', { ownPages: true }))
    expect(await api.locationOf('/uslugi/remont/')).toBe('/uslugi/novyy/')
  })
})

it('настройки типа не прошли — прежние адреса как были', async () => {
  await api.services()
  await add('uslugi', 'remont')
  await savePage('catalog')
  await savePage('catalog/remont')
  const res = await saveType('uslugi', { section: 'catalog', ownPages: false })
  expect(res.status).toBe(409)
  expect(await api.db.select().from(recordMoves)).toEqual([])
})

it('настройки типа из старой вкладки не возвращают записи на прежний адрес раздела', async () => {
  await api.services()
  const { id } = await add('uslugi', 'remont')
  const opened = await api.readType('uslugi')
  await savePage('catalog')
  await ok(
    await send('POST', `${pageUrl('uslugi')}/move`, { parent: 'catalog', segment: 'uslugi' }),
  )
  await savePage('uslugi', { title: 'Другая страница' })
  const stale = await saveType('uslugi', {
    title: 'Работы',
    section: 'uslugi',
    updatedAt: opened.updatedAt,
  })
  expect(await api.refusal(stale)).toMatchObject({ status: 409, code: 'draft_changed' })
  expect((await api.read(id)).address).toBe('catalog/uslugi/remont')
})

it('сохранение типа не переносит записи на заменённую страницу раздела', async () => {
  await api.services()
  const { id } = await add('uslugi', 'remont')
  await savePage('catalog')
  const { updatedAt } = await api.readType('uslugi')
  const target = await ok<{ id: string }>(await send('GET', pageUrl('catalog')))
  await ok(await send('GET', `${base}/record-types/uslugi/move?section=catalog`))
  await ok(await send('POST', `${pageUrl('catalog')}/move`, { parent: null, segment: 'archive' }))
  await savePage('catalog', { publish: false })
  for (const sectionPage of [undefined, target.id]) {
    const res = await saveType('uslugi', { section: 'catalog', sectionPage, updatedAt })
    expect(res.status).toBe(409)
  }
  expect((await api.readType('uslugi')).section?.slug).toBe('uslugi')
  expect(await read(id)).toMatchObject({ address: 'uslugi/remont', pageGaps: [] })
})

it('пустой раздел удалили: настройки из старой вкладки не берут разделом другую страницу', async () => {
  await api.services()
  const opened = await api.readType('uslugi')
  await ok(await api.removePage('uslugi'), 204)
  await savePage('uslugi', { title: 'Другая страница' })
  await add('uslugi', 'remont')
  const { updatedAt } = opened
  const stale = await saveType('uslugi', { title: 'Работы', section: 'uslugi', updatedAt })
  expect(await api.refusal(stale)).toMatchObject({ status: 409, code: 'draft_changed' })
  expect((await api.readType('uslugi')).section).toBeNull()
})

it.each([{ section: null }, { ownPages: false }])(
  'первая публикация раздела сохраняет документ формы при правке типа %j',
  async (change) => {
    await type({ preset: 'services' })
    await publishPage('-uslugi')
    const { id } = await add('uslugi', 'rules')
    const form = {
      id: 'lead',
      type: 'form',
      props: {
        title: 'Заявка',
        fields: [{ name: 'phone', type: 'phone', label: 'Телефон', required: true }],
        policyUrl: '/uslugi/rules/',
      },
    }
    await savePage('uslugi', { blocks: [form], publish: false })
    const race = whileWaiting(api.db, /from "record_types" inner join/, (query) =>
      query(
        'update pages set published = draft, published_title = title, published_at = now() where site_id = $1 and slug = $2',
        [api.demoSiteId, 'uslugi'],
      ),
    )
    const res = await saveType('uslugi', change)
    expect(race.committed()).toBe(true)
    expect(res.status).toBe(409)
    expect((await refusal(res)).message).toContain('Заявка')
    expect((await read(id)).pageGaps).toEqual([])
  },
)

it('пустой раздел не уезжает туда, где для записей нет места', async () => {
  await api.services()
  for (const slug of ['a', 'a/b', 'a/b/c']) await savePage(slug)
  const moveTo = (parent: string) =>
    send('POST', `${pageUrl('uslugi')}/move`, { parent, segment: 'uslugi' })
  const refused = await api.refusal(await moveTo('a/b/c'))
  expect(refused.message).toContain('разделом записей быть не может')
  const preview = await send('GET', `${pageUrl('uslugi')}/move?parent=a%2Fb%2Fc&segment=uslugi`)
  expect((await api.refusal(preview)).message).toBe(refused.message)
  await ok(await moveTo('a/b'))
  expect((await add('uslugi', 'remont')).address).toBe('a/b/uslugi/remont')
})

it('перенос меняет версию записи с исправленной ссылкой', async () => {
  const { type } = await api.services()
  await savePage('sale')
  await ok(
    await saveType('uslugi', {
      fields: [...type.fields, { type: 'link', name: 'link', label: 'Ссылка' }],
    }),
  )
  const opened = await add('uslugi', 'remont', {
    publish: false,
    values: { link: { label: 'Подробнее', href: '/sale/' } },
  })
  await ok(await send('POST', `${pageUrl('sale')}/move`, { parent: null, segment: 'offers' }))
  const stale = await send('PUT', `${base}/records/${opened.id}`, {
    title: 'Работы',
    content: opened.content,
    updatedAt: opened.updatedAt,
  })
  expect(stale.status).toBe(409)
  expect((await read(opened.id)).content.values.link).toMatchObject({ href: '/offers/' })
})

it('два переноса одной записи из двух вкладок: второй не затирает первый', async () => {
  await api.services()
  const { id } = await add('uslugi', 'remont')
  const moveFrom = (slug: string) =>
    send('POST', `${base}/records/${id}/move`, { slug, from: 'remont' })
  await ok(await moveFrom('remont-kvartir'))
  expect(await api.refusal(await moveFrom('remont-domov'))).toMatchObject({ code: 'draft_changed' })
  // Ответ потерялся, и перенос повторили
  await ok(await moveFrom('remont-kvartir'))
  expect((await api.read(id)).address).toBe('uslugi/remont-kvartir')
})

describe('чужой прежний адрес', () => {
  /** Страница уехала с /uslugi/staraya, и этот адрес взяла запись */
  async function movedPage() {
    await api.services()
    await savePage('uslugi/staraya')
    await ok(
      await send('POST', `${pageUrl('uslugi/staraya')}/move`, { parent: null, segment: 'novaya' }),
    )
    expect(await api.locationOf('/uslugi/staraya/')).toBe('/novaya/')
  }

  it('запись без своей страницы редирект не стирает — ни уходя с адреса, ни занимая его', async () => {
    await movedPage()
    await ok(await saveType('uslugi', { ownPages: false }))
    const { id } = await add('uslugi', 'staraya')
    await ok(await moveRecord(id, 'inaya'))
    expect(await api.locationOf('/uslugi/staraya/')).toBe('/novaya/')
    await ok(await moveRecord(id, 'staraya'))
    expect(await api.locationOf('/uslugi/staraya/')).toBe('/novaya/')
  })

  it('запись открывалась по этому адресу последней — он её', async () => {
    await movedPage()
    const { id } = await add('uslugi', 'staraya')
    await ok(await moveRecord(id, 'inaya'))
    expect(await api.locationOf('/uslugi/staraya/')).toBe('/uslugi/inaya/')
  })
})

describe('редиректы и шапка', () => {
  const redirect = () =>
    send('PATCH', `${base}/settings`, { redirects: [{ from: '/uslugi/remont', to: '/uslugi' }] })

  it('у типа без своих страниц адрес записи для редиректа свободен', async () => {
    await api.services()
    await add('uslugi', 'remont')
    expect((await redirect()).status).toBeGreaterThanOrEqual(400)
    await ok(await saveType('uslugi', { ownPages: false }))
    await ok(await redirect())
    expect(await api.locationOf('/uslugi/remont/')).toBe('/uslugi')
    // А странице он по-прежнему занят: свои страницы могут включить снова
    expect(
      (await send('POST', `${base}/pages`, { slug: 'uslugi/remont', title: 'Т' })).status,
    ).toBe(409)
  })

  it('неопубликованная запись в черновике шапки: ни удалить, ни оставить без адреса', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont', { title: 'Ремонт', publish: false })
    const menu = [{ label: 'Ремонт', page: 'uslugi/remont' }]
    await ok(await send('PUT', `${base}/header`, { ...defaultHeader, menu }))
    for (const res of [
      await send('DELETE', `${base}/records/${id}`),
      await saveType('uslugi', { ownPages: false }),
      await saveType('uslugi', { section: null }),
    ]) {
      const { status, message } = await refusal(res)
      expect(status).toBe(409)
      expect(message).toContain('пункт меню «Ремонт»')
    }
    await ok(await send('PUT', `${base}/header`, { ...defaultHeader, menu: [] }))
    await ok(await send('DELETE', `${base}/records/${id}`), 204)
  })

  it('отказ из-за ссылки ничего не меняет: ни типа, ни записи', async () => {
    await api.services()
    await savePage('chernovik', { publish: false })
    const { id } = await add('uslugi', 'remont', { title: 'Ремонт' })
    const menu = [{ label: 'Ремонт', page: 'uslugi/remont' }]
    await ok(await send('PUT', `${base}/header`, { ...defaultHeader, menu }))
    const type = await api.readType('uslugi')
    const record = await api.read(id)
    for (const res of [
      await send('POST', `${base}/records/${id}/unpublish`, { updatedAt: record.updatedAt }),
      await send('DELETE', `${base}/records/${id}`),
      await saveType('uslugi', { title: 'Другое', section: null }),
      // Раздел не опубликован: со страницей раздела с сайта уйдут и записи
      await saveType('uslugi', { title: 'Другое', section: 'chernovik' }),
    ]) {
      expect((await refusal(res)).status).toBe(409)
    }
    expect(await api.readType('uslugi')).toEqual(type)
    expect(await api.read(id)).toEqual(record)
  })
})

describe('шаблон страницы записи', () => {
  it('правит, публикует и возвращает из истории только владелец; читают все', async () => {
    await api.services()
    const url = pageUrl('-uslugi')
    const page = await ok<{ title: string; draft: unknown; updatedAt: string }>(
      await send('GET', url),
    )
    const [version] = await ok<{ id: string }[]>(await send('GET', `${url}/revisions`))
    const body = { title: page.title, content: page.draft, updatedAt: page.updatedAt }
    const actors = [
      await api.loginAs('editor'),
      await api.loginAs('client'),
      await api.token({ publish: true, delete: true }),
    ]
    for (const { headers } of actors) {
      for (const res of [
        await send('PUT', url, body, headers),
        await send('POST', `${url}/publish`, undefined, headers),
        await send('POST', `${url}/revisions/${version?.id}/restore`, undefined, headers),
      ]) {
        const { status, message } = await refusal(res)
        expect(status).toBe(403)
        expect(message).toContain('шаблон страницы записи')
      }
      await ok(await send('GET', url, undefined, headers))
    }
    expect(api.requested).toEqual([])
    await ok(await send('PUT', url, body))
    await publishPage('-uslugi')
    await ok(await send('POST', `${url}/revisions/${version?.id}/restore`))
  })
})

it('id записей, которых на сайте нет, из связей в открытый снимок не попадают', async () => {
  await api.services()
  await type({ preset: 'portfolio' })
  await publishPage('portfolio')
  await publishPage('-portfolio')
  const open = await add('uslugi', 'remont')
  const hidden = await add('uslugi', 'tayna', { publish: false })
  await add('portfolio', 'dom', { values: { service: [hidden.id, open.id] } })
  await add('portfolio', 'sad', { values: { service: [hidden.id] } })
  const { records } = await api.snapshot()
  const values = (slug: string) => records.records.find((item) => item.slug === slug)?.values
  expect(values('portfolio/dom')).toEqual({ service: [open.id] })
  expect(values('portfolio/sad')).toEqual({})
  expect(JSON.stringify(records)).not.toContain(hidden.id)
})
