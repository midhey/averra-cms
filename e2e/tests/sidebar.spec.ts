import { expect, sidebar, test } from './fixtures'
import { shot } from './shots'

// Сворачиваемые группы боковой панели: выбор помнит браузер, переход раскрывает нужную группу

test('группа сворачивается, остаётся свёрнутой после перезагрузки и раскрывается при переходе', async ({
  page,
}) => {
  await page.goto('/pages')
  const { sections, section, installation } = sidebar(page)
  const content = sections.getByRole('button', { name: /^Контент/ })
  await expect(content).toHaveAttribute('aria-expanded', 'true')

  await content.click()
  await expect(section('Страницы')).toBeHidden()
  // Соседние группы не тронуты, а свёрнутая говорит, что текущий раздел внутри
  await expect(section('Настройки сайта')).toBeVisible()
  await expect(content).toHaveAttribute('aria-current', 'true')

  await page.reload()
  await expect(content).toHaveAttribute('aria-expanded', 'false')
  await expect(installation.getByRole('link', { name: /^Почта/ })).toBeVisible()

  await section('Настройки сайта').click()
  await expect(page).toHaveURL(/\/settings/)
  await expect(content).toHaveAttribute('aria-expanded', 'false')
  await expect(content).not.toHaveAttribute('aria-current')
  await page.goBack()
  await expect(content).toHaveAttribute('aria-expanded', 'true')
  await expect(section('Страницы')).toHaveAttribute('aria-current', 'page')
})
