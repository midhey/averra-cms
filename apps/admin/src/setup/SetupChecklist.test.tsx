// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { SetupChecklist, type SetupItem } from './SetupChecklist'

afterEach(cleanup)

const item = (key: string, done: boolean, extra: Partial<SetupItem> = {}): SetupItem => ({
  key,
  label: `Пункт ${key}`,
  hint: `Зачем ${key}`,
  to: '/seo',
  done,
  ...extra,
})

describe('«Что заполнить»', () => {
  it('прогресс словами, сначала незаполненное — ссылкой с якорем и пояснением, готовое отмечено', async () => {
    await renderWithRouter(
      <SetupChecklist
        installationOwner
        items={[item('a', true), item('b', false, { hash: 'organization' }), item('c', false)]}
      />,
    )
    const region = screen.getByRole('region', { name: 'Что заполнить' })
    expect(region.textContent).toContain('Готово 1 из 3')
    const rows = within(region).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      'Не заполнено: Пункт bЗачем b',
      'Не заполнено: Пункт cЗачем c',
      'Готово: Пункт a',
    ])
    expect(
      within(region)
        .getByRole('link', { name: /Пункт b/ })
        .getAttribute('href'),
    ).toBe('/seo#organization')
    expect(within(region).queryByRole('link', { name: /Пункт a/ })).toBeNull()
  })

  it('SMTP не владельцу установки — без ссылки, с пояснением, кто настраивает', async () => {
    await renderWithRouter(
      <SetupChecklist installationOwner={false} items={[item('smtp', false, { to: '/mail' })]} />,
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByRole('listitem').textContent).toContain('настраивает владелец установки')
  })

  it('всё заполнено — блока нет', async () => {
    await renderWithRouter(<SetupChecklist installationOwner items={[item('a', true)]} />)
    expect(screen.queryByRole('region', { name: 'Что заполнить' })).toBeNull()
  })
})
