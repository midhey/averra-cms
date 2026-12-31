// @vitest-environment happy-dom
import { planPageMove, planPageRemoval, setupZodMessages } from '@averra/schema'
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { PHONE_SCREEN } from '../ui/use-media-query'
import { PagesScreen } from './PagesScreen'

// Дерево на «Страницах»: разделы, поиск, форма с разделом, перенос и удаление. API теста держит
// список страниц и считает адреса теми же функциями, что настоящий

setupZodMessages()

const siteId = '00000000-0000-4000-8000-000000000001'
const at = '2026-12-20T10:00:00.000Z'

type Page = {
  id: string
  slug: string
  title: string
  publishedAt: string | null
  updatedAt: string
  hasUnpublishedChanges: boolean
}
const page = (slug: string, title: string, live = true): Page => ({
  id: `id-${slug}`,
  slug,
  title,
  publishedAt: live ? at : null,
  updatedAt: at,
  hasUnpublishedChanges: !live,
})

let pages: Page[]
let requests: { method: string; path: string; body: unknown }[]
/** Ответ на проверку переноса: по умолчанию API согласен */
let refusal: { status: number; error: unknown; onSubmit?: boolean } | undefined
let phone = false
let recordTypes: unknown[] = []
/** Опубликованные записи разделов: в списке страниц их нет, но адреса у них меняются вместе */
let records: { slug: string; title: string }[] = []
/** Пока не вызвать release, перенос не отвечает */
let answerGate: Promise<void> | undefined
let gate: Promise<void> | undefined

const known = () => [...pages, ...records.map((record) => ({ ...record, publishedAt: at }))]
const answered = <Move extends { from: string }>(moves: readonly Move[]) =>
  moves.map((move) => ({
    ...move,
    published: known().find(({ slug }) => slug === move.from)?.publishedAt != null,
  }))

const apply = (moves: readonly { from: string; to: string }[]) => {
  pages = pages.map((item) => ({
    ...item,
    slug: moves.find((move) => move.from === item.slug)?.to ?? item.slug,
  }))
}

beforeEach(() => {
  phone = false
  recordTypes = []
  records = []
  gate = undefined
  answerGate = undefined
  refusal = undefined
  requests = []
  pages = [
    page('index', 'Главная'),
    page('kontakty', 'Контакты'),
    page('o-studii', 'О студии'),
    page('vakansii', 'Вакансии'),
    page('vakansii/plitka', 'Мастер по плитке', false),
  ]
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === PHONE_SCREEN && phone,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    const root = `/api/sites/${siteId}`
    if (method !== 'GET') requests.push({ method, path: url.pathname + url.search, body })
    if (url.pathname === '/api/site') {
      return Response.json({ id: siteId, name: 'Студия', url: null, otherSites: 0 })
    }
    if (url.pathname === root) {
      return Response.json({ id: siteId, name: 'Студия', access: 'owner', newLeads: null })
    }
    if (url.pathname === `${root}/record-types`) return Response.json(recordTypes)
    if (url.pathname === `${root}/pages`) {
      if (method === 'GET') return Response.json(pages)
      return Response.json({ slug: body.slug }, { status: 201 })
    }
    const [, encoded = '', action] = url.pathname.match(/\/pages\/([^/]+)(?:\/(\w+))?$/) ?? []
    const slug = decodeURIComponent(encoded)
    if (refusal && (method !== 'GET' || !refusal.onSubmit))
      return Response.json({ error: refusal.error }, { status: refusal.status })
    if (action === 'move') {
      const target =
        method === 'POST'
          ? body
          : {
              parent: url.searchParams.get('parent'),
              segment: url.searchParams.get('segment') ?? '',
            }
      const plan = planPageMove(known(), slug, target)
      if (!plan.ok) return Response.json({}, { status: 409 })
      if (method === 'POST') {
        await gate
        apply(plan.moves)
      } else await answerGate
      return Response.json({
        page: {},
        moves: answered(plan.moves),
        planVersion: `plan-${plan.moves.length}`,
      })
    }
    if (action === 'removal') {
      const plan = planPageRemoval(known(), slug)
      await answerGate
      return Response.json(
        plan.ok ? { moves: answered(plan.moves), planVersion: `plan-${plan.moves.length}` } : {},
        {
          status: plan.ok ? 200 : 409,
        },
      )
    }
    if (method === 'DELETE') {
      const plan = planPageRemoval(pages, slug)
      pages = pages.filter((item) => item.slug !== slug)
      if (plan.ok) apply(plan.moves)
      return new Response(null, { status: 204 })
    }
    return Response.json({}, { status: 404 })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function open() {
  const user = userEvent.setup()
  const view = await renderWithRouter(<PagesScreen />, '/pages')
  await screen.findByRole('table', { name: 'Страницы' })
  return { user, ...view }
}

const titles = () =>
  within(screen.getByRole('table', { name: 'Страницы' }))
    .getAllByRole('rowheader')
    .map((cell) => cell.textContent)
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement
const prefixed = () => field('Адрес').parentElement?.textContent

it('раздел сворачивается и разворачивается, поиск раскрывает его сам', async () => {
  const { user } = await open()
  expect(titles()).toEqual(['Главная', 'Контакты', 'О студии', 'Вакансии', 'Мастер по плитке'])

  await user.click(screen.getByRole('button', { name: 'Свернуть раздел «Вакансии»' }))
  expect(titles()).not.toContain('Мастер по плитке')
  const expand = screen.getByRole('button', { name: 'Развернуть раздел «Вакансии»' })
  expect(expand.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(expand)

  await user.type(screen.getByLabelText('Найти страницу'), 'плитк')
  expect(titles()).toEqual(['Вакансии', 'Мастер по плитке'])
  await user.clear(screen.getByLabelText('Найти страницу'))
  expect(titles()).not.toContain('Мастер по плитке')
})

it('место под стрелку — только когда на сайте есть раздел, и поиск его не меняет', async () => {
  const cells = () => {
    const [cell] = screen.getAllByRole('rowheader')
    return cell?.firstElementChild?.children.length
  }
  const { user } = await open()
  expect(cells()).toBe(2)
  await user.type(screen.getByLabelText('Найти страницу'), 'Контакты')
  expect(titles()).toEqual(['Контакты'])
  expect(cells()).toBe(2)
  cleanup()

  pages = pages.filter(({ slug }) => slug !== 'vakansii/plitka')
  await open()
  expect(cells()).toBe(1)
})

it('у раздела записей — ссылка на его записи', async () => {
  recordTypes = [
    { key: 'team', title: 'Команда', records: 5, section: { slug: 'vakansii', title: 'Вакансии' } },
    { key: 'faq', title: 'Вопросы', records: 2, section: null },
  ]
  await open()
  const link = await screen.findByRole('link', { name: '5 записей' })
  expect(link.getAttribute('href')).toBe('/records/team')
  expect(link.closest('tr')?.textContent).toContain('Вакансии')
  expect(screen.queryByText('2 записи')).toBeNull()
})

it('на телефоне разделы раскрыты и кнопок сворачивания нет', async () => {
  phone = true
  await open()
  expect(titles()).toContain('Мастер по плитке')
  expect(screen.queryByRole('button', { name: /раздел «Вакансии»/ })).toBeNull()
})

it('у главной действий нет, у остальных — добавить внутрь, адрес и удалить', async () => {
  await open()
  const row = (name: string) => screen.getByRole('rowheader', { name }).closest('tr') as HTMLElement
  expect(within(row('Главная')).queryAllByRole('button')).toHaveLength(0)
  expect(
    within(row('Контакты'))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label')),
  ).toEqual([
    'Добавить страницу внутрь «Контакты»',
    'Раздел и адрес «Контакты»',
    'Удалить «Контакты»',
  ])
})

it('«+» в строке ставит раздел и ведёт в форму; страница создаётся с полным адресом', async () => {
  const { user, router } = await open()
  await user.click(screen.getByRole('button', { name: 'Добавить страницу внутрь «О студии»' }))
  expect(document.activeElement).toBe(field('Заголовок'))
  expect(field('Раздел').value).toBe('o-studii')
  expect(prefixed()).toContain('/o-studii/')

  await user.type(field('Заголовок'), 'Команда')
  // Своя часть адреса — без косых черт: раздел выбирают, а не пишут
  await user.type(field('Адрес'), 'nasha/komanda')
  await user.click(screen.getByRole('button', { name: 'Создать страницу' }))
  expect(requests).toEqual([])
  expect(document.activeElement).toBe(field('Адрес'))

  await user.clear(field('Адрес'))
  await user.type(field('Адрес'), 'komanda')
  await user.click(screen.getByRole('button', { name: 'Создать страницу' }))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]?.body).toEqual({
    title: 'Команда',
    slug: 'o-studii/komanda',
    template: 'hero',
  })
  await waitFor(() => expect(router.state.location.pathname).toBe('/pages/o-studii%2Fkomanda'))
})

it('перенос: видно все новые адреса, после него фокус — на той же кнопке строки', async () => {
  const { user } = await open()
  await user.click(screen.getByRole('button', { name: 'Свернуть раздел «Вакансии»' }))
  await user.click(screen.getByRole('button', { name: 'Раздел и адрес «Вакансии»' }))
  const dialog = screen.getByRole('dialog', { name: 'Раздел и адрес: «Вакансии»' })
  const submit = within(dialog).getByRole('button', { name: 'Сменить адрес' })
  // Пока ничего не выбрано, менять нечего
  expect(submit.getAttribute('aria-disabled')).toBe('true')

  await user.selectOptions(within(dialog).getByLabelText('Раздел'), 'О студии')
  const list = within(dialog).getByRole('list', { name: 'Сменятся два адреса' })
  expect(list.textContent).toContain('/o-studii/vakansii/plitka')
  expect(dialog.textContent).toContain('Страница уже на сайте')

  await user.click(submit)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(requests).toEqual([
    {
      method: 'POST',
      path: `/api/sites/${siteId}/pages/vakansii/move`,
      body: { parent: 'o-studii', segment: 'vakansii', page: 'id-vakansii', planVersion: 'plan-2' },
    },
  ])
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Раздел и адрес «Вакансии»' }),
    ),
  )
  expect(screen.getByText(/теперь \/o-studii\/vakansii/)).toBeTruthy()
  // Свёрнутый раздел остался свёрнутым под новым адресом
  expect(titles()).toEqual(['Главная', 'Контакты', 'О студии', 'Вакансии'])
})

it('занятый адрес и отказ API видны до нажатия', async () => {
  const { user } = await open()
  await user.click(screen.getByRole('button', { name: 'Раздел и адрес «Вакансии»' }))
  const dialog = screen.getByRole('dialog')
  const address = within(dialog).getByLabelText('Адрес')
  await user.clear(address)
  await user.type(address, 'kontakty')
  expect(within(dialog).queryByRole('list')).toBeNull()
  expect(address.getAttribute('aria-invalid')).toBe('true')

  refusal = {
    status: 409,
    error: { code: 'conflict', message: 'На странице документ, её адрес постоянный' },
  }
  await user.clear(address)
  await user.type(address, 'rabota')
  expect(await within(dialog).findByText('На странице документ, её адрес постоянный')).toBeTruthy()
  await user.click(within(dialog).getByRole('button', { name: 'Сменить адрес' }))
  expect(requests).toEqual([])
})

it('записи раздела переезжают вместе с ним: их адреса — в обоих окнах', async () => {
  records = [
    { slug: 'vakansii/plitka/ivan', title: 'Иван' },
    { slug: 'vakansii/plitka/petr', title: 'Пётр' },
  ]
  const { user } = await open()
  await user.click(screen.getByRole('button', { name: 'Раздел и адрес «Мастер по плитке»' }))
  const dialog = screen.getByRole('dialog')
  await user.selectOptions(within(dialog).getByLabelText('Раздел'), 'О студии')
  const list = await within(dialog).findByRole('list', { name: 'Сменятся три адреса' })
  expect(list.textContent).toContain('/o-studii/plitka/ivan')
  // Сама страница — черновик, а записи на сайте
  expect(dialog.textContent).toContain('он сразу пересоберётся')
  await user.click(within(dialog).getByRole('button', { name: 'Отмена' }))

  await user.click(screen.getByRole('button', { name: 'Удалить «Вакансии»' }))
  const question = screen.getByRole('alertdialog')
  await waitFor(() => expect(question.textContent).toContain('/plitka/petr'))
  expect(question.textContent).toContain('Внутри неё 3 страницы')
})

it('не переносит и не удаляет, пока не видно записей, чьи адреса сменятся', async () => {
  records = [{ slug: 'vakansii/plitka/ivan', title: 'Иван' }]
  let release = () => {}
  answerGate = new Promise<void>((resolve) => {
    release = resolve
  })
  const { user } = await open()
  await user.click(screen.getByRole('button', { name: 'Удалить «Вакансии»' }))
  const remove = screen.getByRole('button', { name: 'Удалить страницу' })
  expect(remove.getAttribute('aria-disabled')).toBe('true')
  await user.click(remove)
  await user.click(screen.getByRole('button', { name: 'Оставить' }))

  await user.click(screen.getByRole('button', { name: 'Раздел и адрес «Мастер по плитке»' }))
  const dialog = screen.getByRole('dialog')
  await user.clear(within(dialog).getByLabelText('Адрес'))
  await user.type(within(dialog).getByLabelText('Адрес'), 'master{Enter}')
  expect(requests).toEqual([])
  release()
  // Ответ пришёл: теперь видно и запись, но согласия на неё ещё не было
  await within(dialog).findByRole('list', { name: 'Сменятся два адреса' })
  expect(requests).toEqual([])
  await user.click(within(dialog).getByRole('button', { name: 'Сменить адрес' }))
  await waitFor(() => expect(requests).toHaveLength(1))
})

it('быстрый Enter требует подтверждения других адресов даже при том же количестве', async () => {
  const { user } = await open()
  await user.click(screen.getByRole('button', { name: 'Раздел и адрес «Вакансии»' }))
  const dialog = within(screen.getByRole('dialog'))
  pages = pages.filter((page) => page.slug !== 'vakansii/plitka')
  records = [{ slug: 'vakansii/ivan', title: 'Иван' }]
  await user.clear(dialog.getByLabelText('Адрес'))
  await user.type(dialog.getByLabelText('Адрес'), 'team{Enter}')
  await waitFor(() => expect(dialog.getByRole('list').textContent).toContain('/team/ivan'))
  expect(requests).toEqual([])
  await user.click(dialog.getByRole('button', { name: 'Сменить адрес' }))
  await waitFor(() => expect(requests[0]?.body).toMatchObject({ planVersion: 'plan-2' }))
})

it.each(['перенос', 'удаление'])(
  '%s показывает новый список после изменения подтверждённых адресов',
  async (action) => {
    const moving = action === 'перенос'
    records = [{ slug: 'vakansii/plitka/ivan', title: 'Иван' }]
    const { user } = await open()
    await user.click(
      screen.getByRole('button', {
        name: moving ? 'Раздел и адрес «Вакансии»' : 'Удалить «Вакансии»',
      }),
    )
    const dialog = () => screen.getByRole(moving ? 'dialog' : 'alertdialog')
    if (moving) await user.selectOptions(within(dialog()).getByLabelText('Раздел'), 'О студии')
    await waitFor(() => expect(dialog().textContent).toContain('/plitka/ivan'))
    records.push({ slug: 'vakansii/plitka/petr', title: 'Пётр' })
    refusal = {
      onSubmit: true,
      status: 409,
      error: {
        code: 'conflict',
        message: 'Список адресов изменился',
        issues: [{ path: 'planVersion', message: 'Проверьте список' }],
      },
    }
    const submit = () =>
      user.click(
        within(dialog()).getByRole('button', {
          name: moving ? 'Сменить адрес' : 'Удалить страницу',
        }),
      )
    await submit()
    if (moving) expect(requests[0]?.body).toMatchObject({ planVersion: 'plan-3' })
    else expect(requests[0]?.path).toContain('planVersion=plan-2')
    refusal = undefined
    await waitFor(() => expect(dialog().textContent).toContain('/plitka/petr'))
    expect(requests).toHaveLength(1)
    await submit()
    await waitFor(() => expect(requests).toHaveLength(2))
    if (moving) expect(requests[1]?.body).toMatchObject({ planVersion: 'plan-4' })
    else expect(requests[1]?.path).toContain('planVersion=plan-3')
  },
)

it('пока адрес меняется, окно не закрыть', async () => {
  let release = () => {}
  gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const { user } = await open()
  await user.click(screen.getByRole('button', { name: 'Раздел и адрес «Контакты»' }))
  const dialog = screen.getByRole('dialog')
  await user.clear(within(dialog).getByLabelText('Адрес'))
  await user.type(within(dialog).getByLabelText('Адрес'), 'svyaz')
  await user.click(within(dialog).getByRole('button', { name: 'Сменить адрес' }))
  await user.click(within(dialog).getByRole('button', { name: 'Отмена' }))
  await user.click(within(dialog).getByRole('button', { name: 'Закрыть' }))
  await user.keyboard('{Escape}')
  expect(screen.getByRole('dialog')).toBe(dialog)
  release()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByText(/теперь \/svyaz/)).toBeTruthy()
})

it('удаление раздела говорит о вложенной и возвращает фокус на список', async () => {
  const { user } = await open()
  await user.click(screen.getByRole('button', { name: 'Удалить «Вакансии»' }))
  const dialog = screen.getByRole('alertdialog', { name: 'Удалить страницу «Вакансии»?' })
  expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Оставить' }))
  expect(dialog.textContent).toContain('станет страницей без раздела, адрес станет /plitka.')

  await user.click(within(dialog).getByRole('button', { name: 'Удалить страницу' }))
  await waitFor(() =>
    expect(titles()).toEqual(['Главная', 'Контакты', 'О студии', 'Мастер по плитке']),
  )
  // API сверит, что по адресу всё та же страница
  expect(requests.map(({ path }) => path)).toEqual([
    `/api/sites/${siteId}/pages/vakansii?page=id-vakansii&planVersion=plan-1`,
  ])
  expect(await screen.findByText('Страница «Вакансии» удалена')).toBeTruthy()
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Все страницы' })),
  )
  await act(async () => {})
})
