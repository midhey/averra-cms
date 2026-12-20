import { DraftVersionQuery } from '@averra/schema'
import { zValidator } from '@hono/zod-validator'
import type { Env, MiddlewareHandler, ValidationTargets } from 'hono'
import { createMiddleware } from 'hono/factory'
import type { z } from 'zod'
import type { AuthEnv } from './auth/middleware'
import { draftVersionRequired } from './errors'

/** Тело ответа 400: вход не прошёл проверку. issues — путь до поля и что не так */
export const validationError = (issues: { path: string; message: string }[]) => ({
  error: { code: 'validation', message: 'Данные не прошли проверку', issues },
})

/** Проверка входа Zod-схемой. При ошибке — 400 в едином формате, с путём до каждого кривого поля */
export const validate = <Target extends keyof ValidationTargets, Schema extends z.ZodType>(
  target: Target,
  schema: Schema,
) =>
  zValidator(target, schema, (result, c) => {
    if (!result.success) {
      const issues = result.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.'),
        message: issue.message,
      }))
      return c.json(validationError(issues), 400)
    }
  })

/**
 * Тело, которое можно не присылать (публикация с необязательной версией черновика): пустое тело с
 * Content-Type: application/json читается как {}. Без этого клиент, который шлёт заголовок без
 * тела, как раньше, получил бы 400 «Malformed JSON». Ставится перед validate('json', …)
 */
export const optionalJsonBody = createMiddleware(async (c, next) => {
  const json = /^application\/([a-z-.]+\+)?json\b/i.test(c.req.header('Content-Type') ?? '')
  if (json && !(await c.req.text()).trim()) {
    // hono хранит в bodyCache обещания тел (json() читает закэшированный text), а тип поля — методы
    // Body. Пустое тело подменяем на {} в кэше: validate('json', …) прочитает его оттуда
    const cache = c.req.bodyCache as { text?: Promise<string> }
    cache.text = Promise.resolve('{}')
  }
  await next()
})

/** Что маршрут с версией черновика в адресе принимает и что отдаёт обработчику */
type DraftVersionMiddleware = MiddlewareHandler<
  Env,
  string,
  { in: { query?: { version?: string | undefined } }; out: { query: DraftVersionQuery } }
>

/**
 * Версия черновика в адресе — ?version= (draft-version.ts). Проверка — та же, что у
 * validate('query', DraftVersionQuery), а тип для клиента — с необязательным query: вызовы без
 * версии (скрипты, тесты, e2e, старые клоны MCP) его не передают, и запись идёт без сверки, как
 * раньше. Админка и MCP передают версию, когда она есть
 */
const checkDraftVersion = validate('query', DraftVersionQuery)
export const draftVersionQuery = checkDraftVersion as unknown as DraftVersionMiddleware

/**
 * Сохранение черновика токеном API (MCP) — только с версией в ?version=: MCP передаёт её всегда, а
 * клон, скрипт или прямой запрос с токеном без неё затёр бы правку человека молча. Ставится после
 * проверки доступа и тела, чтобы 403 и 400 оставались прежними. Людям версия необязательна
 */
export const tokenDraftVersion = createMiddleware<AuthEnv>(async (c, next) => {
  if (c.var.actor.kind === 'token' && !c.req.query('version')) {
    return c.json(draftVersionRequired('version'), 428)
  }
  await next()
})
