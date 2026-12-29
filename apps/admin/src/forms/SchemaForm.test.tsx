// @vitest-environment happy-dom
import { CustomFieldDef, customBlockProps } from '@averra/schema'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { catalogEntry } from '../editor/catalog'
import type { JsonSchema } from './json-schema'
import { SchemaForm } from './SchemaForm'

afterEach(cleanup)

/** Форма блока каталога со своим состоянием, как в редакторе. Значение — в <output> */
function BlockForm({
  type,
  initial,
  errors = {},
}: {
  type: 'hero' | 'features' | 'form' | 'pricing' | 'contacts' | 'gallery'
  initial: Record<string, unknown>
  errors?: Record<string, string>
}) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <SchemaForm
        schema={catalogEntry(type).schema}
        value={value}
        errors={errors}
        onChange={setValue}
      />
      <output>{JSON.stringify(value)}</output>
    </>
  )
}

// Не по роли: у списка с перетаскиванием своя живая область role=status (dnd-kit)
const formValue = () => JSON.parse(document.querySelector('output')?.textContent ?? '{}')

describe('SchemaForm', () => {
  it('строка: подпись, подсказка из схемы и счётчик в описании поля', () => {
    render(<BlockForm type="hero" initial={{ title: 'Ремонт' }} />)
    const title = screen.getByLabelText('Заголовок', { exact: true })
    expect(title.getAttribute('aria-describedby')).toBeTruthy()
    const description = (title.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' · ')
    expect(description).toBe('Главная мысль страницы · 6 из 120 символов')
    // Необязательное поле подписано как необязательное
    expect(screen.getByLabelText('Подзаголовок · необязательно')).toBeTruthy()
  })

  it('ошибка поля — в aria-describedby и aria-invalid', () => {
    render(
      <BlockForm
        type="hero"
        initial={{ title: '' }}
        errors={{ title: 'Поле не может быть пустым' }}
      />,
    )
    const title = screen.getByLabelText('Заголовок', { exact: true })
    expect(title.getAttribute('aria-invalid')).toBe('true')
    const ids = (title.getAttribute('aria-describedby') ?? '').split(' ')
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toContain(
      'Поле не может быть пустым',
    )
  })

  it('вариант оформления — карточки-радиокнопки с подписями из схемы', async () => {
    const user = userEvent.setup()
    render(<BlockForm type="hero" initial={{ title: 'Ремонт' }} />)
    const group = screen.getByRole('group', { name: 'Вариант' })
    const radios = within(group).getAllByRole('radio')
    expect(radios.map((radio) => radio.closest('label')?.textContent)).toEqual([
      'По центру',
      'Слева',
      'С картинкой',
      'На фото',
    ])
    // Значения нет — выбран вариант по умолчанию из схемы
    expect(
      (within(group).getByRole('radio', { name: 'По центру' }) as HTMLInputElement).checked,
    ).toBe(true)
    await user.click(within(group).getByRole('radio', { name: 'С картинкой' }))
    expect(formValue().variant).toBe('split')
  })

  it('ошибка варианта связана с группой радиокнопок через aria-describedby', () => {
    const message = 'В варианте «С картинкой» (split) нужна картинка'
    render(<BlockForm type="hero" initial={{ title: 'Ремонт' }} errors={{ variant: message }} />)
    const group = screen.getByRole('group', { name: 'Вариант' })
    const ids = (group.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([message])
  })

  it('короткий выбор чисел — сегменты, значение остаётся числом', async () => {
    const user = userEvent.setup()
    render(<BlockForm type="features" initial={{ items: [{ title: 'Смета' }] }} />)
    const group = screen.getByRole('group', { name: 'Колонок' })
    expect(
      within(group)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')?.textContent),
    ).toEqual(['2', '3', '4'])
    await user.click(within(group).getByRole('radio', { name: '4' }))
    expect(formValue().columns).toBe(4)
  })

  it('ссылка — моноширинным полем без счётчика', () => {
    render(
      <BlockForm
        type="hero"
        initial={{ title: 'Ремонт', button: { label: 'Позвонить', href: '#zamer' } }}
      />,
    )
    const href = screen.getByLabelText('Ссылка', { exact: true })
    expect(href.className).toMatch(/mono/)
    const described = (href.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
    expect(described.join(' ')).not.toMatch(/символ/)
  })

  it('необязательный объект — переключатель «Показывать»', async () => {
    const user = userEvent.setup()
    render(<BlockForm type="hero" initial={{ title: 'Ремонт' }} />)
    const button = screen.getByRole('group', { name: 'Кнопка' })
    expect(within(button).queryByLabelText('Текст кнопки')).toBeNull()
    await user.click(within(button).getByRole('switch', { name: 'Показывать', checked: false }))
    expect(within(button).getByRole('switch', { name: 'Показывать', checked: true })).toBeTruthy()
    expect(formValue().button).toEqual({ label: '', href: '' })
    expect(within(button).getByLabelText('Текст кнопки')).toBeTruthy()
  })

  it('обязательные группа и ссылка своего блока без значения — поля видны и заполняются', async () => {
    const user = userEvent.setup()
    const schema = z.toJSONSchema(
      customBlockProps(
        z.array(CustomFieldDef).parse([
          { type: 'link', name: 'cta', label: 'Кнопка', required: true },
          {
            type: 'group',
            name: 'author',
            label: 'Автор',
            required: true,
            fields: [{ type: 'text', name: 'name', label: 'Имя', required: true }],
          },
        ]),
      ),
      { io: 'input' },
    ) as JsonSchema
    function Form() {
      const [value, setValue] = useState<Record<string, unknown>>({})
      return (
        <>
          <SchemaForm schema={schema} value={value} errors={{}} onChange={setValue} />
          <output>{JSON.stringify(value)}</output>
        </>
      )
    }
    render(<Form />)
    const author = screen.getByRole('group', { name: 'Автор' })
    expect(within(author).queryByRole('switch', { name: 'Показывать' })).toBeNull()
    await user.type(within(author).getByLabelText('Имя'), 'Анна')
    const cta = screen.getByRole('group', { name: 'Кнопка' })
    await user.type(within(cta).getByLabelText('Текст кнопки'), 'Купить')
    expect(formValue()).toEqual({ author: { name: 'Анна' }, cta: { label: 'Купить' } })
  })

  it('длинный выбор и да/нет: тип поля формы — список, «Обязательное» — переключатель', () => {
    render(
      <BlockForm
        type="form"
        initial={{
          title: 'Заявка',
          policyUrl: '/privacy',
          fields: [{ name: 'phone', type: 'phone', label: 'Телефон', required: true }],
        }}
      />,
    )
    const type = screen.getByLabelText('Тип поля') as HTMLSelectElement
    expect(type.tagName).toBe('SELECT')
    expect(type.selectedOptions[0]?.textContent).toBe('Телефон')
    expect(screen.getByRole('switch', { name: 'Обязательное', checked: true })).toBeTruthy()
  })

  it('необязательный выбор без значения: показан «не задан», выбранный вид связи снимается', async () => {
    const user = userEvent.setup()
    render(
      <BlockForm
        type="form"
        initial={{
          title: 'Заявка',
          policyUrl: '/privacy',
          fields: [
            {
              name: 'channel',
              type: 'select',
              label: 'Как связаться',
              required: true,
              options: [{ label: 'Голубь' }, { label: 'Телеграм', contact: 'telegram' }],
            },
          ],
        }}
      />,
    )
    const kinds = screen.getAllByLabelText(/^Вид связи/) as HTMLSelectElement[]
    // Первый вариант без вида связи: на экране не «Telegram», как в данных
    expect(kinds).toHaveLength(2)
    expect(kinds[0]?.tagName).toBe('SELECT')
    expect(kinds[0]?.selectedOptions[0]?.textContent).toBe('— не задан —')
    expect(kinds[1]?.selectedOptions[0]?.textContent).toBe('Telegram')

    await user.selectOptions(kinds[0] as HTMLSelectElement, 'phone')
    expect(formValue().fields[0].options[0]).toEqual({ label: 'Голубь', contact: 'phone' })
    await user.selectOptions(screen.getAllByLabelText(/^Вид связи/)[0] as HTMLSelectElement, '')
    expect(formValue().fields[0].options[0]).toEqual({ label: 'Голубь' })
  })

  it('пункты — карточки: добавить, поднять стрелкой, удалить', async () => {
    const user = userEvent.setup()
    render(
      <BlockForm
        type="features"
        initial={{ items: [{ title: 'Смета' }, { title: 'Гарантия' }] }}
      />,
    )
    const items = screen.getByRole('group', { name: 'Пункты' })
    const cards = () => within(items).getAllByRole('listitem')
    expect(cards()).toHaveLength(2)
    expect(
      within(cards()[1] as HTMLElement).getByRole('button', {
        name: 'Перетащить пункт «Гарантия»',
      }),
    ).toBeTruthy()

    await user.click(
      within(cards()[1] as HTMLElement).getByRole('button', { name: /^Поднять пункт/ }),
    )
    expect(formValue().items.map((item: { title: string }) => item.title)).toEqual([
      'Гарантия',
      'Смета',
    ])

    await user.click(within(items).getByRole('button', { name: 'Добавить пункт' }))
    expect(cards()).toHaveLength(3)
    expect(formValue().items[2]).toEqual({ title: '' })

    await user.click(
      within(cards()[0] as HTMLElement).getByRole('button', { name: /^Удалить пункт/ }),
    )
    expect(formValue().items.map((item: { title: string }) => item.title)).toEqual(['Смета', ''])
  })

  it('удалили пункт — фокус на соседний, в пустом списке — на «Добавить пункт»', async () => {
    const user = userEvent.setup()
    render(
      <BlockForm
        type="features"
        initial={{ items: [{ title: 'Смета' }, { title: 'Гарантия' }] }}
        errors={{ items: 'Добавьте хотя бы три пункта' }}
      />,
    )
    const items = screen.getByRole('group', { name: 'Пункты' })
    // Ошибка всего списка связана с группой: диктор прочитает её вместе с подписью
    const describedBy = items.getAttribute('aria-describedby') ?? ''
    expect(document.getElementById(describedBy)?.textContent).toBe('Добавьте хотя бы три пункта')
    const cards = () => within(items).getAllByRole('listitem')
    await user.click(
      within(cards()[0] as HTMLElement).getByRole('button', { name: /^Удалить пункт/ }),
    )
    const left = within(cards()[0] as HTMLElement).getByRole('button', { name: /^Удалить пункт/ })
    await waitFor(() => expect(document.activeElement).toBe(left))
    // Последний обязательный пункт не удалить, но кнопка остаётся в фокусе
    expect(left.getAttribute('aria-disabled')).toBe('true')
    await user.click(left)
    expect(cards()).toHaveLength(1)
  })

  it('удалили последний пункт — фокус на «Добавить пункт»', async () => {
    const user = userEvent.setup()
    render(
      <BlockForm
        type="pricing"
        initial={{ plans: [{ name: 'Базовый', price: '1 ₽', features: ['Обои'] }] }}
      />,
    )
    const features = screen.getByRole('group', { name: 'Что входит' })
    await user.click(within(features).getByRole('button', { name: /^Удалить пункт/ }))
    const add = within(features).getByRole('button', { name: 'Добавить пункт' })
    await waitFor(() => expect(document.activeElement).toBe(add))
  })

  it('пункты-строки внутри пункта — карточки с одним полем: «Что входит» у тарифа', async () => {
    const user = userEvent.setup()
    const plan = (name: string, features: string[]) => ({ name, price: '1 ₽', features })
    render(
      <BlockForm
        type="pricing"
        initial={{ plans: [plan('Базовый', ['Покраска', 'Обои']), plan('Полный', [])] }}
        errors={{ 'plans.0.features.1': 'Слишком длинно' }}
      />,
    )
    // Тариф в списке назван своим названием, а не номером
    expect(screen.getByRole('button', { name: 'Перетащить пункт «Полный»' })).toBeTruthy()
    const features = screen.getAllByRole('group', { name: 'Что входит' })[0] as HTMLElement
    const cards = () => within(features).getAllByRole('listitem')
    expect(cards()).toHaveLength(2)
    // Имя пункта для ручки — сам текст
    expect(
      within(cards()[1] as HTMLElement).getByRole('button', { name: 'Перетащить пункт «Обои»' }),
    ).toBeTruthy()
    const second = within(cards()[1] as HTMLElement).getByLabelText('Пункт')
    expect(second.getAttribute('aria-invalid')).toBe('true')

    await user.clear(second)
    await user.type(second, 'Плитка')
    expect(formValue().plans[0].features).toEqual(['Покраска', 'Плитка'])

    await user.click(within(features).getByRole('button', { name: 'Добавить пункт' }))
    expect(formValue().plans[0].features).toEqual(['Покраска', 'Плитка', ''])
    // Флажок «Выделить» — у каждого тарифа
    expect(screen.getAllByLabelText('Выделить')).toHaveLength(2)
  })

  it('почта и телефон — однострочные поля с type и клавиатурой, без счётчика', () => {
    render(<BlockForm type="contacts" initial={{ phone: '+7 900 123-45-67' }} />)
    const phone = screen.getByLabelText('Телефон · необязательно', { exact: false })
    const email = screen.getByLabelText('Почта · необязательно')
    expect([phone.tagName, phone.getAttribute('type'), phone.getAttribute('inputmode')]).toEqual([
      'INPUT',
      'tel',
      'tel',
    ])
    expect([email.tagName, email.getAttribute('type'), email.getAttribute('inputmode')]).toEqual([
      'INPUT',
      'email',
      'email',
    ])
    const described = (email.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
    expect(described.join(' ')).not.toMatch(/из 254/)
  })

  it('значение по умолчанию — подсказкой в пустом поле: его и покажет сайт', () => {
    const plan = (name: string) => ({ name, price: '1 ₽' })
    render(<BlockForm type="pricing" initial={{ plans: [plan('А'), plan('Б')] }} />)
    const label = screen.getByLabelText('Подпись выделенного тарифа', { exact: false })
    expect((label as HTMLInputElement).value).toBe('')
    expect(label.getAttribute('placeholder')).toBe('Чаще выбирают')
  })

  it('фото галереи в списке названо подписью, без подписи — номером', () => {
    render(<BlockForm type="gallery" initial={{ items: [{ caption: 'Кухня, 12 м²' }, {}] }} />)
    expect(screen.getByRole('button', { name: 'Перетащить пункт «Кухня, 12 м²»' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Перетащить пункт «№ 2»' })).toBeTruthy()
  })

  it('ошибка флажка — под ним и в aria-describedby', () => {
    const plan = (name: string) => ({ name, price: '1 ₽', featured: true })
    render(
      <BlockForm
        type="pricing"
        initial={{ plans: [plan('А'), plan('Б')] }}
        errors={{ 'plans.1.featured': 'Выделить можно один тариф' }}
      />,
    )
    const [first, second] = screen.getAllByLabelText('Выделить')
    expect(first?.getAttribute('aria-invalid')).toBeNull()
    expect(second?.getAttribute('aria-invalid')).toBe('true')
    const ids = (second?.getAttribute('aria-describedby') ?? '').split(' ')
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toContain(
      'Выделить можно один тариф',
    )
  })

  it('число: показывает значение, которое сменили снаружи, и не трогает недописанное', async () => {
    const user = userEvent.setup()
    const schema = z.toJSONSchema(
      customBlockProps(
        z.array(CustomFieldDef).parse([{ type: 'number', name: 'price', label: 'Цена' }]),
      ),
      { io: 'input' },
    ) as JsonSchema
    function Form() {
      const [value, setValue] = useState<Record<string, unknown>>({ price: 5 })
      return (
        <>
          <SchemaForm schema={schema} value={value} errors={{}} onChange={setValue} />
          <button type="button" onClick={() => setValue({})}>
            Версия без цены
          </button>
          <button type="button" onClick={() => setValue({ price: 7 })}>
            Версия с ценой
          </button>
          <output>{JSON.stringify(value)}</output>
        </>
      )
    }
    render(<Form />)
    const input = screen.getByLabelText<HTMLInputElement>('Цена', { exact: false })
    expect(input.value).toBe('5')
    await user.click(screen.getByRole('button', { name: 'Версия без цены' }))
    expect(input.value).toBe('')
    await user.click(screen.getByRole('button', { name: 'Версия с ценой' }))
    expect(input.value).toBe('7')
    // Пока человек пишет, текст поля — его: и «1,», и «-» остаются на месте
    await user.clear(input)
    await user.type(input, '1,')
    expect(input.value).toBe('1,')
    expect(formValue()).toEqual({ price: 1 })
    await user.type(input, '5')
    expect(formValue()).toEqual({ price: 1.5 })
    await user.clear(input)
    await user.type(input, '-')
    expect(input.value).toBe('-')
    expect(formValue()).toEqual({ price: '-' })
  })
})

it('выбор без ответа в записи: первый вариант не отмечен, хотя ответ обязателен', () => {
  const schema: JsonSchema = {
    type: 'object',
    required: ['plan'],
    properties: { plan: { title: 'Тариф', enum: ['pro', 'free'], 'x-unanswered': true } },
  }
  render(<SchemaForm look="record" schema={schema} value={{}} errors={{}} onChange={() => {}} />)
  // Что ответ нужен, видно сразу, а не после отказа в публикации
  const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Тариф · обязательно' })
  expect(select.value).toBe('')
})

it('выбранный вариант удалили из типа: видно, что он удалён, и ответ можно убрать', async () => {
  const user = userEvent.setup()
  const plan = { title: 'Тариф', enum: ['pro', 'free'], 'x-unanswered': true }
  const schema: JsonSchema = {
    type: 'object',
    properties: { plan, terms: { title: 'Условия', type: 'object', properties: { plan } } },
  }
  function Form() {
    const [value, setValue] = useState<Record<string, unknown>>({
      plan: 'legacy',
      terms: { plan: 'legacy' },
    })
    return (
      <>
        <SchemaForm look="record" schema={schema} value={value} errors={{}} onChange={setValue} />
        <output>{JSON.stringify(value)}</output>
      </>
    )
  }
  render(<Form />)
  const selects = () => screen.getAllByRole<HTMLSelectElement>('combobox', { name: 'Тариф' })
  expect(selects().map((select) => select.selectedOptions[0]?.text)).toEqual([
    '— вариант удалён —',
    '— вариант удалён —',
  ])
  for (const index of [0, 1]) await user.selectOptions(selects()[index] as HTMLElement, '')
  expect(formValue()).toEqual({ terms: {} })
  expect(screen.queryByRole('option', { name: '— вариант удалён —' })).toBeNull()
})
