import { z } from 'zod'
import { DraftVersion } from '../draft-version'
import { Uuid } from '../id'
import { isInternalPath } from '../url'
import { LearnKey } from './common'

export const learnCurrency = 'RUB'
export const learnSaleTerms = [
  { days: 30, label: '1 месяц' },
  { days: 90, label: '3 месяца' },
  { days: 365, label: '12 месяцев' },
  { days: null, label: 'Бессрочно' },
] as const

export const LearnReceiptMode = z.enum(['manual', 'provider'])
export type LearnReceiptMode = z.infer<typeof LearnReceiptMode>
export const LearnSalesSettings = z.object({
  offerPath: z
    .string()
    .trim()
    .max(2048)
    .refine(isInternalPath, 'Укажите путь к оферте на сайте, например /oferta/')
    .nullable(),
  receiptMode: LearnReceiptMode.default('manual'),
})

export const LearnProductInput = z
  .object({
    courseId: Uuid(),
    moduleId: LearnKey.nullable().default(null),
    unitId: Uuid().nullable().default(null),
    title: z.string().trim().min(1).max(128),
    priceKopecks: z.number().int().positive().max(2_147_483_647),
    durationDays: z.number().int().positive().max(36500).nullable(),
    visible: z.boolean(),
    position: z.number().int().min(0).max(2_147_483_647).optional(),
  })
  .refine(({ moduleId, unitId }) => !moduleId || !unitId, {
    path: ['unitId'],
    message: 'Выберите курс, модуль или юнит',
  })
export type LearnProductInput = z.input<typeof LearnProductInput>

export const LearnProductParams = z.object({ productId: Uuid() })
/**
 * Оплата из кабинета: условия, которые ученик видел, — `version` из списка товаров, цена и срок.
 * Необязательны для вкладок прежних версий; если переданы и товар с тех пор изменился, сервер
 * отвечает 409 `payment_terms_changed`
 */
export const LearnCheckoutInput = LearnProductParams.extend({
  priceKopecks: z.number().int().positive().max(2_147_483_647).optional(),
  durationDays: z.number().int().positive().max(36500).nullable().optional(),
  version: DraftVersion.optional(),
  /** Юнит урока, с которого начата покупка: карточка обещает, что он откроется */
  unit: LearnKey.optional(),
  lesson: LearnKey.optional(),
}).refine(({ unit, lesson }) => !lesson || unit, { path: ['unit'], message: 'Укажите юнит урока' })
export type LearnCheckoutInput = z.infer<typeof LearnCheckoutInput>
export const LearnPaymentParams = z.object({ paymentId: Uuid() })
export const LearnProductQuery = z.object({ unit: LearnKey.optional() })
export const LearnPaymentStatus = z.enum(['pending', 'succeeded', 'canceled', 'refunded'])
export type LearnPaymentStatus = z.infer<typeof LearnPaymentStatus>
export const LearnSalesQuery = z.object({
  period: z.enum(['month', 'previous', 'all']).default('month'),
  q: z.string().trim().max(254).optional(),
  status: LearnPaymentStatus.optional(),
  withoutReceipt: z.enum(['true', 'false']).default('false'),
  showTest: z.enum(['true', 'false']).default('false'),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
})
export type LearnSalesQuery = z.output<typeof LearnSalesQuery>
export const learnSalesPageSize = 30
export const LearnReceiptInput = z.object({
  url: z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .nullable()
    .default(null),
})
export const LearnPaymentNotification = z.object({
  event: z.string().min(1).max(80),
  object: z.object({ id: z.string().regex(/^[\w-]{1,128}$/) }),
})

export function formatLearnPrice(kopecks: number) {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: learnCurrency,
    minimumFractionDigits: kopecks % 100 ? 2 : 0,
  }).format(kopecks / 100)
}

export function learnTerm(days: number | null) {
  return learnSaleTerms.find((term) => term.days === days)?.label ?? `Дней доступа: ${days}`
}
