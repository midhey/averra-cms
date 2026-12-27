import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'
import { SEARCH_FRAME_PATH, SEARCH_SLUG, SITE_CSP_FILE } from '@averra/schema'
import { urls } from '../urls'

// Собранный сайт из папки релиза (PUBLISH_DIR) — как его отдал бы Caddy: тесты сайта смотрят
// ровно то, что ушло бы посетителю. CSP — из _averra/csp.txt релиза на каждый ответ, как
// плейсхолдер {file.…} в deploy/Caddyfile: скрипты сайта проверяются под той же политикой

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  // Картинки и шрифты — с настоящим типом, как у Caddy: SVG с application/octet-stream Chrome в
  // <img> не покажет, и тест логотипа прошёл бы по рамке пустой картинки
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

/** Заявка с формы — в API, как её передал бы Caddy: на собранном сайте адрес формы свой, без домена */
async function sendForm(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const headers = Object.fromEntries(
    ['accept', 'content-type', 'origin', 'referer', 'x-forwarded-for'].flatMap((name) => {
      const value = req.headers[name]
      return typeof value === 'string' ? [[name, value]] : []
    }),
  )
  const answer = await fetch(`${urls.api}${req.url}`, {
    method: 'POST',
    headers,
    body: Buffer.concat(chunks),
    redirect: 'manual',
  })
  const location = answer.headers.get('location')
  res.writeHead(answer.status, {
    'content-type': answer.headers.get('content-type') ?? 'text/html; charset=utf-8',
    ...(location && { location }),
  })
  res.end(Buffer.from(await answer.arrayBuffer()))
}

/** Поиск — в API, если в релизе есть его рамка: так же решает Caddy */
async function sendSearch(search: string, res: ServerResponse) {
  const answer = await fetch(`${urls.api}/api/search${search}`)
  res.writeHead(answer.status, Object.fromEntries(answer.headers))
  res.end(Buffer.from(await answer.arrayBuffer()))
}

/** Статический сервер папки релиза: /адрес → адрес/index.html, нет файла — 404.html */
export async function serveRelease(root: string) {
  const fileFor = async (path: string) => {
    const clean = normalize(decodeURIComponent(path)).replace(/^([/\\])+/, '')
    for (const candidate of [clean, join(clean, 'index.html')]) {
      const file = join(root, candidate)
      if (!file.startsWith(root)) return undefined
      if (existsSync(file) && (await stat(file)).isFile()) return file
    }
    return undefined
  }
  const server: Server = createServer((req, res) => {
    void (async () => {
      const { pathname: path, search } = new URL(req.url ?? '/', 'http://localhost')
      if (req.method === 'POST' && path.startsWith('/api/forms/')) return sendForm(req, res)
      if (path === `/${SEARCH_SLUG}` && existsSync(join(root, SEARCH_FRAME_PATH, 'index.html'))) {
        return sendSearch(search, res)
      }
      const file = await fileFor(path)
      const status = file ? 200 : 404
      const body = await readFile(file ?? join(root, '404.html'))
      const cspFile = join(root, SITE_CSP_FILE)
      // Caddy срезает перевод строки в конце файла — здесь так же
      const csp = existsSync(cspFile) ? (await readFile(cspFile, 'utf8')).trim() : ''
      res.writeHead(status, {
        // Без файла отдаётся 404.html: extname('.html') пуст, и браузер скачал бы страницу
        'content-type': types[extname(file ?? '404.html')] ?? 'application/octet-stream',
        ...(csp && { 'content-security-policy': csp }),
      })
      res.end(body)
    })().catch(() => {
      res.writeHead(500)
      res.end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() }
}
