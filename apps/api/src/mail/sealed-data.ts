import { SEALED_FORMAT, type SecretBox, SecretBoxError } from '../crypto/secret-box'
import { MailSendError } from './mailer'
import { mailTemplates } from './templates'

// Секрет письма (ссылка сброса пароля и приглашения, код входа ученика) лежит в mail_outbox,
// пока письмо ждёт отправки, — иногда часами, если почта не работает. Открытым текстом его
// увидел бы любой, кто читает базу или её бэкап, и вошёл бы по ссылке раньше адресата. Поэтому
// поле шифруется при постановке в очередь ключом MAIL_ENCRYPTION_KEY и расшифровывается
// обработчиком прямо перед сборкой письма. Контекст — id письма и поле: запись, перенесённая
// в другое письмо, не расшифруется. Без ключа поле остаётся открытым, как раньше

type SealedTemplates = Record<string, { secret?: { sealed?: readonly string[] } } | undefined>

/** Поля шаблона, которые шифруются в очереди */
export function sealedFieldsOf(template: string): readonly string[] {
  return (mailTemplates as SealedTemplates)[template]?.secret?.sealed ?? []
}

const contextOf = (mailId: string, field: string) => `mail_outbox:${mailId}:${field}`

/**
 * Данные письма для записи в очередь: секретные поля шаблона зашифрованы. data — уже проверенные
 * схемой шаблона. Без ключа (API запущен без MAIL_ENCRYPTION_KEY) — как есть
 */
export function sealMailData(
  template: string,
  data: unknown,
  mailId: string,
  secretBox: SecretBox | undefined,
): unknown {
  const fields = sealedFieldsOf(template)
  if (!secretBox || fields.length === 0 || typeof data !== 'object' || data === null) return data
  const sealed: Record<string, unknown> = { ...data }
  for (const field of fields) {
    const value = sealed[field]
    if (typeof value === 'string' && value !== '') {
      sealed[field] = secretBox.encrypt(value, contextOf(mailId, field))
    }
  }
  return sealed
}

const unreadable: Record<SecretBoxError['problem'], string> = {
  wrong_key:
    'Секрет письма зашифрован другим ключом: MAIL_ENCRYPTION_KEY сменился, пока письмо ждало. ' +
    'Письмо не отправлено — запросите ссылку или код заново',
  corrupted: 'Секрет письма в очереди повреждён или подменён: письмо не отправлено',
  format: 'Секрет письма в очереди не в том формате: письмо не отправлено',
}

/**
 * Данные письма из очереди с расшифрованными секретными полями — прямо перед сборкой письма.
 * Открытое поле (письмо легло до шифрования или без ключа) остаётся как есть. Не расшифровать —
 * постоянный отказ (MailSendError): повтор того же письма не поможет, нужна новая ссылка
 */
export function unsealMailData(
  template: string,
  data: unknown,
  mailId: string,
  secretBox: SecretBox | undefined,
): unknown {
  const fields = sealedFieldsOf(template)
  if (fields.length === 0 || typeof data !== 'object' || data === null) return data
  const open: Record<string, unknown> = { ...data }
  for (const field of fields) {
    const value = open[field]
    if (typeof value !== 'string' || !SEALED_FORMAT.test(value)) continue
    if (!secretBox) {
      throw new MailSendError(
        'Секрет письма зашифрован, а API запущен без MAIL_ENCRYPTION_KEY: верните ключ ' +
          'в окружение API. Письмо не отправлено',
        true,
      )
    }
    try {
      open[field] = secretBox.decrypt(value, contextOf(mailId, field))
    } catch (error) {
      if (error instanceof SecretBoxError) throw new MailSendError(unreadable[error.problem], true)
      throw error
    }
  }
  return open
}
