import type { IncomingMessage, ServerResponse } from 'node:http'

// Fetch уже распаковал ответ и снял разбивку на части: эти заголовки описывали бы не то, что уходит
const TRANSPORT = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection'])

/**
 * Поиск выключен — по /search открывается обычная страница сайта, если она есть. На сервере это
 * решает Caddy по файлу рамки, а в dev — ответ API: рамки нет — 404. Ответ отдаём этот же, со всеми
 * его заголовками (CSP, noindex, Retry-After): второй запрос через прокси тратил бы лимит поиска
 * вдвое быстрее
 */
export const searchBypass =
  (toUrl: (path: string) => URL) =>
  async (
    request: Pick<IncomingMessage, 'url'>,
    response: Pick<ServerResponse, 'writeHead' | 'end'>,
  ) => {
    const path = request.url ?? '/'
    const answer = await fetch(toUrl(path)).catch(() => undefined)
    // API не запущен: об этом скажет сам прокси
    if (!answer) return undefined
    if (answer.status !== 404) {
      const headers = [...answer.headers].filter(([name]) => !TRANSPORT.has(name))
      response.writeHead(answer.status, Object.fromEntries(headers))
      response.end(await answer.text())
    }
    return path
  }
