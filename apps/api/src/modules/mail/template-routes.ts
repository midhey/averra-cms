import { draftVersion, MailTemplateText, Uuid } from '@averra/schema'
import { and, eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { authorNameFor } from '../../auth/author-view'
import { type AuthEnv, notFound, requireOwner, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { apiTokens, mailTemplateTexts, sites } from '../../db/schema'
import { draftChanged } from '../../errors'
import type { Tx } from '../../mail/outbox'
import { siteMailStyleOf, templateScope } from '../../mail/template-store'
import {
  type EditableTemplate,
  MailTextError,
  validateTemplateText,
} from '../../mail/template-text'
import { MailDataError, MailTemplateId, mailTemplates, previewMail } from '../../mail/templates'
import { toMailLine } from '../../mail/templates/line'
import { draftVersionQuery, tokenDraftVersion, validate, validationError } from '../../validate'

const Params = z.object({ template: z.string() })
const SiteParams = z.object({ siteId: Uuid() })

const versionMissing = {
  error: {
    code: 'draft_version_required',
    message: 'Обновите страницу, чтобы увидеть последнюю версию письма',
    issues: [],
  },
}

const MAIL_CHANGED =
  'Текст письма изменили в другом месте (другая вкладка, коллега или токен MCP), пока он был открыт'

/**
 * Так начинается «кто правил черновик», если правил токен: «токен «Название»». Токену API такую
 * запись отдаём как есть, а имя человека заменяем (auth/author-view.ts)
 */
const TOKEN_AUTHOR_PREFIX = 'токен «'

type StoredText = Pick<
  typeof mailTemplateTexts.$inferSelect,
  'draft' | 'published' | 'publishedAt' | 'publishedBy'
>

// Даже если черновик повторяет прежний текст, за ним уже может быть другая публикация.
// Ту же пару берёт MailTemplateEditor для повтора после потери ответа.
const mailTextVersion = (row?: StoredText) =>
  draftVersion({ draft: row?.draft ?? null, published: row?.published ?? null })

const storedText = {
  draft: mailTemplateTexts.draft,
  published: mailTemplateTexts.published,
  publishedAt: mailTemplateTexts.publishedAt,
  publishedBy: mailTemplateTexts.publishedBy,
}

/** Один редактор для двух уровней; установка никогда не доступна токену */
export function mailTemplateRoutes(db: Db, scope: 'site' | 'installation', learnEnabled = false) {
  const available = (definition: { id: string; scope: 'site' | 'installation' }) =>
    definition.scope === scope && (learnEnabled || !definition.id.startsWith('learn-'))
  const access = (publish = false) =>
    scope === 'site'
      ? requireSite(db, publish ? 'mail.templates' : 'mail.templates.draft')
      : requireOwner('Служебные шаблоны писем меняет только владелец установки')
  const app = new Hono<AuthEnv>()
  if (scope === 'site') app.use(validate('param', SiteParams))
  app.use(access())

  const siteIdOf = (value: string | undefined) =>
    scope === 'site' ? (value?.toLowerCase() ?? null) : null
  return (
    app
      .get('/', async (c) => {
        const rows = await db
          .select()
          .from(mailTemplateTexts)
          .where(templateScope(siteIdOf(c.req.param('siteId'))))
        return c.json(
          Object.values(mailTemplates)
            .filter(available)
            .map((definition) => {
              const row = rows.find((row) => row.template === definition.id)
              const editable = definition as EditableTemplate
              return {
                id: definition.id as MailTemplateId,
                title: definition.title,
                description: definition.description,
                vars: Object.entries(editable.vars).map(([name, { label }]) => ({ name, label })),
                blocks: Object.entries(editable.blocks).map(([name, { label, required }]) => ({
                  name,
                  label,
                  required: required ?? false,
                })),
                defaultText: definition.defaultText,
                draft: row?.draft ?? null,
                version: mailTextVersion(row),
                draftUpdatedAt: row?.draftUpdatedAt ?? null,
                draftUpdatedBy: authorNameFor(
                  c.var.actor,
                  row?.draftUpdatedBy ?? null,
                  TOKEN_AUTHOR_PREFIX,
                ),
                published: row?.published ?? null,
                publishedAt: row?.publishedAt ?? null,
                publishedBy: authorNameFor(c.var.actor, row?.publishedBy ?? null),
              }
            }),
          200,
        )
      })
      .use('/:template/*', validate('param', Params))
      .use('/:template', validate('param', Params))
      .use('/:template/*', async (c, next) => {
        const id = MailTemplateId.safeParse(c.req.param('template'))
        if (!id.success || !available(mailTemplates[id.data]))
          return c.json(notFound('Шаблон письма не найден'), 404)
        return next()
      })
      .use('/:template', async (c, next) => {
        const id = MailTemplateId.safeParse(c.req.param('template'))
        if (!id.success || !available(mailTemplates[id.data]))
          return c.json(notFound('Шаблон письма не найден'), 404)
        return next()
      })
      // ?version= — версия текста, от которой шли правки: другая — 409, черновик не меняется
      .put(
        '/:template/draft',
        draftVersionQuery,
        validate('json', MailTemplateText),
        tokenDraftVersion,
        async (c) => {
          const template = c.req.param('template') as MailTemplateId
          const input = c.req.valid('json')
          const error = textError(template, input)
          if (error) return c.json(error, 400)
          const actor = c.var.actor
          let by: string
          if (actor.kind === 'user') by = actor.user.name
          else {
            const [token] = await db
              .select({ name: apiTokens.name })
              .from(apiTokens)
              .where(eq(apiTokens.id, actor.tokenId))
            by = `${TOKEN_AUTHOR_PREFIX}${token?.name ?? 'ИИ'}»`
          }
          const saved = await save(
            db,
            siteIdOf(c.req.param('siteId')),
            template,
            { draft: input, draftUpdatedAt: new Date(), draftUpdatedBy: by },
            c.req.valid('query').version,
          )
          if (!saved) return c.json(draftChanged(MAIL_CHANGED), 409)
          return c.json({ ok: true, version: mailTextVersion(saved) }, 200)
        },
      )
      .delete('/:template/draft', draftVersionQuery, tokenDraftVersion, async (c) => {
        if (!c.req.valid('query').version) return c.json(versionMissing, 428)
        const discarded = await save(
          db,
          siteIdOf(c.req.param('siteId')),
          c.req.param('template') as MailTemplateId,
          { draft: null, draftUpdatedAt: null, draftUpdatedBy: null },
          c.req.valid('query').version,
        )
        if (!discarded) return c.json(draftChanged(MAIL_CHANGED), 409)
        // Черновик могли уже опубликовать. Редактору нужен и текст, и его новая версия
        const { published, publishedAt, publishedBy } = discarded
        return c.json(
          {
            ok: true,
            version: mailTextVersion(discarded),
            published,
            publishedAt,
            publishedBy: authorNameFor(c.var.actor, publishedBy),
          },
          200,
        )
      })
      // Публикуется присланный текст, а черновик очищается. ?version= — версия текста, который видел
      // человек: ни черновик токена, ни публикацию коллеги, вышедшую за это время, молча не стираем
      // (409)
      .post(
        '/:template/publish',
        access(true),
        draftVersionQuery,
        validate('json', MailTemplateText),
        async (c) => {
          const template = c.req.param('template') as MailTemplateId
          const input = c.req.valid('json')
          const error = textError(template, input)
          if (error) return c.json(error, 400)
          const saved = await save(
            db,
            siteIdOf(c.req.param('siteId')),
            template,
            {
              published: input,
              publishedAt: new Date(),
              publishedBy: c.var.actor.kind === 'user' ? c.var.actor.user.name : '',
              draft: null,
              draftUpdatedAt: null,
              draftUpdatedBy: null,
            },
            c.req.valid('query').version,
          )
          if (!saved) return c.json(draftChanged(MAIL_CHANGED), 409)
          return c.json({ ok: true, version: mailTextVersion(saved) }, 200)
        },
      )
      // ?version= — как у сохранения: сброс стирает и черновик, и опубликованный текст
      .delete('/:template', access(true), draftVersionQuery, async (c) => {
        if (!c.req.valid('query').version) return c.json(versionMissing, 428)
        const reset = await resetText(
          db,
          siteIdOf(c.req.param('siteId')),
          c.req.param('template') as MailTemplateId,
          c.req.valid('query').version,
        )
        if (!reset) return c.json(draftChanged(MAIL_CHANGED), 409)
        return c.json({ ok: true, version: mailTextVersion() }, 200)
      })
      .post('/:template/preview', validate('json', MailTemplateText), async (c) => {
        const template = c.req.param('template') as MailTemplateId
        const input = c.req.valid('json')
        const error = textError(template, input)
        if (error) return c.json(error, 400)
        const siteId = siteIdOf(c.req.param('siteId'))
        const [site] = await db
          .select({ id: sites.id, name: sites.name })
          .from(sites)
          .where(siteId ? eq(sites.id, siteId) : undefined)
          .orderBy(sites.createdAt)
          .limit(1)
        try {
          return c.json(
            previewMail(
              template,
              site ? toMailLine(site.name, 80, 'сайт') : undefined,
              input,
              await siteMailStyleOf(db, site?.id),
            ),
            200,
          )
        } catch (error) {
          if (error instanceof MailDataError)
            return c.json(
              validationError(
                error.issues.map((issue) => ({
                  path: issue.path.join('.'),
                  message: issue.message,
                })),
              ),
              400,
            )
          throw error
        }
      })
  )
}

function textError(template: MailTemplateId, input: MailTemplateText) {
  try {
    validateTemplateText(mailTemplates[template] as EditableTemplate, input)
    previewMail(template, undefined, input)
  } catch (error) {
    if (error instanceof MailTextError) return validationError(error.issues)
    if (error instanceof MailDataError)
      return validationError(
        error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      )
    throw error
  }
  return null
}

/**
 * Запись текста письма. version — версия текста, которую видел человек или агент: другая —
 * undefined, ничего не записано. Записи одного письма идут по очереди: строки до первой записи нет,
 * и запереть её нельзя. Ответ — что теперь лежит в базе
 */
async function save(
  db: Db,
  siteId: string | null,
  template: MailTemplateId,
  values: Partial<typeof mailTemplateTexts.$inferInsert>,
  version?: string,
) {
  return db.transaction(async (tx): Promise<StoredText | undefined> => {
    const current = await lockText(tx, siteId, template)
    if (version !== undefined) {
      // Отменять уже нечего. Возвращаем действующий текст вместе с его версией.
      if (values.draft === null && !values.published && !current?.draft) {
        return current ?? { draft: null, published: null, publishedAt: null, publishedBy: null }
      }
      // Ответ на эту же публикацию потерялся, и её повторили: в базе уже то, о чём просят
      const done =
        current && values.published && !current.draft
          ? draftVersion(current.published) === draftVersion(values.published)
          : false
      if (done) return current
      if (mailTextVersion(current) !== version) return undefined
    }
    const [row] = await tx
      .insert(mailTemplateTexts)
      .values({ siteId, template, ...values })
      .onConflictDoUpdate({
        target: [mailTemplateTexts.siteId, mailTemplateTexts.template],
        set: values,
      })
      .returning(storedText)
    return row
  })
}

/** Вернуть стандартный текст: своего больше нет. false — текст с тех пор изменили, он цел */
async function resetText(
  db: Db,
  siteId: string | null,
  template: MailTemplateId,
  version?: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const current = await lockText(tx, siteId, template)
    // Своего текста нет — сбрасывать нечего, даже если версия старая: повтор сброса не ошибка
    if (!current) return true
    if (version !== undefined && mailTextVersion(current) !== version) return false
    await tx
      .delete(mailTemplateTexts)
      .where(and(templateScope(siteId), eq(mailTemplateTexts.template, template)))
    return true
  })
}

/** Очередь к одному письму до конца транзакции и его нынешний текст */
async function lockText(
  tx: Tx,
  siteId: string | null,
  template: MailTemplateId,
): Promise<StoredText | undefined> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`mail-template:${siteId ?? ''}:${template}`}, 0))`,
  )
  const [current] = await tx
    .select(storedText)
    .from(mailTemplateTexts)
    .where(and(templateScope(siteId), eq(mailTemplateTexts.template, template)))
  return current
}
