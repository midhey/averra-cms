import { defaultHeader, recordIndex, recordPages } from '@averra/schema'
import { and, eq, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { leads, media, pages, records, recordTypes } from '../../db/schema'
import type { LearnForSite } from '../shared/learn-for-site'
import { siteSnapshot } from '../sites/snapshot'
import { recordsApi, type TestRecord } from './testing'

// Записи там, где их видят: снимок сайта, предпросмотр, заявки, медиатека, шапка, карточки соцсетей

const api = await recordsApi()
afterAll(api.close)
beforeEach(api.reset)
const { app, base, send, ok, refusal, type, add, saveType, savePage, publishPage, pageUrl } = api

const list = (props: Record<string, unknown>, id = 'list') => ({ id, type: 'record-list', props })
const form = {
  id: 'lead',
  type: 'form',
  props: {
    title: 'Заявка',
    fields: [{ name: 'phone', type: 'phone', label: 'Телефон', required: true }],
    policyUrl: '/privacy',
  },
}
const hero = { id: 'record', type: 'record-hero', props: {} }

async function upload() {
  const body = new FormData()
  const file = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#a33' } })
    .png()
    .toBuffer()
  body.append('file', new Blob([new Uint8Array(file)], { type: 'image/png' }), 'foto.png')
  const res = await app.request(`${base}/media`, {
    method: 'POST',
    headers: api.owner.headers,
    body,
  })
  return (await ok<{ id: string }>(res, 201)).id
}

describe('снимок сайта', () => {
  it('открыт без входа: ни черновиков, ни типов, которых на сайте нет', async () => {
    await api.services()
    await type({ preset: 'portfolio' })
    await add('uslugi', 'remont', { title: 'Ремонт' })
    await add('uslugi', 'tayna', { title: 'Секретная услуга', publish: false })
    await add('portfolio', 'dom', { title: 'Секретный дом' })
    const { records: site, pages: list } = await api.snapshot()
    expect(site.types.map(({ key }) => key)).toEqual(['uslugi'])
    expect(site.types[0]).toMatchObject({ section: { slug: 'uslugi', title: 'Услуги' } })
    expect(site.types[0]?.template?.content.blocks[0]?.type).toBe('record-hero')
    expect(site.records).toMatchObject([{ slug: 'uslugi/remont', title: 'Ремонт' }])
    expect(JSON.stringify(site)).not.toContain('Секретн')
    // Шаблон — не страница
    expect(list.map(({ slug }) => slug)).not.toContain('-uslugi')
    expect(recordPages(recordIndex(site)).map(({ slug }) => slug)).toEqual(['uslugi/remont'])
  })

  it('страница записи есть, только когда опубликованы запись, раздел и шаблон', async () => {
    await type({ preset: 'services' })
    const { id } = await add('uslugi', 'remont')
    const gaps = async () => (await api.read(id)).pageGaps
    expect(await gaps()).toEqual(['section', 'template'])
    await savePage('o-nas', { blocks: [list({ recordType: 'uslugi' })] })
    const slugs = async () => (await api.snapshot()).records.records.map(({ slug }) => slug)
    // Карточка в списке уже есть, но без ссылки
    expect(await slugs()).toEqual([null])
    await publishPage('uslugi')
    expect(await gaps()).toEqual(['template'])
    expect(await slugs()).toEqual([null])
    await publishPage('-uslugi')
    expect(await gaps()).toEqual([])
    expect(await slugs()).toEqual(['uslugi/remont'])
    await ok(await saveType('uslugi', { ownPages: false }))
    expect(await gaps()).toBeNull()
    expect(await slugs()).toEqual([null])
  })

  it('о записи по связи снимок знает только название, если её типа на сайте нет', async () => {
    await type({ preset: 'services' })
    await type({ preset: 'portfolio' })
    const service = await add('uslugi', 'remont', { title: 'Ремонт', values: { price: '100 ₽' } })
    const hidden = await add('uslugi', 'net', { title: 'Черновая', publish: false })
    await add('portfolio', 'dom', { values: { service: [service.id, hidden.id] } })
    await savePage('raboty', { blocks: [list({ recordType: 'portfolio' })] })
    const { records: site } = await api.snapshot()
    const linked = site.records.filter((record) => record.type === 'uslugi')
    expect(linked).toMatchObject([{ id: service.id, title: 'Ремонт', values: {}, slug: null }])
    expect(site.types.find(({ key }) => key === 'uslugi')?.fields).toEqual([])
    expect(JSON.stringify(site)).not.toMatch(/100 ₽|Черновая/)
  })

  it('поля, которых посетитель не видит, наружу не выходят: ни значение, ни название', async () => {
    const field = (name: string, label: string, props: object = {}) => ({
      type: 'text',
      name,
      label,
      ...props,
    })
    await type({ preset: 'services' })
    await saveType('uslugi', {
      fields: [
        field('price', 'Цена', { inCard: true, highlight: true }),
        field('term', 'Срок'),
        field('cost', 'Себестоимость'),
      ],
    })
    await savePage('-uslugi', {
      blocks: [{ id: 'f', type: 'record-fields', props: { items: [{ field: 'term' }] } }],
    })
    await publishPage('uslugi')
    const values = (n: number) => ({ price: `цена-${n}`, term: `срок-${n}`, cost: `тайна-${n}` })
    const first = await add('uslugi', 'a', { values: values(1) })
    await add('uslugi', 'b', { values: values(2) })
    // Раздел выводит все записи с ценой; оставляем список из одной
    await savePage('uslugi', {
      blocks: [list({ recordType: 'uslugi', pick: 'manual', records: [first.id] })],
    })
    const { records: site } = await api.snapshot()
    expect(site.records.map((record) => record.values)).toEqual([
      { price: 'цена-1', term: 'срок-1' },
      { term: 'срок-2' },
    ])
    expect(site.types[0]?.fields.map(({ name }) => name)).toEqual(['price', 'term'])
    expect(JSON.stringify(site)).not.toMatch(/тайна|Себестоимость|цена-2/)
  })

  it('от значения наружу выходит только видимая часть', async () => {
    await type({ preset: 'services' })
    await saveType('uslugi', {
      fields: [
        { type: 'textarea', name: 'short', label: 'Кратко', inCard: true },
        { type: 'link', name: 'doc', label: 'Документ', inCard: true },
        { type: 'relation', name: 'similar', label: 'Похожие', recordType: 'uslugi', max: 5 },
      ],
    })
    await savePage('-uslugi', {
      blocks: [list({ source: 'relation', relation: 'similar', limit: 1 })],
    })
    await publishPage('uslugi')
    const short = `${'слово '.repeat(100)}конец-тайна`
    const doc = { label: 'Сертификат', href: 'https://example.com/tayna' }
    const b = await add('uslugi', 'b', { values: { doc } })
    const c = await add('uslugi', 'c')
    await add('uslugi', 'a', { values: { short, similar: [b.id, c.id] } })
    await savePage('uslugi', { blocks: [] })
    const { records: site } = await api.snapshot()
    const a = site.records.find(({ slug }) => slug === 'uslugi/a')
    // Краткого текста на странице нет, но её описание — из него
    expect(a?.values).toEqual({ similar: [b.id] })
    expect(a?.seo?.description).toMatch(/^слово слово .*…$/)
    expect(site.records.find(({ id }) => id === b.id)?.values).toEqual({
      doc: { label: 'Сертификат' },
    })
    expect(JSON.stringify(site)).not.toContain('тайна')
    expect(JSON.stringify(site)).not.toContain('tayna')
  })

  it('связь скрыта в карточке, а фильтра на странице нет: кто заказчик, снимок не говорит', async () => {
    await type({ preset: 'services' })
    await type({ preset: 'portfolio' })
    const [one, two] = [
      await add('uslugi', 'odin', { title: 'Заказчик один' }),
      await add('uslugi', 'dva', { title: 'Заказчик два' }),
    ]
    await add('portfolio', 'dom', { values: { service: [one.id] } })
    await add('portfolio', 'dacha', { values: { service: [two.id] } })
    const works = (props: object) =>
      savePage('raboty', {
        blocks: [
          list({ recordType: 'portfolio', filter: true, hiddenFields: ['service'], ...props }),
        ],
      })
    await works({ limit: 1 })
    const { records: site } = await api.snapshot()
    expect(site.records).toHaveLength(1)
    expect(JSON.stringify(site)).not.toContain('Заказчик')
    // Вариантов два — фильтр есть, и названия в нём видны
    await works({})
    const { records: both } = await api.snapshot()
    expect(JSON.stringify(both)).toContain('Заказчик один')
    expect(JSON.stringify(both)).toContain('Заказчик два')
  })

  it('записи не из «первых трёх» и шаблон без единой страницы наружу не выходят', async () => {
    await api.services()
    await savePage('-uslugi', {
      blocks: [hero, { id: 't', type: 'text', props: { body: 'Тайный шаблон' } }],
    })
    expect(JSON.stringify((await api.snapshot()).records)).not.toContain('Тайный шаблон')
    await saveType('uslugi', { ownPages: false })
    await add('uslugi', 'a', { title: 'Первая' })
    await add('uslugi', 'b', { title: 'Вторая' })
    await savePage('uslugi', { blocks: [list({ recordType: 'uslugi', limit: 1 })] })
    const { records: site } = await api.snapshot()
    expect(site.records).toHaveLength(1)
    expect(site.types).toHaveLength(1)
  })

  it('подсказки, умолчания и подписи непоказанных полей — только для редактора', async () => {
    await type({ preset: 'services' })
    await saveType('uslugi', {
      fields: [
        { type: 'text', name: 'price', label: 'Тайная цена', hint: 'тайна', inCard: true },
        { type: 'text', name: 'term', label: 'Срок', hint: 'тайна', default: 'тайна' },
        {
          type: 'group',
          name: 'specs',
          label: 'Детали',
          fields: [{ type: 'text', name: 'size', label: 'Размер', hint: 'тайна' }],
        },
      ],
    })
    await savePage('-uslugi', {
      blocks: [
        {
          id: 'f',
          type: 'record-fields',
          props: { items: [{ field: 'term' }, { field: 'specs' }] },
        },
      ],
    })
    await publishPage('uslugi')
    await add('uslugi', 'a', { values: { term: 'Неделя', specs: { size: '2 м' } } })
    await savePage('uslugi', { blocks: [] })
    const { records: site } = await api.snapshot()
    expect(JSON.stringify(site)).not.toMatch(/тайна|Тайная/)
    expect(site.types[0]?.fields).toMatchObject([
      { name: 'price', label: '' },
      { name: 'term', label: 'Срок' },
      { name: 'specs', fields: [{ label: 'Размер' }] },
    ])
  })

  it('подпись поля — только там, где она сама видна на странице, а не одно значение', async () => {
    await type({ preset: 'services' })
    await saveType('uslugi', {
      fields: [
        { type: 'textarea', name: 'short', label: 'Кратко, от Иванова', inCard: true },
        { type: 'text', name: 'price', label: 'Цена, согласовал Иванов', inCard: true },
        { type: 'boolean', name: 'turnkey', label: 'Под ключ', inCard: true },
        { type: 'text', name: 'term', label: 'Срок, обещал Иванов' },
      ],
    })
    const template = (items: Record<string, unknown>[]) =>
      savePage('-uslugi', { blocks: [{ id: 'f', type: 'record-fields', props: { items } }] })
    await template([{ field: 'term', title: 'Срок' }])
    await publishPage('uslugi')
    const values = { short: 'Быстро', price: '500 ₽', turnkey: true, term: 'Неделя' }
    await add('uslugi', 'a', { values })
    await savePage('uslugi', { blocks: [list({ recordType: 'uslugi' })] })
    const labels = async () => {
      const { records: site } = await api.snapshot()
      expect(site.records[0]?.values).toEqual(values)
      return site.types[0]?.fields.map(({ name, label }) => [name, label])
    }
    expect(await labels()).toEqual([
      ['short', ''],
      ['price', ''],
      ['turnkey', 'Под ключ'],
      ['term', ''],
    ])

    // Тот же блок без своего заголовка выводит подпись поля
    await template([{ field: 'term' }])
    await publishPage('-uslugi')
    expect((await labels())?.at(-1)).toEqual(['term', 'Срок, обещал Иванов'])
  })

  it('снимок скрывает подпись повтора обложки, декоративное описание и настройки шаблона', async () => {
    await type({ preset: 'services' })
    const mediaId = await upload()
    const unused = await upload()
    await ok(
      await saveType('uslugi', {
        fields: [{ type: 'image', name: 'photo', label: 'Фото квартиры Иванова', inCard: true }],
      }),
    )
    const blocks = [
      hero,
      { id: 'f', type: 'record-fields', props: { items: [{ field: 'photo' }] } },
    ]
    const content = {
      blocks,
      seo: { description: 'Служебное описание', image: { mediaId: unused } },
      window: { title: 'Служебное окно' },
    }
    await ok(await send('PUT', pageUrl('-uslugi'), { title: 'Шаблон', content }))
    await publishPage('-uslugi')
    await publishPage('uslugi')
    const photo = { mediaId, decorative: true, alt: 'Иванов, квартира 32' }
    await add('uslugi', 'a', { values: { photo }, seo: { imageAlt: 'Интерьер' } })
    const snapshot = await api.snapshot()
    expect(JSON.stringify(snapshot)).not.toMatch(/Иванов|Служебное/)
    expect(snapshot.media).not.toHaveProperty(unused)
    expect(snapshot.records.records[0]).toMatchObject({
      values: { photo: { mediaId, alt: '' } },
      seo: { imageAlt: 'Интерьер' },
    })
  })

  it('снимок оставляет заголовок галереи, но убирает декоративное описание внутри неё', async () => {
    await type({ preset: 'portfolio' })
    await savePage('-portfolio', {
      blocks: [hero, { id: 'f', type: 'record-fields', props: { items: [{ field: 'photos' }] } }],
    })
    await publishPage('portfolio')
    const photos = [
      { image: { mediaId: await upload(), alt: 'Интерьер' } },
      { image: { mediaId: await upload(), decorative: true, alt: 'Служебное' } },
    ]
    await add('portfolio', 'a', { values: { photos } })
    const snapshot = await api.snapshot()
    expect(
      snapshot.records.types[0]?.fields.find(({ name }) => name === 'photos')?.label,
    ).toBeTruthy()
    expect(JSON.stringify(snapshot)).not.toContain('Служебное')
  })

  it('фото без места на странице остаётся: оно стоит в её карточке для соцсетей и в поиске', async () => {
    await type({ preset: 'services' })
    await savePage('-uslugi', {
      blocks: [{ id: 't', type: 'text', props: { body: 'Т' } }],
    })
    await publishPage('uslugi')
    const { fields } = await api.readType('uslugi')
    const photo = fields.find((field) => field.type === 'image')?.name ?? ''
    const mediaId = await upload()
    await add('uslugi', 'a', { values: { [photo]: { mediaId, alt: 'Кухня' } } })
    await savePage('uslugi', { blocks: [] })
    const [record] = (await api.snapshot()).records.records
    expect(record?.values).toEqual({ [photo]: { mediaId, alt: '' } })
    expect(record?.seo).toMatchObject({ image: { mediaId }, imageAlt: 'Кухня' })
  })

  it('описание фото из поля и своё описание для соцсетей: наружу — только то, что стоит на странице', async () => {
    await type({ preset: 'services' })
    await savePage('-uslugi', { blocks: [{ id: 't', type: 'text', props: { body: 'Т' } }] })
    await publishPage('uslugi')
    await savePage('uslugi', { blocks: [] })
    const { fields } = await api.readType('uslugi')
    const photo = fields.find((field) => field.type === 'image')?.name ?? ''
    const [cover, other] = [await upload(), await upload()]
    const values = { [photo]: { mediaId: cover, alt: 'Иван, квартира 32' } }
    await add('uslugi', 'a', { values, seo: { imageAlt: 'Интерьер' } })
    // То же фото, выбранное для соцсетей вручную, поиску нужно так же, как взятое из поля
    await add('uslugi', 'b', { values, seo: { image: { mediaId: cover }, imageAlt: 'Интерьер' } })
    await add('uslugi', 'v', { values, seo: { image: { mediaId: other }, imageAlt: 'Интерьер' } })
    const { records: site } = await api.snapshot()
    const bare = { [photo]: { mediaId: cover, alt: '' } }
    expect(site.records.map((record) => record.values)).toEqual([bare, bare, {}])
    expect(site.records.map(({ seo }) => seo?.imageAlt)).toEqual(Array(3).fill('Интерьер'))
    expect(JSON.stringify(site)).not.toContain('Иван')
  })

  it('поле-связь вернули с другим типом: прежнюю запись по старому значению снимок не называет', async () => {
    const relation = (recordType: string) => ({
      type: 'relation',
      name: 'who',
      label: 'Кто',
      recordType,
      max: 5,
    })
    await type({ preset: 'services' })
    await type({ preset: 'portfolio' })
    await type({ preset: 'custom', key: 'staff', title: 'Сотрудники', accusative: 'сотрудника' })
    await saveType('staff', { ownPages: false })
    await saveType('portfolio', { ownPages: false })
    const client = await add('portfolio', 'irina', { title: 'Ирина Орлова' })
    const worker = await add('staff', 'petr', { title: 'Пётр' })
    // Вторая связь на клиентов: из-за неё их названия читаются из базы
    const inner = { ...relation('portfolio'), name: 'inner', label: 'Внутреннее' }
    await saveType('uslugi', { fields: [relation('portfolio'), inner] })
    await add('uslugi', 'dom', { values: { who: [client.id] } })
    await saveType('uslugi', { fields: [inner] })
    // Сейчас API не вернёт ключ полю другого вида: он помнит удалённые. Поле, удалённое до того, как
    // список прежних полей появился, в него не попало
    await api.db.update(recordTypes).set({ knownFields: [] })
    await ok(await saveType('uslugi', { fields: [relation('staff'), inner] }))
    await add('uslugi', 'dacha', { values: { who: [worker.id] } })
    await savePage('-uslugi', {
      blocks: [{ id: 'f', type: 'record-fields', props: { items: [{ field: 'who' }] } }],
    })
    await publishPage('uslugi')
    await savePage('uslugi', { blocks: [] })
    const { records: site } = await api.snapshot()
    expect(JSON.stringify(site)).not.toMatch(/Ирина|Внутреннее/)
    expect(JSON.stringify(site)).not.toContain(client.id)
    expect(site.types.map(({ key }) => key)).not.toContain('portfolio')
    expect(site.records.map(({ title, values }) => [title, values])).toEqual(
      expect.arrayContaining([
        ['Пётр', {}],
        [expect.anything(), { who: [worker.id] }],
        [expect.anything(), {}],
      ]),
    )
  })

  it('вложенные поля, которых ни у кого нет, — без подписей, вариантов и умолчаний', async () => {
    const text = (name: string, label: string) => ({ type: 'text', name, label })
    await type({ preset: 'services' })
    await saveType('uslugi', {
      fields: [
        {
          type: 'group',
          name: 'specs',
          label: 'Детали',
          fields: [
            text('width', 'Ширина'),
            text('cost', 'Тайная закупка'),
            { type: 'boolean', name: 'partner', label: 'Тайная скидка', default: true },
            {
              type: 'select',
              name: 'state',
              label: 'Состояние',
              options: [
                { value: 'ready', label: 'Готово' },
                { value: 'secret', label: 'Тайный вариант' },
              ],
            },
          ],
        },
        {
          type: 'repeater',
          name: 'photos',
          label: 'Тайная галерея',
          fields: [{ type: 'image', name: 'photo', label: 'Тайно, до согласования' }],
        },
        text('spare', 'Тайное пустое'),
      ],
    })
    await savePage('-uslugi', {
      blocks: [
        {
          id: 'f',
          type: 'record-fields',
          props: { items: [{ field: 'specs' }, { field: 'spare' }] },
        },
      ],
    })
    await publishPage('uslugi')
    const specs = { width: '2 м', partner: false, state: 'ready' }
    await add('uslugi', 'a', { values: { specs } })
    await savePage('uslugi', { blocks: [] })
    const { records: site } = await api.snapshot()
    expect(JSON.stringify(site)).not.toMatch(/Тайн|"default"/)
    // Сами вложенные поля на месте: по их числу страница решает, как вывести список
    expect(site.types[0]?.fields).toMatchObject([
      {
        name: 'specs',
        label: 'Детали',
        fields: [
          { name: 'width', label: 'Ширина' },
          { name: 'cost', label: '' },
          { name: 'partner', label: '' },
          { name: 'state', label: 'Состояние', options: [{ value: 'ready', label: 'Готово' }] },
        ],
      },
      { name: 'photos', label: '', fields: [{ name: 'photo', label: '' }] },
    ])
  })

  it('id черновиков из списка, собранного вручную, наружу не выходят — ни со страницы, ни из шаблона', async () => {
    await api.services()
    const open = await add('uslugi', 'remont')
    const draft = await add('uslugi', 'tayna', { publish: false })
    const props = { recordType: 'uslugi', pick: 'manual', records: [draft.id, open.id] }
    await savePage('raboty', { blocks: [list(props)] })
    await ok(
      await send('PUT', pageUrl('-uslugi'), {
        title: 'Ш',
        content: { blocks: [hero, list(props)] },
      }),
    )
    await publishPage('-uslugi')
    const snapshot = await api.snapshot()
    expect(JSON.stringify(snapshot)).not.toContain(draft.id)
    const page = snapshot.pages.find(({ slug }) => slug === 'raboty')
    expect(page?.content.blocks[0]?.props).toMatchObject({ records: [open.id] })
    expect(snapshot.records.types[0]?.template?.content.blocks[1]?.props).toMatchObject({
      records: [open.id],
    })
  })

  it('прежние адреса записей — рядом с адресами страниц', async () => {
    await api.services()
    const { id } = await add('uslugi', 'remont')
    await ok(await send('POST', `${base}/records/${id}/move`, { slug: 'novyy' }))
    expect((await api.snapshot()).pageMoves).toEqual([
      { from: 'uslugi/remont', to: 'uslugi/novyy' },
    ])
  })
})

describe('блоки записей в редакторе страниц', () => {
  it('поля записи на обычную страницу не поставить, а в шаблон — можно', async () => {
    await type({ preset: 'services' })
    const put = (slug: string, blocks: unknown[]) =>
      send('PUT', pageUrl(slug), { title: 'Т', content: { blocks } })
    const res = await refusal(await put('o-nas', [hero]))
    expect(res.status).toBe(400)
    expect(res.issues?.[0]?.path).toBe('content.blocks.0.type')
    await ok(await put('-uslugi', [hero, form]))
    // Список по связи берёт поле записи: на обычной странице записи нет
    expect((await put('o-nas', [list({ source: 'relation', relation: 'works' })])).status).toBe(400)
  })

  it('шаблон закрыт от поиска, даже если это поле сняли', async () => {
    await type({ preset: 'services' })
    const page = await ok<{ draft: { seo?: unknown } }>(
      await send('PUT', pageUrl('-uslugi'), { title: 'Т', content: { blocks: [hero], seo: {} } }),
    )
    expect(page.draft.seo).toMatchObject({ noindex: true })
  })

  it('список без типа или с удалённым типом публикацию не проходит', async () => {
    const draft = (props: Record<string, unknown>) =>
      send('PUT', pageUrl('o-nas'), { title: 'Т', content: { blocks: [list(props)] } })
    await ok(await draft({ recordType: 'net-takogo' }))
    const res = await refusal(await send('POST', `${pageUrl('o-nas')}/publish`))
    expect(res.status).toBe(409)
    expect(res.issues?.[0]?.path).toContain('blocks.0')
  })
})

describe('старая страница с адресом -uslugi', () => {
  // Новую такую не создать, но до строгих адресов API их принимал
  const legacy = async () => {
    await savePage('privacy', { title: 'Политика' })
    await savePage('staraya', { title: 'Старая', blocks: [form] })
    await api.db.update(pages).set({ slug: '-uslugi' }).where(eq(pages.slug, 'staraya'))
    await api.db.delete(leads)
  }

  it('остаётся обычной: редактор её правит, форма принимает заявки', async () => {
    await legacy()
    const editor = await api.loginAs('editor')
    const body = { title: 'Старая', content: { blocks: [form] } }
    expect((await send('PUT', pageUrl('-uslugi'), body, editor.headers)).status).toBe(200)
    // Поля записи ей по-прежнему не поставить
    const misplaced = { title: 'Старая', content: { blocks: [hero] } }
    expect((await send('PUT', pageUrl('-uslugi'), misplaced)).status).toBe(400)
    const res = await app.request(
      `/api/forms/${api.demoSiteId}/${encodeURIComponent('-uslugi')}/lead`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'text/html',
          origin: 'https://example.ru',
        },
        body: new URLSearchParams({ phone: '+7 900 123-45-67', consent: 'yes' }),
      },
    )
    expect(res.status).toBe(303)
  })

  it('тип с таким ключом не создаётся и говорит, какая страница мешает', async () => {
    await legacy()
    const res = await refusal(
      await send('POST', `${base}/record-types`, { preset: 'services', createSection: true }),
    )
    expect(res.status).toBe(409)
    expect(res.message).toContain('Старая')
  })
})

describe('предпросмотр', () => {
  async function preview() {
    const { token } = await ok<{ token: string }>(
      await send('POST', `${base}/preview-links`, { name: 'Заказчик' }),
      201,
    )
    return (path: string) => app.request(`/api/preview/${token}/${path}`)
  }
  type Preview = {
    page: { slug: string; title: string }
    record: string | null
    records: { records: { id: string; title: string }[] }
    pages: { slug: string }[]
  }

  it('запись открывается по своему адресу, шаблон — на выбранной записи; видны черновики', async () => {
    await type({ preset: 'services' })
    const first = await add('uslugi', 'a', { title: 'Первая', publish: false })
    const second = await add('uslugi', 'b', { title: 'Вторая', publish: false })
    const open = await preview()
    const page = await ok<Preview>(await open('uslugi/b'))
    expect(page).toMatchObject({ page: { slug: 'uslugi/b', title: 'Вторая' }, record: second.id })
    expect(page.records.records.map(({ title }) => title)).toEqual(['Первая', 'Вторая'])
    expect((await ok<Preview>(await open('-uslugi'))).record).toBe(first.id)
    expect((await ok<Preview>(await open(`-uslugi?record=${second.id}`))).record).toBe(second.id)
    expect((await open('uslugi/net')).status).toBe(404)
    // Страница без списков записей не получает
    expect((await ok<Preview>(await open(''))).records.records).toEqual([])
  })

  it('пункт меню на запись в предпросмотре — не битая ссылка', async () => {
    await type({ preset: 'services' })
    await add('uslugi', 'a', { publish: false })
    const menu = [{ label: 'А', page: 'uslugi/a' }]
    await ok(await send('PUT', `${base}/header`, { ...defaultHeader, menu }))
    const open = await preview()
    const { pages: known } = await ok<Preview>(await open(''))
    expect(known.map(({ slug }) => slug)).toContain('uslugi/a')
    expect(known.map(({ slug }) => slug)).not.toContain('-uslugi')
  })

  it('редактор получает записи-черновики нужных типов', async () => {
    await type({ preset: 'services' })
    await add('uslugi', 'a', { title: 'Черновая', publish: false })
    const url = `${base}/record-types/preview`
    const body = await ok<{ types: unknown[]; records: unknown[] }>(
      await send('GET', `${url}?types=uslugi`),
    )
    expect(body.types).toMatchObject([{ key: 'uslugi', template: null }])
    expect(body.records).toMatchObject([{ title: 'Черновая', slug: 'uslugi/a' }])
    expect((await app.request(`${url}?types=uslugi`)).status).toBe(401)
  })
})

describe('заявки со страниц записей', () => {
  const submit = (slug: string, query: Record<string, string> = {}) =>
    app.request(
      `/api/forms/${api.demoSiteId}/${encodeURIComponent(slug)}/lead?${new URLSearchParams(query)}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'text/html',
          origin: 'https://example.ru',
        },
        body: new URLSearchParams({ phone: '+7 900 123-45-67', consent: 'yes' }),
      },
    )
  async function withForm() {
    await savePage('privacy', { title: 'Политика' })
    await api.services()
    await ok(
      await send('PUT', pageUrl('-uslugi'), { title: 'Ш', content: { blocks: [hero, form] } }),
    )
    await publishPage('-uslugi')
    await api.db.delete(leads)
  }
  type Lead = { pageSlug: string; recordId: string | null; recordTitle: string | null }
  const last = async () => {
    const { items } = await ok<{ items: Lead[] }>(await send('GET', `${base}/leads`))
    return items[0]
  }

  it('форма — из шаблона, в заявке — запись и её нынешний адрес', async () => {
    await withForm()
    const { id } = await add('uslugi', 'remont', { title: 'Ремонт' })
    const res = await submit('uslugi/remont')
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toContain('/uslugi/remont')
    expect(await last()).toMatchObject({ pageSlug: 'uslugi/remont', recordTitle: 'Ремонт' })
    const [stored] = await api.db.select().from(leads)
    expect(stored).toMatchObject({ recordId: id, pageId: null, pageVersion: 2 })

    // Вкладка со старым адресом: заявка не теряется
    await ok(await send('POST', `${base}/records/${id}/move`, { slug: 'novyy' }))
    expect((await submit('uslugi/remont')).status).toBe(303)
    expect(await last()).toMatchObject({ pageSlug: 'uslugi/novyy', recordTitle: 'Ремонт' })
  })

  it('записи не видно — форма не принимает; по адресу шаблона — тоже', async () => {
    await withForm()
    const { id } = await add('uslugi', 'remont')
    expect((await submit('-uslugi')).status).toBe(404)
    await ok(await send('POST', `${base}/records/${id}/unpublish`))
    expect((await submit('uslugi/remont')).status).toBe(404)
  })

  it('адрес записи заняла другая — заявка из старой вкладки остаётся у той, что открывали', async () => {
    await withForm()
    const a = await add('uslugi', 'remont', { title: 'Прежняя' })
    await ok(await send('POST', `${base}/records/${a.id}/move`, { slug: 'drugoy' }))
    await add('uslugi', 'remont', { title: 'Новая' })
    const [template] = await api.db.select().from(pages).where(eq(pages.slug, '-uslugi'))
    const v = template?.publishedAt?.toISOString() ?? ''
    const sent = await submit('uslugi/remont', { v, r: a.id })
    expect(await last()).toMatchObject({ pageSlug: 'uslugi/drugoy', recordTitle: 'Прежняя' })
    // И возвращают посетителя к ней же, а не на страницу, занявшую адрес
    expect(new URL(sent.headers.get('location') ?? '').pathname).toBe('/uslugi/drugoy')
    await submit('uslugi/remont', { v })
    expect(await last()).toMatchObject({ pageSlug: 'uslugi/remont', recordTitle: 'Новая' })

    // Занявшая адрес тоже переехала: адрес свободен, но 301 с него ведёт уже к ней
    const [second] = await api.db.select().from(records).where(eq(records.slug, 'remont'))
    await ok(await send('POST', `${base}/records/${second?.id}/move`, { slug: 'tretiy' }))
    const again = await submit('uslugi/remont', { v, r: a.id })
    expect(await last()).toMatchObject({ pageSlug: 'uslugi/drugoy', recordTitle: 'Прежняя' })
    expect(new URL(again.headers.get('location') ?? '').pathname).toBe('/uslugi/drugoy')
  })

  it('открытую запись удалили или сняли, адрес заняла другая — заявка ей не достаётся', async () => {
    await withForm()
    const [template] = await api.db.select().from(pages).where(eq(pages.slug, '-uslugi'))
    const v = template?.publishedAt?.toISOString() ?? ''
    const removed = await add('uslugi', 'remont', { title: 'Удалённая' })
    await ok(await send('DELETE', `${base}/records/${removed.id}`), 204)
    const hidden = await add('uslugi', 'remont', { title: 'Снятая' })
    await ok(await send('POST', `${base}/records/${hidden.id}/move`, { slug: 'drugoy' }))
    await ok(await send('POST', `${base}/records/${hidden.id}/unpublish`))
    await add('uslugi', 'remont', { title: 'Новая' })
    for (const { id } of [removed, hidden]) {
      expect((await submit('uslugi/remont', { v, r: id })).status).toBe(404)
      expect((await submit('uslugi/remont', { r: id })).status).toBe(404)
    }
    expect(await api.db.select().from(leads)).toEqual([])
  })

  it('согласие — из версии шаблона, которую видел посетитель', async () => {
    await withForm()
    await add('uslugi', 'remont')
    const [template] = await api.db.select().from(pages).where(eq(pages.slug, '-uslugi'))
    const v = template?.publishedAt?.toISOString() ?? ''
    await publishPage('-uslugi')
    await submit('uslugi/remont', { v })
    expect((await api.db.select().from(leads))[0]?.pageVersion).toBe(2)
  })
})

describe('медиатека', () => {
  it('картинка в записи: видно где, удалить нельзя ни из черновика, ни с сайта', async () => {
    const mediaId = await upload()
    await api.services()
    const photo = { mediaId, alt: 'Фото' }
    const record = await add('uslugi', 'remont', { title: 'Ремонт', values: { photo } })
    await ok(
      await send('PUT', `${base}/records/${record.id}`, {
        title: 'Ремонт',
        content: { values: {} },
      }),
    )
    const usageOf = async () =>
      (
        await ok<{ items: { id: string; usage: unknown[] }[] }>(await send('GET', `${base}/media`))
      ).items.find((item) => item.id === mediaId)?.usage
    expect(await usageOf()).toEqual([
      {
        kind: 'record',
        id: record.id,
        title: 'Ремонт',
        type: 'uslugi',
        typeTitle: 'Услуги',
        state: 'published',
      },
    ])
    const { status, message } = await refusal(await send('DELETE', `${base}/media/${mediaId}`))
    expect(status).toBe(409)
    expect(message).toContain('Ремонт')
    // В снимке описание картинки есть, пока запись на сайте
    expect((await api.snapshot()).media).toHaveProperty(mediaId)
    await ok(await send('POST', `${base}/records/${record.id}/publish`))
    expect(await usageOf()).toEqual([])
    await ok(await send('DELETE', `${base}/media/${mediaId}`), 204)
    expect(await api.db.select().from(media).where(eq(media.id, mediaId))).toEqual([])
  })
})

it('поле с фото вернули, а картинку уже удалили: запись сохраняется и публикуется без неё', async () => {
  const mediaId = await upload()
  await api.services()
  const values = { photo: { mediaId, alt: 'Фото' }, price: '5 000 ₽' }
  const { id } = await add('uslugi', 'remont', { title: 'Ремонт', values })
  const { fields } = await api.readType('uslugi')
  await ok(await api.saveType('uslugi', { fields: fields.filter(({ name }) => name !== 'photo') }))
  await ok(await send('DELETE', `${base}/media/${mediaId}`), 204)
  await ok(await api.saveType('uslugi', { fields }))
  const { content } = await api.read(id)
  expect(content.values).toMatchObject({ price: '5 000 ₽' })
  expect(content.values).not.toHaveProperty('photo')
  await ok(await send('PUT', `${base}/records/${id}`, { title: 'Ремонт квартир', content }))
  await ok(await send('POST', `${base}/records/${id}/publish`))
  const [stored] = await api.db.select().from(records).where(eq(records.id, id))
  expect(JSON.stringify([stored?.draft, stored?.published])).not.toContain(mediaId)
})

it('снимок сайта читается одной транзакцией вместе с обучением', async () => {
  const levels: unknown[] = []
  const isolation = async (tx: Parameters<LearnForSite['landing']>[0]) => {
    const { rows } = await tx.execute(sql`show transaction_isolation`)
    levels.push(rows[0]?.transaction_isolation)
    return null
  }
  const learn = { menu: isolation, landing: isolation } as unknown as LearnForSite
  await siteSnapshot(api.db, api.demoSiteId, undefined, learn)
  expect(levels).toEqual(['repeatable read'])
})

describe('шапка, редиректы и карточки', () => {
  it('записи — цели меню вместе с типом', async () => {
    await api.services()
    await add('uslugi', 'remont', { title: 'Ремонт' })
    const { targets } = await ok<{ targets: Record<string, unknown>[] }>(
      await send('GET', `${base}/header`),
    )
    expect(targets.find(({ slug }) => slug === 'uslugi/remont')).toMatchObject({
      title: 'Ремонт',
      published: true,
      record: { type: 'uslugi', title: 'Услуги' },
    })
    expect(targets.some(({ slug }) => slug === '-uslugi')).toBe(false)
  })

  it('редирект с адреса опубликованной записи не сохранить', async () => {
    await api.services()
    await add('uslugi', 'remont')
    const res = await refusal(
      await send('PATCH', `${base}/settings`, { redirects: [{ from: '/uslugi/remont', to: '/' }] }),
    )
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(JSON.stringify(res)).toContain('redirects')
  })

  it('карточка для соцсетей — у записи, а не у шаблона', async () => {
    await api.services()
    await add('uslugi', 'remont', { title: 'Ремонт' })
    const card = (slug: string) => app.request(`${base}/og/${encodeURIComponent(slug)}`)
    expect((await card('uslugi/remont')).status).toBe(200)
    expect((await card('-uslugi')).status).toBe(404)
  })
})

it('публикация учитывает суммарный объём карточек всех видимых списков', async () => {
  await type({ preset: 'services' })
  const fields = Array.from({ length: 30 }, (_, i) => ({
    type: 'text',
    name: `f${i}`,
    label: 'Описание',
    maxLength: 2000,
    inCard: true,
  }))
  await ok(await saveType('uslugi', { fields }))
  const values = Object.fromEntries(fields.map(({ name }) => [name, 'я'.repeat(2000)]))
  const { id } = await add('uslugi', 'sample', { values })
  const [sample] = await api.db.select().from(records).where(eq(records.id, id))
  if (!sample) throw new Error('Нет записи')
  const { id: _id, ...row } = sample
  await api.db
    .insert(records)
    .values(Array.from({ length: 19 }, (_, i) => ({ ...row, slug: `r-${i}`, position: i + 1 })))
  const blocks = Array.from({ length: 20 }, (_, i) => list({ recordType: 'uslugi' }, `list-${i}`))
  await savePage('catalog', { blocks, publish: false })
  const res = await send('POST', `${pageUrl('catalog')}/publish`)
  expect(res.status).toBe(409)
  expect((await refusal(res)).message).toContain('Сколько')
  await savePage('catalog', {
    blocks: blocks.map((block) => ({ ...block, props: { ...block.props, limit: 1 } })),
  })
})

it('500 записей: снимок и список собираются без запросов на каждую', async () => {
  await api.services()
  const { id } = await add('uslugi', 'obrazec', { title: 'Образец' })
  const [sample] = await api.db
    .select()
    .from(records)
    .where(and(eq(records.id, id)))
  if (!sample) throw new Error('Нет записи')
  const { id: _id, ...row } = sample
  await api.db.insert(records).values(
    Array.from({ length: 499 }, (_, index) => ({
      ...row,
      slug: `z-${index}`,
      position: index + 1,
    })),
  )
  const { records: site } = await api.snapshot()
  expect(site.records).toHaveLength(500)
  expect(recordPages(recordIndex(site))).toHaveLength(500)
  const full = await send('POST', `${base}/record-types/uslugi/records`, {
    slug: 'n',
    title: 'Ещё',
  })
  expect(await refusal(full)).toMatchObject({ status: 409 })
  // Перенос раздела меняет все адреса одной транзакцией
  await savePage('studiya')
  await ok(
    await send('POST', `${pageUrl('uslugi')}/move`, { parent: 'studiya', segment: 'uslugi' }),
  )
  expect(await api.locationOf('/uslugi/z-498/')).toBe('/studiya/uslugi/z-498/')
  const moved = await ok<{ records: TestRecord[] }>(
    await send('GET', `${base}/record-types/uslugi/records`),
  )
  expect(moved.records.at(-1)?.address).toBe('studiya/uslugi/z-498')
})
