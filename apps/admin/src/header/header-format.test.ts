import type { HeaderTargetPage, MenuItem } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import {
  EXTERNAL_TARGET,
  headerStatus,
  hiddenOnText,
  linkOf,
  menuItemName,
  newHeaderButton,
  overlayHint,
  sameMenu,
  targetGroups,
  targetValue,
  withTarget,
} from './header-format'

it('сохраняет цель обучения при отключённом кабинете и заменяет тип цели без старых полей', () => {
  const item = { label: 'Курсы', mobileLabel: 'Курсы', learn: 'courses' } as const
  const value = targetValue(item)
  expect(linkOf(value)).toEqual({ learn: 'courses' })
  expect(targetGroups([], item, true).at(-1)).toMatchObject({
    label: 'Обучение',
    disabled: false,
    options: expect.arrayContaining([{ value, label: 'Курсы' }]),
  })
  expect(targetGroups([], item, false).at(-1)).toMatchObject({ disabled: true })
  expect(withTarget(item, linkOf('index#ceny'))).toEqual({
    label: 'Курсы',
    mobileLabel: 'Курсы',
    page: 'index',
    block: 'ceny',
  })
  expect(
    withTarget({ ...item, learn: undefined, page: 'index', window: true }, linkOf(value)),
  ).toEqual(item)
})

const page = (overrides: Partial<HeaderTargetPage>): HeaderTargetPage => ({
  slug: 'index',
  title: 'Ремонт',
  published: true,
  hideHeader: false,
  hideFooter: false,
  overlay: false,
  blocks: [],
  ...overrides,
})

const pages = [
  page({
    blocks: [
      { id: 'hero', type: 'hero', label: 'Ремонт под ключ', draft: true, published: true },
      { id: 'form-1', type: 'form', label: null, draft: true, published: false },
    ],
  }),
  page({ slug: 'akcii', title: 'Акции', published: false }),
]

describe('цель пункта меню', () => {
  it('значение выбора — страница или страница#блок, и обратно', () => {
    expect(targetValue({ page: 'index' })).toBe('index')
    expect(targetValue({ page: 'index', block: 'hero' })).toBe('index#hero')
    expect(linkOf('index#hero')).toEqual({ page: 'index', block: 'hero' })
    expect(linkOf('akcii')).toEqual({ page: 'akcii' })
  })

  it('внешняя ссылка — своё значение выбора; адрес и «новая вкладка» при смене цели', () => {
    expect(targetValue({ url: 'https://t.me/lera' })).toBe(EXTERNAL_TARGET)
    expect(targetValue({ url: '' })).toBe(EXTERNAL_TARGET)
    expect(linkOf(EXTERNAL_TARGET)).toEqual({ url: '' })
    expect(linkOf(EXTERNAL_TARGET, { url: 'https://t.me/lera' })).toEqual({
      url: 'https://t.me/lera',
    })
    const item = {
      label: 'Telegram',
      mobileLabel: 'Написать',
      url: 'https://t.me/lera',
      newTab: false,
    }
    expect(withTarget(item, linkOf('index#hero'))).toEqual({
      label: 'Telegram',
      mobileLabel: 'Написать',
      page: 'index',
      block: 'hero',
    })
  })

  it('группы по страницам: вся страница и блоки; неопубликованная — с пометкой', () => {
    expect(targetGroups(pages)).toEqual([
      {
        label: 'Главная (Ремонт)',
        options: [
          { value: 'index', label: 'Ремонт — вся страница' },
          { value: 'index#hero', label: 'Ремонт под ключ · #hero' },
          { value: 'index#form-1', label: 'Блок · #form-1' },
        ],
      },
      {
        label: 'Акции — не опубликована',
        options: [{ value: 'akcii', label: 'Акции — вся страница' }],
      },
      {
        label: 'Другой сайт',
        options: [{ value: EXTERNAL_TARGET, label: 'Внешняя ссылка: Telegram, телефон, почта…' }],
      },
    ])
  })

  it('записи — одной группой на тип сразу за разделом; скрытая у шаблона шапка названа одним словом', () => {
    const record = { type: 'uslugi', title: 'Услуги' }
    const site = [
      page({ slug: 'uslugi', title: 'Услуги' }),
      page({ slug: 'uslugi/dizayn', title: 'Дизайн-проект', record, hideHeader: true }),
      page({
        slug: 'uslugi/remont',
        title: 'Ремонт квартир',
        record,
        published: false,
        hideHeader: true,
      }),
      page({ slug: 'uslugi/vanna', title: 'Ванная', record, hideHeader: true }),
    ]
    expect(targetGroups(site).slice(0, 2)).toEqual([
      { label: 'Услуги', options: [{ value: 'uslugi', label: 'Услуги — вся страница' }] },
      {
        label: 'Услуги: записи',
        options: [
          { value: 'uslugi/dizayn', label: 'Дизайн-проект' },
          { value: 'uslugi/remont', label: 'Ремонт квартир — не опубликована' },
          { value: 'uslugi/vanna', label: 'Ванная' },
        ],
      },
    ])
    expect(hiddenOnText(site)).toBe('Шапка скрыта на страницах: все записи «Услуги»')
  })

  it('вложенная страница — под своим разделом и подписана вместе с ним', () => {
    const nested = [
      page({ slug: 'o-studii', title: 'О студии' }),
      page({ slug: 'o-studii-2', title: 'Другая' }),
      page({ slug: 'o-studii/vakansii', title: 'Вакансии', published: false }),
    ]
    expect(targetGroups(nested).slice(0, 3)).toEqual([
      expect.objectContaining({ label: 'О студии' }),
      {
        label: 'О студии › Вакансии — не опубликована',
        options: [{ value: 'o-studii/vakansii', label: 'О студии › Вакансии — вся страница' }],
      },
      expect.objectContaining({ label: 'Другая' }),
    ])
  })

  it('в «Куда ведёт» только блоки черновика, прежние опубликованные не мешают', () => {
    const mixed = [
      page({
        blocks: [
          {
            id: 'le-hero',
            type: 'custom:le-hero',
            label: 'Привет, я Лера',
            draft: true,
            published: false,
          },
          { id: 'hero', type: 'hero', label: 'Ремонт под ключ', draft: false, published: true },
        ],
      }),
    ]
    const values = targetGroups(mixed).flatMap((group) => group.options.map((o) => o.value))
    expect(values).toEqual(['index', 'index#le-hero', EXTERNAL_TARGET])
    // Пункт уже ведёт на блок, которого нет в черновике, но он на сайте: остаётся с пометкой
    expect(targetGroups(mixed, { page: 'index', block: 'hero' }).at(-2)).toEqual({
      label: 'Убран из черновика, пока есть на сайте',
      options: [{ value: 'index#hero', label: '/#hero' }],
    })
  })

  it('пропавшая цель остаётся в списке отдельной группой, а не подменяется другой', () => {
    const groups = targetGroups(pages, { page: 'blog', block: 'top' })
    expect(groups.at(-2)).toEqual({
      label: 'Больше нет на сайте',
      options: [{ value: 'blog#top', label: '/blog/#top' }],
    })
    expect(targetGroups(pages, { page: 'index', block: 'hero' })).toHaveLength(3)
    expect(targetGroups(pages, { url: 'https://t.me/lera' })).toHaveLength(3)
  })
})

describe('подсказки экрана', () => {
  it('кнопка по умолчанию ведёт к форме главной, если она есть', () => {
    expect(newHeaderButton(pages)).toEqual({
      label: 'Оставить заявку',
      mobileLabel: '',
      page: 'index',
      block: 'form-1',
    })
    expect(newHeaderButton([page({})])).toEqual({
      label: 'Оставить заявку',
      mobileLabel: '',
      page: 'index',
    })
  })

  it('прозрачная — где сработает', () => {
    expect(overlayHint(pages)).toMatch(/Ни одна опубликованная страница/)
    expect(overlayHint([page({ overlay: true })])).toBe(
      'Ложится на фото «Первого экрана» в варианте «На фото»: «Ремонт». На остальных страницах шапка обычная',
    )
  })

  it('где шапка скрыта', () => {
    expect(hiddenOnText(pages)).toBeUndefined()
    expect(hiddenOnText([page({ title: 'Промо', hideHeader: true })])).toBe(
      'Шапка скрыта на страницах: «Промо»',
    )
  })

  it('состояние: не сохранено, шапки ещё нет на сайте, не опубликовано, опубликована', () => {
    expect(headerStatus({ unsaved: true, unpublished: true, onSite: true }).text).toBe(
      'Не сохранено',
    )
    expect(headerStatus({ unsaved: false, unpublished: true, onSite: false }).text).toBe(
      'Шапки пока нет на сайте',
    )
    expect(headerStatus({ unsaved: false, unpublished: true, onSite: true }).text).toBe(
      'Сохранено · не опубликовано',
    )
    expect(headerStatus({ unsaved: false, unpublished: false, onSite: true }).tone).toBe('success')
  })

  it('имя пункта: подпись или номер', () => {
    expect(menuItemName({ label: ' Цены ', mobileLabel: '', page: 'index' }, 0)).toBe('Цены')
    expect(menuItemName({ label: '', mobileLabel: '', page: 'index' }, 2)).toBe('Пункт 3')
  })
})

describe('sameMenu', () => {
  const item: MenuItem = { label: 'Блог', mobileLabel: '', url: 'https://a.example/' }

  it('видит правку адреса, подписи для телефона и того, как открывается ссылка', () => {
    expect(sameMenu([item], [{ ...item }])).toBe(true)
    for (const change of [
      { url: 'https://b.example/' },
      { mobileLabel: 'Б' },
      { newTab: false },
      { label: 'Журнал' },
    ]) {
      expect(sameMenu([item], [{ ...item, ...change }])).toBe(false)
    }
    const page: MenuItem = { label: 'Заявка', mobileLabel: '', page: 'zayavka' }
    expect(sameMenu([page], [{ ...page, window: true }])).toBe(false)
  })

  it('настройка, равная умолчанию, — не правка', () => {
    expect(sameMenu([item], [{ ...item, newTab: true, window: false }])).toBe(true)
  })
})
