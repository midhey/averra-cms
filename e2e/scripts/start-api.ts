import { createServer } from 'node:http'
import { fakePaymentProvider } from '../../apps/api/src/payments/testing/fake-provider'
import { ports, urls } from '../urls'

// Сид Learn — в том же процессе и строго до API: оба открывают одну папку PGlite. Статический импорт
// тут не годится: верхний await модуля сида не задерживает соседние импорты, и API открыл бы базу
// раньше, чем сид её закроет. Отдельный запуск через pnpm и tsx стоил лишние секунды на подъём e2e
await import('./seed-learn')
const { serveApi } = await import('../../apps/api/src/index')

const fake = fakePaymentProvider(`http://127.0.0.1:${ports.checkout}/`)
createServer(async (request, response) => {
  const path = /^\/([a-f0-9-]{36})(?:\/(succeeded|canceled))?$/.exec(request.url ?? '')
  const id = path?.[1]
  if (request.method !== 'GET' || !id) {
    response.writeHead(404).end()
    return
  }
  try {
    const returnUrl = fake.returnUrl(id)
    const state = path?.[2]
    if (state === 'succeeded' || state === 'canceled') {
      fake.setPayment(id, { status: state, method: 'bank_card' })
      const notification = await fetch(`${urls.api}/api/learn/app/payments/notify/yookassa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: `payment.${state}`, object: { id } }),
      })
      response.writeHead(notification.ok ? 303 : 500, { Location: returnUrl }).end()
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html>
      <html lang="ru"><meta charset="utf-8"><title>Тестовый магазин</title><main>
      <h1>Тестовый магазин</h1><a href="/${id}/succeeded">Подтвердить оплату</a>
      <a href="/${id}/canceled">Отменить платёж</a></main></html>`)
  } catch {
    response.writeHead(404).end()
  }
}).listen(ports.checkout, '127.0.0.1')

serveApi(fake.provider)
