import type { Locator, Page, TestInfo } from '@playwright/test'

/**
 * Снимки экрана e2e — для ручной сверки с макетами: эталона и сравнения у них нет. На обычном
 * прогоне (и в CI) они только тратят время, поэтому пишутся лишь с E2E_SHOTS=1. Упавший тест
 * снимает Playwright сам (screenshot: 'only-on-failure' в playwright.config.ts)
 */
export const shotsEnabled = process.env.E2E_SHOTS === '1'

/**
 * Снимок страницы или элемента в папку результатов теста. Без E2E_SHOTS элемент всё равно
 * прокручивается в окно: снимок элемента делал это сам, и следующие шаги могли на это полагаться
 */
export async function shot(
  target: Page | Locator,
  path: string,
  options: { fullPage?: boolean } = {},
) {
  if ('goto' in target) {
    if (shotsEnabled) await target.screenshot({ path, fullPage: options.fullPage })
    return
  }
  if (shotsEnabled) await target.screenshot({ path })
  else await target.scrollIntoViewIfNeeded()
}

/** Снимок страницы вложением в отчёт Playwright (виден в HTML-отчёте) — тоже только с E2E_SHOTS */
export async function attachShot(testInfo: TestInfo, name: string, page: Page) {
  if (!shotsEnabled) return
  await testInfo.attach(name, { body: await page.screenshot(), contentType: 'image/png' })
}
