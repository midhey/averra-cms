import { afterAll, describe, expect, it } from 'vitest'
import { withoutQueryString } from './app'
import { createTestApi } from './testing'

const { app, close, loginAs } = await createTestApi()
const owner = await loginAs('owner')

afterAll(close)

describe('health', () => {
  it('отвечает без входа, что API живо', async () => {
    const res = await app.request('/api/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok' })
  })

  it('видит базу без входа', async () => {
    const res = await app.request('/api/health/ready')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok', db: 'up' })
  })

  it('на неизвестный адрес отвечает 404 в едином формате ошибок', async () => {
    const res = await app.request('/api/nope', { headers: owner.headers })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: { code: 'not_found', message: 'Не найдено' } })
  })

  it('без входа не выдаёт даже, есть ли такой маршрут', async () => {
    const res = await app.request('/api/nope')
    expect(res.status).toBe(401)
  })
})

describe('журнал запросов', () => {
  it('пишет путь без строки запроса: почта из поиска в журнал не попадает', async () => {
    const lines: string[] = []
    const api = await createTestApi({ log: (line) => lines.push(line) })
    try {
      const { headers } = await api.loginAs('owner')
      const res = await api.app.request(
        `/api/sites/${api.demoSiteId}/leads?q=${encodeURIComponent('anna@example.ru')}`,
        { headers },
      )
      expect(res.status).toBeLessThan(500)
      const logged = lines.filter((line) => line.includes(`/api/sites/${api.demoSiteId}/leads`))
      expect(logged.length).toBeGreaterThan(0)
      expect(lines.join('\n')).not.toContain('anna')
      expect(logged.every((line) => !line.includes('?'))).toBe(true)
    } finally {
      await api.close()
    }
  })

  it('убирает строку запроса и у входящей, и у ответной строки', () => {
    expect(withoutQueryString('<-- GET /api/learn/students?q=anna%40example.ru&limit=5')).toBe(
      '<-- GET /api/learn/students',
    )
    expect(withoutQueryString('--> GET /api/leads?q=Анна 200 12ms')).toBe(
      '--> GET /api/leads 200 12ms',
    )
    expect(withoutQueryString('--> GET /api/health 200 1ms')).toBe('--> GET /api/health 200 1ms')
  })
})
