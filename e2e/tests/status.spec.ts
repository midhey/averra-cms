import { e2eVersion } from '../urls'
import { expect, test } from './fixtures'

// Экран «Состояние установки» — только у владельца, пункт «Состояние» в панели. Что в нём
// и кому он открыт, проверяют тесты API (modules/status); здесь — что владелец его видит,
// а участник нет

test('владелец видит состояние установки с версией, базой и почтой', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('navigation', { name: 'Установка' })
    .getByRole('link', { name: /^Состояние/ })
    .click()
  await expect(page).toHaveURL('/status')
  await expect(page).toHaveTitle('Состояние установки — Averra CMS')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Состояние установки')
  const section = page.getByRole('region', { name: 'Сведения' })
  // API e2e — с релизной версией и папкой состояния, но бэкапов в ней не было: их делает
  // averra.sh на сервере
  await expect(section.getByRole('definition').first()).toHaveText(e2eVersion)
  await expect(section).toContainText('работает, миграций применено')
  await expect(section).toContainText('ещё не было')
  await expect(section).toContainText('Почта')
  // Хостовой части нет (разработка, сервер не через install.sh): подсказка вместо кнопки
  const update = page.getByRole('region', { name: 'Обновление' })
  await expect(update).toContainText(`Установлена ${e2eVersion}`)
  await expect(update).toContainText('работает только на сервере, установленном install.sh')
  await expect(update.getByRole('button', { name: /Обновить до/ })).toHaveCount(0)
})

test('«Проверить снова» ждёт свежую проверку новых версий', async ({ page }) => {
  let requestedAt: string | null = null
  let polls = 0
  await page.route(/\/api\/status\/check-update$/, async (route) => {
    requestedAt = new Date().toISOString()
    await route.fulfill({ status: 202, json: { requestedAt, message: 'Проверяю новые версии…' } })
  })
  await page.route(/\/api\/status$/, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    if (requestedAt) polls += 1
    const finished = requestedAt && polls > 1
    await route.fulfill({
      response,
      json: {
        ...body,
        release: {
          ...body.release,
          checkAvailable: true,
          checkPending: finished ? null : requestedAt,
          check: {
            checkedAt: finished
              ? new Date(Date.parse(requestedAt ?? '') + 1000).toISOString()
              : '2026-01-01T00:00:00.000Z',
            current: e2eVersion,
            ok: true,
            error: null,
            adminUpdate: true,
            requestsWatched: true,
            checksWatched: true,
          },
        },
      },
    })
  })
  // Экран ждёт проверку опросом раз в 3 с: часы страницы подменены, шаг опроса проматывается
  await page.clock.install()
  await page.goto('/status')
  await page.getByRole('button', { name: 'Проверить снова' }).click()
  await expect(page.getByText('Проверяю новые версии…', { exact: true })).toBeVisible()
  const finished = page.getByText('Проверка новых версий завершена.', { exact: true })
  await expect(async () => {
    await page.clock.fastForward(3_100)
    await expect(finished).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  expect(polls).toBeGreaterThan(1)
})

/** Отказ API в формате ApiError — как ответил бы настоящий API участнику */
const forbidden = (message: string) => ({
  status: 403,
  json: { error: { code: 'forbidden', message } },
})

// Разделы установки глазами участника (редактора). Роль подменяется в ответах API о пользователе
// и сайте, отказы — такие, какие дал бы API (сами права проверяют его тесты): здесь — что панель
// их не показывает, а прямой адрес даёт понятный отказ, а не пустой экран
test('участник: разделов установки нет в панели, /status, /mail и /notifications — понятный отказ', async ({
  page,
  demoSite,
}) => {
  const statusOwnerOnly = 'Состояние установки видит только владелец'
  const mailOwnerOnly = 'Почту смотрит и настраивает только владелец админки'
  await page.route(/\/api\/me$/, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    await route.fulfill({ response, json: { ...body, user: { ...body.user, role: 'member' } } })
  })
  await page.route(/\/api\/sites\/[^/]+$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), access: 'editor' } })
  })
  let statusAsked = false
  await page.route(/\/api\/status$/, (route) => {
    statusAsked = true
    return route.fulfill(forbidden(statusOwnerOnly))
  })
  await page.route(/\/api\/mail(\/.*)?$/, (route) => route.fulfill(forbidden(mailOwnerOnly)))
  // Ответ API редактору — как настоящий (requireSite, leads.read)
  await page.route(/\/api\/sites\/[^/]+\/notifications$/, (route) =>
    route.fulfill(forbidden('Заявки видят владелец и администратор сайта')),
  )

  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(demoSite.name)
  await expect(page.getByRole('navigation', { name: 'Установка' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /^Состояние/ })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /^Почта/ })).toHaveCount(0)
  expect(statusAsked, 'панель участника не спрашивает состояние установки').toBe(false)

  await page.goto('/status')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Нет доступа к разделу «Состояние»',
  )
  await expect(page.getByRole('alert')).toHaveText(statusOwnerOnly)
  await expect(page.getByRole('region', { name: 'Сведения' })).toHaveCount(0)

  await page.goto('/mail')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Нет доступа к разделу «Почта»')
  await expect(page.getByRole('alert')).toHaveText(mailOwnerOnly)
  await expect(page.getByRole('region', { name: 'Очередь писем' })).toHaveCount(0)

  await page.goto('/notifications')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Нет доступа к разделу «Уведомления»',
  )
  // Текст — про раздел, а не про заявки из ответа API
  await expect(page.getByRole('alert')).toHaveText(
    'Уведомления настраивают владелец и администратор сайта',
  )
  await expect(page.getByRole('region', { name: 'Новые заявки' })).toHaveCount(0)
})
