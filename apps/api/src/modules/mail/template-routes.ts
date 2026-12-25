import { draftVersion, MailTemplateText, Uuid } from '@averra/schema'
import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { authorNameFor } from '../../auth/author-view'
import { type AuthEnv, notFound, requireOwner, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { apiTokens, mailTemplateTexts, sites } from '../../db/schema'
import { draftChanged } from '../../errors'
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

const MAIL_CHANGED =
  'Черновик письма изменили в другом месте (другая вкладка, коллега или токен MCP), пока он был открыт'

/**
 * Так начинается «кто правил черновик», если правил токен: «токен «Название»». Токену API такую
 * запись отдаём как есть, а имя человека заменяем (auth/author-view.ts)
 */
const TOKEN_AUTHOR_PREFIX = 'токен «'

/** Версия черновика письма (draft-version.ts). Черновика нет — тоже версия: «пусто» */
const mailDraftVersion = (draft: unknown) => draftVersion(draft ?? null)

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
                version: mailDraftVersion(row?.draft),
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
      // ?version= — версия черновика, от которой шли правки: другая — 409, черновик не меняется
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
          return c.json({ ok: true, version: mailDraftVersion(input) }, 200)
        },
      )
      .delete('/:template/draft', draftVersionQuery, tokenDraftVersion, async (c) => {
        const discarded = await save(
          db,
          siteIdOf(c.req.param('siteId')),
          c.req.param('template') as MailTemplateId,
          { draft: null, draftUpdatedAt: null, draftUpdatedBy: null },
          c.req.valid('query').version,
        )
        if (!discarded) return c.json(draftChanged(MAIL_CHANGED), 409)
        return c.json({ ok: true, version: mailDraftVersion(null) }, 200)
      })
      // Публикуется присланный текст, а черновик очищается. ?version= — версия черновика, который
      // видел человек: черновик, сохранённый за это время токеном, публикация молча не стирает (409)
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
          return c.json({ ok: true, version: mailDraftVersion(null) }, 200)
        },
      )
      .delete('/:template', access(true), async (c) => {
        await db
          .delete(mailTemplateTexts)
          .where(
            and(
              templateScope(siteIdOf(c.req.param('siteId'))),
              eq(mailTemplateTexts.template, c.req.param('template')),
            ),
          )
        return c.json({ ok: true, version: mailDraftVersion(null) }, 200)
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
 * Запись текста письма. version — версия черновика, которую видел человек или агент: другая —
 * false, ничего не записано. Строка шаблона заблокирована до записи; если строки ещё нет, черновика
 * тоже нет и версия — «пусто»
 */
async function save(
  db: Db,
  siteId: string | null,
  template: MailTemplateId,
  values: Partial<typeof mailTemplateTexts.$inferInsert>,
  version?: string,
) {
  return db.transaction(async (tx) => {
    if (version !== undefined) {
      const [current] = await tx
        .select({ draft: mailTemplateTexts.draft })
        .from(mailTemplateTexts)
        .where(and(templateScope(siteId), eq(mailTemplateTexts.template, template)))
        .for('update')
      if (mailDraftVersion(current?.draft) !== version) return false
    }
    await tx
      .insert(mailTemplateTexts)
      .values({ siteId, template, ...values })
      .onConflictDoUpdate({
        target: [mailTemplateTexts.siteId, mailTemplateTexts.template],
        set: values,
      })
    return true
  })
}
