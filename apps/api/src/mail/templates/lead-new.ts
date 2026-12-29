import { MailAddress, MailLine, MailUrl, PAGE_PATH_MAX } from '@averra/schema'
import { z } from 'zod'
import { html } from '../html'
import { defineMailTemplate } from './define'
import { toMailLine } from './line'

const createdAtFormat = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Europe/Moscow',
})

/**
 * Подпись формы в письме: заголовок блока (до 120) или подвала с пометкой «(подвал сайта)». Приём
 * заявки режет строку этой же функцией и до того же предела, что проверяет шаблон: письмо не упадёт
 * на проверке, если у формы поднимут предел заголовка
 */
export const LEAD_FORM_TITLE_MAX = 120

/** Подпись формы для данных письма «Новая заявка»: одна строка, не длиннее LEAD_FORM_TITLE_MAX */
export const leadFormLine = (label: string) => toMailLine(label, LEAD_FORM_TITLE_MAX, 'Форма')

/**
 * Новая заявка с формы сайта — владельцу или менеджеру (адреса из настроек заявок сайта).
 * Ставит в очередь приём заявки (modules/leads/service.ts) в той же транзакции, что и заявку.
 * Всё, что ввёл посетитель, только подставляется в html`…` и экранируется. Тема собрана из
 * названия сайта — его задаёт студия, а не посетитель. Reply-To — почта посетителя, если он
 * её указал: она прошла MailAddress в схеме формы и проходит ещё раз в renderMail
 */
export const leadNewTemplate = defineMailTemplate({
  id: 'lead-new',
  title: 'Новая заявка',
  description:
    'Уходит на адреса уведомлений сайта (по умолчанию — владельцам), когда посетитель отправил форму',
  scope: 'site',
  vars: {
    siteName: { label: 'Название сайта', value: ({ siteName }) => siteName },
    formTitle: { label: 'Название формы', value: ({ formTitle }) => formTitle },
    pagePath: { label: 'Страница', value: ({ pagePath }) => pagePath },
    when: {
      label: 'Время заявки',
      value: ({ createdAt }) => `${createdAtFormat.format(new Date(createdAt))} по Москве`,
    },
    reply: {
      label: 'Как ответить посетителю',
      value: ({ replyTo }) =>
        replyTo
          ? `Посетитель оставил почту ${replyTo}: «Ответить» в почте напишет ему.`
          : 'Почту посетитель не оставил: ответить можно по контактам из заявки.',
    },
  },
  blocks: {
    fields: {
      label: 'Поля заявки',
      required: true,
      render: ({ fields }, ui) => ({
        html: ui.fieldTable(fields.map(({ label, value }) => [label, value || '—'])),
        text: fields.map(({ label, value }) => `${label}: ${value || '—'}`).join('\n'),
      }),
    },
    button: {
      label: 'Ссылка на заявку',
      render: ({ url }, ui) => ({
        html: ui.button('Открыть заявку в админке', url),
        text: `Заявка в админке: ${url}`,
      }),
    },
  },
  defaultText: {
    subject: 'Новая заявка с сайта «{siteName}»',
    preheader: 'Форма «{formTitle}», {when}',
    body: 'Новая заявка с сайта «{siteName}»: форма «{formTitle}» на странице {pagePath}.\n\n> Когда: {when}\n\n{fields}\n\n{reply}\n\n{button}',
  },
  schema: z.strictObject({
    siteName: MailLine(80),
    formTitle: MailLine(LEAD_FORM_TITLE_MAX),
    // Адрес страницы на сайте: «/», «/o-nas» или страница внутри разделов — с косой чертой впереди
    pagePath: MailLine(PAGE_PATH_MAX + 1),
    // Подписи полей формы и что ввёл посетитель. Многострочное значение сохраняет переводы строк
    fields: z
      .array(z.strictObject({ label: MailLine(80), value: z.string().max(2000) }))
      .min(1)
      .max(12),
    createdAt: z.iso.datetime({ offset: true }),
    // Заявка в админке
    url: MailUrl,
    replyTo: MailAddress.optional(),
  }),
  example: {
    siteName: 'Ремонт квартир под ключ',
    formTitle: 'Оставьте заявку',
    pagePath: '/',
    fields: [
      { label: 'Имя', value: 'Анна' },
      { label: 'Телефон', value: '+7 900 123-45-67' },
      { label: 'Почта', value: 'anna@example.ru' },
      { label: 'Комментарий', value: 'Нужен ремонт ванной.\nУдобно звонить после 18:00.' },
    ],
    createdAt: '2026-10-15T09:30:00.000Z',
    url: 'https://admin.example.ru/leads/example',
    replyTo: 'anna@example.ru',
  },
  render({ siteName, formTitle, pagePath, fields, createdAt, url, replyTo }, ui) {
    const when = `${createdAtFormat.format(new Date(createdAt))} по Москве`
    const intro = `Новая заявка с сайта «${siteName}»: форма «${formTitle}» на странице ${pagePath}.`
    const rows = fields.map(({ label, value }) => [label, value === '' ? '—' : value] as const)
    const reply = replyTo
      ? `Посетитель оставил почту ${replyTo}: «Ответить» в почте напишет ему.`
      : 'Почту посетитель не оставил: ответить можно по контактам из заявки.'
    const text = [
      intro,
      `Когда: ${when}`,
      '',
      ...rows.map(([label, value]) => `${label}: ${value.replaceAll('\n', '\n  ')}`),
      '',
      reply,
      `Заявка в админке: ${url}`,
    ].join('\n')
    return {
      subject: `Новая заявка с сайта «${siteName}»`,
      preheader: `Форма «${formTitle}», ${when}`,
      body: html`${ui.paragraph(intro)}${ui.note(`Когда: ${when}`)}${ui.fieldTable(rows)}${ui.paragraph(reply)}${ui.button('Открыть заявку в админке', url)}`,
      text,
      ...(replyTo === undefined ? {} : { replyTo }),
      footer: replyTo
        ? 'уведомление о заявке с сайта. «Ответить» напишет посетителю'
        : 'уведомление о заявке с сайта, отправлено автоматически',
    }
  },
})
