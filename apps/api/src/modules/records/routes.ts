import {
  ExistingPageSlug,
  NewRecord,
  NewRecordType,
  type PageMoveProblem,
  PagePublish,
  PageSegment,
  RecordDraftSave,
  RecordMoveInput,
  RecordOrder,
  RecordTypeKey,
  RecordTypeOrder,
  RecordTypeSave,
  Uuid,
} from '@averra/schema'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { type AuthEnv, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { conflict, draftChanged, draftVersionRequired, type Issue } from '../../errors'
import { errorForLog } from '../../log-error'
import type { SitePublisher } from '../../publish/queue'
import { optionalJsonBody, validate, validationError } from '../../validate'
import type { LearnForSite } from '../shared/learn-for-site'
import { liveRecordAddresses, recordAddresses } from '../shared/record-addresses'
import { draftRecords } from '../shared/site-records'
import { headerUses, liveUses } from '../sites/link-uses'
import { sitesRepo } from '../sites/repo'
import { recordsRepo } from './records-repo'
import { recordTypesRepo } from './types-repo'

const SiteParams = z.object({ siteId: Uuid() })
const TypeParams = SiteParams.extend({ key: RecordTypeKey })
const RecordParams = SiteParams.extend({ id: Uuid() })

/** Какие типы нужны предпросмотру: ?types=uslugi,portfolio */
const PreviewQuery = z.strictObject({
  types: z
    .string()
    .transform((value) => value.split(',').filter((key) => key !== ''))
    .pipe(z.array(RecordTypeKey).max(20)),
})
/** Раздел в расчёте переезда: нет параметра — раздела не будет */
const SectionQuery = z.strictObject({ section: ExistingPageSlug.optional() })
const MoveQuery = z.strictObject({ slug: PageSegment })

const NO_TYPE = 'Такого типа записей нет'
const NO_RECORD = 'Запись не найдена'
const RECORD_CHANGED =
  'Черновик записи изменили в другом месте (другая вкладка, коллега или токен MCP), пока он был открыт'
const TYPE_CHANGED =
  'Настройки типа изменили в другом месте (другая вкладка или коллега), пока они были открыты'
const ORDER_CHANGED =
  'Записи добавили или удалили, пока список был открыт. Обновите его и повторите'

type Deps = {
  db: Db
  siteUrl: string | undefined
  learnEnabled?: boolean | undefined
  learn: LearnForSite
  publisher?: SitePublisher | undefined
  log: (message: string) => void
}

/** Отказ в адресе: такой же, как у переноса страниц. field — имя поля в теле этого запроса */
const addressRefusal = (
  c: Context,
  { reason, message }: PageMoveProblem,
  field: 'slug' | 'section',
) =>
  reason === 'missing'
    ? c.json(notFound(message), 404)
    : c.json(conflict(message, [{ path: field, message }]), 409)

const refuseMedia = (issues: Issue[]) =>
  conflict('Не все картинки в записи подходят: причина — у каждого поля', issues)

function common({ db, siteUrl, learnEnabled, publisher, log }: Deps) {
  const pages = sitesRepo(db)
  return {
    site: (permission: Parameters<typeof requireSite>[1]) => requireSite(db, permission),
    /** Сборка после того, как в базе всё поменялось: её сбой изменений не отменяет */
    async rebuild(siteId: string) {
      try {
        // Записи можно опубликовать раньше страниц: собирать тогда ещё нечего
        if (publisher && (await pages.sitesWithPublishedPages()).includes(siteId)) {
          await publisher.request(siteId)
        }
      } catch (error) {
        log(`Сайт ${siteId}: не удалось поставить сборку в очередь — ${String(errorForLog(error))}`)
      }
    },
    /**
     * Что мешает убрать страницы этих записей с сайта: пункты шапки, редиректы, ссылки форм — те же
     * проверки, что при удалении страницы. gone — записи, у которых адреса не станет вовсе: пункт
     * шапки остался бы битым, даже если запись ещё не опубликована. Редиректам и формам мешают только
     * открытые страницы
     */
    async leaving(
      siteId: string,
      ids: readonly string[],
      action: 'удалить её' | 'снять её с сайта',
      gone: readonly string[] = [],
    ) {
      const live = await liveRecordAddresses(db, siteId, ids)
      const closed = new Set(gone)
      for (const { record } of live) closed.delete(record)
      const removed = [
        ...live,
        ...(closed.size === 0 ? [] : await recordAddresses(db, siteId)).flatMap(
          ({ record, slug, title }) =>
            closed.has(record) ? [{ slug, title, addresses: [slug] }] : [],
        ),
      ]
      const [first] = removed
      const site = first && (await pages.find(siteId))
      if (!site) return undefined
      const words = {
        subject:
          removed.length === 1
            ? `Запись «${first.title}»`
            : `Запись из этого типа (${removed.length})`,
        allowed:
          action === 'удалить её' ? 'запись можно будет удалить' : 'её можно будет снять с сайта',
        action,
      }
      return (
        (await headerUses(db, siteId, removed, words)) ??
        (await liveUses(db, site, live, words, { siteUrl, learnEnabled }))
      )
    },
  }
}

/** Типы записей: `/api/sites/:siteId/record-types`, вместе со списком и созданием записей типа */
export function recordTypesRoutes(deps: Deps) {
  const { db, siteUrl, learn } = deps
  const types = recordTypesRepo(db)
  const records = recordsRepo(db)
  const { site, rebuild, leaving } = common(deps)

  const typeResponse = async (siteId: string, key: string) => {
    const type = await types.find(siteId, key)
    if (!type) throw new Error('База не вернула тип записей')
    return type
  }

  return (
    new Hono<AuthEnv>()
      .get('/', validate('param', SiteParams), site('site.read'), async (c) =>
        c.json(await types.list(c.req.valid('param').siteId), 200),
      )

      // Тип, шаблон страницы записи и страница раздела — одной транзакцией, все черновиками
      .post(
        '/',
        validate('param', SiteParams),
        site('records.define'),
        validate('json', NewRecordType),
        async (c) => {
          const { siteId } = c.req.valid('param')
          const result = await types.create(siteId, c.req.valid('json'))
          if (result.kind === 'refused') return c.json(conflict(result.message, result.issues), 409)
          return c.json(
            { type: await typeResponse(siteId, result.key), section: result.section },
            201,
          )
        },
      )

      .put(
        '/order',
        validate('param', SiteParams),
        site('records.define'),
        validate('json', RecordTypeOrder),
        async (c) => {
          const { siteId } = c.req.valid('param')
          const { keys, before } = c.req.valid('json')
          if (!(await types.order(siteId, keys, before))) {
            return c.json(conflict('Список типов изменился. Обновите его и повторите'), 409)
          }
          return c.json(await types.list(siteId), 200)
        },
      )

      // Записи-черновики в том же виде, что в снимке сайта: для предпросмотра в редакторе
      .get(
        '/preview',
        validate('param', SiteParams),
        site('site.read'),
        validate('query', PreviewQuery),
        async (c) => {
          const { siteId } = c.req.valid('param')
          return c.json(await draftRecords(db, siteId, c.req.valid('query').types), 200)
        },
      )

      .get('/:key', validate('param', TypeParams), site('site.read'), async (c) => {
        const { siteId, key } = c.req.valid('param')
        const type = await types.find(siteId, key)
        return type ? c.json(type, 200) : c.json(notFound(NO_TYPE), 404)
      })

      // Настройки действуют сразу: поля, раздел и «своя страница» меняют сайт без «Опубликовать»
      .put(
        '/:key',
        validate('param', TypeParams),
        site('records.define'),
        validate('json', RecordTypeSave),
        async (c) => {
          const { siteId, key } = c.req.valid('param')
          const input = c.req.valid('json')
          const current = await types.stored(siteId, key)
          if (!current) return c.json(notFound(NO_TYPE), 404)
          const { live, gone } = await types.leavingRecords(siteId, current, input)
          const uses = await leaving(siteId, live, 'снять её с сайта', gone)
          if (uses) return c.json(uses, 409)
          const result = await types.save(siteId, key, input, { siteUrl, learn })
          if (result.kind === 'missing') return c.json(notFound(NO_TYPE), 404)
          if (result.kind === 'changed') return c.json(draftChanged(TYPE_CHANGED), 409)
          if (result.kind === 'refused') return c.json(conflict(result.message, result.issues), 409)
          if (result.kind === 'problem') return addressRefusal(c, result.problem, 'section')
          if (result.rebuild) await rebuild(siteId)
          return c.json({ type: await typeResponse(siteId, key), moves: result.moves }, 200)
        },
      )

      .delete('/:key', validate('param', TypeParams), site('records.define'), async (c) => {
        const { siteId, key } = c.req.valid('param')
        const result = await types.remove(siteId, key)
        if (result.kind === 'missing') return c.json(notFound(NO_TYPE), 404)
        if (result.kind === 'refused') return c.json(conflict(result.message), 409)
        return c.body(null, 204)
      })

      // Какие адреса записей сменит другой раздел — для диалога. Только чтение
      .get(
        '/:key/move',
        validate('param', TypeParams),
        site('site.read'),
        validate('query', SectionQuery),
        async (c) => {
          const { siteId, key } = c.req.valid('param')
          const { section = null } = c.req.valid('query')
          const result = await types.previewSection(siteId, key, section)
          if (result.kind === 'missing') return c.json(notFound(NO_TYPE), 404)
          if (result.kind === 'refused') return c.json(conflict(result.message, result.issues), 409)
          if (result.kind === 'problem') return addressRefusal(c, result.problem, 'section')
          return c.json({ moves: result.moves }, 200)
        },
      )

      .get('/:key/records', validate('param', TypeParams), site('site.read'), async (c) => {
        const { siteId, key } = c.req.valid('param')
        const list = await records.list(siteId, key)
        return list ? c.json(list, 200) : c.json(notFound(NO_TYPE), 404)
      })

      .post(
        '/:key/records',
        validate('param', TypeParams),
        site('page.create'),
        validate('json', NewRecord),
        async (c) => {
          const { siteId, key } = c.req.valid('param')
          const result = await records.create(siteId, key, c.req.valid('json'))
          if (result.kind === 'missing') return c.json(notFound(NO_TYPE), 404)
          if (result.kind === 'full') return c.json(conflict(result.message), 409)
          if (result.kind === 'invalid') return c.json(validationError(result.issues), 400)
          if (result.kind === 'media') return c.json(refuseMedia(result.issues), 409)
          if (result.kind === 'problem') return addressRefusal(c, result.problem, 'slug')
          return c.json(result.record, 201)
        },
      )

      // Порядок виден на сайте сразу, без «Опубликовать»: право — как у публикации
      .put(
        '/:key/records/order',
        validate('param', TypeParams),
        site('page.publish'),
        validate('json', RecordOrder),
        async (c) => {
          const { siteId, key } = c.req.valid('param')
          const { ids, before } = c.req.valid('json')
          const result = await records.order(siteId, key, ids, before)
          if (result.kind === 'missing') return c.json(notFound(NO_TYPE), 404)
          if (result.kind === 'changed') return c.json(conflict(ORDER_CHANGED), 409)
          if (result.rebuild) await rebuild(siteId)
          return c.body(null, 204)
        },
      )
  )
}

/** Одна запись: `/api/sites/:siteId/records/:id`. Права — как у страниц */
export function recordsRoutes(deps: Deps) {
  const { db, siteUrl, learn } = deps
  const records = recordsRepo(db)
  const { site, rebuild, leaving } = common(deps)

  return (
    new Hono<AuthEnv>()
      .get('/:id', validate('param', RecordParams), site('site.read'), async (c) => {
        const { siteId, id } = c.req.valid('param')
        const record = await records.find(siteId, id)
        return record ? c.json(record, 200) : c.json(notFound(NO_RECORD), 404)
      })

      .put(
        '/:id',
        validate('param', RecordParams),
        site('page.edit'),
        validate('json', RecordDraftSave),
        async (c) => {
          const { siteId, id } = c.req.valid('param')
          const input = c.req.valid('json')
          if (c.var.actor.kind === 'token' && input.updatedAt === undefined) {
            return c.json(draftVersionRequired('updatedAt'), 428)
          }
          const result = await records.saveDraft(siteId, id, input)
          if (result.kind === 'missing') return c.json(notFound(NO_RECORD), 404)
          if (result.kind === 'changed') return c.json(draftChanged(RECORD_CHANGED), 409)
          if (result.kind === 'invalid') return c.json(validationError(result.issues), 400)
          if (result.kind === 'media') return c.json(refuseMedia(result.issues), 409)
          return c.json(result.record, 200)
        },
      )

      .post(
        '/:id/publish',
        validate('param', RecordParams),
        site('page.publish'),
        optionalJsonBody,
        validate('json', PagePublish),
        async (c) => {
          const { siteId, id } = c.req.valid('param')
          const result = await records.publish(siteId, id, c.req.valid('json').updatedAt)
          if (result.kind === 'missing') return c.json(notFound(NO_RECORD), 404)
          if (result.kind === 'changed') return c.json(draftChanged(RECORD_CHANGED), 409)
          if (result.kind === 'refused') {
            const message = `Запись не опубликовать. ${result.issues[0]?.message ?? ''}`.trim()
            return c.json(conflict(message, result.issues), 409)
          }
          await rebuild(siteId)
          return c.json(result.record, 200)
        },
      )

      .post(
        '/:id/unpublish',
        validate('param', RecordParams),
        site('page.publish'),
        optionalJsonBody,
        validate('json', PagePublish),
        async (c) => {
          const { siteId, id } = c.req.valid('param')
          const uses = await leaving(siteId, [id], 'снять её с сайта')
          if (uses) return c.json(uses, 409)
          const result = await records.unpublish(siteId, id, c.req.valid('json').updatedAt)
          if (result.kind === 'missing') return c.json(notFound(NO_RECORD), 404)
          if (result.kind === 'changed') return c.json(draftChanged(RECORD_CHANGED), 409)
          if (result.wasPublished) await rebuild(siteId)
          return c.json(result.record, 200)
        },
      )

      .get(
        '/:id/move',
        validate('param', RecordParams),
        site('site.read'),
        validate('query', MoveQuery),
        async (c) => {
          const { siteId, id } = c.req.valid('param')
          const result = await records.previewMove(siteId, id, c.req.valid('query').slug)
          if (result.kind === 'missing') return c.json(notFound(NO_RECORD), 404)
          if (result.kind === 'problem') return addressRefusal(c, result.problem, 'slug')
          return c.json({ moves: result.moves }, 200)
        },
      )

      // Адрес меняется на сайте сразу, прежний отвечает 301: право — как у переноса страницы
      .post(
        '/:id/move',
        validate('param', RecordParams),
        site('page.move'),
        validate('json', RecordMoveInput),
        async (c) => {
          const { siteId, id } = c.req.valid('param')
          const { slug, updatedAt } = c.req.valid('json')
          const result = await records.move(siteId, id, slug, updatedAt, { siteUrl, learn })
          if (result.kind === 'missing') return c.json(notFound(NO_RECORD), 404)
          if (result.kind === 'changed') return c.json(draftChanged(RECORD_CHANGED), 409)
          if (result.kind === 'problem') return addressRefusal(c, result.problem, 'slug')
          if (result.rebuild) await rebuild(siteId)
          return c.json({ record: result.record, moves: result.moves }, 200)
        },
      )

      .delete('/:id', validate('param', RecordParams), site('page.delete'), async (c) => {
        const { siteId, id } = c.req.valid('param')
        const uses = await leaving(siteId, [id], 'удалить её', [id])
        if (uses) return c.json(uses, 409)
        const removed = await records.remove(siteId, id)
        if (!removed) return c.json(notFound(NO_RECORD), 404)
        if (removed.wasPublished) await rebuild(siteId)
        return c.body(null, 204)
      })
  )
}
