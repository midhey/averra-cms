// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, useSuspenseQuery } from '@tanstack/react-query'
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Suspense } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { adminMutations, leadQuery, leadsQuery } from '../queries'
import { renderWithRouter } from '../test/render-with-router'
import { LeadCard } from './LeadCard'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const site = { id: 'd0000000-0000-4000-8000-000000000001', name: 'Ремонт у Ивана' }

const lead = (email: string) => ({
  id: 'a0000000-0000-4000-8000-000000000001',
  pageSlug: 'index',
  source: 'block' as const,
  formTitle: 'Замер',
  data: [
    { name: 'name', label: 'Имя', type: 'name', value: 'Мария' },
    { name: 'email', label: 'Почта', type: 'email', value: email },
  ],
  consentText: 'Я согласен на обработку персональных данных',
  consentPolicyUrl: '/privacy',
  pageVersion: 12,
  consentedAt: '2026-10-19T08:42:00.000Z',
  status: 'new' as const,
  processedAt: null,
  createdAt: '2026-10-19T08:42:00.000Z',
})

describe('LeadCard', () => {
  it('отказ на смену состояния скрывает карточку и список до повторного чтения', async () => {
    const item = lead('maria@example.ru')
    let denied = false
    const pending = Promise.withResolvers<Response>()
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        denied = true
        return Response.json(
          { error: { code: 'forbidden', message: 'Нет доступа' } },
          { status: 403 },
        )
      }
      if (denied) return pending.promise
      return Response.json(String(input).endsWith(item.id) ? item : { items: [item] })
    })
    function Open() {
      const { data: list } = useSuspenseQuery(leadsQuery(site.id))
      const { data: card } = useSuspenseQuery(leadQuery(site.id, item.id))
      return (
        <>
          <p>{list.items[0]?.formTitle}</p>
          <LeadCard site={site} lead={card} status={undefined} />
        </>
      )
    }
    const queryClient = new QueryClient({ mutationCache: adminMutations(() => {}) })
    await renderWithRouter(
      <QueryClientProvider client={queryClient}>
        <Suspense fallback="Обновляем">
          <Open />
        </Suspense>
      </QueryClientProvider>,
    )
    await screen.findByText('maria@example.ru')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Отметить обработанной' }))
    await screen.findByText('Обновляем')
    expect(screen.queryByRole('article', { name: 'Мария' })).toBeNull()
    expect(queryClient.getQueryData(leadQuery(site.id, item.id).queryKey)).toBeUndefined()
    expect(queryClient.getQueryData(leadsQuery(site.id).queryKey)).toBeUndefined()
  })

  it('показывает источник, кампанию, страницу и домен Referer', async () => {
    await renderWithRouter(
      <LeadCard
        site={site}
        lead={{
          ...lead(''),
          attribution: {
            utm_source: 'ya',
            utm_campaign: 'x',
            pageUrl: 'https://site.test/contacts',
            referrerDomain: 'search.test',
          },
        }}
        status={undefined}
      />,
    )
    const source = screen.getByRole('region', { name: 'Источник' })
    expect(within(source).getByText('x')).toBeTruthy()
    expect(within(source).getAllByText('ya')).toHaveLength(2)
    expect(within(source).getByText('https://site.test/contacts')).toBeTruthy()
    expect(within(source).getByText('search.test')).toBeTruthy()
  })

  it('имя — заголовок карточки, поля списком, «Ответить письмом» — mailto с адресом посетителя', async () => {
    await renderWithRouter(
      <LeadCard
        site={site}
        lead={lead('maria@example.ru')}
        pageTitle="Главная"
        status={undefined}
      />,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Мария' })).toBeTruthy()
    expect(screen.getByRole('article', { name: 'Мария' })).toBeTruthy()
    expect(screen.getByText('maria@example.ru')).toBeTruthy()
    const reply = screen.getByRole('link', { name: 'Ответить письмом' })
    expect(reply.getAttribute('href')).toMatch(/^mailto:maria@example\.ru\?subject=/)
    expect(screen.getByRole('button', { name: 'Отметить обработанной' })).toBeTruthy()
  })

  it('неизвестная версия формы показывает адрес и отметку без названия новой страницы и цитаты согласия', async () => {
    const unknown = {
      ...lead(''),
      pageId: null,
      formTitle: 'Неизвестная версия формы',
      consentPolicyUrl: '',
      consentText: 'Флажок отмечен, текст согласия неизвестен',
      pageVersion: null,
    }
    await renderWithRouter(
      <LeadCard site={site} lead={unknown} pageTitle="Другая услуга" status={undefined} />,
    )
    expect(screen.queryByText(/Другая услуга/)).toBeNull()
    expect(screen.getByText(unknown.consentText)).toBeTruthy()
    expect(screen.queryByText(/Текст у флажка/)).toBeNull()
    expect(screen.queryByText(/политика:/)).toBeNull()
  })

  it('без почты посетителя «Ответить письмом» нет', async () => {
    await renderWithRouter(<LeadCard site={site} lead={lead('')} status={undefined} />)
    expect(screen.queryByRole('link', { name: 'Ответить письмом' })).toBeNull()
  })

  it('удаление — только после подтверждения', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    const onDeleted = vi.fn()
    const { router } = await renderWithRouter(
      <LeadCard site={site} lead={lead('')} status="new" onDeleted={onDeleted} />,
      '/leads/a0000000-0000-4000-8000-000000000001',
    )

    // Окно админки, а не системный confirm(): вопрос называет заявку, «Оставить» ничего не делает
    await user.click(screen.getByRole('button', { name: 'Удалить' }))
    const ask = screen.getByRole('alertdialog', { name: /^Удалить заявку «Мария»/ })
    expect(ask.textContent).toContain('Вернуть её не получится.')
    await user.click(within(ask).getByRole('button', { name: 'Оставить' }))
    expect(fetch).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Удалить' }))
    await user.click(screen.getByRole('button', { name: 'Удалить заявку' }))
    await vi.waitFor(() => expect(onDeleted).toHaveBeenCalled())
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(String(url)).toContain(
      `/api/sites/${site.id}/leads/a0000000-0000-4000-8000-000000000001`,
    )
    expect(init.method).toBe('DELETE')
    // Вернулись к списку на ту же вкладку
    expect(router.state.location.pathname).toBe('/leads')
    expect(router.state.location.search).toEqual({ status: 'new' })
  })

  it('обработанная заявка — дата обработки видна в строке сведений, а не только диктору', async () => {
    const processed = {
      ...lead(''),
      status: 'processed' as const,
      processedAt: '2026-10-20T09:15:00.000Z',
    }
    await renderWithRouter(<LeadCard site={site} lead={processed} status={undefined} />)
    const when = document.querySelector('time[datetime="2026-10-20T09:15:00.000Z"]')
    expect(when).toBeTruthy()
    const line = when?.closest('p')
    expect(line?.textContent).toMatch(/^Обработана /)
    expect(line?.closest('.visually-hidden')).toBeNull()
    expect(line?.className).not.toContain('visually-hidden')
  })

  it('телефон и почта в полях — ссылки tel: и mailto:', async () => {
    const withPhone = {
      ...lead('maria@example.ru'),
      data: [
        ...lead('maria@example.ru').data,
        { name: 'phone', label: 'Телефон', type: 'phone', value: '+7 (912) 000-00-00' },
      ],
    }
    await renderWithRouter(<LeadCard site={site} lead={withPhone} status={undefined} />)
    const fields = document.querySelector<HTMLElement>(
      'dl[aria-label="Поля заявки"]',
    ) as HTMLElement
    expect(
      within(fields).getByRole('link', { name: '+7 (912) 000-00-00' }).getAttribute('href'),
    ).toBe('tel:+79120000000')
    expect(
      within(fields).getByRole('link', { name: 'maria@example.ru' }).getAttribute('href'),
    ).toBe('mailto:maria@example.ru')
    expect(within(fields).queryByRole('link', { name: 'Мария' })).toBeNull()
  })
})
