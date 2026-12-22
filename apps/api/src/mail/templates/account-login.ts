import { LearnOtpCode, MailLine } from '@averra/schema'
import { z } from 'zod'
import { html } from '../html'
import { defineMailTemplate, formatMinutes } from './define'

export const accountCodeMinutes = 10
const title = 'Код входа'
const expires = formatMinutes(accountCodeMinutes)

export const accountLoginTemplate = defineMailTemplate({
  id: 'account-login',
  title,
  description: 'Одноразовый код для входа посетителя в личный кабинет сайта',
  scope: 'site',
  vars: {
    siteName: { label: 'Название сайта', value: ({ siteName }) => siteName },
    expires: { label: 'Срок действия кода', value: () => expires },
  },
  blocks: {
    code: {
      label: 'Код входа',
      required: true,
      render: ({ code }, ui) => ({ html: ui.paragraph(code), text: code }),
    },
  },
  defaultText: {
    subject: title,
    preheader: 'Одноразовый код для личного кабинета',
    body: 'Введите этот код для входа в личный кабинет на сайте «{siteName}».\n\n{code}\n\n> Код действует {expires}. Если вы не запрашивали код, проигнорируйте письмо.',
  },
  schema: z.strictObject({ code: LearnOtpCode, siteName: MailLine(80) }),
  example: { code: '123456', siteName: 'Студия ремонта' },
  secret: { lifetimeMs: () => accountCodeMinutes * 60_000, sealed: ['code'] },
  render({ code, siteName }, ui) {
    const intro = `Введите этот код для входа в личный кабинет на сайте «${siteName}».`
    const note = `Код действует ${expires}. Если вы не запрашивали код, проигнорируйте письмо.`
    return {
      subject: title,
      preheader: 'Одноразовый код для личного кабинета',
      body: html`${ui.paragraph(intro)}${ui.paragraph(code)}${ui.note(note)}`,
      text: `${intro}\n\n${code}\n\n${note}`,
    }
  },
})
