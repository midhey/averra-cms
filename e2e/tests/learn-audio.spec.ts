import { learnAudioUrl } from '@averra/schema'
import { urls } from '../urls'
import { confirmDialog, expect, sites, test } from './fixtures'
import { openLessonPart } from './learn-lesson'

test('владелец подключает компьютер, а кабинет проигрывает загруженную запись', async ({
  demoSite,
  page,
  request,
}) => {
  const param = { siteId: demoSite.id }
  const endpoint = sites[':siteId'].learn.audio
  const initial = await endpoint.$get({ param })
  expect(initial.status).toBe(200)
  if (initial.status !== 200) throw new Error('Экран озвучки недоступен')
  const { settings } = await initial.json()
  const base = `${urls.api}/api/sites/${demoSite.id}/learn/audio`
  let computerId: string | undefined
  try {
    await page.goto('/')
    await page
      .getByRole('list', { name: 'Обучение' })
      .getByRole('link', { name: 'Озвучка' })
      .click()
    await expect(page.getByRole('heading', { name: 'Озвучка', level: 1 })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: 'Английский для начинающих' })).toBeVisible()
    // Включение сохраняется сразу, без кнопки. Галочку ведёт запрос: она меняется на следующем такте,
    // а check() сверяет её мгновенно
    await page.getByLabel('Озвучивать уроки').click()
    await expect(page.getByLabel('Озвучивать уроки')).toBeChecked()
    await expect(page.getByRole('heading', { name: /^Готово 0 из \d+ фраз$/ })).toBeVisible()
    // Озвучка на сервер e2e не поставлена: выбрать его нельзя
    await expect(page.getByRole('radio', { name: /^Сервер/ })).toBeDisabled()
    await expect(page.getByRole('radio', { name: /^Компьютер/ })).toBeChecked()
    // Образец голоса лежит в самой админке и играет ещё до первой записи
    await page.getByRole('button', { name: 'Прослушать: Emma' }).click()
    await expect(page.getByRole('button', { name: 'Остановить: Emma' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Прослушать: Emma' })).toBeVisible()
    await page.getByRole('radio', { name: /^Emma/ }).check()
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expect(page.getByText('Настройки сохранены')).toBeVisible()

    await page.getByRole('button', { name: 'Подключить компьютер' }).click()
    const dialog = page.getByRole('dialog', { name: 'Подключить компьютер' })
    const code = await dialog.getByLabel('Код привязки').inputValue()
    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/)
    await expect(dialog.getByLabel('Шаг 1. Скачать файл')).toHaveValue(
      `irm ${urls.admin}/api/learn/audio/connector.mjs -OutFile averra-voice.mjs`,
    )
    await expect(dialog.getByLabel('Шаг 2. Подключить компьютер')).toHaveValue(
      `node averra-voice.mjs connect ${urls.admin} --code ${code}`,
    )
    await dialog.getByRole('button', { name: 'Закрыть', exact: true }).last().click()

    // Сам файл подключения (заголовки, версия) проверяет modules/learn/audio.test.ts

    const pair = await request.post(`${urls.api}/api/learn/audio/pair`, {
      data: { code, name: 'E2E' },
    })
    expect(pair.status()).toBe(201)
    const { token } = (await pair.json()) as { token: string }
    const computers = await endpoint.computers.$get({ param })
    if (computers.status !== 200) throw new Error('Не удалось прочитать компьютеры')
    computerId = (await computers.json()).find(({ name }) => name === 'Озвучка: E2E')?.id
    expect(computerId).toBeDefined()

    const headers = { authorization: `Bearer ${token}` }
    const queue = await request.get(`${base}/queue?limit=100`, { headers })
    expect(queue.status()).toBe(200)
    const { items } = (await queue.json()) as { items: { key: string; text: string }[] }
    const phrase = items.find(({ text }) => text === 'I am at home.')
    if (!phrase) throw new Error('Озвучиваемая фраза урока не попала в очередь')
    const bytes = Buffer.alloc(32 * 104)
    // Кадры MP3 с нулевыми спектральными коэффициентами позволяют проверить настоящее декодирование.
    for (let at = 0; at < bytes.length; at += 104) bytes.set([0xff, 0xfb, 0x10, 0xc4], at)
    const upload = await request.put(`${base}/${phrase.key}`, {
      headers: { ...headers, 'Content-Type': 'audio/mpeg' },
      data: bytes,
    })
    expect(upload.status()).toBe(204)

    await page.reload()
    await expect(page.getByRole('heading', { name: /^Готово 1 из \d+ фраз$/ })).toBeVisible()
    await page.getByRole('button', { name: 'Отозвать доступ «E2E»' }).click()
    await confirmDialog(page).getByRole('button', { name: 'Отозвать', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Отозвать доступ «E2E»' })).toHaveCount(0)
    expect((await request.get(`${base}/queue`, { headers })).status()).toBe(401)

    await page.goto('/learn.html/courses/e2e-english/lessons/open')
    await openLessonPart(page, 'Примеры')
    await page.getByRole('button', { name: 'Прослушать фразу I am at home.' }).click()
    const audio = page.locator(`audio[src="${learnAudioUrl(phrase.key)}"]`)
    await expect(audio).toHaveCount(1)
    await expect(audio).toHaveJSProperty('ended', true)
  } finally {
    if (computerId)
      expect(
        (await endpoint.computers[':tokenId'].$delete({ param: { ...param, tokenId: computerId } }))
          .status,
      ).toBe(204)
    expect((await endpoint.settings.$put({ param, json: settings })).status).toBe(200)
  }
})
