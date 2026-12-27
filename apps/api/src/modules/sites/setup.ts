import { LEGAL_NOTE_BLOCK_ID, legalPages } from '@averra/schema'
import { and, eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { notificationRecipients, pages } from '../../db/schema'
import { ordinaryPage } from '../shared/pages'
import { effectiveSiteUrl } from '../shared/site-url'
import { readStoredSettings } from '../shared/stored-settings'

/**
 * Что заполнить перед запуском сайта клиента. Отдаём все пункты с done, а не только незаполненные:
 * обзор показывает прогресс («2 из 5») и прячет список, когда готово всё. Пункты вычисляются из
 * данных, отдельных галочек нет. hint — зачем пункт, hash — раздел экрана, куда ведёт ссылка
 */
export async function setupChecklist(
  db: Db,
  site: { id: string; settings: unknown },
  smtp: boolean,
  siteUrl?: string,
) {
  const settings = readStoredSettings(site.settings)
  const organization = settings.organization
  const documents = await db
    .select()
    .from(pages)
    .where(and(eq(pages.siteId, site.id), ordinaryPage))
  const recipients = await db
    .select({ id: notificationRecipients.id, events: notificationRecipients.events })
    .from(notificationRecipients)
    .where(eq(notificationRecipients.siteId, site.id))
  return [
    {
      key: 'organization',
      label: 'Организация и реквизиты',
      hint: 'Название, ИНН, ОГРН, почта и адрес — для подвала, документов и разметки для поисковиков.',
      to: '/seo/organization' as const,
      hash: undefined,
      done: Boolean(
        organization.name &&
          organization.inn &&
          organization.ogrn &&
          organization.email &&
          organization.address.street,
      ),
    },
    {
      key: 'documents',
      label: 'Документы — подставить своё',
      hint: 'Политика и согласие с данными клиента, без заметки шаблона и заглушек, опубликованы.',
      to: '/pages' as const,
      hash: undefined,
      done: [
        // Политику могли перенести в раздел: тогда её адрес — в настройке
        settings.cookies.policyPage || legalPages.privacy.slug,
        legalPages.consent.slug,
      ].every((slug) => {
        const document = documents.find((page) => page.slug === slug)
        return (
          document?.published &&
          document.published.blocks.length > 0 &&
          !document.published.blocks.some((block) => block.id === LEGAL_NOTE_BLOCK_ID) &&
          !/\[(?:Заполните своё|укажите [^\]]+|Город[^\]]*)\]/i.test(
            JSON.stringify(document.published),
          )
        )
      }),
    },
    {
      key: 'smtp',
      label: 'Почта (SMTP)',
      hint: 'Без неё не уходят письма: заявки, приглашения, сброс пароля.',
      to: '/mail' as const,
      hash: undefined,
      done: smtp,
    },
    {
      key: 'recipients',
      label: 'Получатели заявок',
      hint: 'Кому приходит новая заявка — почтой или в Telegram.',
      to: '/notifications' as const,
      hash: undefined,
      done: recipients.some((recipient) => recipient.events.includes('lead.new')),
    },
    {
      key: 'domain',
      label: 'Домен',
      hint: 'Адрес сайта — для ссылок в письмах, карты сайта и canonical.',
      to: '/seo' as const,
      hash: 'general',
      done: Boolean(effectiveSiteUrl(settings, siteUrl)),
    },
  ]
}
