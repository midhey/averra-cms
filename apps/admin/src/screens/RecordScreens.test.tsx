// @vitest-environment happy-dom
import {
  knownRecordValues,
  RecordFields,
  recordValueIssues,
  setupZodMessages,
} from '@averra/schema'
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecordRow, RecordTypeView, RecordView } from '../records/record-format'
import { recordRow, recordView, servicesType } from '../records/record-samples'
import { renderWithRouter } from '../test/render-with-router'
import { RecordScreen } from './RecordScreen'
import { RecordsScreen } from './RecordsScreen'
import { RecordTypeScreen } from './RecordTypeScreen'
import { RecordTypesScreen } from './RecordTypesScreen'

// Экраны записей с подставным API: отказы, права и фокус. Обычный путь — в e2e (admin-records)

setupZodMessages()

const siteId = '00000000-0000-4000-8000-000000000001'

let access: 'owner' | 'client' | 'editor'
let type: RecordTypeView
let rows: RecordRow[]
let record: RecordView
/** Записи портфолио для связи; broken — их список не отдаётся */
let works: RecordRow[]
let broken: boolean
let moved: Promise<void> | undefined
let sectionId: string
let requests: { method: string; path: string; body: unknown }[]
/** Отказ на следующий запрос с изменением */
let refusal: { status: number; error: unknown } | undefined

const error = (code: string, message: string, issues: unknown[] = []) => ({ code, message, issues })

beforeEach(() => {
  access = 'owner'
  refusal = undefined
  requests = []
  works = []
  broken = false
  moved = undefined
  sectionId = '00000000-0000-4000-8000-000000000002'
  type = servicesType()
  rows = [recordRow('remont', 'Ремонт квартир'), recordRow('dizayn', 'Дизайн-проект')]
  record = recordView()
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const { pathname } = new URL(input, window.location.origin)
    const method = init?.method ?? 'GET'
    const root = `/api/sites/${siteId}`
    if (method !== 'GET') {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      requests.push({ method, path: pathname.replace(root, ''), body })
      if (refusal) return Response.json({ error: refusal.error }, { status: refusal.status })
      if (method === 'DELETE') {
        rows = rows.filter(({ id }) => !pathname.endsWith(id))
        return new Response(null, { status: 204 })
      }
      if (pathname.endsWith('/move')) {
        record = {
          ...record,
          slug: body.slug,
          address: `uslugi/${body.slug}`,
          updatedAt: '2026-12-28T00:00:00.000Z',
        }
        const response = Response.json({
          record,
          moves: [
            {
              from: `uslugi/${body.from}`,
              to: record.address,
              record: record.id,
              title: record.title,
              published: record.publishedAt !== null,
            },
          ],
        })
        await moved
        return response
      }
      if (pathname.endsWith('/unpublish')) {
        record = { ...record, published: null, publishedAt: null, hasUnpublishedChanges: true }
        return Response.json(record)
      }
      if (pathname.endsWith('/publish')) {
        record = { ...record, hasUnpublishedChanges: false, updatedAt: '2026-12-26T00:00:01.000Z' }
      } else if (pathname.includes('/records/')) {
        // Прежний API мог ответить успехом без убранного поля
        const content = body.content && {
          ...body.content,
          values: knownRecordValues(type.fields, body.content.values),
        }
        record = { ...record, ...body, ...(content && { content }), hasUnpublishedChanges: true }
      }
      if (pathname.includes('/record-types/')) {
        type = { ...type, ...body, section: type.section, fields: body.fields }
        return Response.json({ type, moves: [] })
      }
      return Response.json(record)
    }
    const answers: Record<string, unknown> = {
      '/api/site': { id: siteId, name: 'Студия', url: null, otherSites: 0 },
      [root]: { id: siteId, name: 'Студия', access, newLeads: null, seo: { url: null } },
      [`${root}/record-types`]: [type],
      [`${root}/record-types/uslugi`]: type,
      [`${root}/record-types/uslugi/records`]: { records: rows, related: {} },
      [`${root}/record-types/portfolio/records`]: { records: works, related: {} },
      [`${root}/records/remont`]: record,
      [`${root}/pages`]: [{ id: sectionId, slug: 'catalog', title: 'Каталог' }],
      [`${root}/record-types/uslugi/move`]: { moves: [] },
      [`${root}/media`]: { items: [], uploading: [] },
    }
    if (broken && pathname.endsWith('/portfolio/records')) {
      return Response.json({ error: error('internal', 'База недоступна') }, { status: 500 })
    }
    return pathname in answers
      ? Response.json(answers[pathname])
      : Response.json({ error: error('not_found', 'Не найдено') }, { status: 404 })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement

describe('список записей', () => {
  async function open() {
    const view = await renderWithRouter(<RecordsScreen />, '/records/uslugi', '/records/$type')
    await screen.findByRole('table', { name: 'Услуги' })
    return { user: userEvent.setup(), ...view }
  }

  it('редактору — записи и их порядок, а настройки типа — только владельцу', async () => {
    access = 'editor'
    await open()
    expect(screen.getAllByRole('button', { name: /^Переместить/ })).toHaveLength(2)
    expect(button('Добавить услугу')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Настроить тип' })).toBeNull()
    cleanup()
    access = 'owner'
    await open()
    expect(screen.getByRole('link', { name: 'Настроить тип' })).toBeTruthy()
  })

  it('поиск без находок объясняет себя и сбрасывается', async () => {
    const { user } = await open()
    expect(screen.getByText('В таком же порядке услуги стоят на сайте.')).toBeTruthy()
    await user.type(screen.getByRole('searchbox', { name: 'Найти услугу' }), 'бассейн')
    expect(screen.getByText('Нет записей, в которых есть «бассейн».')).toBeTruthy()
    expect(screen.getByText('Чтобы менять порядок, сбросьте поиск.')).toBeTruthy()
    await user.click(button('Сбросить поиск'))
    expect(screen.getAllByRole('rowheader')).toHaveLength(2)
  })

  it('удаление последней: фокус уходит на «Добавить услугу»', async () => {
    rows = rows.slice(0, 1)
    const { user } = await open()
    await user.click(button('Удалить «Ремонт квартир»'))
    await user.click(await screen.findByRole('button', { name: 'Удалить' }))
    await screen.findByText('Записей пока нет')
    expect(requests).toEqual([{ method: 'DELETE', path: '/records/remont', body: undefined }])
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Добавить услугу'))
  })

  it('отказ удалить оставляет запись и говорит почему', async () => {
    const { user } = await open()
    refusal = { status: 500, error: error('internal', 'База недоступна') }
    await user.click(button('Удалить «Дизайн-проект»'))
    await user.click(await screen.findByRole('button', { name: 'Удалить' }))
    expect(await screen.findByText(/Не удалось удалить «Дизайн-проект»/)).toBeTruthy()
    expect(screen.getAllByRole('rowheader')).toHaveLength(2)
  })
})

describe('запись', () => {
  async function open() {
    const view = await renderWithRouter(
      <RecordScreen />,
      '/records/uslugi/remont',
      '/records/$type/$id',
    )
    await screen.findByRole('heading', { level: 1, name: 'Ремонт квартир' })
    return { user: userEvent.setup(), ...view }
  }

  it('публикация сначала сохраняет правку той же версией', async () => {
    const { user } = await open()
    await user.clear(field('Цена'))
    await user.type(field('Цена'), 'от 10 000')
    await user.click(button('Опубликовать'))
    await screen.findByText(/^Опубликовано/)
    expect(requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'PUT /records/remont',
      'POST /records/remont/publish',
    ])
    expect(requests[0]?.body).toMatchObject({
      title: 'Ремонт квартир',
      content: { values: { price: 'от 10 000' } },
      updatedAt: recordView().updatedAt,
    })
  })

  it('публикации мешает пустое обязательное: ошибка у поля, фокус на нём', async () => {
    type = servicesType({
      fields: servicesType().fields.map((item) =>
        item.name === 'price' ? { ...item, required: true } : item,
      ),
    })
    record = recordView({ content: { values: {} }, hasUnpublishedChanges: true })
    const { user } = await open()
    const issues = recordValueIssues(type.fields, {}, 'publish').issues.map((issue) => ({
      ...issue,
      path: Array.isArray(issue.path) ? issue.path.join('.') : issue.path,
    }))
    expect(issues.length).toBeGreaterThan(0)
    refusal = {
      status: 422,
      error: error('invalid', 'Заполните обязательные поля', issues),
    }
    await user.click(button('Опубликовать'))
    await screen.findByText(/^Не опубликовано/)
    const price = field('Цена · обязательно')
    await waitFor(() => expect(document.activeElement).toBe(price))
    expect(price.getAttribute('aria-invalid')).toBe('true')
  })

  it('правка одного поля оставляет отметки у остальных пустых', async () => {
    type = servicesType({
      fields: servicesType().fields.map((item) =>
        item.name === 'price' || item.name === 'short' ? { ...item, required: true } : item,
      ),
    })
    record = recordView({ content: { values: {} }, hasUnpublishedChanges: true })
    const { user } = await open()
    const issues = ['price', 'short'].map((name) => ({
      path: `content.values.${name}`,
      message: 'Заполните поле',
    }))
    refusal = { status: 409, error: error('conflict', 'Запись не опубликовать', issues) }
    await user.click(button('Опубликовать'))
    const price = field('Цена · обязательно')
    const short = field('Коротко · обязательно')
    await waitFor(() => expect(document.activeElement).toBe(price))
    await user.type(price, '9')
    expect(price.getAttribute('aria-invalid')).not.toBe('true')
    expect(short.getAttribute('aria-invalid')).toBe('true')
  })

  it('список связи не загрузился: сказано у поля, «Повторить» возвращает названия', async () => {
    record = recordView({ content: { values: { works: ['flat'] } } })
    broken = true
    const { user } = await open()
    expect(await screen.findByText('Название не загрузилось')).toBeTruthy()
    expect(screen.queryByText('Загружаю…')).toBeNull()
    broken = false
    works = [recordRow('flat', 'Квартира, 64 м²')]
    await user.click(button('Повторить'))
    expect(await screen.findByText('Квартира, 64 м²')).toBeTruthy()
    expect(screen.queryByText('Не удалось загрузить список записей')).toBeNull()
    await waitFor(() => expect(document.activeElement?.textContent).toContain('Выбрать'))
  })

  it('без названия черновик не уходит', async () => {
    const { user } = await open()
    await user.clear(field('Название'))
    await user.click(button('Сохранить черновик'))
    await screen.findByText('Не сохранить: поправьте отмеченные поля')
    await waitFor(() => expect(document.activeElement).toBe(field('Название')))
    expect(requests).toEqual([])
  })

  it('кто-то сохранил раньше: правка остаётся, предлагается свежая версия', async () => {
    const { user } = await open()
    await user.type(field('Цена'), '!')
    refusal = { status: 409, error: error('draft_changed', 'Черновик изменил другой человек') }
    await user.click(button('Сохранить черновик'))
    const load = await screen.findByRole('button', { name: /свежую версию/ })
    expect(field('Цена').value).toBe('9 000 ₽!')
    refusal = undefined
    record = recordView({ content: { values: { price: '8 000 ₽' } } })
    await user.click(load)
    await waitFor(() => expect(field('Цена').value).toBe('8 000 ₽'))
  })

  it('пока меняется адрес, можно печатать, но следующая запись ждёт ответа', async () => {
    record = recordView({ publishedAt: '2026-12-20T00:00:00.000Z' })
    const { user, router } = await open()
    const reply = Promise.withResolvers<void>()
    moved = reply.promise
    await user.type(field('Адрес записи'), '-2')
    await user.click(button('Сменить адрес'))
    await user.type(field('Название'), '!')
    await user.click(button('Сохранить черновик'))
    expect(requests).toHaveLength(1)
    for (const label of ['Опубликовать', 'Снять с сайта'])
      expect(button(label).getAttribute('aria-disabled')).toBe('true')
    reply.resolve()
    await screen.findByText('Адрес сменился')
    expect(field('Название').value).toBe('Ремонт квартир!')
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/^Черновик сохранён/)
    expect(requests[1]?.body).toMatchObject({
      title: 'Ремонт квартир!',
      updatedAt: '2026-12-28T00:00:00.000Z',
    })
    await user.type(field('Название'), '{Backspace}')
    expect(button('Сохранить черновик').getAttribute('aria-disabled')).toBeNull()
    void router.navigate({ to: '/' })
    await user.click(await screen.findByRole('button', { name: 'Остаться' }))
    expect(field('Название').value).toBe('Ремонт квартир')
    expect(field('Адрес записи').value).toBe('remont-2')
  })

  it.each([
    ['смены адреса', 'Сменить адрес', undefined],
    ['снятия с сайта', 'Снять с сайта', 'Снять с сайта'],
  ])(
    'запись изменили до %s: свежая версия загружается, и действие проходит',
    async (_, name, yes) => {
      record = recordView({ publishedAt: '2026-12-20T00:00:00.000Z' })
      const { user } = await open()
      const submit = async () => {
        if (name === 'Сменить адрес') {
          await user.clear(field('Адрес записи'))
          await user.type(field('Адрес записи'), 'remont-2')
        }
        await user.click(button(name))
        if (yes) await user.click(within(await screen.findByRole('alertdialog')).getByText(yes))
      }
      refusal = { status: 409, error: error('draft_changed', 'Запись изменил другой человек') }
      await submit()
      const load = await screen.findByRole('button', { name: /свежую версию/ })
      refusal = undefined
      record = { ...record, updatedAt: '2026-12-27T00:00:00.000Z' }
      await user.click(load)
      await waitFor(() => expect(screen.queryByText(/изменил другой человек/)).toBeNull())
      requests = []
      await submit()
      await waitFor(() => expect(requests).toHaveLength(1))
      expect(requests[0]?.body).toMatchObject({ updatedAt: '2026-12-27T00:00:00.000Z' })
      await screen.findByText(yes ? 'Запись снята с сайта' : 'Адрес сменился')
      if (yes) expect(screen.queryByRole('button', { name: 'Снять с сайта' })).toBeNull()
      else expect(field('Адрес записи').value).toBe('remont-2')
      expect(screen.queryByText(/Не удалось/)).toBeNull()
      await user.type(field('Название'), '!')
      expect(button('Сохранить черновик').getAttribute('aria-disabled')).toBeNull()
    },
  )

  it('поле убрали из типа, пока запись открыта: остальное сохраняется, правка в нём показана', async () => {
    const { user, queryClient } = await open()
    const drop = (name: string) => {
      type = { ...type, fields: type.fields.filter((item) => item.name !== name) }
      return queryClient.invalidateQueries()
    }
    await act(() => drop('price'))
    await waitFor(() => expect(screen.queryByLabelText('Цена')).toBeNull())
    expect(screen.queryByText(/убрали из типа/)).toBeNull()
    await user.type(field('Коротко'), ' и офисов')
    await act(() => drop('short'))
    expect(await screen.findByText(/Поле «Коротко» убрали из типа.* и офисов/)).toBeTruthy()

    await user.type(field('Название'), '!')
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/^Черновик сохранён/)
    expect(requests).toHaveLength(1)
    expect(requests[0]?.body).toMatchObject({ title: 'Ремонт квартир!' })
    expect(JSON.stringify(requests[0]?.body)).not.toMatch(/"(price|short)"/)
    // Скопировать можно и после сохранения
    expect(screen.getByText(/Поле «Коротко» убрали из типа/)).toBeTruthy()
  })

  it('число набирается как есть: недописанное не стирается, нечисло названо у поля', async () => {
    type = {
      ...type,
      fields: [
        ...type.fields,
        ...RecordFields.parse([{ type: 'number', name: 'area', label: 'Площадь' }]),
      ],
    }
    const { user } = await open()
    const area = () => field('Площадь')
    // «1 5» — ещё не число: раньше поле в этот миг пустело, и «1 500» превращалось в «00»
    await user.type(area(), '1 500')
    expect(area().value).toBe('1 500')
    expect(area().getAttribute('aria-invalid')).toBe('true')
    await user.click(button('Сохранить черновик'))
    expect(requests).toHaveLength(0)
    await user.clear(area())
    await user.type(area(), '-12,5')
    expect(area().value).toBe('-12,5')
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/^Черновик сохранён/)
    expect(requests[0]?.body).toMatchObject({ content: { values: { area: -12.5 } } })
  })

  it('текст кнопки набирается до адреса: недописанная ссылка не стирается', async () => {
    type = {
      ...type,
      fields: [
        ...type.fields,
        ...RecordFields.parse([{ type: 'link', name: 'more', label: 'Подробнее', required: true }]),
      ],
    }
    const { user } = await open()
    const label = () => screen.getByLabelText(/^Текст кнопки/) as HTMLInputElement
    // Раньше ссылка без адреса вырезалась из формы после первой же буквы
    await user.type(label(), 'Купить')
    expect(label().value).toBe('Купить')
    await user.type(screen.getByLabelText(/^Ссылка/), '/kontakty')
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/^Черновик сохранён/)
    expect(requests[0]?.body).toMatchObject({
      content: { values: { more: { label: 'Купить', href: '/kontakty' } } },
    })
  })

  it('ранее пустое поле убрали: после отказа название сохраняется, введённая цена остаётся для копирования', async () => {
    record = recordView({ content: { values: {} } })
    const { user } = await open()
    await user.type(field('Цена'), '9000')
    await user.type(field('Название'), '!')
    type = { ...type, fields: type.fields.filter(({ name }) => name !== 'price') }
    refusal = {
      status: 400,
      error: error('validation', 'Данные не прошли проверку', [
        { path: 'content.values.price', message: 'Поля с ключом «price» у типа записей нет' },
      ]),
    }
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/Поле «Цена» убрали из типа.*9000/)
    refusal = undefined
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/^Черновик сохранён/)
    expect(requests[1]?.body).toMatchObject({ title: 'Ремонт квартир!' })
    expect(JSON.stringify(requests[1]?.body)).not.toContain('"price"')
    expect(screen.getByText(/Поле «Цена» убрали из типа.*9000/)).toBeTruthy()
  })

  it('вложенное поле убрали из типа: правка в нём показана и не теряется при следующих', async () => {
    const terms = (inner: object[]) =>
      RecordFields.parse([{ type: 'group', name: 'terms', label: 'Условия', fields: inner }])
    const term = { type: 'text', name: 'term', label: 'Срок' }
    const unit = { type: 'text', name: 'unit', label: 'Единица' }
    type = { ...type, fields: [...type.fields, ...terms([term, unit])] }
    record = recordView({
      content: { values: { price: '9 000 ₽', terms: { term: '5 дней', unit: 'сутки' } } },
    })
    const { user, queryClient } = await open()
    await user.type(field('Срок'), ' и ночь')
    type = {
      ...type,
      fields: [...type.fields.filter(({ name }) => name !== 'terms'), ...terms([unit])],
    }
    await act(() => queryClient.invalidateQueries())
    await waitFor(() => expect(screen.queryByLabelText('Срок')).toBeNull())
    expect(screen.getByText(/Поле «Условия → Срок» убрали из типа.*5 дней и ночь/)).toBeTruthy()
    // Правка соседнего поля группы приходит из формы уже без убранного: оно должно остаться
    await user.type(field('Единица'), '!')
    expect(screen.getByText(/Поле «Условия → Срок» убрали из типа.*5 дней и ночь/)).toBeTruthy()
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/^Черновик сохранён/)
    expect(requests[0]?.body).toMatchObject({ content: { values: { terms: { unit: 'сутки!' } } } })
    expect(JSON.stringify(requests[0]?.body)).not.toMatch(/"term"/)
    expect(screen.getByText(/Поле «Условия → Срок» убрали из типа.*5 дней и ночь/)).toBeTruthy()
  })

  it('вложенное поле убрали, а экран ещё не знает: после отказа он перечитывает тип', async () => {
    const terms = (inner: object[]) =>
      RecordFields.parse([{ type: 'group', name: 'terms', label: 'Условия', fields: inner }])
    const term = { type: 'text', name: 'term', label: 'Срок' }
    const unit = { type: 'text', name: 'unit', label: 'Единица' }
    type = { ...type, fields: [...type.fields, ...terms([term, unit])] }
    record = recordView({
      content: { values: { price: '9 000 ₽', terms: { term: '5 дней', unit: 'сутки' } } },
    })
    const { user } = await open()
    await user.type(field('Срок'), ' и ночь')
    type = {
      ...type,
      fields: [...type.fields.filter(({ name }) => name !== 'terms'), ...terms([unit])],
    }
    // Вложенное поле, которого у типа нет, API не пропускает молча
    const issue = {
      path: 'content.values.terms.term',
      message: 'Поля с ключом «term» у типа записей нет',
    }
    refusal = { status: 422, error: error('invalid', 'Данные не прошли проверку', [issue]) }
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/^Не сохранено: Данные не прошли проверку/)
    await waitFor(() => expect(screen.queryByLabelText('Срок')).toBeNull())
    expect(screen.getByText(/Поле «Условия → Срок» убрали из типа.*5 дней и ночь/)).toBeTruthy()
    refusal = undefined
    await user.type(field('Единица'), '!')
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/^Черновик сохранён/)
    expect(requests.at(-1)?.body).toMatchObject({
      content: { values: { terms: { unit: 'сутки!' } } },
    })
    expect(JSON.stringify(requests.at(-1)?.body)).not.toMatch(/"term"/)
  })

  it('снятый флажок в убранном поле останавливает публикацию и обновляет форму', async () => {
    type = {
      ...type,
      fields: [
        ...type.fields,
        ...RecordFields.parse([{ type: 'boolean', name: 'free', label: 'Бесплатно' }]),
      ],
    }
    record = recordView({ content: { values: { free: true } } })
    const { user } = await open()
    await user.click(field('Бесплатно'))
    type = { ...type, fields: type.fields.filter(({ name }) => name !== 'free') }
    const issue = { path: 'content.values.free', message: 'Поле «free» убрали из типа' }
    refusal = { status: 409, error: error('conflict', issue.message, [issue]) }
    await user.click(button('Опубликовать'))
    await screen.findByText(/Поле «Бесплатно» убрали из типа/)
    expect(requests).toMatchObject([
      { method: 'PUT', body: { content: { values: { free: false } } } },
    ])
  })

  it('если ответ пришёл без убранных полей, видны и очистка цены, и снятый флажок', async () => {
    type = {
      ...type,
      fields: [
        ...type.fields,
        ...RecordFields.parse([{ type: 'boolean', name: 'free', label: 'Бесплатно' }]),
      ],
    }
    record = recordView({ content: { values: { price: '9 000 ₽', free: true } } })
    const { user } = await open()
    await user.clear(field('Цена'))
    await user.click(field('Бесплатно'))
    type = { ...type, fields: type.fields.filter(({ name }) => !['price', 'free'].includes(name)) }
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/^Черновик сохранён/)
    expect(screen.getByText(/Поле «Цена» убрали из типа/)).toBeTruthy()
    expect(requests[0]?.body).toMatchObject({
      cleared: ['price'],
      content: { values: { free: false } },
    })
    expect(screen.getByText(/Поле «Бесплатно» убрали из типа/)).toBeTruthy()
  })

  it('поле убрали, а экран ещё не знает: правка не пропадает молча под «Черновик сохранён»', async () => {
    const { user } = await open()
    await user.type(field('Цена'), '!')
    await user.type(field('Название'), '!')
    type = { ...type, fields: type.fields.filter((item) => item.name !== 'price') }
    await user.click(button('Сохранить черновик'))
    await screen.findByText(/^Черновик сохранён/)
    expect(await screen.findByText(/Поле «Цена» убрали из типа.*9 000 ₽!/)).toBeTruthy()
    expect(screen.queryByLabelText('Цена')).toBeNull()
    expect(screen.queryByText('Не сохранено')).toBeNull()
  })

  it('страница записи не откроется: владельцу — ссылка на шаблон, редактору — кому это делать', async () => {
    record = recordView({ pageGaps: ['template'] })
    await open()
    expect(screen.getByRole('link', { name: 'шаблон страницы записи' })).toBeTruthy()
    cleanup()
    access = 'editor'
    await open()
    expect(screen.queryByRole('link', { name: 'шаблон страницы записи' })).toBeNull()
    expect(screen.getByText('шаблон страницы записи: это делает владелец')).toBeTruthy()
  })

  it('своё SEO открывается с фокусом в поле и сбрасывается обратно', async () => {
    const { user } = await open()
    await user.click(button('Задать своё'))
    await waitFor(() => expect(document.activeElement).toBe(field('Заголовок')))
    await user.type(field('Заголовок'), 'Ремонт')
    await user.click(button('Брать из записи'))
    await waitFor(() => expect(document.activeElement).toBe(button('Задать своё')))
    expect(screen.queryByText('Не сохранено')).toBeNull()
  })

  it('пункт пути на список не зовётся текущей страницей', async () => {
    await open()
    const crumbs = within(screen.getByRole('navigation', { name: 'Хлебные крошки' }))
    expect(crumbs.getByRole('link', { name: 'Услуги' }).getAttribute('aria-current')).toBeNull()
  })
})

describe('тип записей', () => {
  async function open() {
    const view = await renderWithRouter(
      <RecordTypeScreen />,
      '/record-types/uslugi',
      '/record-types/$key',
    )
    await screen.findByRole('table', { name: 'Поля' })
    return { user: userEvent.setup(), ...view }
  }

  it('при обновлении списка страниц сохраняет id выбранного раздела', async () => {
    const { user, queryClient } = await open()
    const selected = sectionId
    await user.selectOptions(screen.getByRole('combobox', { name: 'Страница раздела' }), 'catalog')
    sectionId = '00000000-0000-4000-8000-000000000003'
    await act(() => queryClient.invalidateQueries())
    await user.click(button('Сохранить'))
    await screen.findByText(/^Сохранено/)
    expect(requests[0]?.body).toMatchObject({ section: 'catalog', sectionPage: selected })
  })

  it('«Название» есть всегда: его не двигают и не удаляют', async () => {
    await open()
    const row = screen.getByRole('rowheader', { name: 'Название' }).closest('tr') as HTMLElement
    expect(within(row).queryAllByRole('button')).toHaveLength(0)
    expect(screen.getAllByRole('button', { name: /^Переместить поле/ })).toHaveLength(6)
  })

  it('второе выделенное поле не принимается уже в окне', async () => {
    const { user } = await open()
    await user.click(button('Добавить поле'))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText('Подпись'), 'Срок')
    await user.click(dialog.getByRole('switch', { name: 'В карточке' }))
    await user.click(dialog.getByRole('switch', { name: 'Выделить в карточке' }))
    await user.click(dialog.getByRole('button', { name: 'Добавить' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    await user.click(dialog.getByRole('switch', { name: 'Выделить в карточке' }))
    await user.click(dialog.getByRole('button', { name: 'Добавить' }))
    expect(screen.getAllByRole('rowheader').at(-1)?.textContent).toBe('Срок')
  })

  it('поле без значений удаляется молча, сохранённое — после вопроса; фокус на соседнем', async () => {
    const { user } = await open()
    await user.click(button('Удалить поле «Цена»'))
    await user.click(await screen.findByRole('button', { name: 'Оставить' }))
    expect(screen.getByRole('rowheader', { name: 'Цена' })).toBeTruthy()
    await user.click(button('Удалить поле «Цена»'))
    await user.click(await screen.findByRole('button', { name: 'Удалить поле' }))
    await waitFor(() => expect(document.activeElement).toBe(button('Удалить поле «Коротко»')))
    await user.click(button('Сохранить'))
    await screen.findByText(/^Сохранено/)
    const [saved] = requests
    expect(saved).toMatchObject({ method: 'PUT', path: '/record-types/uslugi' })
    expect(JSON.stringify(saved?.body)).not.toContain('"price"')
  })
})

describe('поле пункта повторителя', () => {
  it('перед удалением сказано, у каких пунктов значение не вернётся', async () => {
    const view = await renderWithRouter(
      <RecordTypeScreen />,
      '/record-types/uslugi',
      '/record-types/$key',
    )
    const user = userEvent.setup()
    await user.click(await view.findByRole('button', { name: 'Изменить «Что входит»' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.click(dialog.getByRole('button', { name: /^Удалить.*Пункт/ }))
    expect(await screen.findByText(/но не у пунктов, которые за это время изменили/)).toBeTruthy()
    expect(screen.queryByText(/в блоках на страницах/)).toBeNull()
  })
})

describe('новый тип', () => {
  it('свой тип: ключ идёт за названием, занятый готовый набор не выбрать', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<RecordTypesScreen />, '/record-types', '/record-types')
    await user.click(await screen.findByRole('button', { name: 'Новый тип' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Новый тип записей' }))
    const preset = (name: RegExp) => dialog.getByRole('radio', { name }) as HTMLInputElement
    expect(preset(/^Услуги/).disabled).toBe(true)
    expect(preset(/^Портфолио/).checked).toBe(true)
    await user.click(preset(/^Свой тип/))
    await user.click(dialog.getByRole('button', { name: 'Создать' }))
    expect(document.activeElement).toBe(dialog.getByLabelText('Название раздела'))
    await user.type(dialog.getByLabelText('Название раздела'), 'Команда')
    await user.type(dialog.getByLabelText('Добавить…'), 'сотрудника')
    expect((dialog.getByLabelText('Ключ') as HTMLInputElement).value).toBe('komanda')
    expect(dialog.getByText('Подпись кнопки: «Добавить сотрудника»')).toBeTruthy()
    expect(dialog.getByText('«Команда» по адресу /komanda со списком записей')).toBeTruthy()

    refusal = {
      status: 409,
      error: error('conflict', 'Ключ занят', [{ path: 'key', message: 'Такой ключ уже есть' }]),
    }
    await user.click(dialog.getByRole('button', { name: 'Создать' }))
    await waitFor(() => expect(document.activeElement).toBe(dialog.getByLabelText('Ключ')))
    expect(requests[0]?.body).toEqual({
      preset: 'custom',
      key: 'komanda',
      title: 'Команда',
      accusative: 'сотрудника',
      createSection: true,
    })
  })
})
