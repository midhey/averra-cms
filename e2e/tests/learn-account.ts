import { expect, type Page, test } from '@playwright/test'
import { ownerApi, sites } from './fixtures'
import { waitForMail } from './mailbox'

/**
 * Политика конфиденциальности на сайте опубликована: без неё кабинет не принимает согласие нового
 * ученика (ссылка на черновик — не согласие). Сброс демо-сайта (fixtures.ts) удаляет все страницы,
 * кроме главной, поэтому политика проверяется перед каждым входом, а не один раз в сиде
 */
export async function ensureLearnPolicy() {
  await test.step('политика конфиденциальности опубликована', async () => {
    const site = await ownerApi.site.$get(undefined, limited())
    if (site.status !== 200) throw new Error(`Сайт установки: API ответил ${site.status}`)
    const param = { siteId: (await site.json()).id, slug: 'privacy' }
    const page = sites[':siteId'].pages[':slug']
    const current = await page.$get({ param }, limited())
    if (current.status === 200 && (await current.json()).published) return
    if (current.status === 404) {
      const created = await sites[':siteId'].settings['legal-pages'].$post(
        { param: { siteId: param.siteId }, json: { document: 'privacy' } },
        limited(),
      )
      expect(created.status, 'политика из шаблона').toBe(201)
    }
    const published = await page.publish.$post({ json: {}, param }, limited())
    expect(published.status, 'публикация политики').toBe(200)
  })
}

/**
 * Срок запросу из Node: без него fetch ждёт заголовков до 300 с, и тест падает по общему таймауту
 * без шага и call log. Сигнал новый на каждый запрос — AbortSignal.timeout отсчитывает от создания
 */
function limited() {
  return { init: { signal: AbortSignal.timeout(10_000) } }
}

export async function requestLearnCode(page: Page, email: string) {
  await ensureLearnPolicy()
  await page.getByLabel('Электронная почта').fill(email)
  await page.getByRole('button', { name: 'Получить код' }).click()
  await expect(page.getByRole('heading', { name: 'Код из письма' })).toBeVisible()
}

export async function enterLearnCode(page: Page, email: string, after?: string) {
  const mail = await waitForMail(email, 'Код входа', after)
  const code = mail.text.match(/^\d{6}$/m)?.[0]
  if (!code) throw new Error('В письме нет кода входа')
  await expect(page.getByLabel('Как к вам обращаться')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /согласие на обработку/ })).toHaveCount(0)
  await page.getByLabel('Код из письма').fill(code)
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  return mail.createdAt
}

export async function completeLearnRegistration(page: Page) {
  await expect(page.getByRole('heading', { name: 'Новый ученик' })).toBeVisible()
  await page.getByRole('checkbox', { name: /согласие на обработку/ }).check()
  await page.getByRole('button', { name: 'Создать кабинет' }).click()
}
