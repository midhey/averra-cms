// @vitest-environment happy-dom
import {
  demoPage as demoInput,
  demoPageTitle,
  PAGE_MAX_BLOCKS,
  PageContent,
  setupZodMessages,
} from '@averra/schema'
import { defaultTheme } from '@averra/tokens'
import { useRouterState } from '@tanstack/react-router'
import { act, cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { descriptionOf } from '../test/description'
import { renderWithRouter } from '../test/render-with-router'
import { COMPACT_SCREEN } from '../ui/use-media-query'
import { Editor, type EditorPage, type EditorSite } from './Editor'

// Сообщения схем по-русски, как в админке при старте (main.tsx)
setupZodMessages()

// Как отдаёт API: значения по умолчанию уже подставлены
const demoPage = PageContent.parse(demoInput)

const site: EditorSite = {
  id: 'd0000000-0000-4000-8000-000000000001',
  name: 'Ремонт у Ивана',
  theme: defaultTheme,
  access: 'owner',
  seo: {
    titleTemplate: '',
    description: '',
    ogImage: null,
    url: 'https://remont.example',
    hideFromSearch: false,
  },
}

const published: EditorPage = {
  id: '10000000-0000-4000-8000-000000000001',
  slug: 'index',
  title: demoPageTitle,
  draft: demoPage,
  publishedTitle: demoPageTitle,
  published: demoPage,
  publishedAt: '2026-10-12T10:30:00.000Z',
  updatedAt: '2026-10-12T10:30:00.000Z',
}

/**
 * Ширина экрана: matchMedia отвечает по этим флагам. narrow — на любой запрос ширины, medium —
 * только на запрос среднего экрана (COMPACT_SCREEN)
 */
let narrow = false
let medium = false

beforeEach(() => {
  narrow = false
  medium = false
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: query === COMPACT_SCREEN ? narrow || medium : query.includes('width') ? narrow : false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  // Медиатека сайта пустая; другие запросы тест подменяет сам
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ items: [], maxBytes: 1024 })),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const blockList = () => screen.getByRole('navigation', { name: 'Блоки страницы' })
const status = () => within(screen.getByRole('region', { name: 'Публикация' })).getByRole('status')

describe('полоса редактора', () => {
  it('«Назад к сайту» ведёт на обзор, название сайта и заголовок страницы на виду', async () => {
    await renderWithRouter(<Editor site={site} page={published} />)
    const back = screen.getByRole('link', { name: 'Назад к сайту' })
    // Сайт у установки один: обзор — первый экран админки, без id в адресе
    expect(back.getAttribute('href')).toBe('/')
    expect(screen.getByRole('region', { name: 'Страница' }).textContent).toContain(site.name)
    expect((screen.getByLabelText('Заголовок страницы') as HTMLInputElement).value).toBe(
      demoPageTitle,
    )
  })

  it('плашка: опубликовано → правка → несохранённые правки', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    expect(status().textContent).toBe('Опубликовано')
    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    expect(status().textContent).toBe('Есть несохранённые правки')
  })

  it('плашка различает «не публиковали» и «правки не на сайте»', async () => {
    await renderWithRouter(
      <Editor
        site={site}
        page={{ ...published, published: null, publishedTitle: null, publishedAt: null }}
      />,
    )
    expect(status().textContent).toBe('Черновик сохранён · не опубликован')
    cleanup()
    await renderWithRouter(<Editor site={site} page={{ ...published, title: 'Новое название' }} />)
    expect(status().textContent).toBe('Сохранено · правки не опубликованы')
  })

  it('после сохранения плашка берёт состояние из ответа API', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return Response.json({ ...published, title: body.title, draft: body.content })
      }
      return Response.json({ items: [], maxBytes: 1024 })
    })
    vi.stubGlobal('fetch', fetch)
    await renderWithRouter(<Editor site={site} page={published} />)
    const save = screen.getByRole('button', { name: 'Сохранить' })
    // Без правок сохранять нечего: кнопка недоступна, но остаётся в порядке Tab
    expect(save.getAttribute('aria-disabled')).toBe('true')

    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    expect(save.getAttribute('aria-disabled')).toBeNull()
    await user.click(save)
    // Ответ API: черновик новее опубликованного
    await vi.waitFor(() => expect(status().textContent).toBe('Сохранено · правки не опубликованы'))
    // Следующая правка снимает итог: дальше плашка говорит о черновике
    await user.type(screen.getByLabelText('Заголовок страницы'), '{Backspace}')
    expect(status().textContent).toBe('Есть несохранённые правки')
  })

  it('сохранение и публикация присылают версию черновика: публикация — из ответа сохранения', async () => {
    const user = userEvent.setup()
    const sent: { method: string; body: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'PUT' || init?.method === 'POST') {
          const body = JSON.parse(String(init.body))
          sent.push({ method: init.method, body })
          if (init.method === 'PUT') {
            return Response.json({
              ...published,
              title: body.title,
              draft: body.content,
              updatedAt: '2026-10-13T08:00:00.000Z',
            })
          }
          if (String(url).endsWith('/publish')) {
            return Response.json({ ...published, updatedAt: '2026-10-13T08:00:00.000Z' })
          }
        }
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(<Editor site={site} page={published} />)
    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    await user.click(screen.getByRole('button', { name: 'Опубликовать' }))
    await vi.waitFor(() => expect(sent).toHaveLength(2))
    // Вместе с версией — id самой страницы: на её адрес могла встать другая с той же версией
    expect(sent[0]?.body).toMatchObject({ updatedAt: published.updatedAt, page: published.id })
    expect(sent[1]?.body).toEqual({ updatedAt: '2026-10-13T08:00:00.000Z', page: published.id })
  })

  it('черновик поменяли в другом месте: 409 и «Загрузить свежую версию»', async () => {
    const user = userEvent.setup()
    const fresh = {
      ...published,
      title: 'Правка из другой вкладки',
      updatedAt: '2026-10-14T09:00:00.000Z',
    }
    const puts: Record<string, unknown>[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') {
          const body = JSON.parse(String(init.body))
          puts.push(body)
          if (body.updatedAt !== fresh.updatedAt) {
            return Response.json(
              {
                error: { code: 'draft_changed', message: 'Черновик страницы изменили', issues: [] },
              },
              { status: 409 },
            )
          }
          return Response.json({ ...fresh, title: body.title, draft: body.content })
        }
        if (String(url).endsWith('/pages/index')) return Response.json(fresh)
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(<Editor site={site} page={published} />)
    const title = screen.getByLabelText('Заголовок страницы') as HTMLInputElement
    await user.type(title, '!')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    const reload = await screen.findByRole('button', { name: 'Загрузить свежую версию' })
    expect(screen.getByText(/Черновик страницы изменили\. Загрузите свежую версию/)).toBeTruthy()

    await user.click(reload)
    await vi.waitFor(() => expect(title.value).toBe(fresh.title))
    expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
    // Следующее сохранение стоит уже на свежей версии
    await user.type(title, '?')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await vi.waitFor(() => expect(puts).toHaveLength(2))
    expect(puts[1]?.updatedAt).toBe(fresh.updatedAt)
  })

  it('возврат из истории на чужом черновике: тот же 409 и «Загрузить свежую версию»', async () => {
    const user = userEvent.setup()
    const fresh = {
      ...published,
      title: 'Правка из другой вкладки',
      updatedAt: '2026-10-14T09:00:00.000Z',
    }
    const revision = {
      id: 'r0000000-0000-4000-8000-000000000001',
      version: 1,
      title: 'Первая версия',
      publishedAt: '2026-10-01T10:00:00.000Z',
      author: null,
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = String(url)
        if (init?.method === 'POST' && path.endsWith('/restore')) {
          return Response.json(
            { error: { code: 'draft_changed', message: 'Черновик страницы изменили', issues: [] } },
            { status: 409 },
          )
        }
        if (path.endsWith('/revisions')) return Response.json([revision])
        if (path.endsWith(`/revisions/${revision.id}`)) {
          return Response.json({ ...revision, content: demoPage })
        }
        if (path.endsWith('/pages/index')) return Response.json(fresh)
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(<Editor site={site} page={published} />)
    const title = screen.getByLabelText('Заголовок страницы') as HTMLInputElement
    await user.click(screen.getAllByRole('button', { name: 'История' })[0] as HTMLElement)
    await user.click(await screen.findByRole('button', { name: /Версия 1/ }))
    await user.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))

    // Не голый текст ошибки, а выходы конфликта, как при сохранении
    const reload = await screen.findByRole('button', { name: 'Загрузить свежую версию' })
    expect(screen.getByText(/Черновик страницы изменили\. Загрузите свежую версию/)).toBeTruthy()
    await user.click(reload)
    await vi.waitFor(() => expect(title.value).toBe(fresh.title))
    expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
    // Кнопка ушла вместе с плашкой: фокус — на заголовок страницы, а не на body
    await vi.waitFor(() => expect(document.activeElement).toBe(title))
  })

  it('пока возвращается версия, правки не принимаются, а кнопка истории доступна', async () => {
    const user = userEvent.setup()
    let finish = () => {}
    const restored = new Promise<void>((resolve) => {
      finish = resolve
    })
    const revision = {
      id: 'r0000000-0000-4000-8000-000000000001',
      version: 1,
      title: 'Первая версия',
      publishedAt: '2026-10-01T10:00:00.000Z',
      author: null,
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = String(url)
        if (init?.method === 'POST' && path.endsWith('/restore')) {
          await restored
          return Response.json({ ...published, title: 'Первая версия' })
        }
        if (path.endsWith('/revisions')) return Response.json([revision])
        if (path.endsWith(`/revisions/${revision.id}`)) {
          return Response.json({ ...revision, content: demoPage })
        }
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(<Editor site={site} page={published} />)
    const title = screen.getByLabelText('Заголовок страницы') as HTMLInputElement
    await user.click(screen.getAllByRole('button', { name: 'История' })[0] as HTMLElement)
    await user.click(await screen.findByRole('button', { name: /Версия 1/ }))
    const restore = screen.getByRole('button', { name: 'Вернуть в черновик' })
    await user.click(restore)
    expect(title.closest('[inert]')).toBeTruthy()
    expect(blockList().closest('[inert]')).toBeTruthy()
    expect(restore.closest('[inert]')).toBeNull()
    // Панель истории закрыли, не дождавшись: на её месте поля — они тоже закрыты
    await user.click(screen.getAllByRole('button', { name: 'История' })[0] as HTMLElement)
    expect(screen.getByRole('textbox', { name: 'Заголовок' }).closest('[inert]')).toBeTruthy()
    finish()
    await vi.waitFor(() => expect(title.value).toBe('Первая версия'))
    expect(document.querySelector('[inert]')).toBeNull()
  })

  it('подписывает тему: показана опубликованная, а правки темы — в разделе «Тема»', async () => {
    let unpublished = false
    let themeRequests = 0
    vi.stubGlobal('fetch', async (input: string | URL) =>
      new URL(input, window.location.origin).pathname === `/api/sites/${site.id}/theme`
        ? (themeRequests++,
          Response.json({
            draft: { ...defaultTheme, radius: 'large' },
            published: defaultTheme,
            unpublished,
            version: 'v1',
          }))
        : Response.json({ items: [], maxBytes: 1024 }),
    )
    const note = /Страница показана в опубликованной теме/
    await renderWithRouter(<Editor site={site} page={published} />)
    // Тема пришла и разобрана — только тогда отсутствие подписи что-то доказывает
    await vi.waitFor(() => expect(themeRequests).toBeGreaterThan(0))
    await act(async () => {})
    await act(async () => {})
    expect(screen.queryByText(note)).toBeNull()
    cleanup()

    // Черновик темы отличается от опубликованной
    unpublished = true
    await renderWithRouter(<Editor site={site} page={published} />)
    expect(await screen.findByText(note)).toBeTruthy()
    expect(screen.getByRole('link', { name: '«Тема»' }).getAttribute('href')).toBe('/theme')
  })

  it('администратор сайта и редактор публикуют сами: «Опубликовать» есть', async () => {
    for (const access of ['client', 'editor'] as const) {
      const { unmount } = await renderWithRouter(
        <Editor site={{ ...site, access }} page={published} />,
      )
      expect(screen.getByRole('button', { name: 'Сохранить' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Опубликовать' })).toBeTruthy()
      unmount()
    }
  })
})

describe('блоки', () => {
  it('скрывает и показывает блок, сохраняет флажок и содержимое обычным черновиком', async () => {
    const user = userEvent.setup()
    const bodies: { content: PageContent }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') {
          const body = JSON.parse(String(init.body))
          bodies.push(body)
          return Response.json({ ...published, draft: body.content })
        }
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(<Editor site={site} page={published} />)
    const original = demoPage.blocks[0]
    if (original?.type !== 'hero') throw new Error('В демо нет первого экрана')
    await user.click(screen.getByRole('button', { name: 'Скрыть на сайте' }))
    expect(within(blockList()).getByText('Скрыт на сайте')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Показать' })).toBeTruthy()
    expect((screen.getByLabelText('Заголовок', { exact: true }) as HTMLInputElement).value).toBe(
      original.props.title,
    )
    expect(status().textContent).toBe('Есть несохранённые правки')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await vi.waitFor(() => expect(status().textContent).toBe('Сохранено · правки не опубликованы'))
    expect(bodies[0]?.content.blocks[0]).toEqual({ ...original, hidden: true })
    expect(bodies[0]?.content.blocks.slice(1)).toEqual(demoPage.blocks.slice(1))
    await user.click(screen.getByRole('button', { name: 'Показать' }))
    expect(within(blockList()).queryByText('Скрыт на сайте')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await vi.waitFor(() => expect(bodies).toHaveLength(2))
    expect(bodies[1]?.content.blocks[0]).toEqual({ ...original, hidden: false })
  })
  it('предупреждает о выключенном кабинете для программы курса', async () => {
    const page = {
      ...published,
      draft: {
        blocks: [
          { id: 'programme', type: 'course-programme' as const, props: { courseSlug: 'english' } },
        ],
      },
    }
    await renderWithRouter(<Editor site={site} page={page} />)
    expect(screen.getByText('Кабинет недоступен. Блок скрыт на сайте.')).toBeTruthy()
    expect((screen.getByLabelText('Курс') as HTMLSelectElement).value).toBe('english')
  })
  it('«Добавить блок» — окно с каталогом: блок встаёт после выбранного и выбран', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    await user.click(within(blockList()).getByRole('button', { name: 'Добавить блок' }))
    const dialog = screen.getByRole('dialog', { name: 'Добавить блок' })
    // У каждого блока каталога — название и описание, у новых — пометка
    const option = within(dialog).getByRole('button', { name: /^Призыв к действию/ })
    expect(option.textContent).toContain('подтолкнуть к следующему шагу')
    expect(option.textContent).not.toContain('новый')
    expect(within(dialog).getByRole('button', { name: /^Цифры/ }).textContent).toContain('новый')
    expect(dialog.textContent).toContain('Блок встанет после')

    await user.click(option)
    const items = within(blockList()).getAllByRole('listitem')
    expect(items).toHaveLength(4)
    expect(items[1]?.textContent).toContain('Призыв к действиюГотовы начать?')
    expect(
      within(items[1] as HTMLElement)
        .getByRole('button', { name: /^Призыв к действию/ })
        .getAttribute('aria-current'),
    ).toBe('true')
    expect(screen.getByRole('heading', { level: 2, name: 'Призыв к действию' })).toBeTruthy()
  })

  it('ручки перетаскивания подписаны именем блока, а не одинаково', async () => {
    await renderWithRouter(<Editor site={site} page={published} />)
    const titles = demoPage.blocks
      .slice(0, 2)
      .map((block) => (block.props as { title: string }).title)
    for (const title of titles) {
      expect(
        within(blockList()).getByRole('button', { name: `Перетащить блок «${title}»` }),
      ).toBeTruthy()
    }
  })

  it('стрелки и удаление — только у выбранного блока', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    const [first, second] = within(blockList()).getAllByRole('listitem') as HTMLElement[]
    expect(
      within(first as HTMLElement).getByRole('button', { name: /^Удалить блок «/ }),
    ).toBeTruthy()
    expect(
      within(second as HTMLElement).queryByRole('button', { name: /^Удалить блок «/ }),
    ).toBeNull()
    await user.click(within(second as HTMLElement).getByRole('button', { name: /^Преимущества/ }))
    expect(
      within(second as HTMLElement).getByRole('button', { name: /^Удалить блок «/ }),
    ).toBeTruthy()
  })

  it(`на пределе ${PAGE_MAX_BLOCKS} блоков «Добавить блок» недоступна, но в фокусе и с пояснением`, async () => {
    const user = userEvent.setup()
    const hero = demoPage.blocks[0]
    if (!hero) throw new Error('В демо-странице нет блоков')
    const full: EditorPage = {
      ...published,
      draft: {
        blocks: Array.from({ length: PAGE_MAX_BLOCKS }, (_, index) => ({
          ...hero,
          id: `block-${index}`,
        })),
      },
    }
    await renderWithRouter(<Editor site={site} page={full} />)
    const add = within(blockList()).getByRole('button', { name: 'Добавить блок' })
    expect(add.getAttribute('aria-disabled')).toBe('true')
    // Не disabled: кнопка остаётся в порядке Tab, и диктор прочитает пояснение
    expect((add as HTMLButtonElement).disabled).toBe(false)
    const description = document.getElementById(add.getAttribute('aria-describedby') ?? '')
    expect(description?.textContent).toContain('больше не поместится')
    await user.click(add)
    expect(screen.queryByRole('dialog', { name: 'Добавить блок' })).toBeNull()
  })
})

describe('заголовок страницы', () => {
  it('h1 называет страницу по заголовку, а не путём «/» главной', async () => {
    await renderWithRouter(<Editor site={site} page={published} />)
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(h1.textContent).toBe(`Редактор страницы «${demoPageTitle}»`)
  })

  it('пустой заголовок — ошибка у поля и в описании, сохранить и опубликовать нельзя', async () => {
    const user = userEvent.setup()
    // Правки есть: иначе «Опубликовать» выключена и без ошибки
    await renderWithRouter(<Editor site={site} page={{ ...published, title: 'Новое' }} />)
    const input = screen.getByLabelText('Заголовок страницы')
    const save = screen.getByRole('button', { name: 'Сохранить' })
    const publish = screen.getByRole('button', { name: 'Опубликовать' })
    const off = (button: HTMLElement) =>
      (button as HTMLButtonElement).disabled || button.getAttribute('aria-disabled') === 'true'
    const message = 'Заголовок страницы: Поле не может быть пустым'

    await user.clear(input)
    // Текст ошибки виден и связан с полем: экранный диктор прочитает его вместе с подписью
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(descriptionOf(input)).toBe(message)
    expect(screen.getByText(message)).toBeTruthy()
    expect(off(save)).toBe(true)
    expect(off(publish)).toBe(true)

    await user.type(input, 'Лендинг')
    expect(input.getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByText(/Заголовок страницы: /)).toBeNull()
    expect(off(save)).toBe(false)

    // Одни пробелы — тоже пустой заголовок, как и в API
    await user.clear(input)
    await user.type(input, '   ')
    expect(descriptionOf(input)).toBe(message)
    expect(off(save)).toBe(true)
    expect(off(publish)).toBe(true)
  })

  it('поле похоже на текст, но видно, что его можно править: карандаш и подсказка', async () => {
    await renderWithRouter(<Editor site={site} page={published} />)
    const input = screen.getByLabelText('Заголовок страницы')
    expect(input.getAttribute('title')).toMatch(/изменить/)
    const pencil = input.nextElementSibling
    expect(pencil?.tagName.toLowerCase()).toBe('svg')
    expect(pencil?.getAttribute('aria-hidden')).toBe('true')
  })
})

describe('узкий экран', () => {
  it('«SEO» — своя вкладка, видна сразу; «Поля» закрывают панель SEO', async () => {
    narrow = true
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    const tabs = screen.getByRole('tablist', { name: 'Части редактора' })
    const seoTab = within(tabs).getByRole('tab', { name: /^SEO/ })
    expect(seoTab.getAttribute('aria-selected')).toBe('false')
    await user.click(seoTab)
    expect(seoTab.getAttribute('aria-selected')).toBe('true')
    const panel = document.getElementById(seoTab.getAttribute('aria-controls') ?? '')
    expect(panel?.hidden).toBe(false)
    expect(
      within(panel as HTMLElement).getByRole('complementary', { name: 'SEO страницы' }),
    ).toBeTruthy()
    // Повторный выбор вкладки не закрывает панель
    await user.click(seoTab)
    expect(seoTab.getAttribute('aria-selected')).toBe('true')
    await user.click(within(tabs).getByRole('tab', { name: 'Поля' }))
    expect(seoTab.getAttribute('aria-selected')).toBe('false')
    expect(screen.queryByRole('complementary', { name: 'SEO страницы' })).toBeNull()
  })

  it('колонки — вкладки; выбор блока открывает «Поля» и ставит фокус на вкладку', async () => {
    narrow = true
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    const tabs = screen.getByRole('tablist', { name: 'Части редактора' })
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Блоки', 'Предпросмотр', 'Поля', 'SEO · 2'])
    const fieldsTab = within(tabs).getByRole('tab', { name: 'Поля' })
    const fieldsPanel = document.getElementById(fieldsTab.getAttribute('aria-controls') ?? '')
    expect(fieldsPanel?.hidden).toBe(true)
    // На телефоне предпросмотр начинается с телефона, переключатель — над ним
    const previewTab = within(tabs).getByRole('tab', { name: 'Предпросмотр' })
    const preview = document.getElementById(previewTab.getAttribute('aria-controls') ?? '')
    if (!preview) throw new Error('Нет панели предпросмотра')
    expect(
      (within(preview).getByRole('radio', { hidden: true, name: 'Телефон' }) as HTMLInputElement)
        .checked,
    ).toBe(true)

    await user.click(within(blockList()).getByRole('button', { name: /^Преимущества/ }))
    expect(fieldsTab.getAttribute('aria-selected')).toBe('true')
    expect(fieldsPanel?.hidden).toBe(false)
    expect(document.activeElement).toBe(fieldsTab)
    expect(screen.getByRole('heading', { level: 2, name: 'Преимущества' })).toBeTruthy()

    // Переставить и удалить блок можно, не уходя со вкладки «Блоки»: действия у каждого блока
    await user.click(within(tabs).getByRole('tab', { name: 'Блоки' }))
    const items = within(blockList()).getAllByRole('listitem') as HTMLElement[]
    for (const item of items) {
      expect(within(item).getByRole('button', { name: /^Поднять блок «/ })).toBeTruthy()
      expect(within(item).getByRole('button', { name: /^Удалить блок «/ })).toBeTruthy()
    }
    const last = items.at(-1) as HTMLElement
    const lastName = within(last).getAllByRole('button')[1]?.textContent
    await user.click(within(last).getByRole('button', { name: /^Поднять блок «/ }))
    expect(within(tabs).getByRole('tab', { name: 'Блоки' }).getAttribute('aria-selected')).toBe(
      'true',
    )
    const moved = within(blockList()).getAllByRole('listitem').at(-2) as HTMLElement
    expect(within(moved).getAllByRole('button')[1]?.textContent).toBe(lastName)

    // Открытая история живёт во вкладке полей и называет её
    await user.click(screen.getByRole('button', { name: 'История' }))
    expect(fieldsTab.textContent).toBe('История')
  })

  it('aria-controls каждой вкладки ведёт на существующую панель — и после «SEO»', async () => {
    narrow = true
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    const tabs = () =>
      within(screen.getByRole('tablist', { name: 'Части редактора' })).getAllByRole('tab')
    expect(tabs()).toHaveLength(4)
    const dangling = () =>
      tabs()
        .map((tab) => tab.getAttribute('aria-controls') ?? '')
        .filter((id) => document.getElementById(id) === null)
    expect(dangling()).toEqual([])
    await user.click(screen.getByRole('tab', { name: /^SEO/ }))
    expect(dangling()).toEqual([])
  })

  it('на широком экране вкладок нет, переключатель ширины — в полосе', async () => {
    await renderWithRouter(<Editor site={site} page={published} />)
    expect(screen.queryByRole('tablist')).toBeNull()
    const banner = screen.getByRole('banner')
    await act(async () => {})
    expect(
      (within(banner).getByRole('radio', { name: 'Компьютер' }) as HTMLInputElement).checked,
    ).toBe(true)
  })
})

describe('панель публикации', () => {
  const rail = () => screen.getByRole('region', { name: 'Публикация' })
  // Текст шага так, как его слышит диктор: номер в кружке скрыт (aria-hidden), его даёт сам список
  const spoken = (element: Element | undefined) => {
    const copy = element?.cloneNode(true) as Element | undefined
    for (const hidden of copy?.querySelectorAll('[aria-hidden="true"]') ?? []) hidden.remove()
    return copy?.textContent
  }
  const currentStep = () =>
    spoken(
      within(rail())
        .getAllByRole('listitem')
        .find((item) => item.getAttribute('aria-current') === 'step'),
    )

  /** API, который сохраняет и публикует; publishFails — публикация отвечает ошибкой */
  function serverApi(publishFails = false) {
    let page = published
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        page = { ...page, title: body.title, draft: body.content }
        return Response.json(page)
      }
      if (init?.method === 'POST' && url.endsWith('/publish')) {
        if (publishFails) {
          const error = { code: 'build_running', message: 'Сборка уже идёт' }
          return Response.json({ error }, { status: 409 })
        }
        page = { ...page, publishedTitle: page.title, published: page.draft }
        return Response.json(page)
      }
      return Response.json({ items: [], maxBytes: 1024 })
    })
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  it('путь правки: на сайте → правки → черновик сохранён → на сайте', async () => {
    serverApi()
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    expect(currentStep()).toBe('На сайте, пройдено')
    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    expect(currentStep()).toBe('Правки')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await vi.waitFor(() => expect(currentStep()).toBe('Черновик сохранён'))
    expect(spoken(within(rail()).getAllByRole('listitem')[0])).toBe('Правки, пройдено')
    await user.click(screen.getByRole('button', { name: 'Опубликовать' }))
    await vi.waitFor(() =>
      expect(status().textContent).toBe('Опубликовано. Обнови сайт, чтобы увидеть'),
    )
    expect(currentStep()).toBe('На сайте, пройдено')
  })

  it('«Опубликовать» без правок недоступно, когда на сайте уже этот черновик', async () => {
    await renderWithRouter(<Editor site={site} page={published} />)
    expect(screen.getByRole('button', { name: 'Опубликовать' }).getAttribute('aria-disabled')).toBe(
      'true',
    )
    cleanup()
    await renderWithRouter(<Editor site={site} page={{ ...published, title: 'Новое название' }} />)
    expect(
      screen.getByRole('button', { name: 'Опубликовать' }).getAttribute('aria-disabled'),
    ).toBeNull()
  })

  it('«Открыть на сайте» ведёт на адрес страницы, у неопубликованной — ссылки нет', async () => {
    await renderWithRouter(
      <Editor site={site} page={{ ...published, slug: 'ceny', title: 'Цены' }} />,
    )
    const link = within(rail()).getByRole('link', { name: /Открыть на сайте/ })
    expect(link.getAttribute('href')).toBe('https://remont.example/ceny')
    expect(link.getAttribute('target')).toBe('_blank')
    cleanup()
    await renderWithRouter(
      <Editor
        site={site}
        page={{ ...published, published: null, publishedTitle: null, publishedAt: null }}
      />,
    )
    expect(within(rail()).queryByRole('link')).toBeNull()
  })

  it('ошибка публикации — предупреждение с текстом API; черновик остаётся сохранённым', async () => {
    serverApi(true)
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    await user.click(screen.getByRole('button', { name: 'Опубликовать' }))
    await vi.waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'Не удалось опубликовать: API ответил 409: Сборка уже идёт',
      ),
    )
    expect(status().textContent).toBe('Сохранено · правки не опубликованы')
    expect(currentStep()).toBe('Черновик сохранён')
  })
})

describe('панель «SEO»', () => {
  // Демо-главная: заголовок «Ремонт квартир под ключ» короче 30 символов, описания нет ни у
  // страницы, ни у сайта — два совета
  const seoButton = () => screen.getByRole('button', { name: /^SEO/ })
  const panel = () => screen.getByRole('complementary', { name: 'SEO страницы' })

  it('на среднем экране «SEO» и «История» — с подписями: «Сохранить» и «Опубликовать» внизу', async () => {
    medium = true
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('button', { name: 'История' }).textContent).toBe('История')
    expect(seoButton().textContent).toBe('SEO2: 2 совета')
    expect(within(banner).queryByRole('button', { name: 'Сохранить' })).toBeNull()
    await user.click(seoButton())
    expect(panel()).toBeTruthy()
  })

  it('советы — на кнопке до публикации и уходят, когда их выполнили', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    expect(seoButton().textContent).toBe('SEO2: 2 совета')
    await user.click(seoButton())
    const checks = within(panel()).getByRole('region', { name: 'Проверки' })
    expect(checks.textContent).toContain('Важно: Описания нет')
    expect(checks.textContent).toContain('Заголовок короткий: 23 символа')

    await user.click(within(panel()).getByLabelText('Описание'))
    await user.paste(
      'Ремонт квартир под ключ в Твери: смета за день, цена в договоре и гарантия 3 года',
    )
    expect(seoButton().textContent).toBe('SEO1: 1 совет')
    await user.type(
      within(panel()).getByLabelText('SEO-заголовок'),
      'Ремонт квартир под ключ в Твери — смета за день',
    )
    expect(seoButton().textContent).toBe('SEO')
    // Советы публиковать не мешают
    expect(
      screen.getByRole('button', { name: 'Опубликовать' }).getAttribute('aria-disabled'),
    ).toBeNull()
  })

  it('поля уходят в черновик полем seo, пустые — не уходят вовсе', async () => {
    const user = userEvent.setup()
    const bodies: { title: string; content: PageContent }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') {
          const body = JSON.parse(String(init.body))
          bodies.push(body)
          return Response.json({ ...published, title: body.title, draft: body.content })
        }
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(<Editor site={site} page={published} />)
    const toggle = seoButton()
    await user.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')

    // Открыли и закрыли флажок — правок нет: пустое seo не считается изменением
    const noindex = within(panel()).getByLabelText('Скрыть страницу от поисковиков')
    await user.click(noindex)
    expect(status().textContent).toBe('Есть несохранённые правки')
    await user.click(noindex)
    expect(status().textContent).toBe('Опубликовано')
    await user.type(within(panel()).getByLabelText('SEO-заголовок'), '   ')
    expect(status().textContent).toBe('Опубликовано')

    await user.type(within(panel()).getByLabelText('SEO-заголовок'), 'Ремонт в Твери')
    await user.type(within(panel()).getByLabelText('Описание'), 'Ремонт квартир под ключ в Твери')
    await user.type(within(panel()).getByLabelText('Канонический адрес (canonical)'), '/akciya/')
    await user.click(noindex)
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await vi.waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]?.content.seo).toEqual({
      title: 'Ремонт в Твери',
      description: 'Ремонт квартир под ключ в Твери',
      canonical: '/akciya/',
      noindex: true,
    })
    expect(bodies[0]?.content.blocks).toHaveLength(demoPage.blocks.length)
  })

  it('сниппет: SEO-заголовок целиком, у Google — название сайта сверху', async () => {
    const user = userEvent.setup()
    await renderWithRouter(
      <Editor
        site={{ ...site, seo: { ...site.seo, titleTemplate: '%s — Ремонт у Ивана' } }}
        page={{ ...published, slug: 'ceny', title: 'Цены' }}
      />,
    )
    await user.click(seoButton())
    const title = within(panel()).getByLabelText('SEO-заголовок') as HTMLInputElement
    expect(title.placeholder).toBe('Цены — Ремонт у Ивана')
    expect(
      within(panel()).getByText('Примерно так — в Яндексе').parentElement?.textContent,
    ).toContain('Цены — Ремонт у Ивана')
    await user.type(title, 'Цены на ремонт квартир')
    await user.click(within(panel()).getByRole('radio', { name: 'Google' }))
    const google = within(panel()).getByText('Примерно так — в Google').parentElement
    expect(google?.textContent).toContain('Ремонт у Ивана')
    expect(google?.textContent).toContain('remont.example › ceny')
    expect(google?.textContent).toContain('Цены на ремонт квартир')
    expect(google?.textContent).not.toContain('Цены на ремонт квартир — Ремонт у Ивана')
  })

  it('кривой canonical — сохранить нельзя, ошибка видна и при закрытой панели', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    await user.click(seoButton())
    await user.type(
      within(panel()).getByLabelText('Канонический адрес (canonical)'),
      '//evil.example',
    )
    expect(screen.getByRole('button', { name: 'Сохранить' }).getAttribute('aria-disabled')).toBe(
      'true',
    )
    await user.click(seoButton())
    expect(screen.getByText(/SEO страницы, канонический адрес: Путь на этом сайте/)).toBeTruthy()
  })

  it('описание длиннее предела — сохранить нельзя', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    await user.click(seoButton())
    await user.click(within(panel()).getByLabelText('Описание'))
    await user.paste('а'.repeat(301))
    expect(screen.getByRole('button', { name: 'Сохранить' }).getAttribute('aria-disabled')).toBe(
      'true',
    )
  })

  it('без своей картинки и картинки сайта — карточка из заголовка от API', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} />)
    await user.click(seoButton())
    const card = await within(panel()).findByRole('img', { name: /^Карточка из заголовка/ })
    expect(card.getAttribute('src')).toBe(
      `/api/sites/${site.id}/og-card?title=${encodeURIComponent(demoPageTitle)}`,
    )
    expect(panel().textContent).toContain('карточка из заголовка')
  })

  it('у страницы 404 нет индексации: она скрыта всегда', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={{ ...published, slug: '404' }} />)
    await user.click(seoButton())
    expect(screen.getByText('Служебная страница 404')).toBeTruthy()
    expect(screen.queryByLabelText('Скрыть страницу от поисковиков')).toBeNull()
    expect(screen.queryByLabelText('Канонический адрес (canonical)')).toBeNull()
    // Карточку из заголовка сайт странице 404 не ставит — и превью её не обещает
    expect(within(panel()).queryByRole('img', { name: /^Карточка из заголовка/ })).toBeNull()
    expect(panel().textContent).toContain('у страницы 404 карточки из заголовка нет')
    expect(panel().textContent).toContain('Без картинки')
  })
})

describe('конфликт версий: правки человека не пропадают', () => {
  const draftChanged = (message: string) =>
    Response.json({ error: { code: 'draft_changed', message, issues: [] } }, { status: 409 })

  it('«Сохранить мои правки поверх» после подтверждения сохраняет со свежей версией', async () => {
    const user = userEvent.setup()
    const fresh = { ...published, title: 'Правка коллеги', updatedAt: '2026-10-14T09:00:00.000Z' }
    const puts: Record<string, unknown>[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') {
          const body = JSON.parse(String(init.body))
          puts.push(body)
          if (body.updatedAt !== fresh.updatedAt) return draftChanged('Черновик страницы изменили')
          return Response.json({ ...fresh, title: body.title, draft: body.content })
        }
        if (String(url).endsWith('/pages/index')) return Response.json(fresh)
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(<Editor site={site} page={published} />)
    const title = screen.getByLabelText('Заголовок страницы') as HTMLInputElement
    await user.type(title, '!')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await user.click(await screen.findByRole('button', { name: 'Сохранить мои правки поверх' }))
    await user.click(await screen.findByRole('button', { name: 'Сохранить поверх' }))
    await vi.waitFor(() => expect(puts).toHaveLength(2))
    // Свои правки — со свежей версией, а не без неё: третья правка снова дала бы 409
    expect(puts[1]).toMatchObject({ title: `${demoPageTitle}!`, updatedAt: fresh.updatedAt })
    expect(title.value).toBe(`${demoPageTitle}!`)
    expect(screen.queryByRole('button', { name: 'Сохранить мои правки поверх' })).toBeNull()
  })

  it('адрес страницы заняла другая: поверх неё не сохранить, только новой страницей', async () => {
    const user = userEvent.setup()
    const other = { ...published, id: crypto.randomUUID(), title: 'Статья' }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') return draftChanged('Черновик страницы изменили')
        if (String(url).endsWith('/pages/index')) return Response.json(other)
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(<Editor site={site} page={published} />)
    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await screen.findByRole('button', { name: 'Сохранить как новую страницу' })
    expect(screen.queryByRole('button', { name: 'Сохранить мои правки поверх' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
  })

  it('страницу удалили вместе с разделом: копия встаёт на верхний уровень', async () => {
    const user = userEvent.setup()
    const slugs: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const { pathname } = new URL(String(url), window.location.origin)
        const method = init?.method ?? 'GET'
        if (method === 'POST' && pathname.endsWith('/pages')) {
          const { slug } = JSON.parse(String(init?.body))
          slugs.push(slug)
          return Response.json({ ...published, slug }, { status: 201 })
        }
        if (method === 'PUT' && pathname.endsWith('/pages/o-studii%2Fvakansii')) {
          return draftChanged('Страницу удалили, пока она была открыта')
        }
        if (method === 'PUT') return Response.json({ ...published, slug: 'vakansii-kopiya' })
        if (pathname.includes('/pages/')) {
          return Response.json({ error: { code: 'not_found', message: 'Нет' } }, { status: 404 })
        }
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    const { router } = await renderWithRouter(
      <Editor site={site} page={{ ...published, slug: 'o-studii/vakansii' }} />,
    )
    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await user.click(await screen.findByRole('button', { name: 'Сохранить как новую страницу' }))
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/pages/vakansii-kopiya'))
    expect(slugs).toEqual(['vakansii-kopiya'])
  })

  it('«Раздел и адрес» — в панели SEO: не у главной и не при несохранённых правках', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={published} addressChanged />)
    expect(screen.queryByRole('button', { name: 'Раздел и адрес' })).toBeNull()
    cleanup()

    await renderWithRouter(
      <Editor site={site} page={{ ...published, slug: 'o-studii/vakansii' }} addressChanged />,
    )
    // Редактор открыт сразу после смены адреса: панель на месте, фокус — на той же кнопке
    const button = screen.getByRole('button', { name: 'Раздел и адрес' })
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute('aria-disabled')).toBeNull()
    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText(/Сначала сохраните правки/)).toBeTruthy()
    await user.click(button)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('«Раздел и адрес»: список страниц не загрузился — повторное нажатие загружает его снова', async () => {
    const user = userEvent.setup()
    let down = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (new URL(url, window.location.origin).pathname.endsWith('/pages')) {
          return down
            ? Response.json({ error: { code: 'internal', message: 'Сбой' } }, { status: 500 })
            : Response.json([
                { ...published, slug: 'o-studii', title: 'О студии' },
                { ...published, slug: 'o-studii/vakansii', title: 'Вакансии' },
              ])
        }
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(
      <Editor site={site} page={{ ...published, slug: 'o-studii/vakansii' }} addressChanged />,
    )
    const button = screen.getByRole('button', { name: 'Раздел и адрес' })
    await user.click(button)
    await screen.findByText(/Не удалось загрузить страницы/)
    expect(screen.queryByRole('dialog')).toBeNull()
    down = false
    await user.click(button)
    expect(await screen.findByRole('dialog', { name: /Раздел и адрес/ })).toBeTruthy()
    expect(screen.queryByText(/Не удалось загрузить страницы/)).toBeNull()
  })

  it('«Раздел и адрес»: пока грузился список, начали править — окно не открывается', async () => {
    const user = userEvent.setup()
    let answer = () => {}
    const listed = new Promise<void>((resolve) => {
      answer = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (new URL(url, window.location.origin).pathname.endsWith('/pages')) {
          await listed
          return Response.json([{ ...published, slug: 'vakansii', title: 'Вакансии' }])
        }
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(
      <Editor site={site} page={{ ...published, slug: 'vakansii' }} addressChanged />,
    )
    const button = screen.getByRole('button', { name: 'Раздел и адрес' })
    await user.click(button)
    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    answer()
    await vi.waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('страницу удалили: только «Сохранить как новую страницу», правки уходят в копию', async () => {
    const user = userEvent.setup()
    const requests: { method: string; url: string; body?: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        const body = init?.body ? JSON.parse(String(init.body)) : undefined
        requests.push({ method, url: String(url), body })
        if (method === 'PUT' && String(url).endsWith('/pages/index')) {
          return draftChanged('Страницу удалили, пока она была открыта')
        }
        if (method === 'GET' && String(url).endsWith('/pages/index')) {
          return Response.json({ error: { code: 'not_found', message: 'Нет' } }, { status: 404 })
        }
        if (method === 'POST' && String(url).endsWith('/pages')) {
          return Response.json(
            { ...published, slug: body.slug, title: body.title, updatedAt: '2026-10-15T00:00:00Z' },
            { status: 201 },
          )
        }
        if (method === 'PUT') return Response.json({ ...published, slug: 'index-kopiya' })
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    const { router } = await renderWithRouter(<Editor site={site} page={published} />)
    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    const saveAsNew = await screen.findByRole('button', { name: 'Сохранить как новую страницу' })
    // Загружать нечего и сохранять поверх некуда: страницы больше нет
    expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Сохранить мои правки поверх' })).toBeNull()
    await user.click(saveAsNew)
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/pages/index-kopiya'))
    const created = requests.find((request) => request.method === 'POST')
    expect(created?.body).toMatchObject({ slug: 'index-kopiya', title: `${demoPageTitle}!` })
    const copy = requests.find(
      (request) => request.method === 'PUT' && request.url.endsWith('/pages/index-kopiya'),
    )
    expect(copy?.body).toMatchObject({
      title: `${demoPageTitle}!`,
      updatedAt: '2026-10-15T00:00:00Z',
    })
  })

  it.each(['копия', 'перенос'])(
    '%s: ответ после ухода оставляет открытой новую форму',
    async (action) => {
      const user = userEvent.setup()
      const pending = Promise.withResolvers<Response>()
      const started = vi.fn()
      const page = { ...published, slug: 'sale' }
      const moves = [{ from: 'sale', to: 'offers', title: page.title, published: true }]
      vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
        const path = new URL(input, window.location.origin).pathname
        if (path.endsWith('/pages/sale'))
          return init?.method === 'PUT'
            ? draftChanged('Черновик страницы изменили')
            : Response.json(page)
        if (path.endsWith('/pages'))
          return init?.method === 'POST'
            ? Response.json({ ...page, slug: 'sale-kopiya' }, { status: 201 })
            : Response.json([page])
        if (path.endsWith('/move') && init?.method !== 'POST')
          return Response.json({ moves, planVersion: 'plan-1' })
        if (path.endsWith('/move') || path.endsWith('/sale-kopiya')) {
          started()
          return pending.promise
        }
        return Response.json({ items: [], maxBytes: 1024 })
      })
      function Screen() {
        const path = useRouterState({ select: (state) => state.location.pathname })
        return path === '/pages/sale' ? (
          <Editor site={site} page={page} addressChanged />
        ) : (
          <input key={path} aria-label="Телефон" />
        )
      }
      const { router, queryClient } = await renderWithRouter(<Screen />, '/pages/sale')
      if (action === 'копия') {
        await user.type(screen.getByLabelText('Заголовок страницы'), '!')
        await user.click(screen.getByRole('button', { name: 'Сохранить' }))
        await user.click(
          await screen.findByRole('button', { name: 'Сохранить как новую страницу' }),
        )
      } else {
        await user.click(screen.getByRole('button', { name: 'Раздел и адрес' }))
        const dialog = within(await screen.findByRole('dialog'))
        await user.clear(dialog.getByLabelText('Адрес'))
        await user.type(dialog.getByLabelText('Адрес'), 'offers{Enter}')
      }
      await vi.waitFor(() => expect(started).toHaveBeenCalled())
      await act(() =>
        router.navigate({ to: '/pages/$slug', params: { slug: 'contacts' }, ignoreBlocker: true }),
      )
      await user.type(await screen.findByLabelText('Телефон'), '123')
      const refresh = vi.spyOn(queryClient, 'invalidateQueries')
      await act(async () => pending.resolve(Response.json({ page, moves })))
      await vi.waitFor(() => expect(refresh).toHaveBeenCalled())
      expect(router.state.location.pathname).toBe('/pages/contacts')
      expect(screen.getByDisplayValue('123')).toBeTruthy()
    },
  )

  it('пока правки уходят в новую страницу, форма новых не принимает; сбой — снова открыта', async () => {
    const user = userEvent.setup()
    let fail = () => {}
    const failed = new Promise<void>((resolve) => {
      fail = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') return draftChanged('Черновик страницы изменили')
        if (init?.method === 'POST') {
          await failed
          return Response.json(
            { error: { code: 'internal', message: 'Сервер не ответил', issues: [] } },
            { status: 500 },
          )
        }
        if (String(url).endsWith('/pages/index')) return Response.json(published)
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    await renderWithRouter(<Editor site={site} page={published} />)
    const title = screen.getByLabelText('Заголовок страницы')
    await user.type(title, '!')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await user.click(await screen.findByRole('button', { name: 'Сохранить как новую страницу' }))
    expect(title.closest('[inert]')).toBeTruthy()
    expect(blockList().closest('[inert]')).toBeTruthy()
    fail()
    expect(await screen.findByText(/Не удалось сохранить как новую страницу/)).toBeTruthy()
    await vi.waitFor(() => expect(title.closest('[inert]')).toBeNull())
  })

  /** Копия создалась, а ответ на запись правок в неё не пришёл. later — что в ней к повтору */
  async function retryCopy(later: (sent: { title: string; content: unknown }) => object) {
    const user = userEvent.setup()
    const requests: { method: string; url: string; body?: Record<string, unknown> }[] = []
    const id = '20000000-0000-4000-8000-000000000001'
    let sent: { title: string; content: unknown } | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        const body = init?.body ? JSON.parse(String(init.body)) : undefined
        requests.push({ method, url: String(url), body })
        if (String(url).endsWith('/pages/index')) {
          if (method === 'PUT') return draftChanged('Страницу удалили, пока она была открыта')
          return Response.json({ error: { code: 'not_found', message: 'Нет' } }, { status: 404 })
        }
        if (method === 'POST' && String(url).endsWith('/pages')) {
          if (sent && body.slug === 'index-kopiya') {
            const issues = [{ path: 'slug', message: 'Адрес занят' }]
            return Response.json(
              { error: { code: 'conflict', message: 'Адрес занят', issues } },
              { status: 409 },
            )
          }
          return Response.json(
            { ...published, id, slug: body.slug, updatedAt: '2026-10-15T00:00:00Z' },
            { status: 201 },
          )
        }
        if (String(url).endsWith('/pages/index-kopiya')) {
          if (method === 'GET' && sent) {
            return Response.json({ ...published, id, slug: 'index-kopiya', ...later(sent) })
          }
          if (!sent) {
            sent = body
            return Response.json(
              { error: { code: 'internal', message: 'Сервер не ответил' } },
              { status: 500 },
            )
          }
        }
        if (method === 'PUT') return Response.json(published)
        return Response.json({ items: [], maxBytes: 1024 })
      }),
    )
    const { router } = await renderWithRouter(<Editor site={site} page={published} />)
    await user.type(screen.getByLabelText('Заголовок страницы'), '!')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await user.click(await screen.findByRole('button', { name: 'Сохранить как новую страницу' }))
    expect(await screen.findByText(/Не удалось сохранить как новую страницу/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Сохранить как новую страницу' }))
    await vi.waitFor(() => expect(router.state.location.pathname).not.toBe('/'))
    return {
      pathname: router.state.location.pathname,
      writes: requests
        .filter(({ method, url }) => method === 'PUT' && url.includes('/pages/index-kopiya'))
        .map(({ url, body }) => [url.split('/').at(-1), body?.updatedAt]),
    }
  }

  it.each([
    ['запись не дошла', () => ({ updatedAt: '2026-10-15T00:00:00Z' }), '2026-10-15T00:00:00Z'],
    [
      'запись дошла, а ответ нет',
      ({ title, content }: { title: string; content: unknown }) => ({
        title,
        draft: content,
        updatedAt: '2026-10-15T00:00:01Z',
      }),
      '2026-10-15T00:00:01Z',
    ],
  ])('копия создана, %s: повтор пишет в ту же копию', async (_, later, version) => {
    const { pathname, writes } = await retryCopy(later)
    expect(pathname).toBe('/pages/index-kopiya')
    expect(writes).toEqual([
      ['index-kopiya', '2026-10-15T00:00:00Z'],
      ['index-kopiya', version],
    ])
  })

  it('копию к повтору уже правит другой человек: его правки целы, создаётся ещё одна', async () => {
    const { pathname, writes } = await retryCopy(() => ({
      title: 'Чужая правка',
      updatedAt: '2026-10-15T00:00:02Z',
    }))
    expect(pathname).toBe('/pages/index-kopiya-2')
    expect(writes.map(([slug]) => slug)).toEqual(['index-kopiya', 'index-kopiya-2'])
  })
})
