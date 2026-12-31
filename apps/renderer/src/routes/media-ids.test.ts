import { readSiteSettings } from '@averra/schema'
import { defaultTheme } from '@averra/tokens'
import { expect, it, vi } from 'vitest'
import { loadSnapshot } from '../lib/snapshot'
import { GET } from './media-ids'

vi.mock('../lib/snapshot', () => ({ loadSnapshot: vi.fn() }))

it('план релиза сохраняет адрес, заголовок и оформление своего снимка', async () => {
  const before = {
    slug: 'uslugi/remont',
    title: 'Ремонт',
    icon: '11111111-1111-4111-8111-111111111111',
    background: '#ffffff',
  }
  const after = {
    slug: 'catalog/remont',
    title: 'Работы',
    icon: '22222222-2222-4222-8222-222222222222',
    background: '#121212',
  }
  const snapshot = ({ slug, title, icon, background }: typeof before) => ({
    site: {
      name: 'Студия',
      url: 'https://example.ru',
      settings: readSiteSettings({ icon }),
      theme: { ...defaultTheme, colors: { ...defaultTheme.colors, background } },
    },
    allPages: [{ slug, title, content: { blocks: [] } }],
    media: { [icon]: {} },
  })
  let current = snapshot(before)
  vi.mocked(loadSnapshot).mockImplementation(async () => {
    const loaded = current
    current = snapshot(after)
    return loaded as unknown as Awaited<ReturnType<typeof loadSnapshot>>
  })
  for (const { slug, title, icon, background } of [before, after]) {
    const res = await GET({} as Parameters<typeof GET>[0])
    expect(await res.json()).toMatchObject({
      ids: [icon],
      icon: { mediaId: icon, background },
      cards: [{ slug, card: { title, colors: { background } } }],
    })
  }
})
