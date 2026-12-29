import { MailLine, MailUrl } from '@averra/schema'
import { z } from 'zod'
import { html } from '../html'
import { defineMailTemplate } from './define'

const schema = z.strictObject({
  product: MailLine(128),
  siteName: MailLine(80),
  amount: MailLine(48),
  term: MailLine(100),
  url: MailUrl,
})

function saleTemplate<const Id extends string>(
  id: Id,
  subject: string,
  description: string,
  intro: string,
  button: string,
) {
  return defineMailTemplate({
    id,
    title: subject,
    description,
    scope: 'site',
    vars: {
      product: { label: 'Название товара', value: ({ product }) => product },
      siteName: { label: 'Название сайта', value: ({ siteName }) => siteName },
      amount: { label: 'Сумма', value: ({ amount }) => amount },
      term: { label: 'Срок доступа', value: ({ term }) => term },
    },
    blocks: {
      button: {
        label: 'Ссылка на кабинет или платёж',
        required: true,
        render: ({ url }, ui) => ({ html: ui.button(button, url), text: url }),
      },
    },
    defaultText: { subject, preheader: subject, body: `${intro}\n\n{button}` },
    schema,
    example: {
      product: 'Доступ к курсу',
      siteName: 'Сайт школы',
      amount: '1 490 ₽',
      term: 'Доступ открыт бессрочно.',
      url: 'https://learn.example.ru/',
    },
    render(data, ui) {
      const line = intro.replace(
        /\{(product|siteName|amount|term)\}/g,
        (_match, key: keyof typeof data) => data[key],
      )
      return {
        subject,
        preheader: subject,
        body: html`${ui.paragraph(line)}${ui.button(button, data.url)}`,
        text: `${line}\n\n${data.url}`,
      }
    },
  })
}

export const learnAccessPaidTemplate = saleTemplate(
  'learn-access-paid',
  'Оплата получена',
  'Уходит ученику после оплаты доступа',
  'Оплата «{product}» на сайте «{siteName}» на сумму {amount} получена. {term} Чек пришлёт преподаватель на почту.',
  'Открыть кабинет',
)
export const learnSaleTemplate = saleTemplate(
  'learn-sale',
  'Новая продажа',
  'Уходит владельцам и администраторам сайта после оплаты',
  'На сайте «{siteName}» оплатили «{product}» на сумму {amount}. {term}',
  'Открыть продажи',
)
// Деньги списаны, а доступа нет: ученик удалил аккаунт во время оплаты, оплатил бессрочный доступ
// второй раз или платёжный сервис отклонил автоматический возврат. Без письма владелец узнал бы об
// этом, только заметив продажу
export const learnSaleNoAccessTemplate = saleTemplate(
  'learn-sale-no-access',
  'Оплата без доступа',
  'Уходит владельцам и администраторам сайта, когда оплата прошла, а доступ не выдан',
  'На сайте «{siteName}» оплатили «{product}» на сумму {amount}, но доступ не выдан. {term}',
  'Открыть продажи',
)
export const learnRefundTemplate = saleTemplate(
  'learn-refund',
  'Возврат подтверждён',
  'Уходит ученику после подтверждения возврата',
  'Возврат за «{product}» на сайте «{siteName}» подтверждён. Сумма возврата — {amount}. {term}',
  'Открыть кабинет',
)
