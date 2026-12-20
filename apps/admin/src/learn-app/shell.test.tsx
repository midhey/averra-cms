// @vitest-environment happy-dom
import { defaultTheme, initialLearnState, type LearnCabinetTheme } from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { createLearnRouter } from './router'
import { studentStore } from './student-store'
import { cabinetTestTimeout } from './test-timeout'

afterEach(() => {
  cleanup()
  delete window.__averraLearnTheme
  document.getElementById('learn-site-theme')?.remove()
  vi.unstubAllGlobals()
})

async function renderCabinet(site: LearnCabinetTheme, to?: '/vocab' | '/no-such-page') {
  window.__averraLearnTheme = site
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) => {
      const path = new URL(url, window.location.origin).pathname
      if (path === '/api/learn/app/theme') return Response.json(site)
      if (path === '/api/learn/app/courses') return Response.json([])
      return Response.json({}, { status: 404 })
    }),
  )
  const router = createLearnRouter(createMemoryHistory({ initialEntries: ['/learn.html'] }))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  // Типы navigate привязаны к роутеру админки, поэтому переходим через историю кабинета.
  if (to) await act(async () => router.history.push(`/learn.html${to}`))
  return screen.findByRole('contentinfo')
}

it(
  'в подвале контакты значками с понятными именами, шапка липкая по настройке сайта',
  async () => {
    const footer = await renderCabinet({
      name: 'Языковая школа',
      theme: defaultTheme,
      brand: { text: 'Школа', mark: 'Ш', logoUrl: null },
      siteUrl: 'https://example.test',
      contacts: {
        phone: '+7 900 123-45-67',
        email: 'info@example.test',
        address: 'Пермь, Советская, 1',
        socials: [
          { href: 'https://t.me/example', label: 'Telegram', short: 'TG' },
          { href: 'https://vk.com/example', label: 'ВКонтакте', short: 'VK' },
        ],
      },
      account: { policyUrl: 'https://example.test/privacy' },
    })
    const contacts = within(footer).getByRole('list', { name: 'Контакты' })
    const href = (name: string | RegExp) =>
      within(contacts).getByRole('link', { name }).getAttribute('href')
    expect(href('Позвонить: +7 900 123-45-67')).toBe('tel:+79001234567')
    expect(href('Написать на почту: info@example.test')).toBe('mailto:info@example.test')
    expect(href('Telegram')).toBe('https://t.me/example')
    expect(href('ВКонтакте')).toBe('https://vk.com/example')
    // Номер текстом в подвале больше не печатаем, адрес — да.
    expect(within(footer).queryByText('+7 900 123-45-67')).toBeNull()
    expect(within(footer).getByText('Пермь, Советская, 1')).toBeTruthy()
    expect(within(footer).getByRole('link', { name: 'Политика конфиденциальности' })).toBeTruthy()

    // Знак «Ш» в плашке кабинет не рисует: логотип — название сайта.
    const [banner] = screen.getAllByRole('banner')
    if (!banner) throw new Error('Шапка кабинета не найдена')
    expect(within(banner).getByRole('link', { name: 'Школа' }).textContent).toBe('Школа')
    expect(within(banner).getByRole('link', { name: 'Главная' }).getAttribute('aria-current')).toBe(
      'page',
    )
    expect(within(banner).getByRole('link', { name: 'Войти' }).getAttribute('href')).toBe(
      '/learn.html/login',
    )
    expect(banner.hasAttribute('data-sticky')).toBe(true)
  },
  cabinetTestTimeout,
)

it(
  'на телефоне росчерк виден в шапке и подвале, а вход и кнопка сайта внутри меню',
  async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }))
    const footer = await renderCabinet({
      name: 'Школа',
      theme: defaultTheme,
      brand: { text: 'МояШкола', mark: '', logoUrl: null, flourish: { highlight: 'Школа' } },
      siteUrl: 'https://example.test',
      siteButton: { label: 'Записаться', href: 'https://example.test/#form', newTab: false },
      account: { policyUrl: null },
    })
    const banner = screen.getAllByRole('banner')[0]
    if (!banner) throw new Error('Шапка кабинета не найдена')
    const mobile = within(banner)
    const logo = mobile.getByRole('link', { name: 'МояШкола' })
    expect(logo.querySelector('em')?.textContent).toBe('Школа')
    expect(logo.querySelector('[data-part="flourish"]')?.getAttribute('aria-hidden')).toBe('true')
    expect(within(footer).getByRole('link', { name: 'МояШкола' }).dataset.tone).toBe('inverse')
    const menu = mobile.getByText('Меню', { exact: true })
    const details = menu.closest('details')
    expect(details?.open).toBe(false)
    const user = userEvent.setup()
    await user.click(menu)
    expect(details?.open).toBe(true)
    const nav = within(mobile.getByRole('navigation', { name: 'Кабинет ученика' }))
    expect(nav.getByRole('link', { name: /^Главная/ }).getAttribute('aria-current')).toBe('page')
    expect(nav.getByRole('link', { name: 'Войти в кабинет' }).getAttribute('href')).toBe(
      '/learn.html/login',
    )
    expect(nav.getByRole('link', { name: 'Записаться' }).getAttribute('href')).toBe(
      'https://example.test/#form',
    )
    await user.keyboard('{Escape}')
    expect(details?.open).toBe(false)
    expect(document.activeElement).toBe(menu)
  },
  cabinetTestTimeout,
)

it.each([null, '/api/learn/app/logo/dark'])(
  'в шапке только картинка, подвал использует свой логотип %s или название',
  async (inverseUrl) => {
    const name = 'Языковая школа'
    const logoUrl = '/api/learn/app/logo/light'
    const footer = await renderCabinet({
      name,
      theme: defaultTheme,
      brand: { text: name, mark: '', imageOnly: true, logoUrl, inverseUrl },
    })
    const banner = screen.getAllByRole('banner')[0]
    if (!banner) throw new Error('Шапка кабинета не найдена')
    const headerBrand = within(banner).getByRole('link', { name })
    expect(headerBrand.getAttribute('href')).toBe('/learn.html/')
    expect(within(headerBrand).getByRole('img', { name }).getAttribute('src')).toBe(logoUrl)
    expect(headerBrand.textContent).toBe('')

    const footerBrand = within(footer).getByRole('link', { name })
    if (inverseUrl) {
      expect(within(footerBrand).getByRole('img', { name }).getAttribute('src')).toBe(inverseUrl)
      expect(footerBrand.textContent).toBe('')
    } else {
      expect(within(footerBrand).queryByRole('img')).toBeNull()
      expect(footerBrand.textContent).toBe(name)
    }
  },
  cabinetTestTimeout,
)

it(
  'в словаре слово удаляется сразу, фокус уходит на соседнее, «Вернуть» возвращает; фильтры сужают список',
  async () => {
    const card = (word: string, translation: string, reps: number, interval: number) => ({
      word,
      translation,
      ef: 2.5,
      interval,
      reps,
      lapses: 0,
      due: '2099-01-01',
      addedAt: '2026-11-20',
    })
    const vocab = () => studentStore.getSnapshot().state.vocab
    studentStore.update(() => ({
      ...initialLearnState(),
      vocab: {
        one: card('reliable', 'надёжный', 3, 9),
        two: card('deadline', 'крайний срок', 6, 30),
      },
    }))
    try {
      await renderCabinet({ name: 'Школа', theme: defaultTheme }, '/vocab')
      const user = userEvent.setup()
      const words = await screen.findByRole('region', { name: 'Все слова' })
      await user.click(within(words).getByRole('button', { name: 'Выучено 1' }))
      expect(within(words).queryByRole('heading', { name: 'reliable' })).toBeNull()
      await user.click(within(words).getByRole('button', { name: 'Все 2' }))

      await user.click(within(words).getByRole('button', { name: 'Удалить reliable' }))
      expect(within(words).queryByRole('heading', { name: 'reliable' })).toBeNull()
      expect(vocab()).not.toHaveProperty('one')
      // Фокус не теряется вместе с исчезнувшей строкой, а переходит на соседнее слово
      expect(document.activeElement).toBe(
        within(words).getByRole('button', { name: 'Удалить deadline' }),
      )
      await user.click(await screen.findByRole('button', { name: 'Вернуть' }))
      expect(await within(words).findByRole('heading', { name: 'reliable' })).toBeTruthy()
      expect(vocab().one?.interval).toBe(9)
      expect(document.activeElement).toBe(
        within(words).getByRole('button', { name: 'Удалить reliable' }),
      )

      await user.click(within(words).getByRole('button', { name: 'Удалить reliable' }))
      await user.click(within(words).getByRole('button', { name: 'Удалить deadline' }))
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Мой словарь' }))
      // «Вернуть» не пропадает по таймеру: уведомление скрывают сами, фокус — на заголовок
      await user.click(screen.getByRole('button', { name: 'Скрыть уведомление' }))
      expect(screen.queryByRole('button', { name: 'Вернуть' })).toBeNull()
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Мой словарь' }))
    } finally {
      studentStore.update(() => initialLearnState())
    }
  },
  cabinetTestTimeout,
)

it(
  'без галочки «Липкая шапка» шапка кабинета прокручивается вместе со страницей',
  async () => {
    await renderCabinet({ name: 'Школа', theme: defaultTheme, stickyHeader: false })
    // Роутер общий на файл и может стоять на странице со своим <header>: берём шапку оболочки.
    expect(screen.getAllByRole('banner')[0]?.hasAttribute('data-sticky')).toBe(false)
  },
  cabinetTestTimeout,
)

it(
  'неизвестный адрес — пустое состояние мастера с заголовком первого уровня и путём к курсам',
  async () => {
    await renderCabinet({ name: 'Школа', theme: defaultTheme }, '/no-such-page')
    const heading = await screen.findByRole('heading', { level: 1, name: 'Страница не найдена' })
    expect(heading).toBeTruthy()
    expect(screen.getByRole('link', { name: 'К списку курсов' }).getAttribute('href')).toBe(
      '/learn.html/courses',
    )
    // «Не найдено» — не ошибка: живой области тревоги на экране нет
    expect(screen.queryByRole('alert')).toBeNull()
  },
  cabinetTestTimeout,
)
