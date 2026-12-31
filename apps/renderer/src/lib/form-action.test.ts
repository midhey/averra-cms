import { expect, it } from 'vitest'
import { formActionPath } from './form-action'

it('форма страницы шлёт заявку с версией, которую видит посетитель', () => {
  expect(formActionPath('s', 'index', 'lead', '2026-01-01T00:00:00.000Z', null, 'id-2')).toBe(
    '/api/forms/s/index/lead?v=2026-01-01T00%3A00%3A00.000Z&p=id-2',
  )
})

it('на странице записи — ещё и какая это запись', () => {
  expect(formActionPath('s', 'uslugi/remont', 'lead', '2026-01-01T00:00:00.000Z', 'id-1')).toBe(
    '/api/forms/s/uslugi%2Fremont/lead?v=2026-01-01T00%3A00%3A00.000Z&r=id-1',
  )
  expect(formActionPath('s', 'uslugi/remont', 'footer-form', null, 'id-1')).toBe(
    '/api/forms/s/uslugi%2Fremont/footer-form?r=id-1',
  )
})

it('подвал передаёт id страницы без версии, части адреса экранированы', () => {
  expect(formActionPath('s', 'index', '~footer', null, null, 'id-2')).toBe(
    '/api/forms/s/index/~footer?p=id-2',
  )
  expect(formActionPath('s', 'index', 'footer-form')).toBe('/api/forms/s/index/footer-form')
  expect(formActionPath('s', 'о нас', 'a/b', null)).toBe(
    '/api/forms/s/%D0%BE%20%D0%BD%D0%B0%D1%81/a%2Fb',
  )
})
