import {
  formatLearnPrice,
  type LearnProductInput,
  LearnSalesSettings,
  learnSaleTerms,
  learnTerm,
  settingsVersion,
} from '@averra/schema'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, Fragment, useRef, useState } from 'react'
import { SettingsConflict } from '../editor/SettingsConflict'
import { isDraftChanged } from '../editor/use-draft-save'
import { useSettingsDraft } from '../editor/use-settings-draft'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { useConfirm } from '../ui/Confirm'
import { CopyButton } from '../ui/CopyButton'
import { type Column, DataTable } from '../ui/DataTable'
import { Disclosure } from '../ui/Disclosure'
import { EmptyState } from '../ui/EmptyState'
import { Checkbox, Select, TextInput } from '../ui/Field'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, formClassName, Screen } from '../ui/Screen'
import { SkeletonLines } from '../ui/Skeleton'
import { StatusPill } from '../ui/StatusPill'
import { NARROW_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { useSiteId, useSitePageTitle } from '../use-site'
import { LearnWriteError } from './authoring-ui'
import { useLearnWrite } from './learn-api'
import styles from './Sales.module.scss'
import {
  type ProductCatalog,
  type ProductRow,
  productsQuery,
  type SalesSettings,
  salesApi,
  salesSettingsQuery,
} from './sales-api'

export function ProductsScreen() {
  const siteId = useSiteId()
  const narrow = useMediaQuery(NARROW_SCREEN)
  const settings = useQuery(salesSettingsQuery(siteId))
  const products = useQuery({ ...productsQuery(siteId), enabled: Boolean(settings.data?.enabled) })
  const [editId, setEditId] = useState<string | null>()
  const edit = products.data?.items.find(({ id, archivedAt }) => id === editId && !archivedAt)
  useSitePageTitle('Товары')
  const columns: Column<ProductRow>[] = [
    {
      key: 'title',
      header: 'Товар',
      cell: (row) =>
        row.archivedAt ? (
          <span className={styles.record}>
            <strong>{row.title}</strong>
            <span className={styles.muted}>{targetLabel(row)}</span>
          </span>
        ) : (
          <Button variant="quiet" onClick={() => setEditId(row.id)} className={styles.record}>
            <strong>{row.title}</strong>
            <span className={styles.muted}>{targetLabel(row)}</span>
          </Button>
        ),
    },
    { key: 'duration', header: 'Срок', cell: ({ durationDays }) => learnTerm(durationDays) },
    {
      key: 'price',
      header: 'Цена',
      align: 'end',
      cell: ({ priceKopecks }) => formatLearnPrice(priceKopecks),
    },
    {
      key: 'visible',
      header: 'В кабинете',
      cell: ({ visible, archivedAt, onSale }) => (
        <StatusPill tone={archivedAt || !visible ? 'neutral' : onSale ? 'success' : 'warning'}>
          {archivedAt
            ? 'В архиве'
            : !visible
              ? 'Скрыт'
              : onSale
                ? 'Показывается'
                : 'Не продаётся: материал снят'}
        </StatusPill>
      ),
    },
  ]
  const editor = Boolean(edit || editId === null)
  const settingsData = settings.data
  const billing = settingsData && (
    <Disclosure
      key="billing"
      variant="card"
      open={!narrow}
      summary={
        <span className={styles.paymentSummary}>
          Приём оплаты · {settingsData.provider}{' '}
          <StatusPill
            tone={
              settingsData.enabled
                ? settingsData.test === true
                  ? 'warning'
                  : 'success'
                : 'neutral'
            }
          >
            {settingsData.enabled
              ? settingsData.test === true
                ? 'Тестовый режим'
                : 'Подключено'
              : 'Выключено'}
          </StatusPill>
        </span>
      }
    >
      <ProviderSettings siteId={siteId} data={settingsData} />
    </Disclosure>
  )
  const catalog = (
    <Fragment key="catalog">
      {settingsData?.enabled && products.isPending && <SkeletonLines label="Загружаем товары" />}
      {products.data && (
        <div className={styles.panes} data-detail={editor || undefined}>
          <Card as="section" aria-label="Товары" className={styles.panel}>
            <h2>Товары · {products.data.items.length}</h2>
            <DataTable
              caption="Товары"
              columns={columns}
              rows={products.data.items}
              rowKey={({ id }) => id}
              currentRowKey={editId ?? undefined}
              compact
              minWidth="29rem"
              empty={
                <EmptyState icon="book" title="Товаров пока нет" headingLevel={3}>
                  Добавьте товар для опубликованного курса.
                </EmptyState>
              }
            />
          </Card>
          {editor && (
            <ProductEditor
              key={edit?.id ?? 'new'}
              siteId={siteId}
              catalog={products.data.catalog}
              product={edit}
              close={() => setEditId(undefined)}
            />
          )}
        </div>
      )}
    </Fragment>
  )
  return (
    <Screen layout="wide">
      <PageHeader
        title="Товары"
        meta="Что ученик может оплатить в кабинете."
        actions={
          settings.data?.enabled &&
          products.data && (
            <Button variant="primary" icon="plus" onClick={() => setEditId(null)}>
              Товар
            </Button>
          )
        }
      />
      <LearnWriteError error={settings.error ?? products.error} />
      {settings.isPending && <SkeletonLines label="Загружаем настройки оплаты" />}
      {narrow ? [catalog, billing] : [billing, catalog]}
    </Screen>
  )
}

const targetLabel = ({ course, module, unit, moduleId, unitId }: ProductRow) =>
  [
    course ?? 'Курс недоступен',
    module ?? (moduleId && 'Модуль недоступен'),
    unit ?? (unitId && 'Юнит недоступен'),
  ]
    .filter(Boolean)
    .join(' · ')

/** Настройки провайдера оплаты и путь к оферте. Экспорт — для теста */
export function ProviderSettings({ siteId, data }: { siteId: string; data: SalesSettings }) {
  const queryClient = useQueryClient()
  const { base, draft, edit, reset } = useSettingsDraft(data, ({ offerPath }) => ({
    path: offerPath ?? '',
  }))
  const { path } = draft
  const addressRef = useRef<HTMLElement>(null)
  const save = useLearnWrite(siteId)
  const offerUnchanged = !data.enabled || path.trim() === (base.offerPath ?? '')
  const submit = (from = base) =>
    save.mutate(
      () =>
        salesApi.settings.$put({
          param: { siteId },
          query: { version: settingsVersion(from, LearnSalesSettings.keyof().options) },
          json: { offerPath: path.trim() || null },
        }),
      { onSuccess: reset },
    )
  return (
    <div className={styles.panel}>
      {!data.enabled && (
        <p>
          Чтобы включить продажи, задайте параметры провайдера в <code>.env</code> сервера.
          {data.environmentKeys.length > 0 && (
            <>
              {' '}
              <code>{data.environmentKeys.join(', ')}</code>.
            </>
          )}
        </p>
      )}
      <dl className={styles.details}>
        <dt>Магазин</dt>
        <dd>{data.shopId ?? '—'}</dd>
        <dt>Режим</dt>
        <dd>{data.test === true ? 'Тестовый' : data.test === false ? 'Боевой' : 'Не определён'}</dd>
        <dt>Уведомления</dt>
        <dd>
          {data.notificationUrl ? (
            <>
              <code ref={addressRef}>{data.notificationUrl}</code>{' '}
              <CopyButton
                size="small"
                text={data.notificationUrl}
                copied="Адрес скопирован"
                source={addressRef}
              >
                Скопировать
              </CopyButton>
            </>
          ) : (
            'Настройте домен кабинета'
          )}
        </dd>
      </dl>
      <form
        className={formClassName}
        onSubmit={(event) => {
          event.preventDefault()
          if (offerUnchanged || save.isPending) return
          submit()
        }}
      >
        <TextInput
          label="Путь к оферте"
          placeholder="/oferta/"
          value={path}
          onChange={(event) => edit({ path: event.target.value })}
          hint="Кнопка оплаты появится после сохранения пути к странице оферты на сайте."
          disabled={!data.enabled || save.isPending}
          maxLength={2048}
        />
        <FormActions>
          {/* aria-disabled: после сохранения путь совпадает с сохранённым, а нажатая кнопка
              остаётся в фокусе. Повтор останавливает проверка в onSubmit */}
          <Button
            type="submit"
            aria-disabled={offerUnchanged || undefined}
            loading={save.isPending}
          >
            Сохранить оферту
          </Button>
        </FormActions>
        {isDraftChanged(save.error) ? (
          <SettingsConflict
            error={save.error}
            busy={save.isPending}
            load={() => queryClient.fetchQuery({ ...salesSettingsQuery(siteId), staleTime: 0 })}
            onFresh={() => {
              reset()
              save.reset()
            }}
            onOverwrite={submit}
          />
        ) : (
          <LearnWriteError error={save.error} />
        )}
      </form>
      <p className={styles.muted}>
        Чеки самозанятого регистрируются вручную в «Мой налог» — отмечайте их в «Продажах».
      </p>
    </div>
  )
}

function ProductEditor({
  siteId,
  catalog,
  product,
  close,
}: {
  siteId: string
  catalog: ProductCatalog
  product?: ProductRow
  close: () => void
}) {
  const [title, setTitle] = useState(product?.title ?? '')
  const [courseId, setCourseId] = useState(product?.courseId ?? '')
  const [scope, setScope] = useState(
    product?.moduleId ? 'module' : product?.unitId ? 'unit' : 'course',
  )
  const [target, setTarget] = useState(product?.moduleId ?? product?.unitId ?? '')
  const [duration, setDuration] = useState(!product ? '30' : String(product.durationDays ?? ''))
  const [price, setPrice] = useState(
    product ? String(product.priceKopecks / 100).replace('.', ',') : '',
  )
  const [visible, setVisible] = useState(product?.visible ?? true)
  const [priceError, setPriceError] = useState<string>()
  const write = useLearnWrite(siteId)
  // Запись одна на сохранение и снятие с продажи: спиннер — у той кнопки, которую нажали
  const [pressed, setPressed] = useState<'save' | 'archive'>('save')
  const confirm = useConfirm()
  const course = catalog.find(({ id }) => id === courseId)
  const endpoint = salesApi.products

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const rubles = price.trim().replace(',', '.')
    const priceKopecks = Math.round(Number(rubles) * 100)
    if (!/^\d+(\.\d{1,2})?$/.test(rubles) || priceKopecks < 1 || priceKopecks > 2_147_483_647) {
      setPriceError('Укажите цену в рублях с точностью до копеек, больше нуля')
      return
    }
    const json: LearnProductInput = {
      title,
      courseId,
      durationDays: duration ? Number(duration) : null,
      priceKopecks,
      visible,
      moduleId: scope === 'module' ? target : null,
      unitId: scope === 'unit' ? target : null,
    }
    setPressed('save')
    write.mutate(
      () =>
        product
          ? endpoint[':productId'].$put({ param: { siteId, productId: product.id }, json })
          : endpoint.$post({ param: { siteId }, json }),
      { onSuccess: close },
    )
  }

  async function archive() {
    if (!product) return
    if (
      await confirm({
        title: 'Снять товар с продажи?',
        description: 'Товар уйдёт в архив. История платежей и купленный доступ сохранятся.',
        confirmLabel: 'Снять с продажи',
      })
    ) {
      setPressed('archive')
      write.mutate(
        () => endpoint[':productId'].$delete({ param: { siteId, productId: product.id } }),
        { onSuccess: close },
      )
    }
  }

  return (
    <Card
      as="section"
      aria-label={product ? 'Правка товара' : 'Новый товар'}
      className={styles.panel}
    >
      <h2>{product ? 'Правка товара' : 'Новый товар'}</h2>
      <form className={formClassName} onSubmit={submit}>
        <TextInput
          label="Название товара"
          required
          maxLength={128}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Select
          label="Курс"
          required
          value={courseId}
          onChange={(event) => {
            setCourseId(event.target.value)
            setScope('course')
            setTarget('')
          }}
        >
          <option value="">Выберите курс</option>
          {catalog.map(({ id, title }) => (
            <option value={id} key={id}>
              {title}
            </option>
          ))}
        </Select>
        <Select
          label="Что открывает"
          value={scope}
          onChange={(event) => {
            setScope(event.target.value)
            setTarget('')
          }}
        >
          <option value="course">Курс целиком</option>
          {Boolean(course?.modules.length) && <option value="module">Уровень или модуль</option>}
          {Boolean(course?.units.length) && <option value="unit">Юнит</option>}
        </Select>
        {scope !== 'course' && (
          <Select
            label={scope === 'module' ? 'Модуль' : 'Юнит'}
            required
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          >
            <option value="">Выберите материал</option>
            {(scope === 'module' ? course?.modules : course?.units)?.map(({ id, title }) => (
              <option value={id} key={id}>
                {title}
              </option>
            ))}
          </Select>
        )}
        <Select
          label="Срок доступа"
          value={duration}
          onChange={(event) => setDuration(event.target.value)}
        >
          {learnSaleTerms.map(({ days, label }) => (
            <option value={days ?? ''} key={label}>
              {label}
            </option>
          ))}
          {product?.durationDays &&
            !learnSaleTerms.some(({ days }) => days === product.durationDays) && (
              <option value={product.durationDays}>{learnTerm(product.durationDays)}</option>
            )}
        </Select>
        <TextInput
          label="Цена в рублях"
          inputMode="decimal"
          required
          value={price}
          error={priceError}
          onChange={(event) => {
            setPrice(event.target.value)
            setPriceError(undefined)
          }}
        />
        <Checkbox
          label="Показывать в кабинете"
          checked={visible}
          onChange={(event) => setVisible(event.target.checked)}
        />
        <LearnWriteError error={write.error} />
        <FormActions>
          <Button
            type="submit"
            variant="primary"
            loading={write.isPending && pressed === 'save'}
            aria-disabled={write.isPending || undefined}
          >
            Сохранить товар
          </Button>
          <Button onClick={close} aria-disabled={write.isPending || undefined}>
            Закрыть
          </Button>
          {product && (
            <Button
              variant="danger"
              onClick={() => void archive()}
              loading={write.isPending && pressed === 'archive'}
              aria-disabled={write.isPending || undefined}
            >
              Снять с продажи
            </Button>
          )}
        </FormActions>
      </form>
    </Card>
  )
}
