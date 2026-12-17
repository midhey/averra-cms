import {
  LearnOverviewContactFilter,
  type LearnStudentListQuery,
  learnOverviewContactLabels,
  learnStudentsPageSize,
} from '@averra/schema'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useDeferredValue, useState } from 'react'
import { messageOf } from '../errors'
import { RelativeTime } from '../pages/PagesTable'
import { Button } from '../ui/Button'
import { cx } from '../ui/cx'
import { type Column, DataTable } from '../ui/DataTable'
import { EmptyState } from '../ui/EmptyState'
import { TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { ProgressBar } from '../ui/ProgressBar'
import { Screen, splitLayoutClassName } from '../ui/Screen'
import { SegmentedControl } from '../ui/SegmentedControl'
import { SkeletonLines } from '../ui/Skeleton'
import { StatusPill } from '../ui/StatusPill'
import { NARROW_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { useSiteId, useSitePageTitle } from '../use-site'
import { lessonsCount } from './course-outline'
import { InviteStudentDialog } from './InviteStudentDialog'
import { StudentCard, studentAccessTitle, studentDate } from './StudentCard'
import styles from './Students.module.scss'
import { type StudentRow, studentQuery, studentsQuery } from './students-api'

type Props = { studentId?: string; search?: Partial<LearnStudentListQuery> }

function columnsFor(
  selectedId: string | undefined,
  search: LearnStudentListQuery,
): Column<StudentRow>[] {
  return [
    {
      key: 'student',
      header: 'Ученик',
      cell: ({ id, name, email }) => (
        <>
          <Link
            className={styles.studentLink}
            to="/students/$studentId"
            params={{ studentId: id }}
            search={search}
            aria-current={id === selectedId ? 'true' : undefined}
          >
            <strong>{name || 'Без имени'}</strong>
            <span className={styles.muted}>{email}</span>
          </Link>
        </>
      ),
    },
    {
      key: 'progress',
      header: 'Прогресс',
      width: '25%',
      cell: ({ progress, invited }) =>
        invited ? (
          <span className={styles.muted}>Ещё не входил</span>
        ) : (
          <>
            <div className={styles.progressLine}>
              <ProgressBar
                className={styles.progressMeter}
                tone="action"
                aria-label="Доля пройденных уроков"
                value={progress.passed}
                max={Math.max(progress.total, 1)}
              />
              <span>{lessonsCount(progress.passed)}</span>
            </div>
            {progress.current && (
              <span className={styles.muted}>
                Сейчас:{' '}
                {[progress.current.module, progress.current.unit].filter(Boolean).join(' · ')}
              </span>
            )}
          </>
        ),
    },
    {
      key: 'access',
      header: 'Доступ',
      width: '29%',
      cell: ({ access, invited, extraGrants }) => {
        const prefix = invited ? 'Приглашён' : ''
        const expiry = access?.expiresAt ? `до ${studentDate(access.expiresAt)}` : 'бессрочно'
        const label = access
          ? [prefix, studentAccessTitle(access), expiry].filter(Boolean).join(' · ')
          : prefix || 'Только бесплатное'
        const text = extraGrants > 0 ? `${label} +${extraGrants}` : label
        return (
          <StatusPill
            className={styles.accessPill}
            tone={invited ? 'warning' : access ? 'success' : 'neutral'}
          >
            <span title={text}>{text}</span>
          </StatusPill>
        )
      },
    },
    {
      key: 'visit',
      header: 'Был в кабинете',
      width: '8rem',
      muted: true,
      cell: ({ lastSeenAt }) => (lastSeenAt ? <RelativeTime iso={lastSeenAt} /> : '—'),
    },
  ]
}

export function StudentsScreen({ studentId, search }: Props = {}) {
  const siteId = useSiteId()
  const narrow = useMediaQuery(NARROW_SCREEN)
  const showList = !narrow || !studentId
  const [filters, setFilters] = useState<LearnStudentListQuery>({ offset: 0, ...search })
  const deferred = useDeferredValue(filters)
  const [invite, setInvite] = useState(false)
  const [sent, setSent] = useState(false)
  const navigate = useNavigate()
  const list = useQuery({
    ...studentsQuery(siteId, deferred),
    placeholderData: keepPreviousData,
    enabled: showList,
  })
  const total = list.data?.total ?? 0
  // Пока грузится следующая страница, листать дальше нельзя: кнопки aria-disabled
  const firstPage = !deferred.offset || list.isPlaceholderData
  const lastPage = deferred.offset + learnStudentsPageSize >= total || list.isPlaceholderData
  const contact = LearnOverviewContactFilter.safeParse(filters.filter).data
  const selected = studentId ?? (!narrow ? list.data?.items[0]?.id : undefined)
  const initialEmpty =
    !list.isPending &&
    !list.isError &&
    !total &&
    !deferred.q &&
    (!deferred.filter || deferred.filter === 'all')
  useSitePageTitle('Ученики')
  const inviteButton = (
    <Button
      variant="primary"
      icon="plus"
      onClick={() => {
        setSent(false)
        setInvite(true)
      }}
    >
      Пригласить ученика
    </Button>
  )

  function back() {
    if (studentId) void navigate({ to: '/students', search: filters, replace: true })
    else if (filters.offset) setFilters({ ...filters, offset: 0 })
  }

  return (
    <Screen layout="wide">
      {showList ? (
        <PageHeader
          title="Ученики"
          meta={
            contact ? (
              <>
                <span>{learnOverviewContactLabels[contact]}</span>
                <Link
                  to="/learn/overview"
                  search={{ period: filters.period, course: filters.course }}
                >
                  К обзору обучения
                </Link>
              </>
            ) : (
              'Прогресс в кабинете, приглашения и доступ к материалам.'
            )
          }
          actions={!initialEmpty ? inviteButton : undefined}
        />
      ) : (
        <Link to="/students" search={filters}>
          К списку учеников
        </Link>
      )}
      {sent && (
        <InlineAlert tone="success" live>
          Приглашение поставлено в очередь отправки.
        </InlineAlert>
      )}
      <div className={cx(splitLayoutClassName, styles.workspace)}>
        {showList && (
          <section className={styles.list} aria-label="Список учеников">
            <div className={styles.listHeader}>
              <h2>Ученики{list.data && ` · ${total}`}</h2>
              <TextInput
                label="Имя или почта ученика"
                hideLabel
                placeholder="Имя или почта"
                type="search"
                icon="search"
                maxLength={254}
                value={filters.q ?? ''}
                onChange={(event) => setFilters({ ...filters, q: event.target.value, offset: 0 })}
              />
              <SegmentedControl
                legend="Показать учеников"
                hideLegend
                appearance="chips"
                options={[
                  { value: 'all', label: 'Все' },
                  { value: 'access', label: 'С доступом' },
                  { value: 'invited', label: 'Приглашены' },
                ]}
                value={filters.filter ?? 'all'}
                onChange={(filter) => setFilters({ q: filters.q, filter, offset: 0 })}
              />
            </div>
            {list.isError ? (
              <InlineAlert
                tone="danger"
                title="Не удалось загрузить учеников"
                action={<Button onClick={() => void list.refetch()}>Повторить</Button>}
              >
                {messageOf(list.error)}
              </InlineAlert>
            ) : list.isPending ? (
              <SkeletonLines label="Загружаем список учеников" />
            ) : (
              <>
                <DataTable
                  className={styles.tableFrame}
                  caption="Список учеников"
                  columns={columnsFor(selected, filters)}
                  rows={list.data.items}
                  rowKey={(student) => student.id}
                  currentRowKey={selected}
                  compact
                  layout="fixed"
                  minWidth="0"
                  empty={
                    <EmptyState
                      icon="user"
                      title={initialEmpty ? 'Учеников пока нет' : 'Ученики не найдены'}
                      headingLevel={3}
                      action={initialEmpty ? inviteButton : undefined}
                    >
                      {initialEmpty
                        ? 'Отправьте приглашение по почте.'
                        : 'Измените фильтр или строку поиска.'}
                    </EmptyState>
                  }
                />
                {(deferred.offset > 0 || total > learnStudentsPageSize) && (
                  <div className={styles.pagination}>
                    {/* aria-disabled, а не disabled: на первой и последней странице нажатая
                        кнопка остаётся в фокусе, иначе он упал бы на body */}
                    <Button
                      size="small"
                      aria-disabled={firstPage || undefined}
                      onClick={() => {
                        if (firstPage) return
                        setFilters({
                          ...filters,
                          offset: Math.max(0, deferred.offset - learnStudentsPageSize),
                        })
                      }}
                    >
                      Назад
                    </Button>
                    <span>
                      {Math.min(deferred.offset + 1, total)}–
                      {Math.min(deferred.offset + learnStudentsPageSize, total)} из {total}
                    </span>
                    <Button
                      size="small"
                      aria-disabled={lastPage || undefined}
                      onClick={() => {
                        if (!lastPage) {
                          setFilters({
                            ...filters,
                            offset: deferred.offset + learnStudentsPageSize,
                          })
                        }
                      }}
                    >
                      Дальше
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
        {selected && (
          <SelectedStudent key={selected} studentId={selected} siteId={siteId} onRemoved={back} />
        )}
      </div>
      {invite && (
        <InviteStudentDialog
          siteId={siteId}
          onClose={() => setInvite(false)}
          onSent={() => {
            setInvite(false)
            setSent(true)
          }}
        />
      )}
    </Screen>
  )
}

function SelectedStudent({
  siteId,
  studentId,
  onRemoved,
}: {
  siteId: string
  studentId: string
  onRemoved: () => void
}) {
  const detail = useQuery(studentQuery(siteId, studentId))
  return detail.isError ? (
    <InlineAlert
      tone="danger"
      title="Не удалось открыть карточку"
      action={<Button onClick={() => void detail.refetch()}>Повторить</Button>}
    >
      {messageOf(detail.error)}
    </InlineAlert>
  ) : detail.isPending ? (
    <SkeletonLines label="Загружаем карточку ученика" />
  ) : (
    <StudentCard siteId={siteId} data={detail.data} onRemoved={onRemoved} />
  )
}
