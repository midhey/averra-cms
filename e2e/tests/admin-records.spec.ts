import type { Page } from '@playwright/test'
import { urls } from '../urls'
import { confirmDialog, expect, firstArrow, sites, test } from './fixtures'
import { newMember } from './people'
import { addRecord, addServicesAndPortfolio, savePage } from './records-site'

// Записи в админке: тип из готового набора, запись от окна «Добавить» до страницы на сайте, порядок
// и удаление в списке, поля типа. Клавиатура — там, где фокус легко потерять

/** Объявление dnd-kit для диктора: чужих на экране нет, список один */
const announcement = (page: Page) => page.locator('[id^="DndLiveRegion"]')

const noOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThan(1)

test('@smoke тип «Услуги» с нуля, запись, публикация и смена адреса', async ({
  page,
  request,
  demoSite,
}) => {
  const siteId = demoSite.id
  const menu = page.getByRole('navigation', { name: 'Разделы сайта' })

  await test.step('тип из готового набора сразу появляется в меню', async () => {
    await page.goto('/record-types')
    await page.getByRole('button', { name: 'Новый тип' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Новый тип записей' })
    await expect(dialog.getByRole('radio', { name: 'Услуги' })).toBeChecked()
    await expect(dialog.getByText('«Услуги» по адресу /uslugi со списком записей')).toBeVisible()
    await dialog.getByRole('button', { name: 'Создать' }).click()
    await expect(page).toHaveURL('/record-types/uslugi')
    await expect(page.getByRole('heading', { level: 1, name: 'Услуги' })).toBeFocused()
    await expect(page.getByText('Тип создан: он уже в меню слева')).toBeVisible()
    await menu.getByRole('link', { name: 'Услуги' }).click()
    await expect(page.getByText('Записей нет · раздел /uslugi')).toBeVisible()
  })

  await test.step('новая запись: адрес из названия, поля, черновик', async () => {
    await page.getByRole('button', { name: 'Добавить услугу' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Добавить услугу' })
    await dialog.getByRole('textbox', { name: 'Название' }).fill('Ремонт квартир под ключ')
    await expect(dialog.getByRole('textbox', { name: 'Адрес записи' })).toHaveValue(
      'remont-kvartir-pod-klyuch',
    )
    await dialog.getByRole('textbox', { name: 'Адрес записи' }).fill('remont')
    await dialog.getByRole('button', { name: 'Создать' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ремонт квартир под ключ')
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused()

    await page.getByRole('textbox', { name: 'Цена' }).fill('от 9 000 ₽/м²')
    await page.getByRole('button', { name: 'Добавить пункт' }).click()
    await page.getByRole('textbox', { name: 'Что входит, пункт 1' }).fill('Замер и смета')
    await page.getByRole('button', { name: 'Добавить пункт' }).click()
    await page.getByRole('textbox', { name: 'Что входит, пункт 2' }).fill('Лишнее')
    await page.getByRole('button', { name: 'Убрать пункт «Лишнее»' }).click()
    // Последний удалён: фокус — на соседнем, а не в начале страницы
    await expect(page.getByRole('button', { name: 'Убрать пункт «Замер и смета»' })).toBeFocused()
    await expect(page.getByText('Не сохранено', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Сохранить черновик' }).click()
    await expect(page.getByText('Черновик сохранён')).toBeVisible()
  })

  await test.step('страница записи открывается после раздела и шаблона', async () => {
    await page.getByRole('button', { name: 'Опубликовать' }).click()
    await expect(page.getByText('Своя страница записи пока не откроется')).toBeVisible()
    await expect(page.getByRole('link', { name: 'шаблон страницы записи' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Посмотреть на сайте' })).toHaveCount(0)
    await savePage(siteId, 'uslugi', 'Услуги')
    await savePage(siteId, '-uslugi', 'Услуги')
    await page.reload()
    await expect(page.getByText('Своя страница записи не откроется')).toHaveCount(0)
    await page.goto(`${urls.renderer}/uslugi/remont/`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ремонт квартир под ключ')
    await expect(page.getByText('Замер и смета')).toBeVisible()
    await page.goBack()
  })

  await test.step('другой адрес: прежний переадресует', async () => {
    const slug = page.getByRole('textbox', { name: 'Адрес записи' })
    await slug.fill('Ремонт')
    await page.getByRole('button', { name: 'Сменить адрес' }).click()
    await expect(slug).toBeFocused()
    await expect(slug).toHaveAttribute('aria-invalid', 'true')
    await slug.fill('remont-kvartir')
    await page.getByRole('button', { name: 'Сменить адрес' }).click()
    await expect(page.getByText('Адрес сменился', { exact: true })).toBeVisible()
    await expect(slug).toBeFocused()
    const old = await request.get(`${urls.renderer}/uslugi/remont/`, { maxRedirects: 0 })
    expect([old.status(), old.headers().location]).toEqual([301, '/uslugi/remont-kvartir/'])
  })

  await test.step('снять с сайта: страница закрывается, черновик остаётся', async () => {
    await page.getByRole('button', { name: 'Снять с сайта' }).click()
    await confirmDialog(page).getByRole('button', { name: 'Снять с сайта' }).click()
    await expect(page.getByText('Запись снята с сайта')).toBeVisible()
    await expect(page.getByText('Черновик', { exact: true })).toBeVisible()
    expect((await request.get(`${urls.renderer}/uslugi/remont-kvartir/`)).status()).toBe(404)
  })
})

test('список: порядок с клавиатуры, поиск, удаление; «N записей» на «Страницах»', async ({
  page,
  demoSite,
}) => {
  const siteId = demoSite.id
  await addServicesAndPortfolio(siteId)
  for (const [slug, title] of [
    ['remont', 'Ремонт квартир'],
    ['dizayn', 'Дизайн-проект'],
    ['priemka', 'Приёмка квартиры'],
  ] as const) {
    await addRecord(siteId, 'uslugi', slug, title)
  }
  const names = page.getByRole('table', { name: 'Услуги' }).getByRole('rowheader')

  await page.goto('/pages')
  await page
    .getByRole('row', { name: /^Услуги/ })
    .getByRole('link', { name: '3 записи' })
    .click()
  await expect(page).toHaveURL('/records/uslugi')
  await expect(names).toHaveText(['Ремонт квартир', 'Дизайн-проект', 'Приёмка квартиры'])

  const handle = page.getByRole('button', { name: 'Переместить «Ремонт квартир»' })
  await handle.focus()
  await page.keyboard.press('Space')
  await expect(announcement(page)).toHaveText('Запись «Ремонт квартир» поднята. Позиция 1 из 3.')
  await firstArrow(
    page,
    'ArrowDown',
    announcement(page),
    'Запись «Ремонт квартир» на позиции 2 из 3.',
  )
  const saved = page.waitForResponse(
    (res) => res.url().endsWith('/records/order') && res.request().method() === 'PUT',
  )
  await page.keyboard.press('Space')
  expect((await saved).status()).toBe(204)
  await expect(names).toHaveText(['Дизайн-проект', 'Ремонт квартир', 'Приёмка квартиры'])
  await expect(handle).toBeFocused()
  await page.reload()
  await expect(names).toHaveText(['Дизайн-проект', 'Ремонт квартир', 'Приёмка квартиры'])

  // Найденное переставлять нельзя: место в отфильтрованном списке — не место на сайте
  await page.getByRole('searchbox', { name: 'Найти услугу' }).fill('приемка')
  await expect(names).toHaveText(['Приёмка квартиры'])
  await expect(page.getByRole('button', { name: /^Переместить/ })).toHaveCount(0)
  await page.getByRole('searchbox', { name: 'Найти услугу' }).fill('')

  await page.getByRole('button', { name: 'Удалить «Ремонт квартир»' }).click()
  await expect(confirmDialog(page)).toContainText('Запись сразу уйдёт с сайта')
  await confirmDialog(page).getByRole('button', { name: 'Удалить', exact: true }).click()
  await expect(names).toHaveText(['Дизайн-проект', 'Приёмка квартиры'])
  await expect(page.getByRole('button', { name: 'Удалить «Приёмка квартиры»' })).toBeFocused()
})

test('поля типа: добавить, переставить, удалить; несохранённое не теряется', async ({
  page,
  demoSite,
}) => {
  const siteId = demoSite.id
  await addServicesAndPortfolio(siteId)
  const id = await addRecord(siteId, 'uslugi', 'remont', 'Ремонт', { price: '9 000 ₽' })
  const table = page.getByRole('table', { name: 'Поля' })
  const fields = table.getByRole('rowheader')

  await page.goto('/record-types/uslugi')
  await page.getByRole('button', { name: 'Добавить поле' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Подпись' }).fill('Срок работ')
  await expect(dialog.getByRole('textbox', { name: 'Ключ' })).toHaveValue('srok_rabot')
  await dialog.getByRole('switch', { name: 'В карточке' }).click()
  await dialog.getByRole('button', { name: 'Добавить' }).click()
  await expect(fields.last()).toHaveText('Срок работ')
  await expect(page.getByRole('button', { name: 'Изменить «Срок работ»' })).toBeFocused()

  await page.getByRole('button', { name: 'Переместить поле «Срок работ»' }).focus()
  await page.keyboard.press('Space')
  await expect(announcement(page)).toHaveText('Поле «Срок работ» поднято. Позиция 7 из 7.')
  await firstArrow(page, 'ArrowUp', announcement(page), 'Поле «Срок работ» на позиции 6 из 7.')
  await page.keyboard.press('Space')
  await expect(fields.nth(6)).toHaveText('Срок работ')

  // У заполненного поля вид не сменить, а удаление предупреждает
  await page.getByRole('button', { name: 'Изменить «Цена»' }).click()
  await expect(dialog.getByRole('combobox', { name: 'Вид' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Изменить «Цена»' })).toBeFocused()
  await page.getByRole('button', { name: 'Удалить поле «Описание»' }).click()
  await confirmDialog(page).getByRole('button', { name: 'Удалить поле' }).click()
  await expect(fields.filter({ hasText: 'Описание' })).toHaveCount(0)

  await page.getByRole('navigation', { name: 'Хлебные крошки' }).getByRole('link').click()
  await expect(confirmDialog(page)).toBeVisible()
  await confirmDialog(page).getByRole('button', { name: 'Остаться' }).click()
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByText('Сохранено', { exact: false }).first()).toBeVisible()

  const type = await sites[':siteId']['record-types'][':key'].$get({
    param: { siteId, key: 'uslugi' },
  })
  if (type.status !== 200) throw new Error(`Тип: ${type.status}`)
  expect((await type.json()).fields.map((field) => field.name)).toEqual([
    'photo',
    'price',
    'short',
    'included',
    'srok_rabot',
    'works',
  ])

  await page.goto(`/records/uslugi/${id}`)
  await expect(page.getByRole('textbox', { name: 'Срок работ' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Цена' })).toHaveValue('9 000 ₽')
})

test('телефон: список и запись помещаются, действия записи — полосой внизу', async ({
  page,
  demoSite,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const siteId = demoSite.id
  await addServicesAndPortfolio(siteId)
  const work = await addRecord(siteId, 'portfolio', 'dom', 'Загородный дом, 180 м²')
  const id = await addRecord(
    siteId,
    'uslugi',
    'ofisy',
    'Ремонт офисов и коммерческих помещений без остановки работы компании',
    { price: 'от 9 000 ₽/м²' },
  )
  await page.goto('/records/uslugi')
  await expect(page.getByRole('link', { name: /^Ремонт офисов/ })).toBeVisible()
  await noOverflow(page)
  await page.goto('/record-types/uslugi')
  await expect(page.getByRole('table', { name: 'Поля' })).toBeVisible()
  await noOverflow(page)

  await page.goto(`/records/uslugi/${id}`)
  await expect(page.getByRole('button', { name: 'Опубликовать' })).toBeInViewport()
  await noOverflow(page)
  await page.getByRole('button', { name: 'Выбрать работы' }).click()
  const dialog = page.getByRole('dialog', { name: 'Выбрать работы' })
  await dialog.getByRole('checkbox', { name: 'Загородный дом, 180 м²' }).check()
  await dialog.getByRole('button', { name: 'Готово' }).click()
  await expect(page.getByRole('button', { name: 'Выбрать работы' })).toBeFocused()
  const chip = page.getByRole('button', { name: 'Убрать «Загородный дом, 180 м²»' })
  const target = await chip.boundingBox()
  expect(target?.width).toBeGreaterThanOrEqual(44)
  expect(target?.height).toBeGreaterThanOrEqual(44)
  await noOverflow(page)
  await page.getByRole('button', { name: 'В черновик' }).click()
  await expect(page.getByText('Есть правки')).toBeVisible()
  const record = await sites[':siteId'].records[':id'].$get({ param: { siteId, id } })
  if (record.status !== 200) throw new Error(`Запись: ${record.status}`)
  expect((await record.json()).content.values.works).toEqual([work])
})

test('редактор ведёт записи, а шаблон их страниц ему закрыт', async ({ browser, demoSite }) => {
  await addServicesAndPortfolio(demoSite.id)
  const id = await addRecord(demoSite.id, 'uslugi', 'remont', 'Ремонт')
  const { context } = await newMember(browser, demoSite, 'editor')
  try {
    const page = await context.newPage()
    await page.goto(`/records/uslugi/${id}`)
    await expect(page.getByRole('button', { name: 'Сохранить черновик' })).toBeVisible()
    await page.goto('/pages/-uslugi')
    await expect(page.getByText('Шаблон страницы записи правит владелец')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Опубликовать' })).toHaveCount(0)
  } finally {
    await context.close()
  }
})
