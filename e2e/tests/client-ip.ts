import { randomInt } from 'node:crypto'
import { test } from '@playwright/test'

/**
 * Свой «IP» посетителя (API e2e доверяет X-Forwarded-For от прокси админки). Открытые запросы
 * кабинета ограничены по IP, и подряд идущие сценарии кабинета иначе делят один лимит
 */
export function clientIp() {
  return { 'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` }
}

/** Каждому тесту файла — свой IP для страницы `page` */
export function separateClientIps() {
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders(clientIp())
  })
}
