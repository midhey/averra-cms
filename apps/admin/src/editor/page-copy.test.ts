import { PageSlug } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import { copySlugs } from './page-copy'

describe('адреса для «Сохранить как новую страницу»', () => {
  it('копия, потом копия с номером', () => {
    expect(copySlugs('o-nas').slice(0, 3)).toEqual([
      'o-nas-kopiya',
      'o-nas-kopiya-2',
      'o-nas-kopiya-3',
    ])
  })

  it('копия вложенной страницы остаётся в своём разделе', () => {
    expect(copySlugs('o-studii/vakansii')[0]).toBe('o-studii/vakansii-kopiya')
    const deep = copySlugs(`${'a'.repeat(64)}/${'b'.repeat(64)}/${'c'.repeat(64)}`)
    expect(deep.length).toBeGreaterThan(0)
    for (const slug of deep) {
      expect(PageSlug.safeParse(slug).success, slug).toBe(true)
      expect(slug.startsWith(`${'a'.repeat(64)}/${'b'.repeat(64)}/`)).toBe(true)
    }
  })

  it('длинный и старый адрес укорачивается и чистится: каждый проходит схему', () => {
    const long = copySlugs('a'.repeat(64))
    expect(long.length).toBeGreaterThan(0)
    for (const slug of [...long, ...copySlugs('staryi--adres-'), ...copySlugs('index')]) {
      expect(PageSlug.safeParse(slug).success, slug).toBe(true)
    }
    expect(copySlugs('staryi--adres-')[0]).toBe('staryi-adres-kopiya')
  })
})
