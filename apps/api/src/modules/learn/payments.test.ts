import {
  LearnCabinetProducts,
  LearnCourse,
  LearnPaymentParams,
  LearnProductParams,
  LearnSalesSettings,
  learnCurrency,
  settingsVersion,
} from '@averra/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  learnAccess,
  learnCourses,
  learnModuleAccess,
  learnPaidModuleAccess,
  learnPayments,
  learnUnits,
  mailOutbox,
} from '../../db/schema'
import { whileWaiting } from '../../db/testing/while-waiting'
import { memoryMailer } from '../../mail/memory-mailer'
import { PaymentProviderError } from '../../payments/provider'
import { fakePaymentProvider } from '../../payments/testing/fake-provider'
import { yookassaProvider } from '../../payments/yookassa'
import {
  createTestApi,
  createTestApiForTest,
  sendQueue,
  type TestApi,
  testOrigins,
} from '../../testing'
import { importLearnCourses } from './import'
import { dayMs } from './payment-access'
import { noAccessReasons } from './payment-state'
import { abandonedPaymentReason, learnPaymentsService } from './payments'

const course = LearnCourse.parse({
  slug: 'practice',
  content: {
    title: 'Практикум',
    description: '',
    modules: [{ id: 'advanced', title: 'Модуль', description: '' }],
  },
  units: [
    {
      id: 'unit',
      content: { title: 'Юнит', description: '', moduleId: 'advanced' },
      lessons: [{ id: 'lesson', content: { title: 'Закрытый урок', blocks: [] } }],
    },
  ],
})
const root = '/api/learn/app'
const lesson = '/courses/practice/lessons/lesson'
const email = 'buyer@example.test'
type RequestHeaders = ConstructorParameters<typeof Headers>[0]

function request(
  app: TestApi['app'],
  path: string,
  method = 'GET',
  data?: unknown,
  headers?: RequestHeaders,
) {
  const requestHeaders = new Headers(headers)
  if (data !== undefined) requestHeaders.set('Content-Type', 'application/json')
  return app.request(path, {
    method,
    headers: requestHeaders,
    body: data === undefined ? undefined : JSON.stringify(data),
  })
}

describe('Продажа доступа к материалам', () => {
  let api: TestApi
  let fake: ReturnType<typeof fakePaymentProvider>
  let mail: ReturnType<typeof memoryMailer>
  let admin: string
  let owner: Awaited<ReturnType<TestApi['loginAs']>>
  let client: Awaited<ReturnType<TestApi['loginAs']>>
  let courseId: string
  let unitId: string
  let logs: string[]

  beforeEach(async () => {
    fake = fakePaymentProvider()
    mail = memoryMailer()
    logs = []
    // Своё API на тест: закрывается само, даже если beforeEach не уложился в таймаут
    api = await createTestApiForTest({
      learnEnabled: true,
      paymentProvider: fake.provider,
      mail,
      log: (line) => logs.push(line),
    })
    await api.publishPage('privacy')
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const [courseRow] = await api.db.select({ id: learnCourses.id }).from(learnCourses)
    const [unitRow] = await api.db.select({ id: learnUnits.id }).from(learnUnits)
    if (!courseRow || !unitRow) throw new Error('Тестовый курс не создан')
    courseId = courseRow.id
    unitId = unitRow.id
    admin = `/api/sites/${api.demoSiteId}/learn`
    owner = await api.loginAs('owner')
    client = await api.loginAs('client')
  })
  const seller = (path: string, method = 'GET', data?: unknown, headers = owner.headers) =>
    request(api.app, `${admin}/sales${path}`, method, data, headers)
  const notify = (event: string, id: string, other: object = {}) =>
    request(api.app, `${root}/payments/notify/yookassa`, 'POST', {
      event,
      object: { id, ...other },
    })

  async function login(address = email) {
    const student = (path: string, method: string, data: unknown) =>
      request(api.app, `${root}${path}`, method, data, { origin: testOrigins.learn })
    expect((await student('/auth/request', 'POST', { email: address })).status).toBe(200)
    await sendQueue(api)
    const code = mail.sent.findLast(({ to }) => to === address)?.text.match(/^\d{6}$/m)?.[0]
    const response = await student('/auth/verify', 'POST', { email: address, code, consent: true })
    expect(response.status).toBe(200)
    const cookie = response.headers.getSetCookie()[0]?.split(';')[0] ?? ''
    const { id } = (await response.json()) as { id: string }
    return { headers: { origin: testOrigins.learn, cookie }, id }
  }

  async function product(
    target: { unitId?: string; moduleId?: string } = { unitId },
    durationDays: number | null = 30,
  ) {
    const response = await seller(
      '/products',
      'POST',
      {
        courseId,
        ...target,
        title: 'Доступ к практикуму',
        priceKopecks: 149050,
        durationDays,
        visible: true,
      },
      client.headers,
    )
    expect(response.status, await response.clone().text()).toBe(201)
    const { id } = (await response.json()) as { id: string }
    return LearnProductParams.parse({ productId: id }).productId
  }

  async function offer() {
    expect(
      (await seller('/settings', 'PUT', { offerPath: '/oferta/' }, client.headers)).status,
    ).toBe(200)
  }

  const checkout = (productId: string, headers: RequestHeaders) =>
    request(api.app, `${root}/payments`, 'POST', { productId }, headers)

  async function saved(id: string) {
    const [row] = await api.db.select().from(learnPayments).where(eq(learnPayments.id, id))
    if (!row) throw new Error('Платёж не записан')
    return row
  }

  async function createPayment(productId: string, headers: RequestHeaders) {
    const response = await checkout(productId, headers)
    expect(response.status, await response.clone().text()).toBe(200)
    const body = (await response.json()) as {
      id: string
      status: string
      confirmationUrl: string
      returnUrl: string
    }
    const { paymentId } = LearnPaymentParams.parse({ paymentId: body.id })
    const payment = await saved(paymentId)
    if (!payment.providerPaymentId) throw new Error('Провайдер не принял платёж')
    return { ...body, id: paymentId, remote: payment.providerPaymentId, payment }
  }

  async function settle(id: string, state: 'succeeded' | 'canceled' = 'succeeded') {
    fake.setPayment(id, { status: state, method: 'bank_card' })
    const response = await notify(`payment.${state}`, id)
    expect(response.status, await response.text()).toBe(200)
  }

  it('публикует подходящие цены и открывает доступ только после проверки платежа у провайдера', async () => {
    const productId = await product()
    const student = await login()
    const byUnit = `${root}/courses/practice/products?unit=unit`
    expect(await (await request(api.app, byUnit)).json()).toMatchObject({
      offerUrl: null,
      test: null,
      items: [{ id: productId, priceKopecks: 149050 }],
    })
    expect((await request(api.app, `${root}/courses/practice/products?unit=another`)).status).toBe(
      200,
    )
    expect((await checkout(productId, student.headers)).status).toBe(404)
    await offer()
    const publicProducts = await (await request(api.app, byUnit)).json()
    expect(publicProducts).toEqual({
      offerUrl: 'https://example.test/oferta/',
      test: true,
      items: [expect.objectContaining({ id: productId, priceKopecks: 149050 })],
    })
    expect((await checkout(productId, { origin: testOrigins.learn })).status).toBe(401)
    expect(
      (await checkout(productId, { ...student.headers, origin: testOrigins.admin })).status,
    ).toBe(403)
    const created = await createPayment(productId, student.headers)
    expect(created.payment).toMatchObject({
      provider: 'yookassa',
      status: 'pending',
      priceKopecks: 149050,
      currency: learnCurrency,
      test: true,
    })
    expect(created.returnUrl).toBe(`${testOrigins.learn}/pay/${created.id}`)
    expect(await (await checkout(productId, student.headers)).json()).toEqual({
      id: created.id,
      status: 'pending',
      confirmationUrl: created.confirmationUrl,
      returnUrl: created.returnUrl,
    })
    const guest = await login('another@example.test')
    expect(
      (await request(api.app, `${root}/payments/${created.id}`, 'GET', undefined, guest.headers))
        .status,
    ).toBe(404)
    // Платёж ждёт банка: страница оплаты без JavaScript обновляет себя сама (meta refresh) —
    // ученик увидит подтверждение, ничего не нажимая
    const waitingPage = await request(
      api.app,
      `${root}/payments/${created.id}/page`,
      'GET',
      undefined,
      student.headers,
    )
    const waitingHtml = await waitingPage.text()
    expect(waitingHtml).toContain('Ждём подтверждения оплаты')
    expect(waitingHtml).toContain('<meta http-equiv="refresh" content="5" />')

    expect(
      (
        await notify('payment.succeeded', created.remote, {
          status: 'succeeded',
          amount: { value: '1.00' },
        })
      ).status,
    ).toBe(200)
    fake.setPayment(created.remote, {
      status: 'succeeded',
      amount: { kopecks: 12, currency: learnCurrency },
    })
    expect((await notify('payment.succeeded', created.remote)).status).toBe(200)
    fake.setPayment(created.remote, { amount: { kopecks: 149050, currency: 'USD' } })
    expect((await notify('payment.succeeded', created.remote)).status).toBe(200)
    fake.setPayment(created.remote, {
      amount: { kopecks: 149050, currency: learnCurrency },
      paymentId: crypto.randomUUID(),
    })
    expect(
      (await notify('payment.succeeded', created.remote, { metadata: { paymentId: created.id } }))
        .status,
    ).toBe(200)
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(403)
    expect(await api.db.select().from(learnAccess)).toHaveLength(0)
    expect(logs.some((line) => line.includes('несовпадающей операции'))).toBe(true)

    fake.setPayment(created.remote, { paymentId: created.id })
    await settle(created.remote)
    await settle(created.remote)
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(200)
    expect((await saved(created.id)).status).toBe('succeeded')
    expect(await api.db.select().from(learnAccess)).toHaveLength(1)
    const queued = await api.db.select().from(mailOutbox)
    expect(
      queued
        .filter(({ template }) => template === 'learn-access-paid')
        .map(({ recipient }) => recipient),
    ).toEqual([email])
    expect(
      queued
        .filter(({ template }) => template === 'learn-sale')
        .map(({ recipient }) => recipient)
        .sort(),
    ).toEqual([owner.user.email, client.user.email].sort())

    const response = await request(
      api.app,
      `${root}/payments/${created.id}/page`,
      'GET',
      undefined,
      student.headers,
    )
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    const page = await response.text()
    expect(page).toContain('Чек пришлёт преподаватель на почту')
    // Шапка — логотип школы из бренда (как в кабинете), CSS собран из payment-page.scss
    expect(page).toMatch(/<header><a class="brand" href="[^"]+">/u)
    expect(page).toContain('.primary{display:inline-flex')
  })

  it('уведомление о чужом платеже не идёт к провайдеру и не пишется в журнал', async () => {
    const getPayment = vi.spyOn(fake.provider, 'getPayment')
    expect((await notify('payment.succeeded', 'forged-1')).status).toBe(200)
    expect((await notify('payment.canceled', 'forged-2')).status).toBe(200)
    expect(getPayment).not.toHaveBeenCalled()
    expect(logs.some((line) => line.includes('неизвестной'))).toBe(false)
  })

  it('неизвестный возврат проверяется у провайдера один раз, журнал — одной строкой', async () => {
    const getRefund = vi.spyOn(fake.provider, 'getRefund')
    expect((await notify('refund.succeeded', 'unknown-refund')).status).toBe(200)
    expect((await notify('refund.succeeded', 'unknown-refund')).status).toBe(200)
    expect(getRefund).toHaveBeenCalledTimes(1)
    expect((await notify('refund.succeeded', 'another-refund')).status).toBe(200)
    expect(getRefund).toHaveBeenCalledTimes(2)
    expect(logs.filter((line) => line.includes('неизвестной'))).toHaveLength(1)
  })

  it('неизвестные возвраты — общим лимитом: сверх него 429, провайдер повторит позже', async () => {
    const getRefund = vi.spyOn(fake.provider, 'getRefund')
    for (let i = 0; i < 30; i += 1) {
      expect((await notify('refund.succeeded', `flood-${i}`)).status).toBe(200)
    }
    expect((await notify('refund.succeeded', 'flood-last')).status).toBe(429)
    expect(getRefund).toHaveBeenCalledTimes(30)
  })

  it('продлевает оплату за модуль, откатывает последний срок и сохраняет ручную выдачу', async () => {
    await offer()
    const productId = await product({ moduleId: 'advanced' }, 30)
    const student = await login()
    const first = await createPayment(productId, student.headers)
    await settle(first.remote)
    const firstAccess = (await api.db.select().from(learnPaidModuleAccess))[0]?.expiresAt
    expect(firstAccess).toBeInstanceOf(Date)
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(200)
    expect(
      await (
        await request(api.app, `${admin}/students/${student.id}`, 'GET', undefined, owner.headers)
      ).json(),
    ).toMatchObject({
      grants: [{ source: 'payment', module: 'Модуль' }],
      purchases: [{ id: first.id }],
    })
    const access = `${admin}/students/${student.id}/access`
    expect(
      (
        await request(
          api.app,
          access,
          'POST',
          { course: course.slug, target: 'module', module: 'advanced', expiresAt: null },
          owner.headers,
        )
      ).status,
    ).toBe(200)
    const manual = await api.db.select().from(learnModuleAccess)

    const second = await createPayment(productId, student.headers)
    await settle(second.remote)
    await settle(second.remote)
    const secondAccess = (await api.db.select().from(learnPaidModuleAccess))[0]?.expiresAt
    expect(secondAccess?.getTime()).toBe((firstAccess?.getTime() ?? 0) + 30 * dayMs)
    expect((await saved(second.id)).accessExpiresBefore).toEqual(firstAccess)
    expect(await api.db.select().from(learnModuleAccess)).toEqual(manual)

    expect((await seller(`/payments/${second.id}/refund`, 'POST')).status).toBe(200)
    expect((await saved(second.id)).status).toBe('refunded')
    expect((await api.db.select().from(learnPaidModuleAccess))[0]?.expiresAt).toEqual(firstAccess)
    const secondRefund = (await saved(second.id)).providerRefundId
    expect((await notify('refund.succeeded', secondRefund ?? '')).status).toBe(200)
    expect((await seller(`/payments/${first.id}/refund`, 'POST')).status).toBe(200)
    expect(await api.db.select().from(learnPaidModuleAccess)).toHaveLength(0)
    expect(await api.db.select().from(learnModuleAccess)).toEqual(manual)
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(200)
  })

  it('повторяет неизвестный результат с тем же ключом, сверяет статус GET и сохраняет более поздний доступ при возврате', async () => {
    await offer()
    const student = await login()
    const month = await product({}, 30)
    const term = await product({}, 90)
    const make = fake.provider.createPayment
    const creates = vi
      .spyOn(fake.provider, 'createPayment')
      .mockImplementationOnce(async (input) => {
        await make(input)
        throw new PaymentProviderError('unavailable')
      })
    expect((await checkout(month, student.headers)).status).toBe(503)
    const first = await createPayment(month, student.headers)
    expect(creates.mock.calls.map(([input]) => input.paymentId)).toEqual([first.id, first.id])
    fake.setPayment(first.remote, { status: 'succeeded' })
    expect(
      await (
        await request(api.app, `${root}/payments/${first.id}`, 'GET', undefined, student.headers)
      ).json(),
    ).toMatchObject({ status: 'succeeded', access: { expiresAt: expect.any(String) } })
    const second = await createPayment(term, student.headers)
    await settle(second.remote)
    expect((await api.db.select().from(learnAccess))[0]?.expiresAt?.getTime()).toBe(
      ((await saved(first.id)).paidAt?.getTime() ?? 0) + 120 * dayMs,
    )
    fake.nextRefund('pending')
    const refund = `/payments/${first.id}/refund`
    expect(await (await seller(refund, 'POST')).json()).toMatchObject({
      status: 'succeeded',
      refundStatus: 'pending',
    })
    const pending = await saved(first.id)
    await seller(refund, 'POST')
    expect((await saved(first.id)).refundId).toBe(pending.refundId)
    if (!pending.providerRefundId) throw new Error('Нет id возврата')
    fake.setRefund(pending.providerRefundId, { status: 'succeeded' })
    expect((await notify('refund.succeeded', pending.providerRefundId)).status).toBe(200)
    expect((await saved(first.id)).status).toBe('refunded')
    expect((await api.db.select().from(learnAccess))[0]?.expiresAt?.getTime()).toBe(
      ((await saved(second.id)).paidAt?.getTime() ?? 0) + 90 * dayMs,
    )
  })

  it.each([true, false])(
    'проверяет режим предыдущего платежа в текущем магазине (%s)',
    async (sameShop) => {
      await offer()
      const student = await login()
      await createPayment(await product(), student.headers)
      const shopInfo = vi.spyOn(fake.provider, 'shopInfo').mockResolvedValue({ shopId: '123456' })
      if (!sameShop) {
        vi.spyOn(fake.provider, 'getPayment').mockRejectedValue(
          new PaymentProviderError('not_found'),
        )
      }
      const products = await request(api.app, `${root}/courses/practice/products`)
      expect(products.status).toBe(200)
      expect(await products.json()).toMatchObject({ test: sameShop ? true : null })
      expect(await (await seller('/settings')).json()).toMatchObject({
        test: sameShop ? true : null,
      })
      expect(shopInfo).toHaveBeenCalledTimes(1)
    },
  )

  it('путь к оферте, который сменили в другом месте, не затирается', async () => {
    await offer()
    const fields = LearnSalesSettings.keyof().options
    const read = async () => (await (await seller('/settings')).json()) as object
    const opened = settingsVersion(await read(), fields)
    const save = (offerPath: string, version: string) =>
      seller(`/settings?version=${version}`, 'PUT', { offerPath })
    expect((await save('/oferta-2/', opened)).status).toBe(200)
    expect((await save('/oferta-3/', opened)).status).toBe(409)
    const settings = await read()
    expect(settings).toMatchObject({ offerPath: '/oferta-2/' })
    expect((await save('/oferta-3/', settingsVersion(settings, fields))).status).toBe(200)
  })

  it('фильтрует тестовые возвраты в списке и сводке, сохраняет чеки при снятии товара с продажи', async () => {
    await offer()
    const student = await login()
    const productId = await product()
    const first = await createPayment(productId, student.headers)
    await settle(first.remote)
    expect((await seller(`/payments/${first.id}/refund`, 'POST')).status).toBe(200)
    const query = '/payments?period=all'
    const empty = { received: 0, paid: 0, refunds: 0, withoutReceipt: 0 }
    expect(await (await seller(query)).json()).toMatchObject({
      total: 0,
      items: [],
      summary: empty,
    })
    expect(await (await seller(`${query}&showTest=true`)).json()).toMatchObject({
      total: 1,
      summary: empty,
      items: [{ id: first.id, status: 'refunded', test: true }],
    })
    const second = await createPayment(productId, student.headers)
    fake.setPayment(second.remote, { test: false })
    await settle(second.remote)
    const id = second.id
    const summaries = () => seller('/payments?period=all&withoutReceipt=true')
    expect(await (await summaries()).json()).toMatchObject({
      total: 1,
      summary: { received: 149050, paid: 1, refunds: 0, withoutReceipt: 1 },
      items: [{ id }],
    })
    expect(await (await seller(`${query}&showTest=true`)).json()).toMatchObject({
      total: 2,
      summary: { received: 149050, paid: 1, refunds: 0, withoutReceipt: 1 },
    })
    const receipt = `https://receipt.example.test/${id}`
    expect(
      (await seller(`/payments/${id}/receipt`, 'PUT', { url: receipt }, client.headers)).status,
    ).toBe(200)
    expect(await (await summaries()).json()).toMatchObject({
      total: 0,
      summary: { withoutReceipt: 0 },
    })
    expect(await (await seller(`/payments/${id}`)).json()).toMatchObject({
      receiptUrl: receipt,
      access: { source: 'payment' },
      method: 'bank_card',
    })
    expect((await seller(`/products/${productId}`, 'DELETE')).status).toBe(200)
    expect(
      await (await request(api.app, `${root}/courses/practice/products`)).json(),
    ).toMatchObject({ items: [] })
    expect((await checkout(productId, student.headers)).status).toBe(404)
    expect((await saved(id)).status).toBe('succeeded')
    expect((await seller(`/payments/${id}/refund`, 'POST')).status).toBe(200)
    expect(await (await summaries()).json()).toMatchObject({
      total: 0,
      summary: { received: 149050, paid: 1, refunds: 149050 },
    })
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(403)
    expect(
      (
        await request(
          api.app,
          `${admin}/students/${student.id}`,
          'DELETE',
          undefined,
          owner.headers,
        )
      ).status,
    ).toBe(200)
    expect(await saved(id)).toMatchObject({ studentId: null, receiptUrl: null, status: 'refunded' })
    expect(
      (await api.db.select().from(mailOutbox)).filter(({ recipient }) => recipient === email),
    ).toHaveLength(0)
  })

  it('учитывает частичный возврат из кабинета провайдера и возвращает остаток из админки', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product(), student.headers)
    fake.setPayment(created.remote, { test: false })
    await settle(created.remote)
    const open = async () =>
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status
    const summary = async () =>
      ((await (await seller('/payments?period=all')).json()) as { summary: object }).summary

    const part = fake.cabinetRefund(created.remote, 50000)
    expect((await notify('refund.succeeded', part)).status).toBe(200)
    // Повтор уведомления не считает возврат дважды
    expect((await notify('refund.succeeded', part)).status).toBe(200)
    expect(await saved(created.id)).toMatchObject({ status: 'succeeded', refundStatus: null })
    expect(await open()).toBe(200)
    expect(await summary()).toMatchObject({ received: 149050, refunds: 50000 })
    expect(await (await seller(`/payments/${created.id}`)).json()).toMatchObject({
      status: 'succeeded',
      refundedKopecks: 50000,
      refunds: [{ amountKopecks: 50000 }],
    })
    expect(await (await seller('/payments?period=all')).json()).toMatchObject({
      items: [{ id: created.id, refundedKopecks: 50000 }],
    })
    expect((await api.db.select().from(mailOutbox)).map(({ template }) => template)).not.toContain(
      'learn-refund',
    )

    const refunds = vi.spyOn(fake.provider, 'createRefund')
    expect((await seller(`/payments/${created.id}/refund`, 'POST')).status).toBe(200)
    expect(refunds.mock.calls[0]?.[0].amount).toEqual({ kopecks: 99050, currency: learnCurrency })
    expect((await saved(created.id)).status).toBe('refunded')
    expect(await open()).toBe(403)
    expect(await summary()).toMatchObject({ received: 149050, refunds: 149050 })
  })

  it.each([
    ['частичный', 50000, { status: 'succeeded', sale: 2, paid: 1, refund: 0 }],
    ['полный', 149050, { status: 'refunded', sale: 0, paid: 0, refund: 1 }],
  ] as const)(
    '%s возврат пришёл раньше уведомления об оплате: письма — по итогу покупки',
    async (_kind, kopecks, expected) => {
      await offer()
      const student = await login()
      const created = await createPayment(await product(), student.headers)
      fake.setPayment(created.remote, { status: 'succeeded', method: 'bank_card' })
      const refund = fake.cabinetRefund(created.remote, kopecks)
      expect((await notify('refund.succeeded', refund)).status).toBe(200)
      await settle(created.remote)
      expect((await notify('refund.succeeded', refund)).status).toBe(200)

      expect((await saved(created.id)).status).toBe(expected.status)
      const letters = await api.db.select().from(mailOutbox)
      const count = (name: string) => letters.filter(({ template }) => template === name).length
      expect(count('learn-sale')).toBe(expected.sale)
      expect(count('learn-access-paid')).toBe(expected.paid)
      expect(count('learn-refund')).toBe(expected.refund)
      expect(count('learn-sale-no-access')).toBe(0)
    },
  )

  it('два частичных возврата из кабинета на всю сумму закрывают платёж и снимают доступ', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product(), student.headers)
    fake.setPayment(created.remote, { test: false })
    await settle(created.remote)
    for (const kopecks of [50000, 99050]) {
      const id = fake.cabinetRefund(created.remote, kopecks)
      expect((await notify('refund.succeeded', id)).status).toBe(200)
    }
    expect((await saved(created.id)).status).toBe('refunded')
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(403)
    expect(await (await seller('/payments?period=all')).json()).toMatchObject({
      summary: { received: 149050, refunds: 149050 },
    })
    // Возврат больше цены платежа не принимается
    const second = await createPayment(await product({}, 90), student.headers)
    await settle(second.remote)
    const excess = fake.cabinetRefund(second.remote, 149051)
    expect((await notify('refund.succeeded', excess)).status).toBe(200)
    expect((await saved(second.id)).status).toBe('succeeded')
  })

  it('через две минуты без ответа провайдера разрешает оплату на другой срок', async () => {
    await offer()
    const student = await login()
    const month = await product({ unitId }, 30)
    const lifetime = await product({ unitId }, null)
    vi.spyOn(fake.provider, 'createPayment').mockRejectedValueOnce(
      new PaymentProviderError('unavailable'),
    )
    expect((await checkout(month, student.headers)).status).toBe(503)
    await api.db.update(learnPayments).set({ createdAt: new Date(Date.now() - 2 * 60_000) })
    expect((await checkout(lifetime, student.headers)).status).toBe(200)
  })

  it.each([false, true])(
    'пока провайдер создаёт платёж, другую длительность не оплачивают (повтор — %s)',
    async (retry) => {
      await offer()
      const student = await login()
      const month = await product({ unitId }, 30)
      const lifetime = await product({ unitId }, null)
      const create = fake.provider.createPayment
      const creates = vi.spyOn(fake.provider, 'createPayment')
      if (retry) {
        creates.mockRejectedValueOnce(new PaymentProviderError('unavailable'))
        expect((await checkout(month, student.headers)).status).toBe(503)
        await api.db.update(learnPayments).set({ createdAt: new Date(Date.now() - 10 * 60_000) })
        creates.mockClear()
      }
      const start = Promise.withResolvers<void>()
      const resume = Promise.withResolvers<void>()
      creates.mockImplementationOnce(async (input) => {
        start.resolve()
        await resume.promise
        return create(input)
      })
      const first = checkout(month, student.headers)
      await start.promise
      const other = await checkout(lifetime, student.headers)
      resume.resolve()
      expect((await first).status).toBe(200)
      expect(other.status).toBe(409)
      expect(creates).toHaveBeenCalledTimes(1)
    },
  )

  it('после суток без ответа провайдера закрывает зависшую попытку и начинает новую', async () => {
    await offer()
    const student = await login()
    const productId = await product()
    vi.spyOn(fake.provider, 'createPayment').mockRejectedValueOnce(
      new PaymentProviderError('unavailable'),
    )
    expect((await checkout(productId, student.headers)).status).toBe(503)
    const [stuck] = await api.db.select().from(learnPayments)
    if (!stuck) throw new Error('Попытка оплаты не записана')
    expect(stuck).toMatchObject({ status: 'pending', providerPaymentId: null })
    await api.db
      .update(learnPayments)
      .set({ createdAt: new Date(Date.now() - 24 * 60 * 60_000) })
      .where(eq(learnPayments.id, stuck.id))

    const fresh = await createPayment(productId, student.headers)
    expect(fresh.id).not.toBe(stuck.id)
    expect(await saved(stuck.id)).toMatchObject({
      status: 'canceled',
      cancellationReason: abandonedPaymentReason,
    })
    await settle(fresh.remote)
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(200)
  })

  it('сверяет цену и срок, которые видел ученик, и пишет срок в описание платежа', async () => {
    await offer()
    const student = await login()
    const productId = await product()
    const pay = (terms: object) =>
      request(api.app, `${root}/payments`, 'POST', { productId, ...terms }, student.headers)
    // Вкладка открыта до правки товара: срок был 12 месяцев, теперь 30 дней
    const stale = await pay({ priceKopecks: 149050, durationDays: 365 })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: { code: 'payment_terms_changed' } })
    expect((await pay({ priceKopecks: 99000, durationDays: 30 })).status).toBe(409)
    expect(await api.db.select().from(learnPayments)).toHaveLength(0)

    const creates = vi.spyOn(fake.provider, 'createPayment')
    expect((await pay({ priceKopecks: 149050, durationDays: 30 })).status).toBe(200)
    expect(creates.mock.calls[0]?.[0].description).toBe('Доступ к практикуму · 1 месяц')
  })

  it('для прежнего кабинета без версии сверяет переданные цену и срок после смены цели', async () => {
    await offer()
    const student = await login()
    const productId = await product()
    const old = { productId, priceKopecks: 149050, durationDays: 30 }
    const updated = await seller(`/products/${productId}`, 'PUT', {
      courseId,
      moduleId: 'advanced',
      title: 'Доступ к практикуму',
      priceKopecks: 149050,
      durationDays: 30,
      visible: true,
    })
    expect(updated.status).toBe(200)
    expect((await request(api.app, `${root}/payments`, 'POST', old, student.headers)).status).toBe(
      200,
    )
    expect(await api.db.select().from(learnPayments)).toMatchObject([
      { moduleId: 'advanced', status: 'pending' },
    ])
  })

  it('не продаёт другой материал и в другом режиме магазина, чем было в карточке', async ({
    onTestFinished,
  }) => {
    await offer()
    const student = await login()
    const productId = await product()
    const card = async () => {
      const response = await request(api.app, `${root}/courses/practice/products`)
      const { items } = LearnCabinetProducts.parse(await response.json())
      const [{ id, priceKopecks, durationDays, version } = {}] = items
      expect(version).toBeTruthy()
      return { productId: id, priceKopecks, durationDays, version }
    }
    const pay = (terms: object) =>
      request(api.app, `${root}/payments`, 'POST', terms, student.headers)
    const creates = vi.spyOn(fake.provider, 'createPayment')
    const refused = async (terms: object) => {
      const response = await pay(terms)
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ error: { code: 'payment_terms_changed' } })
      expect(creates).not.toHaveBeenCalled()
      expect(await api.db.select().from(learnPayments)).toHaveLength(0)
    }

    // Название, цена и срок прежние, сменилась только цель: был юнит, стал модуль
    const unitCard = await card()
    const values = { courseId, title: 'Доступ к практикуму', priceKopecks: 149050, visible: true }
    const target = { moduleId: 'advanced', durationDays: 30 }
    const moved = await seller(`/products/${productId}`, 'PUT', { ...values, ...target })
    expect(moved.status, await moved.clone().text()).toBe(200)
    await refused(unitCard)

    // Карточка обещала «деньги не спишутся», а магазин с тех пор подключили боевой
    const testCard = await card()
    vi.spyOn(fake.provider, 'shopInfo').mockResolvedValue({ shopId: '654321', test: false })
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000)
    onTestFinished(() => clock.mockRestore())
    await refused(testCard)

    expect((await pay(await card())).status).toBe(200)
    expect(creates).toHaveBeenCalledTimes(1)
  })

  it('не продаёт модуль, из которого ушёл юнит, с урока которого начали покупку', async () => {
    await offer()
    const student = await login()
    const productId = await product({ moduleId: 'advanced' }, 30)
    const pay = () =>
      request(api.app, `${root}/payments`, 'POST', { productId, unit: 'unit' }, student.headers)
    const place = (moduleId: string) =>
      api.db
        .update(learnUnits)
        .set({ published: { title: 'Юнит', description: '', moduleId } })
        .where(eq(learnUnits.id, unitId))
    await place('basics')
    const refused = await pay()
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ error: { code: 'payment_terms_changed' } })
    expect(await api.db.select().from(learnPayments)).toHaveLength(0)
    await place('advanced')
    expect((await pay()).status).toBe(200)
  })

  it.each(['юнит сменил модуль', 'урок удалён', 'урок перенесён импортом'])(
    'проверяет обещанный урок при оплате и перед выдачей, если %s',
    async (change) => {
      await offer()
      const student = await login()
      const productId = await product({ moduleId: 'advanced' })
      const pay = (context: object) =>
        request(api.app, `${root}/payments`, 'POST', { productId, ...context }, student.headers)
      const context = { unit: 'unit', lesson: 'lesson' }
      const opened = await pay(context)
      expect(opened.status).toBe(200)
      const { id } = (await opened.json()) as { id: string }
      const { providerPaymentId } = await saved(id)
      if (!providerPaymentId) throw new Error('Нет страницы оплаты')
      const edit = (path: string, method: string, data?: unknown) =>
        request(api.app, `${admin}/courses/practice${path}`, method, data, owner.headers)
      if (change === 'юнит сменил модуль') {
        const content = { title: 'Юнит', description: '' }
        expect((await edit('/units/unit', 'PUT', { content, access: 'locked' })).status).toBe(200)
        expect((await edit('/publish', 'POST')).status).toBe(200)
      } else if (change === 'урок удалён') {
        expect((await edit('/lessons/lesson', 'DELETE')).status).toBe(200)
      } else {
        const [unit] = course.units
        if (!unit) throw new Error('Нет юнита')
        await importLearnCourses(api.db, api.demoSiteId, [
          {
            ...course,
            units: [
              { ...unit, lessons: [] },
              { ...unit, id: 'next', content: { title: 'Другой', description: '' } },
            ],
          },
        ])
      }
      const refunds = vi.spyOn(fake.provider, 'createRefund')
      await settle(providerPaymentId)
      await settle(providerPaymentId)
      expect(await saved(id)).toMatchObject({ status: 'refunded', accessId: null })
      expect(refunds).toHaveBeenCalledTimes(1)
      expect(await api.db.select().from(learnPaidModuleAccess)).toHaveLength(0)
      const templates = (await api.db.select().from(mailOutbox)).map(({ template }) => template)
      expect(templates).not.toContain('learn-sale')
      expect(templates).not.toContain('learn-access-paid')
      const creates = vi.spyOn(fake.provider, 'createPayment')
      expect((await pay(context)).status).toBe(409)
      expect(creates).not.toHaveBeenCalled()
    },
  )

  it('не повторяет платёж без урока для покупки с урока', async () => {
    await offer()
    const student = await login()
    const productId = await product()
    const old = await createPayment(productId, student.headers)
    const pay = () =>
      request(
        api.app,
        `${root}/payments`,
        'POST',
        { productId, unit: 'unit', lesson: 'lesson' },
        student.headers,
      )
    const { id } = (await (await pay()).json()) as { id: string }
    expect(id).not.toBe(old.id)
    expect(await (await pay()).json()).toMatchObject({ id })
  })

  it.each([true, false])(
    'не открывает одновременно срочную и бессрочную оплату одного юнита (бессрочная первой — %s)',
    async (lifetimeFirst) => {
      await offer()
      const student = await login()
      const first = await createPayment(
        await product({ unitId }, lifetimeFirst ? null : 30),
        student.headers,
      )
      const other = await product({ unitId }, lifetimeFirst ? 30 : null)
      const creates = vi.spyOn(fake.provider, 'createPayment')
      expect((await checkout(other, student.headers)).status).toBe(409)
      expect(creates).not.toHaveBeenCalled()
      fake.setPayment(first.remote, { status: 'canceled' })
      expect((await checkout(other, student.headers)).status).toBe(200)
    },
  )

  it('отказывает в срочной покупке уже оплаченного бессрочно юнита до страницы оплаты', async () => {
    await offer()
    const student = await login()
    const first = await createPayment(await product({ unitId }, null), student.headers)
    await settle(first.remote)
    const creates = vi.spyOn(fake.provider, 'createPayment')
    const response = await checkout(await product(), student.headers)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: { code: 'access_exists' } })
    expect(creates).not.toHaveBeenCalled()
  })

  it('не записывает ссылку на чек после удаления ученика, отметка без ссылки доступна', async () => {
    await offer()
    const student = await login()
    const payment = await createPayment(await product(), student.headers)
    await settle(payment.remote)
    expect(
      (
        await request(
          api.app,
          `${admin}/students/${student.id}`,
          'DELETE',
          undefined,
          owner.headers,
        )
      ).status,
    ).toBe(200)
    const path = `/payments/${payment.id}`
    const mark = (url: string | null) => seller(`${path}/receipt`, 'PUT', { url })
    expect((await mark('https://receipt.example.test/anna')).status).toBe(409)
    expect((await mark(null)).status).toBe(200)
    expect(await saved(payment.id)).toMatchObject({ studentId: null, receiptUrl: null })
    expect(await (await seller(path)).json()).toMatchObject({ receiptUrl: null })
  })

  it('не продаёт бессрочный доступ поверх купленного бессрочного, а продление срочного — да', async () => {
    await offer()
    const student = await login()
    const lifetime = await product({}, null)
    const first = await createPayment(lifetime, student.headers)
    await settle(first.remote)
    const again = await checkout(lifetime, student.headers)
    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ error: { code: 'access_exists' } })
    // Бессрочный юнит при бессрочном курсе тоже ничего не даёт
    const unitLifetime = await product({ unitId }, null)
    expect((await checkout(unitLifetime, student.headers)).status).toBe(409)
    expect(await api.db.select().from(learnPayments)).toHaveLength(1)

    // Бессрочный курс уже включает и модуль на любой срок
    const term = await product({ moduleId: 'advanced' }, 30)
    expect((await checkout(term, student.headers)).status).toBe(409)

    // Другой ученик без доступа покупает бессрочный как обычно
    const other = await login('other@example.test')
    expect((await checkout(lifetime, other.headers)).status).toBe(200)
  })

  // Весь курс оплачен первым — юнит из него уже ничего не добавляет. Наоборот — добавляет
  it.each([
    ['курс, потом юнит', 'refunded', 1],
    ['юнит, потом курс', 'succeeded', 2],
  ] as const)(
    'возвращает вторую бессрочную оплату, только если она ничего не дала (%s)',
    async (order, status, grants) => {
      await offer()
      const student = await login()
      const payCourse = await createPayment(await product({}, null), student.headers)
      const payUnit = await createPayment(await product({ unitId }, null), student.headers)
      const courseFirst = order === 'курс, потом юнит'
      const [first, second] = courseFirst ? [payCourse, payUnit] : [payUnit, payCourse]
      await settle(first.remote)
      await settle(second.remote)
      expect((await saved(first.id)).status).toBe('succeeded')
      expect((await saved(second.id)).status).toBe(status)
      expect(await api.db.select().from(learnAccess)).toHaveLength(grants)
    },
  )

  it('две оплаты одного бессрочного доступа: одна покупка, один возврат и одно письмо владельцу', async () => {
    await offer()
    const student = await login()
    const [first, second] = [
      await createPayment(await product({}, null), student.headers),
      await createPayment(await product({}, null), student.headers),
    ]
    const refunds = vi.spyOn(fake.provider, 'createRefund')
    fake.nextRefund('pending')
    // Оплатили позже открытую страницу, потом прежнюю
    await settle(second.remote)
    await settle(first.remote)
    await settle(first.remote)
    await settle(second.remote)

    expect(await saved(second.id)).toMatchObject({ status: 'succeeded', refundStatus: null })
    const extra = await saved(first.id)
    expect(extra).toMatchObject({ status: 'succeeded', accessId: null, refundStatus: 'pending' })
    expect(refunds).toHaveBeenCalledTimes(1)
    expect(await api.db.select().from(learnAccess)).toMatchObject([{ expiresAt: null }])
    if (!extra.providerRefundId) throw new Error('Нет id возврата')
    fake.setRefund(extra.providerRefundId, { status: 'succeeded' })
    for (let repeat = 0; repeat < 2; repeat += 1)
      expect((await notify('refund.succeeded', extra.providerRefundId)).status).toBe(200)

    expect((await saved(first.id)).status).toBe('refunded')
    expect(refunds).toHaveBeenCalledTimes(1)
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(200)
    const letters = await api.db.select().from(mailOutbox)
    const count = (name: string) => letters.filter(({ template }) => template === name).length
    // Владельцев двое (владелец установки и администратор сайта), ученик один
    expect(count('learn-sale')).toBe(2)
    expect(count('learn-access-paid')).toBe(1)
    expect(count('learn-refund')).toBe(1)
    const notices = letters.filter(({ template }) => template === 'learn-sale-no-access')
    expect(notices).toHaveLength(2)
    for (const { data } of notices) expect(data).toMatchObject({ term: noAccessReasons.duplicate })
  })

  it('не повторяет ожидающий платёж после смены цены, магазина или его отмены', async () => {
    await offer()
    const student = await login()
    const productId = await product()
    const first = await createPayment(productId, student.headers)
    const update = await seller(
      `/products/${productId}`,
      'PUT',
      {
        courseId,
        unitId,
        title: 'Доступ к практикуму',
        priceKopecks: 99000,
        durationDays: 30,
        visible: true,
      },
      client.headers,
    )
    expect(update.status, await update.clone().text()).toBe(200)
    const repriced = await createPayment(productId, student.headers)
    expect(repriced.id).not.toBe(first.id)
    expect(repriced.payment.priceKopecks).toBe(99000)
    // Старую попытку ученик мог оплатить в другой вкладке: она ждёт уведомления.
    expect((await saved(first.id)).status).toBe('pending')

    // Ключи магазина сменили: прежний платёж новый магазин не знает.
    const getPayment = fake.provider.getPayment
    vi.spyOn(fake.provider, 'getPayment').mockImplementation(async (id) => {
      if (id === repriced.remote) throw new PaymentProviderError('not_found')
      return getPayment(id)
    })
    const otherShop = await createPayment(productId, student.headers)
    expect(otherShop.id).not.toBe(repriced.id)
    expect(otherShop.confirmationUrl).not.toBe(repriced.confirmationUrl)
    expect(await (await checkout(productId, student.headers)).json()).toMatchObject({
      id: otherShop.id,
    })

    fake.setPayment(otherShop.remote, { status: 'canceled' })
    const retried = await createPayment(productId, student.headers)
    expect(retried.id).not.toBe(otherShop.id)
    expect((await saved(otherShop.id)).status).toBe('canceled')
  })

  async function confirmedRemoval() {
    const path = `${admin}/courses/practice/units/unit`
    const { version } = (await (
      await request(api.app, `${path}/sales`, 'GET', undefined, owner.headers)
    ).json()) as { version: string }
    return `${path}?paid=confirm&salesVersion=${version}`
  }

  it('просит заново подтвердить удаление после покупки из открытой страницы оплаты', async () => {
    await offer()
    const student = await login()
    const payment = await createPayment(await product(), student.headers)
    const path = `${admin}/courses/practice/units/unit`
    const sales = (await (
      await request(api.app, `${path}/sales`, 'GET', undefined, owner.headers)
    ).json()) as { version: string }
    await settle(payment.remote)
    const remove = await request(
      api.app,
      `${path}?paid=confirm&salesVersion=${sales.version}`,
      'DELETE',
      undefined,
      owner.headers,
    )
    expect(remove.status).toBe(409)
    expect(await remove.json()).toMatchObject({
      error: { message: expect.stringContaining('1 действующий платный доступ') },
    })
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(200)
  })

  it('обновляет предупреждение о переносе при появлении второго покупателя', async () => {
    await offer()
    const productId = await product({ moduleId: 'advanced' })
    const first = await login()
    await settle((await createPayment(productId, first.headers)).remote)
    const unit = `${admin}/courses/practice/units/unit`
    expect(
      (
        await request(
          api.app,
          unit,
          'PUT',
          { content: { title: 'Юнит', description: '' }, access: 'locked' },
          owner.headers,
        )
      ).status,
    ).toBe(200)
    const publish = (data: object) =>
      request(api.app, `${unit}/publish`, 'POST', data, owner.headers)
    const warning = (await (await publish({})).json()) as { salesVersion: string }
    const second = await login('second@example.test')
    await settle((await createPayment(productId, second.headers)).remote)
    const stale = await publish({ paid: 'confirm', salesVersion: warning.salesVersion })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({
      error: { message: expect.stringContaining('2 действующих платных доступа') },
    })
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, second.headers)).status,
    ).toBe(200)
  })

  it('перед удалением юнита называет число платных доступов и товаров, товар — «Не продаётся»', async () => {
    await offer()
    const student = await login()
    const productId = await product()
    const created = await createPayment(productId, student.headers)
    await settle(created.remote)
    const unitPath = `${admin}/courses/practice/units/unit`
    const sales = async () =>
      (await request(api.app, `${unitPath}/sales`, 'GET', undefined, owner.headers)).json()
    expect(await sales()).toMatchObject({ paidGrants: 1, moduleGrants: 0, products: 1 })
    // Истёкший доступ покупатель уже не теряет
    const [grant] = await api.db.select().from(learnAccess)
    if (!grant) throw new Error('Доступ не выдан')
    await api.db
      .update(learnAccess)
      .set({ expiresAt: new Date(Date.now() - dayMs) })
      .where(eq(learnAccess.id, grant.id))
    expect(await sales()).toMatchObject({ paidGrants: 0, moduleGrants: 0, products: 1 })
    await api.db
      .update(learnAccess)
      .set({ expiresAt: grant.expiresAt })
      .where(eq(learnAccess.id, grant.id))

    const refused = await request(api.app, unitPath, 'DELETE', undefined, owner.headers)
    expect(refused.status).toBe(409)
    const { error } = (await refused.json()) as { error: { message: string } }
    expect(error.message).toContain('1 действующий платный доступ')
    expect(error.message).toContain('1 товар')
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(200)

    const confirmed = await confirmedRemoval()
    expect((await request(api.app, confirmed, 'DELETE', undefined, owner.headers)).status).toBe(200)
    expect(await (await seller('/products')).json()).toMatchObject({
      items: [{ id: productId, visible: true, archivedAt: null, onSale: false }],
    })
    expect((await checkout(productId, student.headers)).status).toBe(404)
  })

  it('перед переносом юнита из купленного модуля и его удалением называет число покупателей модуля', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product({ moduleId: 'advanced' }), student.headers)
    await settle(created.remote)
    const coursePath = `${admin}/courses/practice`
    const send = (path: string, method: string, data?: unknown) =>
      request(api.app, `${coursePath}${path}`, method, data, owner.headers)
    const opened = async () =>
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status
    expect(await opened()).toBe(200)

    const { title, description } = course.content
    const modules = [...course.content.modules, { id: 'next', title: 'Второй', description: '' }]
    expect((await send('', 'PUT', { content: { title, description, modules } })).status).toBe(200)
    expect((await send('/publish', 'POST')).status).toBe(200)
    const move = async (moduleId?: string) => {
      const content = { title: 'Юнит', description: '', ...(moduleId && { moduleId }) }
      const moved = await send('/units/unit', 'PUT', { content, access: 'locked' })
      expect(moved.status, await moved.clone().text()).toBe(200)
    }

    for (const [path, data] of [
      ['/publish', {}],
      ['/units/unit/publish', {}],
      ['/publish-units', { ids: ['unit'] }],
    ] as const) {
      for (const moduleId of ['next', undefined]) {
        await move(moduleId)
        const refused = await send(path, 'POST', data)
        expect(refused.status, path).toBe(409)
        const { error } = (await refused.json()) as { error: { code: string; message: string } }
        expect(error.code).toBe('paid_access')
        expect(error.message).toContain('1 действующий платный доступ')
        expect(error.message).toContain('«Юнит» — из модуля «Модуль»')
        expect(await opened()).toBe(200)
      }
    }

    // Истёкший доступ покупатель уже не теряет
    const [grant] = await api.db.select().from(learnPaidModuleAccess)
    if (!grant) throw new Error('Доступ не выдан')
    const expires = (expiresAt: Date | null) =>
      api.db.update(learnPaidModuleAccess).set({ expiresAt })
    const sales = async () => (await send('/units/unit/sales', 'GET')).json()
    expect(await sales()).toMatchObject({ paidGrants: 0, moduleGrants: 1, products: 0 })
    await expires(new Date(Date.now() - dayMs))
    expect(await sales()).toMatchObject({ paidGrants: 0, moduleGrants: 0, products: 0 })
    await expires(grant.expiresAt)

    const removal = await send('/units/unit', 'DELETE')
    expect(removal.status).toBe(409)
    expect(await removal.json()).toMatchObject({
      error: { message: expect.stringContaining('1 действующий платный доступ к модулю') },
    })

    // Права покупателей публикация не меняет: владелец решает сам, выдача остаётся на модуль
    await move('next')
    const { salesVersion } = (await (await send('/publish', 'POST')).json()) as {
      salesVersion: string
    }
    expect((await send('/publish', 'POST', { paid: 'confirm', salesVersion })).status).toBe(200)
    expect(await opened()).toBe(403)
    expect(await api.db.select().from(learnPaidModuleAccess)).toEqual([grant])
    // Юнит уже в новом модуле: следующая публикация ни о чём не спрашивает
    expect((await send('/publish', 'POST')).status).toBe(200)
    expect((await send('/units/unit', 'DELETE')).status).toBe(200)
  })

  it('не предупреждает о переносе юнита, уроки которого открыты всем', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product({ moduleId: 'advanced' }), student.headers)
    await settle(created.remote)
    const unit = { content: { title: 'Юнит', description: '' }, access: 'free' }
    const path = `${admin}/courses/practice/units/unit`
    expect((await request(api.app, path, 'PUT', unit, owner.headers)).status).toBe(200)
    expect(
      (await request(api.app, `${path}/publish`, 'POST', undefined, owner.headers)).status,
    ).toBe(200)
  })

  it('возвращает оплату, если юнит удалили, пока ученик платил', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product(), student.headers)
    const removed = await request(
      api.app,
      await confirmedRemoval(),
      'DELETE',
      undefined,
      owner.headers,
    )
    expect(removed.status).toBe(200)
    fake.nextRefund('pending')
    await settle(created.remote)

    const pending = await saved(created.id)
    expect(pending).toMatchObject({ status: 'succeeded', accessId: null, refundStatus: 'pending' })
    expect(await api.db.select().from(learnAccess)).toHaveLength(0)
    expect(logs.some((line) => line.includes('закрыли во время оплаты'))).toBe(true)
    const page = await request(
      api.app,
      `${root}/payments/${created.id}/page`,
      'GET',
      undefined,
      student.headers,
    )
    expect(await page.text()).toContain('Оформляем возврат')
    // Повторное уведомление уточняет начатый возврат, а не создаёт второй.
    const refunds = vi.spyOn(fake.provider, 'createRefund')
    await settle(created.remote)
    expect(refunds).not.toHaveBeenCalled()
    if (!pending.providerRefundId) throw new Error('Нет id возврата')
    fake.setRefund(pending.providerRefundId, { status: 'succeeded' })
    expect((await notify('refund.succeeded', pending.providerRefundId)).status).toBe(200)
    expect((await saved(created.id)).status).toBe('refunded')
    const templates = (await api.db.select().from(mailOutbox)).map(({ template }) => template)
    expect(templates).toContain('learn-refund')
    expect(templates).not.toContain('learn-access-paid')
  })

  it('возвращает оплату, если удаление юнита завершилось, пока подтверждение ждало курс', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product(), student.headers)
    const { locks, committed } = whileWaiting(api.db, /"learn_courses".* for share/s, (query) =>
      query('update learn_units set published = null, archived_at = now()'),
    )
    await settle(created.remote)

    expect(committed()).toBe(true)
    expect(await saved(created.id)).toMatchObject({ status: 'refunded', accessId: null })
    expect(await api.db.select().from(learnAccess)).toHaveLength(0)
    // Правка курса с картинкой берёт сайт, потом курс: подтверждение оплаты — в том же порядке
    expect(locks.slice(0, 4)).toEqual([
      'learn_students for update',
      'learn_payments for update',
      'sites for key share',
      'learn_courses for share',
    ])
  })

  it('доводит автовозврат при следующем опросе платежа, если провайдер не ответил', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product(), student.headers)
    const removed = await request(
      api.app,
      await confirmedRemoval(),
      'DELETE',
      undefined,
      owner.headers,
    )
    expect(removed.status).toBe(200)
    // Уведомления не настроены: оплату находит только опрос со страницы /pay
    const refunds = vi
      .spyOn(fake.provider, 'createRefund')
      .mockRejectedValueOnce(new PaymentProviderError('unavailable'))
    fake.setPayment(created.remote, { status: 'succeeded', method: 'bank_card' })
    const poll = () =>
      request(api.app, `${root}/payments/${created.id}`, 'GET', undefined, student.headers)
    expect((await poll()).status).toBe(200)
    expect(await saved(created.id)).toMatchObject({
      status: 'succeeded',
      accessId: null,
      refundStatus: 'pending',
      providerRefundId: null,
    })
    expect(refunds).toHaveBeenCalledTimes(1)
    // Сразу же повтор не идёт к провайдеру: не чаще раза в несколько секунд
    expect((await poll()).status).toBe(200)
    expect(refunds).toHaveBeenCalledTimes(1)

    await api.db
      .update(learnPayments)
      .set({ lastCheckedAt: new Date(Date.now() - 60_000) })
      .where(eq(learnPayments.id, created.id))
    const reserved = await saved(created.id)
    expect((await poll()).status).toBe(200)
    expect(refunds).toHaveBeenCalledTimes(2)
    expect(refunds.mock.calls[1]?.[0].refundId).toBe(reserved.refundId)
    expect((await saved(created.id)).status).toBe('refunded')
  })

  it('возвращает оплату удалённого во время платежа ученика и пишет владельцу', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product(), student.headers)
    const removed = await request(
      api.app,
      `${root}/me/account`,
      'DELETE',
      { studentId: student.id },
      student.headers,
    )
    expect(removed.status).toBe(200)
    fake.nextRefund('pending')
    await settle(created.remote)

    expect(await saved(created.id)).toMatchObject({
      status: 'succeeded',
      studentId: null,
      accessId: null,
      refundStatus: 'pending',
    })
    expect(await api.db.select().from(learnAccess)).toHaveLength(0)
    expect(logs.some((line) => line.includes('удалил аккаунт во время оплаты'))).toBe(true)
    const letters = await api.db.select().from(mailOutbox)
    expect(letters.map(({ template }) => template)).not.toContain('learn-sale')
    const notices = letters.filter(({ template }) => template === 'learn-sale-no-access')
    expect(notices.map(({ recipient }) => recipient).sort()).toEqual(
      [owner.user.email, client.user.email].sort(),
    )
    expect(notices[0]?.data).toMatchObject({ term: noAccessReasons.student })
  })

  it('при двух одновременных отказах одного возврата уведомляет каждого владельца один раз', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product(), student.headers)
    await api.db.update(learnUnits).set({ published: null })
    const both = Promise.withResolvers<void>()
    const requests = vi.spyOn(fake.provider, 'createRefund').mockImplementation(async () => {
      if (requests.mock.calls.length === 2) both.resolve()
      await both.promise
      throw new PaymentProviderError('rejected')
    })
    fake.setPayment(created.remote, { status: 'succeeded' })
    const send = () => notify('payment.succeeded', created.remote)
    await Promise.all([send(), send()])
    expect(new Set(requests.mock.calls.map(([input]) => input.refundId)).size).toBe(1)
    const notices = (await api.db.select().from(mailOutbox)).filter(
      ({ template }) => template === 'learn-sale-no-access',
    )
    expect(notices.map(({ recipient }) => recipient).sort()).toEqual(
      [owner.user.email, client.user.email].sort(),
    )
  })

  it('не повторяет отклонённый автовозврат и не возвращает старые продажи без доступа', async () => {
    await offer()
    const student = await login()
    const productId = await product()
    const created = await createPayment(productId, student.headers)
    const removed = await request(
      api.app,
      await confirmedRemoval(),
      'DELETE',
      undefined,
      owner.headers,
    )
    expect(removed.status).toBe(200)
    vi.spyOn(fake.provider, 'createRefund').mockRejectedValueOnce(
      new PaymentProviderError('rejected'),
    )
    fake.setPayment(created.remote, { status: 'succeeded', method: 'bank_card' })
    expect((await notify('payment.succeeded', created.remote)).status).toBe(500)
    expect(await saved(created.id)).toMatchObject({ status: 'succeeded', refundStatus: 'canceled' })
    // Повтор уведомления не запускает новый возврат: решение за владельцем в «Продажах».
    const refunds = vi.spyOn(fake.provider, 'createRefund')
    refunds.mockClear()
    await settle(created.remote)
    expect(refunds).not.toHaveBeenCalled()
    // Владелец узнаёт об отказе письмом один раз, ученик не видит «Оплата подтверждена»
    const letters = (await api.db.select().from(mailOutbox)).filter(
      ({ template }) => template === 'learn-sale-no-access',
    )
    expect(letters.map(({ recipient }) => recipient).sort()).toEqual(
      [owner.user.email, client.user.email].sort(),
    )
    expect(letters[0]?.data).toMatchObject({ term: noAccessReasons.rejected })
    const pageUrl = `${root}/payments/${created.id}/page`
    const page = await (await request(api.app, pageUrl, 'GET', undefined, student.headers)).text()
    expect(page).toContain('Доступ не открыт')
    expect(page).not.toContain('Оплата подтверждена')

    // Продажа прежней версии: оплачена, доступа нет, возврат не резервировался.
    await api.db
      .update(learnPayments)
      .set({ refundStatus: null, refundId: null, refundRequestedAt: null })
      .where(eq(learnPayments.id, created.id))
    await settle(created.remote)
    expect(refunds).not.toHaveBeenCalled()
    expect((await saved(created.id)).status).toBe('succeeded')
  })

  it.each(['сразу', 'при проверке'] as const)(
    'пишет владельцу один раз, если провайдер отменил автовозврат %s',
    async (when) => {
      await offer()
      const student = await login()
      const created = await createPayment(await product(), student.headers)
      const removed = await request(
        api.app,
        await confirmedRemoval(),
        'DELETE',
        undefined,
        owner.headers,
      )
      expect(removed.status).toBe(200)
      fake.nextRefund(when === 'сразу' ? 'canceled' : 'pending')
      await settle(created.remote)
      if (when === 'при проверке') {
        const { providerRefundId } = await saved(created.id)
        if (!providerRefundId) throw new Error('Нет id возврата')
        fake.setRefund(providerRefundId, { status: 'canceled' })
        await settle(created.remote)
      }
      expect(await saved(created.id)).toMatchObject({
        status: 'succeeded',
        accessId: null,
        refundStatus: 'canceled',
      })
      // Повтор уведомления не шлёт второе письмо и не запускает новый возврат.
      const refunds = vi.spyOn(fake.provider, 'createRefund')
      await settle(created.remote)
      expect(refunds).not.toHaveBeenCalled()
      const letters = (await api.db.select().from(mailOutbox)).filter(
        ({ template }) => template === 'learn-sale-no-access',
      )
      expect(letters.map(({ recipient }) => recipient).sort()).toEqual(
        [owner.user.email, client.user.email].sort(),
      )
      for (const { data } of letters) expect(data).toMatchObject({ term: noAccessReasons.rejected })
    },
  )

  describe('фоновая проверка возвратов', () => {
    const refundWatch = (signal?: AbortSignal) =>
      learnPaymentsService(api.db, fake.provider, {
        wake: () => {},
        adminUrl: testOrigins.admin,
        log: (line) => logs.push(line),
      }).checkRefunds(signal)

    const sellerLetters = async () =>
      (await api.db.select().from(mailOutbox)).filter(
        ({ template }) => template === 'learn-sale-no-access',
      )

    /** Оплата материала, который удалили, пока ученик платил */
    async function closedSale() {
      await offer()
      const student = await login()
      const created = await createPayment(await product(), student.headers)
      const unit = await confirmedRemoval()
      expect((await request(api.app, unit, 'DELETE', undefined, owner.headers)).status).toBe(200)
      return { ...created, student }
    }

    /** Как будто прошло время: повторный запрос к провайдеру снова разрешён */
    async function later(id: string, hours = 1) {
      const { paidAt, refundRequestedAt, lastCheckedAt } = await saved(id)
      const shift = (date: Date | null) => date && new Date(date.getTime() - hours * 3_600_000)
      await api.db
        .update(learnPayments)
        .set({
          paidAt: shift(paidAt),
          refundRequestedAt: shift(refundRequestedAt),
          lastCheckedAt: shift(lastCheckedAt),
        })
        .where(eq(learnPayments.id, id))
    }

    it('узнаёт об отмене возврата и пишет владельцу один раз', async () => {
      const { id, remote } = await closedSale()
      fake.nextRefund('pending')
      await settle(remote)
      await refundWatch()
      expect((await saved(id)).refundStatus).toBe('pending')
      expect(await sellerLetters()).toHaveLength(0)

      const { providerRefundId } = await saved(id)
      if (!providerRefundId) throw new Error('Нет id возврата')
      fake.setRefund(providerRefundId, { status: 'canceled' })
      await later(id)
      await refundWatch()
      expect(await saved(id)).toMatchObject({ status: 'succeeded', refundStatus: 'canceled' })
      await later(id)
      await refundWatch()
      const letters = await sellerLetters()
      expect(letters.map(({ recipient }) => recipient).sort()).toEqual(
        [owner.user.email, client.user.email].sort(),
      )
      for (const { data } of letters) expect(data).toMatchObject({ term: noAccessReasons.rejected })
    })

    it('доводит возврат, который провайдер не принял сразу, без ученика и уведомлений', async () => {
      const { id, remote, student } = await closedSale()
      const refunds = vi
        .spyOn(fake.provider, 'createRefund')
        .mockRejectedValueOnce(new PaymentProviderError('unavailable'))
      fake.setPayment(remote, { status: 'succeeded', method: 'bank_card' })
      const poll = `${root}/payments/${id}`
      expect((await request(api.app, poll, 'GET', undefined, student.headers)).status).toBe(200)
      expect(await saved(id)).toMatchObject({ refundStatus: 'pending', providerRefundId: null })
      const { refundId } = await saved(id)

      await later(id)
      await refundWatch()
      // Ключ прежний: провайдер не проведёт второй возврат, если первый запрос до него дошёл
      expect(refunds.mock.calls.map(([input]) => input.refundId)).toEqual([refundId, refundId])
      expect((await saved(id)).status).toBe('refunded')
      const templates = (await api.db.select().from(mailOutbox)).map(({ template }) => template)
      expect(templates).toContain('learn-refund')
      expect(templates).not.toContain('learn-sale-no-access')
    })

    it.each(['без ответа провайдера', 'в ожидании у провайдера'] as const)(
      'о возврате, который за сутки остался %s, пишет владельцу один раз',
      async (state) => {
        const { id, remote } = await closedSale()
        const refunds = vi.spyOn(fake.provider, 'createRefund')
        if (state === 'в ожидании у провайдера') {
          fake.nextRefund('pending')
          await settle(remote)
        } else {
          refunds.mockRejectedValueOnce(new PaymentProviderError('unavailable'))
          fake.setPayment(remote, { status: 'succeeded', method: 'bank_card' })
          expect((await notify('payment.succeeded', remote)).status).toBe(500)
        }
        refunds.mockClear()
        await later(id, 24)
        await refundWatch()
        await later(id)
        await refundWatch()
        // Новый запрос за пределами срока, когда ключ защищает от второго возврата, не уходит
        expect(refunds).not.toHaveBeenCalled()
        expect(await saved(id)).toMatchObject({ status: 'succeeded', refundStatus: 'pending' })
        const letters = await sellerLetters()
        expect(letters.map(({ recipient }) => recipient).sort()).toEqual(
          [owner.user.email, client.user.email].sort(),
        )
        expect(letters[0]?.data).toMatchObject({ term: noAccessReasons.stuck })
      },
    )

    it('при остановке заканчивает начатый возврат, остальные ждут следующего круга', async () => {
      const { id, remote, student } = await closedSale()
      const refunds = vi
        .spyOn(fake.provider, 'createRefund')
        .mockRejectedValueOnce(new PaymentProviderError('unavailable'))
      fake.setPayment(remote, { status: 'succeeded', method: 'bank_card' })
      const poll = `${root}/payments/${id}`
      expect((await request(api.app, poll, 'GET', undefined, student.headers)).status).toBe(200)
      await later(id)
      // Вторая такая же оплата с незавершённым возвратом
      const second = { id: crypto.randomUUID(), refundId: crypto.randomUUID() }
      await api.db.insert(learnPayments).values({
        ...(await saved(id)),
        ...second,
        providerPaymentId: `${remote}-2`,
      })

      const stopping = new AbortController()
      refunds.mockClear()
      refunds.mockImplementation(async () => {
        stopping.abort()
        throw new PaymentProviderError('unavailable')
      })
      await refundWatch(stopping.signal)
      expect(refunds).toHaveBeenCalledTimes(1)
      const checked = refunds.mock.calls[0]?.[0].refundId

      await refundWatch()
      expect(refunds).toHaveBeenCalledTimes(2)
      expect(refunds.mock.calls[1]?.[0].refundId).not.toBe(checked)
    })

    it('не трогает продажи с доступом и продажи без начатого возврата', async () => {
      await offer()
      const student = await login()
      const created = await createPayment(await product(), student.headers)
      await settle(created.remote)
      const refunds = vi.spyOn(fake.provider, 'createRefund')
      await refundWatch()
      await api.db.update(learnPayments).set({ accessId: null })
      await later(created.id, 48)
      await refundWatch()
      expect(refunds).not.toHaveBeenCalled()
      expect(await saved(created.id)).toMatchObject({ status: 'succeeded', refundStatus: null })
      expect(await sellerLetters()).toHaveLength(0)
    })
  })

  it('не возвращает тестовый платёж с ключами боевого магазина и снимает зависший резерв', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product(), student.headers)
    await settle(created.remote)
    expect((await saved(created.id)).test).toBe(true)
    // Ключи сменили на боевые: магазин сообщает, что он не тестовый
    vi.spyOn(fake.provider, 'shopInfo').mockResolvedValue({ shopId: '654321', test: false })
    const refunds = vi.spyOn(fake.provider, 'createRefund')
    const response = await seller(`/payments/${created.id}/refund`, 'POST')
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: { code: 'refund_test_shop' } })
    expect(refunds).not.toHaveBeenCalled()
    expect(await saved(created.id)).toMatchObject({ status: 'succeeded', refundStatus: null })

    // Резерв, начатый до смены ключей и не дошедший до провайдера, снимается
    await api.db
      .update(learnPayments)
      .set({
        refundStatus: 'pending',
        refundId: crypto.randomUUID(),
        refundRequestedAt: new Date(),
      })
      .where(eq(learnPayments.id, created.id))
    expect((await seller(`/payments/${created.id}/refund/check`, 'POST')).status).toBe(409)
    expect(refunds).not.toHaveBeenCalled()
    expect((await saved(created.id)).refundStatus).toBe('canceled')
  })

  it('проверка возврата не создаёт новый, если провайдер отклонил прошлый', async () => {
    await offer()
    const student = await login()
    const created = await createPayment(await product(), student.headers)
    await settle(created.remote)
    fake.nextRefund('pending')
    expect(await (await seller(`/payments/${created.id}/refund`, 'POST')).json()).toMatchObject({
      refundStatus: 'pending',
    })
    // Отказ провайдера увидела другая вкладка, эта всё ещё показывает «Проверить возврат».
    await api.db
      .update(learnPayments)
      .set({ refundStatus: 'canceled' })
      .where(eq(learnPayments.id, created.id))
    const before = await saved(created.id)
    const refunds = vi.spyOn(fake.provider, 'createRefund')
    const check = await seller(`/payments/${created.id}/refund/check`, 'POST')
    expect(await check.json()).toEqual({ status: 'succeeded', refundStatus: 'canceled' })
    expect(refunds).not.toHaveBeenCalled()
    expect((await saved(created.id)).refundId).toBe(before.refundId)
    expect(
      (await seller(`/payments/${created.id}/refund/check`, 'POST', undefined, client.headers))
        .status,
    ).toBe(200)
  })

  it('сверяет ожидающий платёж по кнопке в «Продажах», если уведомление не дошло', async () => {
    await offer()
    const student = await login()
    const productId = await product()
    const created = await createPayment(productId, student.headers)
    // Ученик оплатил в приложении банка и не вернулся на /pay, уведомление не настроено
    fake.setPayment(created.remote, { status: 'succeeded', method: 'sbp' })
    const editor = await api.loginAs('editor')
    const check = `/payments/${created.id}/check`
    expect((await seller(check, 'POST', undefined, editor.headers)).status).toBe(403)
    expect((await saved(created.id)).status).toBe('pending')
    const response = await seller(check, 'POST', undefined, client.headers)
    expect(await response.json()).toEqual({ status: 'succeeded', refundStatus: null })
    expect(await saved(created.id)).toMatchObject({ status: 'succeeded', method: 'sbp' })
    expect(
      (await request(api.app, `${root}${lesson}`, 'GET', undefined, student.headers)).status,
    ).toBe(200)
    // Повторная сверка подтверждённого платежа ничего не меняет и не пишет второе письмо
    expect(await (await seller(check, 'POST')).json()).toEqual({
      status: 'succeeded',
      refundStatus: null,
    })
    const sales = (await api.db.select().from(mailOutbox)).filter(
      ({ template }) => template === 'learn-access-paid',
    )
    expect(sales).toHaveLength(1)

    // Платёж другого магазина: провайдер его не знает — понятный отказ, статус прежний
    const other = await createPayment(await product({}, 90), student.headers)
    vi.spyOn(fake.provider, 'getPayment').mockRejectedValueOnce(
      new PaymentProviderError('not_found'),
    )
    const foreign = await seller(`/payments/${other.id}/check`, 'POST')
    expect(foreign.status).toBe(409)
    expect(await foreign.json()).toMatchObject({ error: { code: 'payment_not_found' } })
    expect((await saved(other.id)).status).toBe('pending')
    expect((await seller(`/payments/${crypto.randomUUID()}/check`, 'POST')).status).toBe(404)
  })

  it('разрешает продажи только владельцу и администратору сайта, включая защиту от токенов', async () => {
    const editor = await api.loginAs('editor')
    const other = await api.loginAs('client', await api.createSite())
    const { token } = await api.createToken()
    const path = `${admin}/sales/payments`
    expect((await seller('/payments', 'GET', undefined, client.headers)).status).toBe(200)
    expect((await request(api.app, path, 'GET', undefined, editor.headers)).status).toBe(403)
    expect((await request(api.app, path, 'GET', undefined, other.headers)).status).toBe(404)
    expect(
      (await request(api.app, path, 'GET', undefined, { authorization: `Bearer ${token}` })).status,
    ).toBe(403)
    expect(
      (
        await request(api.app, `${root}/payments/${crypto.randomUUID()}`, 'GET', undefined, {
          authorization: `Bearer ${token}`,
        })
      ).status,
    ).toBe(401)
  })
})

it('выключает маршруты и покупки без ключей, оставляя статус подключения в админке', async () => {
  const api = await createTestApi({ learnEnabled: true })
  try {
    const owner = await api.loginAs('owner')
    const admin = `/api/sites/${api.demoSiteId}/learn/sales`
    expect(await (await request(api.app, `${root}/theme`)).json()).not.toHaveProperty(
      'salesEnabled',
    )
    expect((await request(api.app, `${root}/courses/practice/products`)).status).toBe(404)
    expect(
      (await request(api.app, `${root}/payments`, 'POST', { productId: crypto.randomUUID() }))
        .status,
    ).toBe(404)
    expect(
      (
        await request(api.app, `${root}/payments/notify/yookassa`, 'POST', {
          event: 'payment.succeeded',
          object: { id: 'sample' },
        })
      ).status,
    ).toBe(404)
    expect(
      (await request(api.app, `${admin}/payments`, 'GET', undefined, owner.headers)).status,
    ).toBe(404)
    expect(
      await (await request(api.app, `${admin}/settings`, 'GET', undefined, owner.headers)).json(),
    ).toMatchObject({ enabled: false })
  } finally {
    await api.close()
  }
})

it('после сбоя уведомления просит повторить запрос без секрета в журнале и ответе', async () => {
  const secretKey = 'test-value-only-in-the-mock'
  const log = vi.fn()
  const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error(secretKey))
  const api = await createTestApi({
    learnEnabled: true,
    paymentProvider: yookassaProvider({ shopId: '123456', secretKey }, fetch),
    log,
  })
  try {
    // Возврат из кабинета ЮKassa: его ID мы не знаем, поэтому он сверяется у провайдера
    const response = await request(api.app, `${root}/payments/notify/yookassa`, 'POST', {
      event: 'refund.succeeded',
      object: { id: 'unknown' },
    })
    expect(response.status).toBe(500)
    expect(await response.text()).not.toContain(secretKey)
    expect(JSON.stringify(log.mock.calls)).not.toContain(secretKey)
  } finally {
    await api.close()
  }
})
