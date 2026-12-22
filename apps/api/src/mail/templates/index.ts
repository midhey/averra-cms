import { MailAddress, MailSubject, type MailTemplateText } from '@averra/schema'
import { z } from 'zod'
import {
  averraMailStyle,
  footerLine,
  type MailParts,
  type MailStyle,
  mailLayout,
  mailParts,
} from '../layout'
import { type EditableTemplate, renderTemplateText } from '../template-text'
import { accountLoginTemplate } from './account-login'
import { invitationTemplate } from './invitation'
import { leadNewTemplate } from './lead-new'
import { leadReceivedTemplate } from './lead-received'
import { leadRecipientsChangedTemplate } from './lead-recipients-changed'
import { learnInvitationTemplate } from './learn-invitation'
import { learnLoginTemplate } from './learn-login'
import {
  learnAccessPaidTemplate,
  learnRefundTemplate,
  learnSaleNoAccessTemplate,
  learnSaleTemplate,
} from './learn-sale'
import { mailSettingsChangedTemplate } from './mail-settings-changed'
import { mailTestTemplate } from './mail-test'
import { notificationTemplate } from './notification'
import { passwordResetTemplate } from './password-reset'

/** Все шаблоны писем. Новый шаблон — файл рядом и строка здесь */
export const mailTemplates = {
  'mail-test': mailTestTemplate,
  'password-reset': passwordResetTemplate,
  invitation: invitationTemplate,
  'mail-settings-changed': mailSettingsChangedTemplate,
  'lead-new': leadNewTemplate,
  'lead-received': leadReceivedTemplate,
  'lead-recipients-changed': leadRecipientsChangedTemplate,
  notification: notificationTemplate,
  'account-login': accountLoginTemplate,
  'learn-login': learnLoginTemplate,
  'learn-invitation': learnInvitationTemplate,
  'learn-access-paid': learnAccessPaidTemplate,
  'learn-sale': learnSaleTemplate,
  'learn-sale-no-access': learnSaleNoAccessTemplate,
  'learn-refund': learnRefundTemplate,
} as const

export type MailTemplateId = keyof typeof mailTemplates

export const MailTemplateId = z.enum(
  Object.keys(mailTemplates) as [MailTemplateId, ...MailTemplateId[]],
)

/** Данные шаблона в том виде, в каком их передают при постановке в очередь */
export type MailTemplateData<T extends MailTemplateId> = z.input<
  (typeof mailTemplates)[T]['schema']
>

/** Письмо, собранное из шаблона: всё, что нужно Mailer, кроме адреса получателя */
export type RenderedMail = { subject: string; html: string; text: string; replyTo?: string }

/** Данные шаблона не прошли его схему: при постановке в очередь или перед отправкой */
export class MailDataError extends Error {
  override name = 'MailDataError'
  constructor(
    readonly template: string,
    readonly issues: z.core.$ZodIssue[],
  ) {
    super(
      `Данные письма «${template}» не прошли проверку: ` +
        issues.map((issue) => `${issue.path.join('.') || 'данные'} — ${issue.message}`).join('; '),
    )
  }
}

/** Проверяет данные схемой шаблона. Возвращает проверенные данные или бросает MailDataError */
export function parseMailData(template: MailTemplateId, data: unknown) {
  const parsed = mailTemplates[template].schema.safeParse(data)
  if (!parsed.success) throw new MailDataError(template, parsed.error.issues)
  return parsed.data
}

/** Заголовок, который шаблон собрал из данных, проверяется своей схемой: ошибка — MailDataError */
function header(template: string, name: string, schema: z.ZodType<string>, value: string) {
  const parsed = schema.safeParse(value)
  if (parsed.success) return parsed.data
  throw new MailDataError(
    template,
    parsed.error.issues.map((issue) => ({ ...issue, path: [name, ...issue.path] })),
  )
}

/**
 * Письмо из шаблона: данные проверяются схемой, тело оборачивается в общий макет, к тексту
 * добавляется подвал. Тема и Reply-To проверяются схемами заголовков: перевод строки из данных
 * не дойдёт до заголовка письма, даже если шаблон соберёт тему из них. style — оформление письма
 * сайта (siteMailStyle); у писем установки его нет, и они всегда в оформлении Averra CMS
 */
export function renderMail(
  template: MailTemplateId,
  data: unknown,
  custom?: MailTemplateText,
  siteStyle?: MailStyle,
): RenderedMail {
  const definition = mailTemplates[template]
  const parsed = parseMailData(template, data)
  const style = definition.scope === 'site' && siteStyle ? siteStyle : averraMailStyle
  const parts = mailParts(style)
  // Схема у каждого шаблона своя, а реестр общий: TypeScript не свяжет их сам
  const original = (
    definition.render as (value: unknown, parts: MailParts) => ReturnType<typeof definition.render>
  )(parsed, parts)
  const content = custom
    ? { ...original, ...renderTemplateText(definition as EditableTemplate, parsed, custom, parts) }
    : original
  const subject = header(template, 'subject', MailSubject, content.subject)
  return {
    subject,
    html: mailLayout({
      subject,
      preheader: content.preheader,
      body: content.body,
      style,
      ...(content.footer === undefined ? {} : { footer: content.footer }),
    }),
    text: `${content.text}\n\n—\n${footerLine(style, content.footer)}\n`,
    ...(content.replyTo === undefined
      ? {}
      : { replyTo: header(template, 'replyTo', MailAddress, content.replyTo) }),
  }
}

/**
 * Шаблоны без секретов в данных: их неотправленное письмо хранит данные до очистки, и его
 * можно повторить вручную. У остальных (и у неизвестных шаблонов) данные стираются сразу
 */
export const templatesKeepingData: MailTemplateId[] = Object.values(mailTemplates)
  .filter((template) => template.secret === undefined)
  .map((template) => template.id as MailTemplateId)

/**
 * До какого времени письмо имеет смысл: срок одноразовой ссылки в нём, от постановки в очередь.
 * У писем без секрета срока нет. data — уже проверенные схемой шаблона
 */
export function mailExpiresAt(template: MailTemplateId, data: unknown, createdAt: Date) {
  const { secret } = mailTemplates[template] as { secret?: { lifetimeMs(data: unknown): number } }
  return secret === undefined ? null : new Date(createdAt.getTime() + secret.lifetimeMs(data))
}

/** Шаблоны для админки: id, название и когда письмо уходит */
export const mailTemplateList = () =>
  Object.values(mailTemplates).map(({ id, title, description }) => ({
    id: id as MailTemplateId,
    title,
    description,
  }))

/** Предпросмотр шаблона на примерных данных */
export function previewMail(
  template: MailTemplateId,
  siteName?: string,
  custom?: MailTemplateText,
  siteStyle?: MailStyle,
) {
  const example: Record<string, unknown> = { ...mailTemplates[template].example }
  // Примерное письмо — про сайт этой установки, а не про вымышленный «Ремонт квартир»
  if (siteName !== undefined && 'siteName' in example) example.siteName = siteName
  return renderMail(template, example, custom, siteStyle)
}
