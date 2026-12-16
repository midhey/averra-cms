import { MailLine, MailUrl } from '@averra/schema'
import { z } from 'zod'
import { html } from '../html'
import { defineMailTemplate, formatDays } from './define'

const roles = {
  editor: 'редактор: правите и публикуете страницы и картинки',
  client: 'администратор сайта: ведёте страницы, SEO, заявки, шапку и подвал',
} as const

/** Приглашение участника на сайт. Ставит в очередь createInvitation (modules/invitations) */
export const invitationTemplate = defineMailTemplate({
  id: 'invitation',
  title: 'Приглашение на сайт',
  description: 'Уходит участнику, которого пригласили на сайт: по ссылке он принимает приглашение',
  scope: 'installation',
  vars: {
    inviterName: { label: 'Кто пригласил', value: ({ inviterName }) => inviterName },
    siteName: { label: 'Название сайта', value: ({ siteName }) => siteName },
    role: { label: 'Роль участника', value: ({ role }) => roles[role] },
    expires: { label: 'Срок приглашения', value: ({ expiresInDays }) => formatDays(expiresInDays) },
  },
  blocks: {
    button: {
      label: 'Ссылка приглашения',
      required: true,
      render: ({ url }, ui) => ({
        html: ui.button('Принять приглашение', url),
        text: `Принять приглашение: ${url}`,
      }),
    },
  },
  defaultText: {
    subject: 'Приглашение на сайт «{siteName}» в Averra CMS',
    preheader: '{inviterName} приглашает вас на сайт «{siteName}»',
    body: '{inviterName} приглашает вас работать с сайтом «{siteName}» в Averra CMS.\n\nВаша роль — {role}.\n\nЧтобы принять приглашение, откройте ссылку:\n\n{button}\n\n> Если входа в админку у вас ещё нет, по ссылке вы зададите имя и пароль. Если вход уже есть, войдите своим паролем и подтвердите доступ.\n\n> Ссылка действует {expires} и только один раз.\n\n> Если вы не ждали приглашения, просто удалите письмо.',
  },
  schema: z.strictObject({
    inviterName: MailLine(100),
    siteName: MailLine(80),
    role: z.enum(['editor', 'client']),
    url: MailUrl,
    // Сколько живёт приглашение: по плану — 7 дней
    expiresInDays: z.int().min(1).max(30),
  }),
  example: {
    inviterName: 'Анна из Averra',
    siteName: 'Ремонт квартир под ключ',
    role: 'client',
    url: 'https://admin.example.ru/invite#token=example',
    expiresInDays: 7,
  },
  // В ссылке токен: в очереди он живёт до отправки и не дольше, чем само приглашение
  secret: {
    lifetimeMs: ({ expiresInDays }) => expiresInDays * 24 * 60 * 60 * 1000,
    sealed: ['url'],
  },
  render({ inviterName, siteName, role, url, expiresInDays }, ui) {
    const intro = `${inviterName} приглашает вас работать с сайтом «${siteName}» в Averra CMS.`
    const roleLine = `Ваша роль — ${roles[role]}.`
    const action = 'Чтобы принять приглашение, откройте ссылку:'
    // Письмо не знает, есть ли у адреса вход: это скажет экран по ссылке. Поэтому — оба случая
    const howTo =
      'Если входа в админку у вас ещё нет, по ссылке вы зададите имя и пароль. ' +
      'Если вход уже есть, войдите своим паролем и подтвердите доступ.'
    const expires = `Ссылка действует ${formatDays(expiresInDays)} и только один раз.`
    const ignore = 'Если вы не ждали приглашения, просто удалите письмо.'
    return {
      subject: `Приглашение на сайт «${siteName}» в Averra CMS`,
      preheader: `${inviterName} приглашает вас на сайт «${siteName}»`,
      body: html`${ui.paragraph(intro)}${ui.paragraph(roleLine)}${ui.paragraph(action)}${ui.button('Принять приглашение', url)}${ui.note(howTo)}${ui.note(expires)}${ui.note(ignore)}`,
      text: `${intro}\n${roleLine}\n\n${action}\n${url}\n\n${howTo}\n${expires}\n${ignore}`,
    }
  },
})
