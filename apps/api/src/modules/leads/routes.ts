import { LeadSettings, LeadStatus, LeadSummaryQuery, UpdateLead, Uuid } from '@averra/schema'
import { Hono } from 'hono'
import { z } from 'zod'
import { type AuthEnv, notFound, requireSite } from '../../auth/middleware'
import { csvExportStream } from '../../csv'
import type { Db } from '../../db/client'
import { errorForLog } from '../../log-error'
import { type NotificationDeps, notifyDepsOf } from '../../notifications/deps'
import { leadNotificationSummary } from '../../notifications/recipients'
import { settingsChanged } from '../../settings-version'
import { draftVersionQuery, validate } from '../../validate'
import type { MailDeps } from '../mail/routes'
import { leadCsvRow, leadsCsvHeader } from './csv'
import { type ExportCursor, leadsRepo, RECENT_LEADS_DEFAULT, RECENT_LEADS_MAX } from './repo'

const SiteParams = z.object({ siteId: Uuid() })
const LeadParams = SiteParams.extend({ leadId: Uuid() })
const ListQuery = z.object({ status: LeadStatus.optional() })
const RecentQuery = z.object({
  limit: z
    .string()
    .regex(/^\d{1,3}$/u, `Число от 1 до ${RECENT_LEADS_MAX}`)
    .transform(Number)
    .pipe(z.number().int().min(1).max(RECENT_LEADS_MAX))
    .optional(),
})

const LEAD_NOT_FOUND = 'Заявка не найдена'

/**
 * Заявки сайта в админке: список, карточка, «обработана», удаление, CSV и настройки.
 * Монтируется на /sites/:siteId/leads. Права — действия leads.* в auth/access.ts: владелец
 * и администратор сайта; редактору — 403, токену API — 403 при любой таблице (персональные данные)
 */
export function leadsRoutes({
  db,
  mail,
  notifications,
}: {
  db: Db
  mail: MailDeps
  notifications: NotificationDeps
}) {
  const repo = leadsRepo(db)
  const site = (permission: Parameters<typeof requireSite>[1]) => requireSite(db, permission)

  return (
    new Hono<AuthEnv>()
      // notifications — уходят ли уведомления и куда: каналы не готовы — заявки копятся молча,
      // и раздел должен сказать это честно (notifications/recipients.ts)
      .get(
        '/',
        validate('param', SiteParams),
        site('leads.read'),
        validate('query', ListQuery),
        async (c) => {
          const { siteId } = c.req.valid('param')
          const { status } = c.req.valid('query')
          return c.json(
            {
              items: await repo.list(siteId, status ? { status } : {}),
              notifications: await leadNotificationSummary(
                db,
                notifyDepsOf(mail, notifications),
                siteId,
              ),
            },
            200,
          )
        },
      )

      // Последние заявки для обзора сайта: limit штук (по умолчанию RECENT_LEADS_DEFAULT)
      // и только то, что показывает карточка обзора, — без согласия, версии страницы и прочего.
      // Обзор открывают часто, и полный список с персональными данными туда не уходит.
      // Права — как у списка: владелец и администратор сайта, редактору и токену API — 403
      .get(
        '/recent',
        validate('param', SiteParams),
        site('leads.read'),
        validate('query', RecentQuery),
        async (c) => {
          const { siteId } = c.req.valid('param')
          const { limit } = c.req.valid('query')
          return c.json({ items: await repo.recent(siteId, limit ?? RECENT_LEADS_DEFAULT) }, 200)
        },
      )

      // CSV всех заявок сайта потоком: подписи колонок — одним запросом, заявки — порциями
      // по LEADS_EXPORT_BATCH, и каждая порция уходит в ответ, когда её готов принять клиент.
      // В памяти API — одна порция, а не все заявки за срок хранения. Значения-формулы
      // обезврежены (csv.ts)
      .get('/export', validate('param', SiteParams), site('leads.read'), (c) => {
        const { siteId } = c.req.valid('param')
        const date = new Date().toISOString().slice(0, 10)
        return c.body(exportLeads(db, siteId), 200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="leads-${date}.csv"`,
          'Cache-Control': 'no-store',
        })
      })

      .get('/settings', validate('param', SiteParams), site('leads.read'), async (c) => {
        const { siteId } = c.req.valid('param')
        const settings = await repo.settings(siteId)
        if (!settings) return c.json(notFound('Сайт не найден'), 404)
        return c.json(settings, 200)
      })

      .put(
        '/settings',
        validate('param', SiteParams),
        site('leads.settings'),
        validate('json', LeadSettings),
        draftVersionQuery,
        async (c) => {
          const { siteId } = c.req.valid('param')
          const { version } = c.req.valid('query')
          const saved = await repo.saveSettings(siteId, c.req.valid('json'), version)
          if (saved === 'changed') return c.json(settingsChanged(), 409)
          if (!saved) return c.json(notFound('Сайт не найден'), 404)
          return c.json(saved, 200)
        },
      )

      .get(
        '/summary',
        validate('param', SiteParams),
        site('leads.read'),
        validate('query', LeadSummaryQuery),
        async (c) => {
          c.header('Cache-Control', 'no-store')
          return c.json(
            await repo.summary(c.req.valid('param').siteId, Number(c.req.valid('query').days)),
            200,
          )
        },
      )

      .get('/:leadId', validate('param', LeadParams), site('leads.read'), async (c) => {
        const { siteId, leadId } = c.req.valid('param')
        const lead = await repo.find(siteId, leadId)
        if (!lead) return c.json(notFound(LEAD_NOT_FOUND), 404)
        return c.json(lead, 200)
      })

      .patch(
        '/:leadId',
        validate('param', LeadParams),
        site('leads.manage'),
        validate('json', UpdateLead),
        async (c) => {
          const { siteId, leadId } = c.req.valid('param')
          const { status } = c.req.valid('json')
          const lead = await repo.setStatus(siteId, leadId, status, new Date())
          if (!lead) return c.json(notFound(LEAD_NOT_FOUND), 404)
          return c.json(lead, 200)
        },
      )

      .delete('/:leadId', validate('param', LeadParams), site('leads.manage'), async (c) => {
        const { siteId, leadId } = c.req.valid('param')
        if (!(await repo.remove(siteId, leadId))) return c.json(notFound(LEAD_NOT_FOUND), 404)
        return c.body(null, 204)
      })
  )
}

/**
 * Сколько скачивание может стоять, не читая ответ. Снимок держит транзакцию и соединение с базой,
 * а загрузку в браузере можно поставить на паузу на часы: тогда выгрузка обрывается сама
 */
const LEADS_EXPORT_IDLE_MS = 60_000

// До первого чтения соединение свободно, даже если клиент запросил только заголовки.
// Это важно для PGlite, где открытая транзакция задержит все остальные запросы.
export function exportLeads(db: Db, siteId: string, idleMs = LEADS_EXPORT_IDLE_MS) {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  const release = () => {
    clearTimeout(idle)
    return reader?.cancel()
  }
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        clearTimeout(idle)
        reader ??= exportSnapshot(db, siteId)
        const chunk = await reader.read()
        if (chunk.done) return controller.close()
        controller.enqueue(chunk.value)
        idle = setTimeout(() => {
          void release()
          controller.error(new Error('Скачивание CSV заявок остановилось: выгрузка прервана'))
        }, idleMs)
      },
      cancel: release,
    },
    { highWaterMark: 0 },
  )
}

function exportSnapshot(db: Db, siteId: string) {
  // Новая заявка может добавить колонку даже при том же времени создания.
  // Держим один снимок до конца чтения или отмены скачивания клиентом.
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  let batchError: unknown
  void db
    .transaction(
      async (tx) => {
        const snapshot = leadsRepo(tx)
        const columns = await snapshot.exportColumns(siteId)
        const stream = csvExportStream(
          leadsCsvHeader(columns),
          (after: ExportCursor | undefined) => snapshot.exportBatch(siteId, after),
          (lead) => ({ at: lead.cursorAt, id: lead.id }),
          (lead) => leadCsvRow(lead, columns),
          (error) => {
            batchError = error
          },
        )
        await stream.pipeTo(writable, { preventClose: true, preventAbort: true })
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    )
    .then(() => writable.close())
    .catch(async (error: unknown) => {
      if (batchError || error) {
        console.error(
          `Выгрузка CSV заявок сайта ${siteId} оборвалась`,
          errorForLog(batchError ?? error),
        )
      }
      await writable.abort(new Error('Выгрузка CSV оборвалась'))
    })

  return readable.getReader()
}
