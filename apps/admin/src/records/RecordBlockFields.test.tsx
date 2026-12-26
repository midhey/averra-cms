// @vitest-environment happy-dom
import { PORTFOLIO_TYPE_KEY, recordPresetFields, SERVICES_TYPE_KEY } from '@averra/schema'
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { catalogEntry } from '../editor/catalog'
import { renderWithRouter } from '../test/render-with-router'
import { RecordBlockFields } from './RecordBlockFields'
import { recordRow, servicesType } from './record-samples'

const services = servicesType()
const portfolio = servicesType({
  key: PORTFOLIO_TYPE_KEY,
  title: 'Портфолио',
  accusative: 'работу',
  section: { slug: 'portfolio', title: 'Портфолио', published: true },
  fields: recordPresetFields('portfolio', new Set([SERVICES_TYPE_KEY])),
})
const types = [services, portfolio]

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Response.json(
        String(url).endsWith('/records')
          ? { records: [recordRow('remont', 'Ремонт'), recordRow('vanna', 'Ванная')], related: {} }
          : types,
      ),
    ),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** Поля блока со своим состоянием; возвращает последние данные */
async function show(
  type: string,
  initial: Record<string, unknown>,
  { templateKey, shown = types }: { templateKey?: string; shown?: typeof types } = {},
) {
  let latest = initial
  function Harness() {
    const [props, setProps] = useState(initial)
    latest = props
    return (
      <RecordBlockFields
        type={type}
        props={props}
        errors={{}}
        onChange={setProps}
        source={{ siteId: 'site', types: shown, failed: false, templateKey }}
        schema={catalogEntry(type).schema}
        widgets={{}}
      />
    )
  }
  await renderWithRouter(<Harness />)
  return () => latest
}

/** Наш Select — кнопка со списком: выбираем, как человек */
async function choose(label: string, option: string) {
  const user = userEvent.setup()
  await user.selectOptions(screen.getByLabelText(label), option)
}

describe('«Список записей» в инспекторе', () => {
  it('порядок полей — как в макете; «Из поля записи» на обычной странице нет', async () => {
    await show('record-list', { title: 'Чем мы можем помочь', recordType: 'uslugi' })
    const labels = ['Заголовок', 'Сколько', 'Цена', 'Фильтр над списком', 'Кнопка под списком']
    const fields = labels.map((label) => screen.getByLabelText(label))
    for (const [index, field] of fields.slice(1).entries()) {
      const before = fields[index] as HTMLElement
      expect(before.compareDocumentPosition(field)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    }
    expect(screen.getByRole('group', { name: 'Какие' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Откуда записи' })).toBeNull()
    // Фото и краткий текст не скрыть: флажок у услуг ровно один, кроме фильтра
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  })

  it('флажок поля прячет его в списке и возвращает; пустые поля в данных не хранятся', async () => {
    const user = userEvent.setup()
    const latest = await show('record-list', { title: 'Услуги', recordType: 'uslugi' })
    const price = screen.getByRole('checkbox', { name: 'Цена' }) as HTMLInputElement
    expect(price.checked).toBe(true)
    await user.click(price)
    expect(latest().hiddenFields).toEqual(['price'])
    await user.click(price)
    expect(latest().hiddenFields).toEqual([])
    await user.type(screen.getByLabelText('Сколько'), '3')
    expect(latest().limit).toBe(3)
    await user.clear(screen.getByLabelText('Сколько'))
    await user.clear(screen.getByLabelText('Заголовок'))
    expect(latest()).not.toHaveProperty('limit')
    expect(latest()).not.toHaveProperty('title')
  })

  it('«Выбрать самому» — записи типа в порядке выбора; другой тип начинает выбор заново', async () => {
    const user = userEvent.setup()
    const latest = await show('record-list', { recordType: 'uslugi', hiddenFields: ['price'] })
    await user.click(screen.getByRole('radio', { name: 'Выбрать самому' }))
    await user.click(await screen.findByRole('button', { name: 'Выбрать услуги' }))
    const dialog = screen.getByRole('dialog', { name: 'Выбрать услуги' })
    await user.click(await within(dialog).findByRole('checkbox', { name: 'Ванная' }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Ремонт' }))
    await user.click(within(dialog).getByRole('button', { name: 'Готово' }))
    expect(latest().records).toEqual(['vanna', 'remont'])
    await choose('Что показать', 'portfolio')
    expect(latest()).toEqual({ recordType: 'portfolio', pick: 'manual' })
  })

  it('удалённый тип назван, а не подменён другим', async () => {
    await show('record-list', { recordType: 'blog' })
    expect((screen.getByLabelText('Что показать') as HTMLSelectElement).value).toBe('blog')
    expect(screen.getAllByText('Тип «blog» удалён').length).toBeGreaterThan(0)
  })

  it('в шаблоне — список из поля записи со ссылкой рядом с заголовком', async () => {
    const user = userEvent.setup()
    const latest = await show(
      'record-list',
      { recordType: 'uslugi', hiddenFields: ['price'] },
      { templateKey: 'uslugi' },
    )
    await user.click(screen.getByRole('radio', { name: 'Из поля записи' }))
    expect(latest()).toMatchObject({ source: 'relation', relation: 'works' })
    expect(latest()).not.toHaveProperty('hiddenFields')
    expect(screen.getByLabelText('Ссылка рядом с заголовком')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Какие' })).toBeNull()
    // Поля карточки — у портфолио, на которое ведёт связь
    expect(screen.getByRole('checkbox', { name: 'Год' })).toBeTruthy()
  })
})

describe('«Запись: поля» в инспекторе', () => {
  it('добавляет поле, которого ещё нет; занятые не предлагает; свой заголовок', async () => {
    const user = userEvent.setup()
    const latest = await show(
      'record-fields',
      { items: [{ field: 'photo' }] },
      { templateKey: 'uslugi' },
    )
    await user.click(screen.getByRole('button', { name: 'Добавить поле' }))
    expect(latest().items).toEqual([{ field: 'photo' }, { field: 'price' }])
    const selects = screen.getAllByLabelText('Поле') as HTMLSelectElement[]
    expect([...(selects[1]?.options ?? [])].map(({ value }) => value)).not.toContain('photo')
    await user.type(screen.getAllByLabelText('Заголовок')[1] as HTMLElement, 'Стоимость')
    expect(latest().items).toEqual([{ field: 'photo' }, { field: 'price', title: 'Стоимость' }])
    await user.click(screen.getByRole('button', { name: 'Удалить поле «Стоимость»' }))
    expect(latest().items).toEqual([{ field: 'photo' }])
  })

  it('удалённое поле помечено и остаётся, пока его не уберут', async () => {
    const latest = await show(
      'record-fields',
      { items: [{ field: 'gone' }] },
      { templateKey: 'uslugi' },
    )
    expect(screen.getAllByText('Поле «gone» удалено').length).toBeGreaterThan(0)
    expect(screen.getByText(/на сайте его не будет/)).toBeTruthy()
    expect(latest().items).toEqual([{ field: 'gone' }])
  })
})

it('«Запись: начало страницы» говорит, что придёт из записи', async () => {
  await show('record-hero', {}, { templateKey: 'uslugi' })
  expect(screen.getByText(/название, «Коротко», «Цена», «Фото»/)).toBeTruthy()
  expect(screen.getByRole('group', { name: 'Кнопка' })).toBeTruthy()
})
