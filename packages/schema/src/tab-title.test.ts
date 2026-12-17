import { expect, it } from 'vitest'
import { tabTitle } from './tab-title'

it('заголовок вкладки: части через тире, пустые пропускаются', () => {
  expect(tabTitle('Заявки', 'Мой сайт', 'Averra CMS')).toBe('Заявки — Мой сайт — Averra CMS')
  expect(tabTitle('Почта', undefined, 'Averra CMS')).toBe('Почта — Averra CMS')
  expect(tabTitle('Курсы', ' ', null)).toBe('Курсы')
})
