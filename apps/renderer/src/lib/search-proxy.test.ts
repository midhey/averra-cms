import { afterEach, describe, expect, it, vi } from 'vitest'
import { searchBypass } from './search-proxy'

const bypass = searchBypass((path) => new URL(`/api${path}`, 'http://api.test'))

async function open(answer: () => Promise<Response>) {
  const request = vi.fn(answer)
  vi.stubGlobal('fetch', request)
  const response = { writeHead: vi.fn(), end: vi.fn() }
  const path = await bypass({ url: '/search?q=ремонт' }, response as never)
  const [status, headers] = response.writeHead.mock.calls[0] ?? []
  return { path, status, headers, body: response.end.mock.calls[0]?.[0], request }
}
afterEach(() => vi.unstubAllGlobals())

describe('поиск в dev', () => {
  it('ответ API доходит со своими заголовками и за один запрос', async () => {
    const { status, headers, body, request } = await open(async () =>
      Response.json(null, {
        status: 429,
        headers: {
          'content-security-policy': "default-src 'self'",
          'x-robots-tag': 'noindex',
          'retry-after': '30',
          'content-encoding': 'gzip',
        },
      }),
    )
    expect(request).toHaveBeenCalledOnce()
    expect(status).toBe(429)
    expect(headers).toMatchObject({
      'content-security-policy': "default-src 'self'",
      'x-robots-tag': 'noindex',
      'retry-after': '30',
    })
    // Тело уже распаковано
    expect(headers).not.toHaveProperty('content-encoding')
    expect(body).toBe('null')
  })

  it('поиск выключен — адрес достаётся странице сайта, API не запущен — прокси', async () => {
    const off = await open(async () => new Response(null, { status: 404 }))
    expect([off.path, off.status]).toEqual(['/search?q=ремонт', undefined])
    const down = await open(() => Promise.reject(new Error('ECONNREFUSED')))
    expect([down.path, down.status]).toEqual([undefined, undefined])
  })
})
