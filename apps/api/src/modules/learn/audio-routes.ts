import {
  LearnAudioComputerParams,
  LearnAudioPair,
  LearnAudioQueueQuery,
  LearnAudioSettings,
  LearnAudioSiteKeyParams,
  LearnSiteParams,
  learnAudioLimits,
} from '@averra/schema'
import { getIP } from 'better-auth/api'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Auth } from '../../auth/auth'
import { type AuthEnv, forbidden, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { conflict } from '../../errors'
import { createRateLimiter } from '../../rate-limit'
import { validate, validationError } from '../../validate'
import { tokensRepo } from '../tokens/repo'
import { inspectLearnAudio } from './audio-format'
import { learnAudioPairing } from './audio-pairing'
import type { LearnAudioRepo } from './audio-repo'

const tooLarge = (message: string) => ({ error: { code: 'too_large', message } })

async function uploadBytes(request: Request) {
  const max = learnAudioLimits.bytes
  if (Number(request.headers.get('content-length')) > max) return undefined
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > max) {
        await reader.cancel().catch(() => {})
        return undefined
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

export function learnAudioSiteRoutes(
  db: Db,
  audio: LearnAudioRepo,
  log: (message: string) => void,
) {
  const pairing = learnAudioPairing(db)
  const tokens = tokensRepo(db)
  const status = requireSite(db, 'learn.audio.status')
  const manage = requireSite(db, 'learn.manage')
  const computer = requireSite(db, 'learn.audio')
  return new Hono<AuthEnv>()
    .get('/', validate('param', LearnSiteParams), status, async (c) => {
      const { siteId } = c.req.valid('param')
      c.header('Cache-Control', 'private, no-store')
      const data = await audio.status(siteId, c.var.actor.kind === 'user')
      return data ? c.json(data, 200) : c.json(notFound('Сайт не найден'), 404)
    })
    .put(
      '/settings',
      validate('param', LearnSiteParams),
      manage,
      validate('json', LearnAudioSettings),
      async (c) => {
        const saved = await audio.saveSettings(c.req.valid('param').siteId, c.req.valid('json'))
        return saved ? c.json(saved, 200) : c.json(notFound('Сайт не найден'), 404)
      },
    )
    .post('/pairing', validate('param', LearnSiteParams), manage, async (c) => {
      if (c.var.actor.kind !== 'user') return c.json(forbidden('Войдите в админку'), 403)
      c.header('Cache-Control', 'no-store')
      return c.json(await pairing.issue(c.req.valid('param').siteId, c.var.actor.user.id), 201)
    })
    .get('/computers', validate('param', LearnSiteParams), manage, async (c) => {
      c.header('Cache-Control', 'private, no-store')
      return c.json(await tokens.listAudioComputers(c.req.valid('param').siteId), 200)
    })
    .delete(
      '/computers/:tokenId',
      validate('param', LearnAudioComputerParams),
      manage,
      async (c) => {
        const { siteId, tokenId } = c.req.valid('param')
        if (!(await tokens.revokeAudioComputer(siteId, tokenId)))
          return c.json(notFound('Компьютер не найден'), 404)
        return c.body(null, 204)
      },
    )
    .get('/sample/:key', validate('param', LearnAudioSiteKeyParams), manage, async (c) => {
      const { siteId, key } = c.req.valid('param')
      return learnAudioFileResponse(c, audio, siteId, key, 'private, no-store')
    })
    .get(
      '/queue',
      validate('param', LearnSiteParams),
      computer,
      validate('query', LearnAudioQueueQuery),
      async (c) => {
        c.header('Cache-Control', 'no-store')
        return c.json(
          await audio.queue(c.req.valid('param').siteId, c.req.valid('query').limit),
          200,
        )
      },
    )
    .put('/:key', validate('param', LearnAudioSiteKeyParams), computer, async (c) => {
      const { siteId, key } = c.req.valid('param')
      const actor = c.var.actor
      if (actor.kind !== 'token') return c.json(forbidden('Нужен токен компьютера'), 403)
      const bytes = await uploadBytes(c.req.raw)
      if (!bytes) return c.json(tooLarge('Запись должна занимать не больше 2 МиБ'), 413)
      const pending = await audio.pending(siteId, key)
      if (!pending) return c.json(conflict('Фразы уже нет в очереди'), 409)
      const info = inspectLearnAudio(bytes)
      if (!info)
        return c.json(
          { error: { code: 'audio_format', message: 'Нужен файл Ogg Opus или MP3' } },
          415,
        )
      const characters = Array.from(pending.text.replace(/\s/gu, '')).length
      if (
        info.durationMs > learnAudioLimits.durationMs ||
        info.durationMs < Math.max(100, characters * 15) ||
        info.durationMs > 2_000 + characters * 300
      )
        return c.json(
          validationError([
            { path: 'audio', message: 'Длительность записи не подходит для этой фразы' },
          ]),
          400,
        )
      if (!(await audio.save(siteId, actor.tokenId, pending, bytes, info)))
        return c.json(conflict('Фразы уже нет в очереди'), 409)
      log(
        `Озвучка загружена (сайт ${siteId}, токен ${actor.tokenId}, ключ ${key}, ${bytes.byteLength} байт, ${info.durationMs} мс)`,
      )
      return c.body(null, 204)
    })
}

export function learnAudioPublicRoutes(db: Db, auth: Auth, script?: string, version = 'dev') {
  const pairing = learnAudioPairing(db)
  const limit = createRateLimiter({ max: 10, windowMs: 60_000 })
  const connector = script && `// Averra ${version.replace(/[^\w.+-]/g, '')}\n${script}`
  return new Hono<AuthEnv>()
    .get('/connector.mjs', (c) => {
      if (!connector) return c.json(notFound('Коннектор озвучки не найден'), 404)
      return c.body(connector, 200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Content-Disposition': 'attachment; filename="averra-voice.mjs"',
        'Cache-Control': 'public, no-cache',
        'X-Content-Type-Options': 'nosniff',
      })
    })
    .post(
      '/pair',
      bodyLimit({
        maxSize: 2048,
        onError: (c) => c.json(tooLarge('Запрос привязки слишком большой'), 413),
      }),
      async (c, next) => {
        c.header('Cache-Control', 'no-store')
        const rate = limit.take(getIP(c.req.raw, auth.options) ?? 'no-trusted-ip')
        if (rate.allowed) return next()
        c.header('Retry-After', String(Math.max(1, Math.ceil(rate.retryAfterMs / 1000))))
        return c.json(
          {
            error: {
              code: 'rate_limited',
              message: 'Слишком много попыток привязки. Повторите позже',
            },
          },
          429,
        )
      },
      validate('json', LearnAudioPair),
      async (c) => {
        const { code, name } = c.req.valid('json')
        const issued = await pairing.exchange(code, name)
        return issued
          ? c.json(issued, 201)
          : c.json(notFound('Код привязки недействителен. Получите новый код в админке'), 404)
      },
    )
}

export async function learnAudioFileResponse(
  c: Context<AuthEnv>,
  audio: LearnAudioRepo,
  siteId: string,
  key: string,
  cacheControl = 'public, max-age=31536000, immutable',
) {
  const file = await audio.read(siteId, key)
  if (!file) return c.json(notFound('Запись не найдена'), 404)
  const { data, mimeType } = file
  const size = data.byteLength
  const headers = {
    'Content-Type': mimeType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    ETag: `"${key}"`,
  }
  const range = c.req.header('Range')
  const ifRange = c.req.header('If-Range')
  if (range && (!ifRange || ifRange === headers.ETag)) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (match && (match[1] || match[2])) {
      const from = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
      const to = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
      if (from <= to)
        return c.body(data.slice(from, to + 1), 206, {
          ...headers,
          'Content-Range': `bytes ${from}-${to}/${size}`,
          'Content-Length': String(to - from + 1),
        })
      return c.body(null, 416, { 'Content-Range': `bytes */${size}` })
    }
  }
  return c.body(data as Uint8Array<ArrayBuffer>, 200, {
    ...headers,
    'Content-Length': String(size),
  })
}
