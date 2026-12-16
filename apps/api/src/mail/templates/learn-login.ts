import { LearnOtpCode, MailLine } from '@averra/schema'
import { z } from 'zod'
import { html } from '../html'
import { defineMailTemplate, formatMinutes } from './define'

export const learnOtpMinutes = 10
const title = 'Код входа'
const expires = formatMinutes(learnOtpMinutes)

export const learnLoginTemplate = defineMailTemplate({
  id: 'learn-login',
  title,
  description: 'Одноразовый код для входа ученика в кабинет',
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
    preheader: 'Одноразовый код для кабинета ученика',
    body: 'Введите этот код для входа в кабинет ученика на сайте «{siteName}».\n\n{code}\n\n> Код действует {expires}. Если вы не запрашивали код, проигнорируйте письмо.',
  },
  schema: z.strictObject({ code: LearnOtpCode, siteName: MailLine(80) }),
  example: { code: '123456', siteName: 'Курсы английского' },
  secret: { lifetimeMs: () => learnOtpMinutes * 60_000, sealed: ['code'] },
  render({ code, siteName }, ui) {
    const intro = `Введите этот код для входа в кабинет ученика на сайте «${siteName}».`
    const note = `Код действует ${expires}. Если вы не запрашивали код, проигнорируйте письмо.`
    return {
      subject: title,
      preheader: 'Одноразовый код для кабинета ученика',
      body: html`${ui.paragraph(intro)}${ui.paragraph(code)}${ui.note(note)}`,
      text: `${intro}\n\n${code}\n\n${note}`,
    }
  },
})
