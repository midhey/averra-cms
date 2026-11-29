import { MailLine, MailUrl } from '@averra/schema'
import { z } from 'zod'
import { html } from '../html'
import { defineMailTemplate } from './define'

const subject = 'Приглашение в кабинет ученика'

export const learnInvitationTemplate = defineMailTemplate({
  id: 'learn-invitation',
  title: subject,
  description: 'Уходит будущему ученику по приглашению администратора сайта',
  scope: 'site',
  vars: { siteName: { label: 'Название сайта', value: ({ siteName }) => siteName } },
  blocks: {
    button: {
      label: 'Ссылка на вход',
      required: true,
      render: ({ url }, ui) => ({ html: ui.button('Войти в кабинет', url), text: url }),
    },
  },
  defaultText: {
    subject,
    preheader: 'Войдите в кабинет по коду из письма',
    body: 'Вас приглашают в кабинет ученика сайта «{siteName}». Откройте ссылку и запросите код на свою почту.\n\n{button}',
  },
  schema: z.strictObject({ siteName: MailLine(80), url: MailUrl }),
  example: { siteName: 'Курсы английского', url: 'https://learn.example.ru/login' },
  render({ siteName, url }, ui) {
    const intro = `Вас приглашают в кабинет ученика сайта «${siteName}». Откройте ссылку и запросите код на свою почту.`
    return {
      subject,
      preheader: 'Войдите в кабинет по коду из письма',
      body: html`${ui.paragraph(intro)}${ui.button('Войти в кабинет', url)}`,
      text: `${intro}\n\n${url}`,
    }
  },
})
