import {
  formatLearnPrice,
  LearnPaymentStatus,
  LearnSalesQuery,
  learnSalesPageSize,
} from '@averra/schema'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useDeferredValue, useState } from 'react'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { useConfirm } from '../ui/Confirm'
import { type Column, DataTable } from '../ui/DataTable'
import { EmptyState } from '../ui/EmptyState'
import { Checkbox, Select, TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, formClassName, Screen, splitLayoutClassName } from '../ui/Screen'
import { SkeletonLines } from '../ui/Skeleton'
import { StatusPill } from '../ui/StatusPill'
import { useSiteId, useSitePageTitle } from '../use-site'
import { AccessTerm } from './AccessTerm'
import { LearnWriteError } from './authoring-ui'
import { useLearnWrite } from './learn-api'
import { PaymentStatus, paymentStatuses } from './PaymentStatus'
import styles from './Sales.module.scss'
import {
  type PaymentDetail,
  type PaymentRow,
  paymentApi,
  paymentQuery,
  salesQuery,
  salesSettingsQuery,
} from './sales-api'

// Время — по Москве, как границы месяцев на сервере, «Мой налог» и кабинет ЮKassa
const date = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Moscow',
})
const paymentDate = (iso: string) => date.format(new Date(iso))
const paymentMethods: Record<string, string> = {
  bank_card: 'Банковская карта',
  yoo_money: 'ЮMoney',
  sbp: 'СБП',
  sberbank: 'СберБанк Онлайн',
}

const columns: Column<PaymentRow>[] = [
  {
    key: 'date',
    header: 'Дата, МСК',
    cell: ({ createdAt }) => <time dateTime={createdAt}>{paymentDate(createdAt)}</time>,
  },
  {
    key: 'student',
    header: 'Ученик',
    cell: ({ student }) =>
      student ? (
        <span className={styles.record}>
          <strong>{student.name || 'Без имени'}</strong>
          <span className={styles.muted}>{student.email}</span>
        </span>
      ) : (
        'Аккаунт удалён'
      ),
  },
  {
    key: 'product',
    header: 'Товар',
    wrap: 'anywhere',
    cell: ({ id, title }) => (
      <Link to="/sales" search={{ paymentId: id }} aria-label={`Открыть платёж: ${title}`}>
        {title}
      </Link>
    ),
  },
  {
    key: 'amount',
    header: 'Сумма',
    align: 'end',
    cell: ({ priceKopecks }) => formatLearnPrice(priceKopecks),
  },
  {
    key: 'status',
    header: 'Статус',
    cell: (row) => (
      <div className={styles.row}>
        <PaymentStatus status={row.status} refundStatus={row.refundStatus} />
        {row.status === 'succeeded' && row.refundedKopecks > 0 && (
          <StatusPill tone="warning">Частичный возврат</StatusPill>
        )}
        {row.status === 'succeeded' && !row.receiptRegisteredAt && (
          <StatusPill tone="warning">Без чека</StatusPill>
        )}
        {row.test && <StatusPill tone="neutral">Тест</StatusPill>}
      </div>
    ),
  },
]

export function SalesScreen({ paymentId }: { paymentId?: string }) {
  const siteId = useSiteId()
  const [filters, setFilters] = useState(() => LearnSalesQuery.parse({}))
  const deferred = useDeferredValue(filters)
  const settings = useQuery(salesSettingsQuery(siteId))
  const sales = useQuery({
    ...salesQuery(siteId, deferred),
    enabled: Boolean(settings.data?.enabled),
    placeholderData: keepPreviousData,
  })
  const total = sales.data?.total ?? 0
  // Пока грузится следующая страница, листать дальше нельзя: кнопки aria-disabled
  const firstPage = deferred.offset === 0 || sales.isPlaceholderData
  const lastPage = deferred.offset + learnSalesPageSize >= total || sales.isPlaceholderData
  const { summary } = sales.data ?? {}
  useSitePageTitle('Продажи')
  return (
    <Screen layout="wide">
      <PageHeader
        title="Продажи"
        meta="Сводка по оплатам и возвратам за период. Тестовые платежи учитываются только в списке."
        actions={
          settings.data?.enabled && (
            <Select
              label="Период"
              value={filters.period}
              onChange={(event) => {
                const result = LearnSalesQuery.shape.period.safeParse(event.target.value)
                if (result.success) setFilters({ ...filters, period: result.data, offset: 0 })
              }}
            >
              <option value="month">Этот месяц</option>
              <option value="previous">Прошлый месяц</option>
              <option value="all">Всё время</option>
            </Select>
          )
        }
      />
      <LearnWriteError error={settings.error ?? sales.error} />
      {settings.data?.enabled === false && (
        <InlineAlert tone="info" title="Продажи выключены">
          Параметры подключения доступны в разделе <Link to="/products">Товары</Link>.
        </InlineAlert>
      )}
      {(settings.isPending || (settings.data?.enabled && sales.isPending)) && (
        <SkeletonLines label="Загружаем платежи" />
      )}
      {summary && (
        <div className={styles.stats}>
          <SaleStat label="Получено до возвратов" value={formatLearnPrice(summary.received)} />
          <SaleStat label="Оплат" value={summary.paid} />
          <SaleStat label="Возвраты" value={formatLearnPrice(summary.refunds)} />
          <SaleStat
            label="Итого после возвратов"
            value={formatLearnPrice(summary.received - summary.refunds)}
          />
          <SaleStat label="Без чека" value={summary.withoutReceipt} />
        </div>
      )}
      {settings.data?.enabled && (
        <div className={splitLayoutClassName}>
          <Card as="section" aria-label="Платежи" className={styles.panel}>
            <h2>Платежи</h2>
            <div className={styles.filters}>
              <TextInput
                label="Поиск платежей"
                hideLabel
                type="search"
                icon="search"
                placeholder="Почта, имя или товар"
                maxLength={254}
                value={filters.q ?? ''}
                onChange={(event) => setFilters({ ...filters, q: event.target.value, offset: 0 })}
              />
              <Select
                label="Статус"
                hideLabel
                value={filters.status ?? ''}
                onChange={(event) => {
                  const status = LearnPaymentStatus.safeParse(event.target.value).data
                  setFilters({ ...filters, status, offset: 0 })
                }}
              >
                <option value="">Все статусы</option>
                {LearnPaymentStatus.options.map((status) => (
                  <option key={status} value={status}>
                    {paymentStatuses[status]}
                  </option>
                ))}
              </Select>
              <Checkbox
                label="Без чека"
                checked={filters.withoutReceipt === 'true'}
                onChange={(event) =>
                  setFilters({
                    ...filters,
                    withoutReceipt: event.target.checked ? 'true' : 'false',
                    offset: 0,
                  })
                }
              />
              <Checkbox
                label="Показать тестовые"
                checked={filters.showTest === 'true'}
                onChange={(event) =>
                  setFilters({
                    ...filters,
                    showTest: event.target.checked ? 'true' : 'false',
                    offset: 0,
                  })
                }
              />
            </div>
            {sales.data && (
              <DataTable
                caption="Платежи"
                columns={columns}
                rows={sales.data.items}
                rowKey={({ id }) => id}
                currentRowKey={paymentId}
                compact
                minWidth="39rem"
                empty={
                  <EmptyState icon="status" title="Платежи не найдены" headingLevel={3}>
                    Проверьте период и фильтры.
                  </EmptyState>
                }
              />
            )}
            {(total > learnSalesPageSize || deferred.offset > 0) && (
              <div className={`${styles.row} ${styles.pagination}`}>
                {/* aria-disabled, а не disabled: на первой и последней странице нажатая кнопка
                    остаётся в фокусе, иначе он упал бы на body */}
                <Button
                  size="small"
                  aria-disabled={firstPage || undefined}
                  onClick={() => {
                    if (firstPage) return
                    setFilters({
                      ...filters,
                      offset: Math.max(0, deferred.offset - learnSalesPageSize),
                    })
                  }}
                >
                  Назад
                </Button>
                <span>
                  {Math.min(deferred.offset + 1, total)}–
                  {Math.min(deferred.offset + learnSalesPageSize, total)} из {total}
                </span>
                <Button
                  size="small"
                  aria-disabled={lastPage || undefined}
                  onClick={() => {
                    if (!lastPage) {
                      setFilters({ ...filters, offset: deferred.offset + learnSalesPageSize })
                    }
                  }}
                >
                  Дальше
                </Button>
              </div>
            )}
          </Card>
          {paymentId && (
            <SelectedPayment
              key={paymentId}
              siteId={siteId}
              paymentId={paymentId}
              provider={settings.data.provider}
              providerId={settings.data.providerId}
            />
          )}
        </div>
      )}
    </Screen>
  )
}

function SaleStat({ label, value }: { label: string; value: string | number }) {
  return (
    <Card>
      <span className={styles.statLabel}>{label}</span>
      <strong className={styles.statValue}>{value}</strong>
    </Card>
  )
}

function SelectedPayment({
  siteId,
  paymentId,
  provider,
  providerId,
}: {
  siteId: string
  paymentId: string
  provider: string
  providerId: string
}) {
  const payment = useQuery(paymentQuery(siteId, paymentId))
  return (
    <Card as="section" className={styles.panel} aria-label="Карточка платежа">
      <div className={styles.row}>
        <h2>Платёж</h2>
        <Link to="/sales">Закрыть</Link>
      </div>
      {payment.isPending && <SkeletonLines label="Загружаем платёж" />}
      <LearnWriteError error={payment.error} />
      {payment.data && (
        <PaymentCard
          siteId={siteId}
          data={payment.data}
          provider={payment.data.provider === providerId ? provider : payment.data.provider}
        />
      )}
    </Card>
  )
}

function PaymentCard({
  siteId,
  data,
  provider,
}: {
  siteId: string
  data: PaymentDetail
  provider: string
}) {
  const [url, setUrl] = useState(data.receiptUrl ?? '')
  const receipt = useLearnWrite(siteId)
  const refund = useLearnWrite(siteId)
  const check = useLearnWrite(siteId)
  const confirm = useConfirm()
  const param = { siteId, paymentId: data.id }
  const amount = formatLearnPrice(data.priceKopecks)
  // Часть могли вернуть в кабинете провайдера: из админки возвращается остаток
  const partial = data.status === 'succeeded' && data.refundedKopecks > 0
  const remaining = formatLearnPrice(data.priceKopecks - data.refundedKopecks)
  const target = [data.course, data.module, data.unit].filter(Boolean).join(' · ')

  async function askRefund() {
    // Проверка только уточняет начатый возврат. Если в другой вкладке провайдер его уже отклонил,
    // сервер не создаст новый, а карточка покажет отказ.
    if (data.refundStatus === 'pending') {
      refund.mutate(() => paymentApi.refund.check.$post({ param }))
      return
    }
    if (
      await confirm({
        title: 'Вернуть деньги?',
        description: `Провайдер вернёт ${partial ? `остаток ${remaining}` : amount}. Срок купленного доступа будет пересчитан. Чек в «Мой налог» нужно аннулировать вручную.`,
        confirmLabel: 'Вернуть деньги',
      })
    )
      refund.mutate(() => paymentApi.refund.$post({ param }))
  }

  return (
    <>
      <div className={styles.row}>
        <strong>{amount}</strong>
        <PaymentStatus status={data.status} refundStatus={data.refundStatus} />
        {data.test && <StatusPill tone="neutral">Тестовый платёж</StatusPill>}
      </div>
      <dl className={styles.details}>
        <dt>Товар</dt>
        <dd>{data.title}</dd>
        <dt>Ученик</dt>
        <dd>
          {data.student ? (
            <Link to="/students/$studentId" params={{ studentId: data.student.id }}>
              {data.student.email}
            </Link>
          ) : (
            'Аккаунт удалён'
          )}
        </dd>
        <dt>Способ оплаты</dt>
        <dd>{data.method ? (paymentMethods[data.method] ?? data.method) : '—'}</dd>
        <dt>ID {provider}</dt>
        <dd>{data.providerPaymentId ? <code>{data.providerPaymentId}</code> : '—'}</dd>
        {data.refundedAt && (
          <>
            <dt>Возврат</dt>
            <dd>{paymentDate(data.refundedAt)}</dd>
          </>
        )}
        {partial && (
          <>
            <dt>Частичный возврат</dt>
            <dd>
              {formatLearnPrice(data.refundedKopecks)} из {amount}
              <ul className={styles.refunds}>
                {data.refunds.map(({ amountKopecks, succeededAt }) => (
                  <li key={succeededAt}>
                    {formatLearnPrice(amountKopecks)} · {paymentDate(succeededAt)}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        <dt>Доступ</dt>
        <dd>
          {data.access ? (
            <>
              {target || data.title} · Оплата <AccessTerm expiresAt={data.access.expiresAt} />
            </>
          ) : (
            '—'
          )}
        </dd>
        {data.cancellationReason && (
          <>
            <dt>Причина отмены</dt>
            <dd>{data.cancellationReason}</dd>
          </>
        )}
      </dl>
      {data.receiptRegisteredAt && (
        <p>
          Чек выбит в «Мой налог» · {paymentDate(data.receiptRegisteredAt)}
          {data.receiptMarkedBy && ` · ${data.receiptMarkedBy}`}
          {data.receiptUrl && (
            <>
              {' '}
              ·{' '}
              <a href={data.receiptUrl} target="_blank" rel="noreferrer">
                Открыть чек
              </a>
            </>
          )}
        </p>
      )}
      {data.status === 'pending' && data.providerPaymentId && (
        <>
          <LearnWriteError error={check.error} />
          {check.isSuccess ? (
            <p role="status">Провайдер ещё ждёт оплаты.</p>
          ) : (
            <p className={styles.muted}>
              Если ученик оплатил, а статус не сменился, сверьте платёж с провайдером.
            </p>
          )}
          <div className={styles.row}>
            <Button
              loading={check.isPending}
              onClick={() => check.mutate(() => paymentApi.check.$post({ param }))}
            >
              Проверить оплату
            </Button>
          </div>
        </>
      )}
      {data.status === 'succeeded' && (
        <>
          <form
            className={formClassName}
            onSubmit={(event) => {
              event.preventDefault()
              receipt.mutate(() =>
                paymentApi.receipt.$put({ param, json: { url: url.trim() || null } }),
              )
            }}
          >
            <TextInput
              label="Ссылка на чек"
              type="url"
              maxLength={2048}
              value={url}
              hint="Необязательно."
              onChange={(event) => setUrl(event.target.value)}
            />
            <FormActions>
              <Button type="submit" loading={receipt.isPending}>
                {data.receiptRegisteredAt ? 'Сохранить ссылку на чек' : 'Чек выбит в «Мой налог»'}
              </Button>
            </FormActions>
          </form>
          <LearnWriteError error={receipt.error ?? refund.error} />
          {data.refundStatus === 'canceled' && (
            <p role="status">Провайдер отклонил возврат. Можно повторить.</p>
          )}
          <div className={styles.row}>
            <Button
              variant={data.refundStatus === 'pending' ? 'secondary' : 'danger'}
              loading={refund.isPending}
              onClick={() => void askRefund()}
            >
              {data.refundStatus === 'pending' ? 'Проверить возврат' : 'Вернуть деньги…'}
            </Button>
          </div>
        </>
      )}
      {(data.status === 'succeeded' || data.status === 'refunded') && (
        <p className={styles.muted}>При возврате чек в «Мой налог» нужно аннулировать вручную.</p>
      )}
    </>
  )
}
