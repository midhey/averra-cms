// @vitest-environment happy-dom
import type { PageSeo, PageWindow } from '@averra/schema'
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { SeoPanel } from './SeoPanel'

// Флажок «Скрыть страницу от поисковиков»: у страницы-окна он стоит по умолчанию, снятый хранится
// как noindex: false; у обычной страницы снятый флажок не хранится вовсе

afterEach(cleanup)

const windowSettings: PageWindow = {
  title: 'Запись',
  width: 'medium',
  surface: 'background',
  closeOnBackdrop: true,
}

async function renderPanel(seo: PageSeo, window: PageWindow | null) {
  const onChange = vi.fn<(seo: PageSeo) => void>()
  await renderWithRouter(
    <SeoPanel
      id="seo"
      siteId="275e2d57-beea-401f-ba32-10192c3fd5bc"
      siteName="Сайт"
      siteSeo={{
        titleTemplate: '%s',
        description: '',
        ogImage: null,
        url: null,
        hideFromSearch: false,
      }}
      slug="zapis"
      pageTitle="Запись"
      seo={seo}
      errors={{}}
      checks={[]}
      library={[]}
      onChange={onChange}
      headerMode="full"
      onHeaderModeChange={() => {}}
      hideFooter={false}
      onHideFooterChange={() => {}}
      window={window}
      onWindowChange={() => {}}
    />,
  )
  const toggle = screen.getByLabelText('Скрыть страницу от поисковиков') as HTMLInputElement
  return { onChange, toggle }
}

it('страница-окно скрыта по умолчанию; снять флажок — noindex: false', async () => {
  const user = userEvent.setup()
  const { onChange, toggle } = await renderPanel({}, windowSettings)
  expect(toggle.checked).toBe(true)
  await user.click(toggle)
  expect(onChange).toHaveBeenLastCalledWith({ noindex: false })
})

it('окно, открытое поиску, снова скрывается умолчанием, без noindex: true', async () => {
  const user = userEvent.setup()
  const { onChange, toggle } = await renderPanel({ noindex: false }, windowSettings)
  expect(toggle.checked).toBe(false)
  await user.click(toggle)
  expect(onChange).toHaveBeenLastCalledWith({ noindex: undefined })
})

it('обычная страница: флажок — noindex: true, снятый не хранится', async () => {
  const user = userEvent.setup()
  const first = await renderPanel({}, null)
  expect(first.toggle.checked).toBe(false)
  await user.click(first.toggle)
  expect(first.onChange).toHaveBeenLastCalledWith({ noindex: true })
  cleanup()
  const second = await renderPanel({ noindex: true }, null)
  await user.click(second.toggle)
  expect(second.onChange).toHaveBeenLastCalledWith({ noindex: undefined })
})
