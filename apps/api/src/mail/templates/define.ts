import { type MailTemplateText, pluralRu } from '@averra/schema'
import type { z } from 'zod'
import type { SafeHtml } from '../html'
import type { MailParts } from '../layout'

/** Что шаблон собирает из данных. Макет, подвал и проверку темы добавляет renderMail */
export type MailContent = {
  subject: string
  /** Строка рядом с темой в списке писем */
  preheader: string
  /** Тело письма внутри макета */
  body: SafeHtml
  /** Текстовая версия того же письма: её читают клиенты без HTML и спам-фильтры */
  text: string
  /** Куда отвечать: например, посетителю с формы. Проверяется MailAddress */
  replyTo?: string
  /**
   * Своя строка подвала. По умолчанию — «отвечать на него не нужно», а у письма с Reply-To
   * (заявка) это неправда: «Ответить» напишет посетителю
   */
  footer?: string
}

/**
 * Шаблон письма: схема данных и функция, которая из проверенных данных собирает письмо.
 * Данные проверяются схемой при постановке в очередь и ещё раз перед отправкой
 */
export type MailTemplate<S extends z.ZodType = z.ZodType> = {
  id: string
  /** Название в админке */
  title: string
  /** Когда уходит это письмо */
  description: string
  scope: 'site' | 'installation'
  vars: Record<string, { label: string; value: (data: z.output<S>) => string }>
  blocks: Record<
    string,
    {
      label: string
      required?: boolean
      render: (data: z.output<S>, parts: MailParts) => { html: SafeHtml; text: string }
    }
  >
  defaultText: MailTemplateText
  schema: S
  /** Примерные данные: на них админка показывает предпросмотр */
  example: z.input<S>
  /**
   * В данных секрет — одноразовая ссылка с токеном (сброс пароля, приглашение). Тогда данные
   * стираются из очереди не только после отправки, но и после неудачи, а письмо, которое
   * не ушло за lifetimeMs (срок ссылки), не отправляется вовсе и тоже теряет данные.
   * sealed — строковые поля с самим секретом: пока письмо ждёт, они лежат в очереди
   * зашифрованными (mail/sealed-data.ts)
   */
  secret?: { lifetimeMs(data: z.output<S>): number; sealed?: readonly string[] }
  /** parts — абзацы, кнопки и таблицы в оформлении письма: у писем сайта — по его теме */
  render(data: z.output<S>, parts: MailParts): MailContent
}

export const defineMailTemplate = <S extends z.ZodType>(template: MailTemplate<S>) => template

/** Срок в минутах по-человечески: «30 минут», «1 час», «2 часа» */
export function formatMinutes(minutes: number) {
  if (minutes % 60 === 0) {
    const hours = minutes / 60
    return `${hours} ${pluralRu(hours, ['час', 'часа', 'часов'])}`
  }
  return `${minutes} ${pluralRu(minutes, ['минуту', 'минуты', 'минут'])}`
}

export const formatDays = (days: number) => `${days} ${pluralRu(days, ['день', 'дня', 'дней'])}`
