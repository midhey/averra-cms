import { expect, it } from 'vitest'
import { learnCabinetNav, learnPageTitle } from './cabinet-nav'

it('меню кабинета и справочника: порядок общий, пустые разделы скрыты', () => {
  const labels = (vocabulary: boolean, reference: boolean) =>
    learnCabinetNav({ vocabulary, reference }).map(({ label }) => label)
  expect(labels(true, true)).toEqual(['Главная', 'Курсы', 'Словарь', 'Прогресс', 'Справочник'])
  expect(labels(false, true)).toEqual(['Главная', 'Курсы', 'Прогресс', 'Справочник'])
  expect(labels(false, false)).toEqual(['Главная', 'Курсы', 'Прогресс'])
})

it('заголовок вкладки: страница и сайт через тире, без сайта — только страница', () => {
  expect(learnPageTitle('Курсы', 'Языковая школа')).toBe('Курсы — Языковая школа')
  expect(learnPageTitle('Курсы')).toBe('Курсы')
})
