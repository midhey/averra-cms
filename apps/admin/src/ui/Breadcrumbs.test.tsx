// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Breadcrumbs, type CrumbLinkProps } from './Breadcrumbs'

afterEach(cleanup)

const link = (href: string) => (props: CrumbLinkProps) => <a href={href} {...props} />

describe('Breadcrumbs', () => {
  it('список ссылок, последний пункт — текущая страница без ссылки', () => {
    render(
      <Breadcrumbs
        items={[
          { label: 'Курсы', link: link('/courses') },
          { label: 'Английский A1–C2', link: link('/courses/en') },
          { label: 'Present Simple', link: link('/never') },
        ]}
      />,
    )
    const nav = screen.getByRole('navigation', { name: 'Хлебные крошки' })
    expect(within(nav).getAllByRole('listitem')).toHaveLength(3)
    expect(within(nav).getByRole('link', { name: 'Курсы' }).getAttribute('href')).toBe('/courses')
    const current = within(nav).getByText('Present Simple')
    expect(current.tagName).toBe('SPAN')
    expect(current.getAttribute('aria-current')).toBe('page')
    expect(within(nav).queryByRole('link', { name: 'Present Simple' })).toBeNull()
  })

  it('полный текст каждого пункта — в title: строка может обрезаться многоточием', () => {
    render(
      <Breadcrumbs
        label="Путь"
        items={[{ label: 'Очень длинное название курса', link: link('/c') }, { label: 'Тест' }]}
      />,
    )
    expect(screen.getByRole('link').getAttribute('title')).toBe('Очень длинное название курса')
    expect(screen.getByText('Тест').getAttribute('title')).toBe('Тест')
    expect(screen.getByRole('navigation', { name: 'Путь' })).toBeTruthy()
  })

  it('current={false}: последний пункт — не текущая страница', () => {
    render(
      <Breadcrumbs
        current={false}
        items={[{ label: 'Курс', link: link('/c') }, { label: 'Юнит 2' }]}
      />,
    )
    expect(screen.getByText('Юнит 2').hasAttribute('aria-current')).toBe(false)
    expect(screen.getByRole('link', { name: 'Курс' })).toBeTruthy()
  })
})
