import {
  formatLearnPrice,
  type LearnOverview,
  type LearnOverviewPeriod,
  type LearnOverviewQuery,
  type LearnStudentContactQuery,
  learnOverviewContactLabels,
  learnOverviewMinFirstAttempts,
} from '@averra/schema'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { messageOf } from '../errors'
import { Button } from '../ui/Button'
import { Card, cardClassName } from '../ui/Card'
import { cx } from '../ui/cx'
import { DataTable } from '../ui/DataTable'
import { Select } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { Screen } from '../ui/Screen'
import { SegmentedControl } from '../ui/SegmentedControl'
import { BarChart, type ChartPoint, chartEmptyMessage, LineChart } from '../ui/SeriesChart'
import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import { learnOverviewQuery } from './learn-api'
import styles from './Overview.module.scss'
import { downloadStudentContacts } from './students-api'

const periods: ReadonlyArray<{ value: LearnOverviewPeriod; label: string }> = [
  { value: '7d', label: '7 дней' },
  { value: '30d', label: '30 дней' },
  { value: '90d', label: '90 дней' },
  { value: '365d', label: 'Год' },
]
const number = new Intl.NumberFormat('ru-RU').format
const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 })
  .format
const signedPercent = new Intl.NumberFormat('ru-RU', {
  style: 'percent',
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
}).format
const date = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', dateStyle: 'long' }).format
const shortDate = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
}).format
const moneyTick = new Intl.NumberFormat('ru-RU', {
  notation: 'compact',
  maximumFractionDigits: 2,
}).format

export function LearnOverviewScreen({ search }: { search: LearnOverviewQuery }) {
  const siteId = useSiteId()
  const navigate = useNavigate()
  const overview = useQuery({
    ...learnOverviewQuery(siteId, search),
    placeholderData: keepPreviousData,
  })
  const courses = overview.data?.courses ?? []
  const course = courses.find(({ slug }) => slug === search.course)
  const setSearch = (next: LearnOverviewQuery) =>
    void navigate({ to: '/learn/overview', search: next })
  usePageTitle('Статистика обучения')

  return (
    <Screen layout="wide">
      <PageHeader
        title="Статистика"
        eyebrow="Обучение"
        actions={
          <div className={styles.filters}>
            <SegmentedControl
              legend="Период"
              hideLegend
              options={periods}
              value={search.period}
              onChange={(period) => setSearch({ ...search, period })}
            />
            <Select
              label="Курс"
              hideLabel
              value={search.course ?? ''}
              onChange={(event) =>
                setSearch({ ...search, course: event.target.value || undefined })
              }
            >
              <option value="">Все курсы</option>
              {search.course && !course && <option value={search.course}>{search.course}</option>}
              {courses.map(({ slug, title }) => (
                <option key={slug} value={slug}>
                  {title}
                </option>
              ))}
            </Select>
          </div>
        }
      />
      {overview.isError ? (
        <InlineAlert
          tone="danger"
          title="Не удалось загрузить обзор"
          action={<Button onClick={() => void overview.refetch()}>Повторить</Button>}
        >
          {messageOf(overview.error)}
        </InlineAlert>
      ) : overview.isPending || overview.isPlaceholderData ? (
        <Skeleton className={styles.metrics} label="Загружаем обзор обучения">
          {['revenue', 'paying', 'weekly', 'conversion'].map((metric) => (
            <Card key={metric} padding="compact" className={styles.metric}>
              <SkeletonBar width="medium" />
              <SkeletonBar shape="heading" width="short" />
              <SkeletonBar />
            </Card>
          ))}
        </Skeleton>
      ) : (
        <OverviewData
          data={overview.data}
          search={search}
          siteId={siteId}
          courseTitle={course?.title}
        />
      )}
    </Screen>
  )
}

function Metric({ title, value, detail }: { title: string; value: ReactNode; detail: string }) {
  return (
    <Card as="section" aria-label={title} padding="compact" className={styles.metric}>
      <h2>{title}</h2>
      <strong>{value}</strong>
      <p className={styles.muted}>{detail}</p>
    </Card>
  )
}

function Metrics({ sales, activeWeek }: Pick<LearnOverview, 'sales' | 'activeWeek'>) {
  const change = sales ? sales.netKopecks - sales.previousNetKopecks : 0
  return (
    <div className={styles.metrics}>
      {sales && (
        <>
          <Metric
            title="Выручка после возвратов"
            value={formatLearnPrice(sales.netKopecks)}
            detail={
              sales.previousNetKopecks
                ? `${signedPercent(change / Math.abs(sales.previousNetKopecks))} к прошлому периоду`
                : `${change > 0 ? '+' : ''}${formatLearnPrice(change)} к прошлому периоду`
            }
          />
          <Metric
            title="Платящие ученики"
            value={number(sales.paying)}
            detail={`Из ${number(sales.active)} активных за период`}
          />
        </>
      )}
      <Metric
        title="Активны за 7 дней"
        value={number(activeWeek)}
        detail="Сделали хотя бы одну попытку"
      />
      {sales && (
        <Metric
          title="Пробный → покупка"
          value={sales.trialConversion === null ? '—' : percent(sales.trialConversion)}
          detail={`${number(sales.trialBuyers)} из ${number(sales.trialCompleted)} прошедших бесплатный урок`}
        />
      )}
    </div>
  )
}

function RevenueChart({
  sales,
  period,
}: {
  sales: NonNullable<LearnOverview['sales']>
  period: LearnOverviewPeriod
}) {
  const daily = period === '7d'
  const points = sales.revenue.some(({ paid, refunds }) => paid || refunds)
    ? sales.revenue.map(({ date: iso, netKopecks, paid, refunds }) => ({
        label: daily ? date(new Date(iso)) : `Неделя с ${date(new Date(iso))}`,
        axisLabel: shortDate(new Date(iso)),
        value: netKopecks,
        detail: `Оплат ${number(paid)} · Возвратов ${number(refunds)}`,
      }))
    : []
  return (
    <BarChart
      title={daily ? 'Выручка по дням' : 'Выручка по неделям'}
      description="После возвратов, только реальные платежи"
      category={daily ? 'День' : 'Неделя'}
      valueLabel="Выручка"
      points={points}
      emptyMessage="Оплат за период нет"
      formatValue={formatLearnPrice}
      formatTick={(value) => `${moneyTick(value / 100)} ₽`}
    />
  )
}

function FunnelChart({
  funnel,
  courseTitle,
}: {
  funnel: LearnOverview['funnel']
  courseTitle?: string | undefined
}) {
  const { registered, finishedTrial, startedCheckout, paid } = funnel
  const stages = [
    { label: 'Зарегистрировались', axisLabel: 'Регистрация', value: registered },
    { label: 'Прошли бесплатный урок', axisLabel: 'Пробный урок', value: finishedTrial },
    { label: 'Начали оплату', axisLabel: 'Начали оплату', value: startedCheckout },
    { label: 'Оплатили', axisLabel: 'Оплатили', value: paid },
  ]
  const points = registered
    ? stages.flatMap(({ value, ...stage }) =>
        value === null
          ? []
          : [{ ...stage, value, detail: `${percent(value / registered)} от регистраций` }],
      )
    : []
  return (
    <BarChart
      title="Воронка учеников"
      description={
        courseTitle
          ? 'Регистрации по сайту, дальнейшие шаги по курсу'
          : 'Ученики, зарегистрировавшиеся за период'
      }
      category="Шаг"
      valueLabel="Ученики"
      points={points}
      showValues
    />
  )
}

function DropOffChart({
  dropOff,
  courseTitle,
}: {
  dropOff: LearnOverview['dropOff']
  courseTitle?: string | undefined
}) {
  const points: ChartPoint[] = dropOff?.students
    ? dropOff.units.map(({ title, reached, share, boundary }, index) => ({
        label: `${index + 1}. ${title}`,
        axisLabel: String(index + 1),
        value: share * 100,
        detail: `Дошли ${number(reached)} из ${number(dropOff.students)}`,
        ...(boundary && {
          marker: boundary === 'paid' ? 'Первый платный юнит' : 'Первый закрытый юнит',
        }),
      }))
    : []
  return (
    <LineChart
      title="Где ученики останавливаются"
      description={courseTitle && `Доля учеников с результатом в юните · ${courseTitle}`}
      category="Юнит"
      valueLabel="Дошли до юнита"
      points={points}
      max={100}
      formatValue={(value) => percent(value / 100)}
      emptyMessage={
        courseTitle ? chartEmptyMessage : 'Выбери курс, чтобы увидеть прогресс по юнитам'
      }
    />
  )
}

function DifficultExercises({ exercises }: Pick<LearnOverview, 'exercises'>) {
  return (
    <Card as="section" aria-labelledby="difficult-exercises" className={styles.panel}>
      <header>
        <h2 id="difficult-exercises">Самые трудные упражнения</h2>
        <p className={styles.muted}>
          Доля верных с первой попытки, от {learnOverviewMinFirstAttempts} учеников
        </p>
      </header>
      {exercises.length === 0 ? (
        <p className={styles.muted}>Пока не набралось достаточно первых попыток</p>
      ) : (
        <DataTable
          caption="Самые трудные упражнения"
          compact
          minWidth="17rem"
          rows={exercises}
          rowKey={({ course, lesson, exercise }) => `${course}/${lesson}/${exercise}`}
          columns={[
            {
              key: 'lesson',
              header: 'Урок · упражнение',
              cell: ({ course, lesson, lessonTitle, position }) => (
                <Link
                  to="/courses/$slug/lessons/$lessonId"
                  params={{ slug: course, lessonId: lesson }}
                >
                  {lessonTitle} · №{position}
                </Link>
              ),
            },
            {
              key: 'correct',
              header: 'С первой',
              align: 'end',
              cell: ({ firstTryRate }) => <strong>{percent(firstTryRate)}</strong>,
            },
            {
              key: 'attempts',
              header: 'Попыток',
              align: 'end',
              cell: ({ attempts }) => number(attempts),
            },
          ]}
        />
      )}
    </Card>
  )
}

function ContactGroup({
  siteId,
  query,
  total,
}: {
  siteId: string
  query: LearnStudentContactQuery
  total: number
}) {
  const label = learnOverviewContactLabels[query.filter]
  const exportCsv = useMutation({ mutationFn: () => downloadStudentContacts(siteId, query) })
  return (
    <div className={styles.contactGroup}>
      <Link
        to="/students"
        search={{ ...query, offset: 0 }}
        className={cx(cardClassName({ padding: 'compact', interactive: true }), styles.contactLink)}
      >
        <strong>{number(total)}</strong>
        <span>{label}</span>
      </Link>
      {total > 0 && (
        <Button
          className={styles.contactCsv}
          size="small"
          variant="ghost"
          icon="download"
          aria-label={`Скачать CSV. ${label}`}
          loading={exportCsv.isPending}
          onClick={() => exportCsv.mutate()}
        >
          CSV
        </Button>
      )}
      {exportCsv.isError && <InlineAlert tone="danger">{messageOf(exportCsv.error)}</InlineAlert>}
    </div>
  )
}

function OverviewData({
  data,
  search,
  siteId,
  courseTitle,
}: {
  data: LearnOverview
  search: LearnOverviewQuery
  siteId: string
  courseTitle?: string | undefined
}) {
  const { sales, activeWeek, contacts } = data
  const groups = [
    { filter: 'expiring', total: contacts.expiring },
    { filter: 'inactive', total: contacts.inactive },
    { filter: 'unpaid', total: contacts.unpaid },
    { filter: 'completed', total: contacts.completed },
  ] as const
  return (
    <>
      <Metrics sales={sales} activeWeek={activeWeek} />
      <div className={styles.charts} data-paired={Boolean(sales)}>
        {sales && <RevenueChart sales={sales} period={search.period} />}
        <FunnelChart funnel={data.funnel} courseTitle={courseTitle} />
      </div>
      <div className={styles.charts} data-paired="true">
        <DropOffChart dropOff={data.dropOff} courseTitle={courseTitle} />
        <DifficultExercises exercises={data.exercises} />
      </div>
      <Card as="section" aria-labelledby="contact-groups" className={styles.panel}>
        <h2 id="contact-groups">Кому написать</h2>
        <div className={styles.contacts}>
          {groups.map(({ filter, total }) =>
            total === null ? null : (
              <ContactGroup
                key={filter}
                siteId={siteId}
                query={{ filter, ...search }}
                total={total}
              />
            ),
          )}
        </div>
      </Card>
    </>
  )
}
