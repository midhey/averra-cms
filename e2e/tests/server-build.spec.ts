import { existsSync } from 'node:fs'
import { readdir, readFile, readlink, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { demoPage, demoPageTitle, MAIN_PAGE_SLUG } from '@averra/schema'
import { publishDir } from '../urls'
import { demo, expect, sites, test } from './fixtures'

// Публикация на сервере: API e2e запущен с PUBLISH_DIR, как на VPS, и после публикации
// собирает сайт настоящим Astro в новую папку релиза и переключает на неё ссылку current — её
// отдаёт Caddy. Сам Caddy и Docker здесь не участвуют: их проверяет чек-лист живого VPS

const currentPage = (siteId: string) => join(publishDir, siteId, 'current', 'index.html')

async function servedHtml(siteId: string) {
  const file = currentPage(siteId)
  return existsSync(file) ? readFile(file, 'utf8') : ''
}

test('@smoke публикация собирает сайт в новую версию на сервере, настройки и обзор это показывают', async ({
  page,
  demoSite,
}) => {
  // Сборка демо-сайта уже есть, идёт или в очереди: первый сброс фикстуры в воркере публикует
  // главную, а дальше фикстура публикует её снова, только если тест её менял
  await page.goto('/settings')
  const section = page.getByRole('region', { name: 'Сайт на сервере' })
  await expect(section.getByText(/версия, собранная/)).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => servedHtml(demoSite.id), { timeout: 60_000 }).toContain(demo.heroTitle)
  // Caddy отдаёт PUBLISH_DIR/main/current: ссылку main на сайт установки API ставит при старте,
  // поэтому id сайта в настройках сервера не нужен
  expect(basename(await readlink(join(publishDir, 'main')))).toBe(demoSite.id)
  expect(await readFile(join(publishDir, 'main', 'current', 'index.html'), 'utf8')).toContain(
    demo.heroTitle,
  )

  // Новая публикация — новая папка релиза: сайт меняется, прежняя версия остаётся на диске
  const releasesDir = join(publishDir, demoSite.id, 'releases')
  const currentRelease = () => readlink(join(publishDir, demoSite.id, 'current'))
  const before = basename(await currentRelease())
  const param = { siteId: demoSite.id, slug: MAIN_PAGE_SLUG }
  const title = `Сборка на сервере ${Date.now()}`
  const blocks = demoPage.blocks.map((block) =>
    block.type === 'hero' ? { ...block, props: { ...block.props, title } } : block,
  )
  const saved = await sites[':siteId'].pages[':slug'].$put({
    param,
    json: { title: demoPageTitle, content: { blocks } },
  })
  expect(saved.status).toBe(200)
  expect((await sites[':siteId'].pages[':slug'].publish.$post({ json: {}, param })).status).toBe(
    200,
  )

  await expect.poll(() => servedHtml(demoSite.id), { timeout: 60_000 }).toContain(title)
  expect(basename(await currentRelease())).not.toBe(before)
  expect(await readdir(releasesDir)).toContain(before)
  // В версию попадает только то, на что ссылается страница: бандла React для островов нет
  const assets = await readdir(join(publishDir, demoSite.id, 'current', '_astro'))
  expect(assets.some((name) => name.endsWith('.css'))).toBe(true)
  expect(assets.filter((name) => name.endsWith('.js'))).toEqual([])
  // Кеш Vite сборщика — в PUBLISH_DIR/.cache, а не в node_modules рендерера: в образе код
  // рендерера только для чтения (deploy/Dockerfile)
  expect(existsSync(join(publishDir, '.cache', 'vite'))).toBe(true)

  // «Собрать заново» — ещё одна сборка, экран показывает её и затем новую версию
  await page.reload()
  await section.getByRole('button', { name: 'Собрать заново' }).click()
  await expect(section.getByText(/версия, собранная/)).toBeVisible({ timeout: 60_000 })
  await expect(section.getByRole('button', { name: 'Собрать заново' })).toBeEnabled({
    timeout: 60_000,
  })

  // Обзор: карточка последней сборки и состояние в строке сведений
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Коротко' })).toContainText('Последняя сборка')
  await expect(page.getByRole('region', { name: 'Коротко' })).toContainText('Успешно', {
    timeout: 60_000,
  })
  await expect(page.getByText(/^Сборка: успешно/)).toBeVisible()
})

test('упавшая сборка видна на экране сайта с причиной, а на сайте прежняя версия', async ({
  page,
}) => {
  // Уронить настоящий Astro на демо-сайте нечем (схемы не пустят сломанную страницу), поэтому
  // ответ API о сборке подменяется. Что упавшая сборка не трогает сайт — тесты API (src/publish)
  await page.route(/\/api\/sites\/[^/]+\/build$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const live = {
      id: 'b1',
      status: 'succeeded',
      release: '20261016T080000Z-aaaaaa',
      error: null,
      peakRssBytes: 360 * 2 ** 20,
      requestedAt: '2026-10-16T08:00:00.000Z',
      startedAt: '2026-10-16T08:00:00.000Z',
      finishedAt: '2026-10-16T08:00:02.000Z',
    }
    await route.fulfill({
      json: {
        enabled: true,
        live,
        latest: {
          ...live,
          id: 'b2',
          status: 'failed',
          release: null,
          error: 'Сборка упала (код выхода 1):\n[ERROR] блок «hero» без заголовка',
          finishedAt: '2026-10-16T09:00:00.000Z',
        },
      },
    })
  })
  // Обзор говорит о поломке сразу и ведёт к подробностям в настройки
  await page.goto('/')
  const overviewAlert = page.getByRole('alert')
  await expect(overviewAlert).toContainText('Последняя сборка упала')
  await expect(overviewAlert).toContainText('На сайте осталась прежняя версия')
  await expect(page.getByText(/^Сборка: упала/)).toBeVisible()
  await overviewAlert.getByRole('link', { name: 'Подробнее' }).click()
  await expect(page).toHaveURL('/settings#build')

  const section = page.getByRole('region', { name: 'Сайт на сервере' })
  const alert = section.getByRole('alert')
  await expect(alert).toContainText('Последняя сборка упала')
  await expect(alert).toContainText('На сайте осталась прежняя версия')
  await expect(alert).toContainText('[ERROR] блок «hero» без заголовка')
  await expect(section).toContainText('сборка заняла 360 МБ памяти')
})

test('первая сборка сайта упала — экран не обещает «прежнюю версию», которой нет', async ({
  page,
}) => {
  await page.route(/\/api\/sites\/[^/]+\/build$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({
      json: {
        enabled: true,
        live: null,
        latest: {
          id: 'b1',
          status: 'failed',
          release: null,
          error: 'Сборка упала (код выхода 1)',
          peakRssBytes: null,
          requestedAt: '2026-10-16T08:00:00.000Z',
          startedAt: '2026-10-16T08:00:00.000Z',
          finishedAt: '2026-10-16T08:00:02.000Z',
        },
      },
    })
  })
  await page.goto('/settings')
  const section = page.getByRole('region', { name: 'Сайт на сервере' })
  await expect(section).toContainText('Сайт ещё не собран')
  const alert = section.getByRole('alert')
  await expect(alert).toContainText('Последняя сборка упала')
  await expect(alert).toContainText('Сайт пока не собран.')
  await expect(alert).not.toContainText('прежняя версия')
})

test('сайт выгружается статическим архивом, все данные — архивом с site.json, шаблон — zip', async ({
  page,
}) => {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Настройки сайта' })).toBeVisible()
  // Шаблон сайта — на том же экране настроек
  const templateDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать шаблон сайта' }).click()
  const template = await templateDownload
  expect(template.suggestedFilename()).toMatch(/template.*\.zip$/)
  expect((await stat(await template.path())).size).toBeGreaterThan(100)

  // Архив сайта — текущая версия на сервере: дожидаемся, пока сборка демо-сайта закончится
  await expect(
    page.getByRole('region', { name: 'Сайт на сервере' }).getByText(/версия, собранная/),
  ).toBeVisible({ timeout: 60_000 })
  const section = page.getByRole('region', { name: 'Выгрузка' })

  const siteDownload = page.waitForEvent('download')
  await section.getByRole('button', { name: 'Скачать сайт архивом' }).click()
  const site = await siteDownload
  expect(site.suggestedFilename()).toMatch(/^averra-d0000000-site-\d{8}\.zip$/)
  const siteZip = await readFile(await site.path())
  // ZIP: сигнатура PK и имена файлов в каталоге архива
  expect(siteZip.subarray(0, 2).toString('latin1')).toBe('PK')
  expect(siteZip.includes('index.html')).toBe(true)
  expect(siteZip.includes('_astro/')).toBe(true)

  const dataDownload = page.waitForEvent('download')
  await section.getByRole('button', { name: 'Выгрузить все данные' }).click()
  const data = await dataDownload
  expect(data.suggestedFilename()).toMatch(/^averra-d0000000-data-\d{8}\.zip$/)
  const dataZip = await readFile(await data.path())
  expect(dataZip.includes('site.json')).toBe(true)
  expect(dataZip.includes('README.txt')).toBe(true)
  await expect(section.getByRole('alert')).toHaveCount(0)
})
