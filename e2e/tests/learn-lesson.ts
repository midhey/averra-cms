import type { Page } from '@playwright/test'

/** Урок идёт по шагу на экран: к нужной части — через оглавление «В уроке» */
export async function openLessonPart(page: Page, part: RegExp | string) {
  await page.locator('summary').filter({ hasText: 'В уроке ·' }).click()
  await page
    .getByRole('navigation', { name: 'Части урока' })
    .getByRole('link', { name: part })
    .click()
}
