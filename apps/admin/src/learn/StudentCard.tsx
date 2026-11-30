import { formatLearnPrice } from '@averra/schema'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { FormActions, formClassName } from '../ui/Screen'
import { StatusPill } from '../ui/StatusPill'
import { AccessTerm } from './AccessTerm'
import { LearnWriteError } from './authoring-ui'
import { LearnActions } from './LearnActions'
import { learnWrite } from './learn-api'
import { PaymentStatus } from './PaymentStatus'
import {
  chosenGrant,
  defaultTerm,
  emptyAccessChoice,
  expiry,
  StudentAccessFields,
  TermFields,
} from './StudentAccessFields'
import styles from './Students.module.scss'
import {
  type StudentDetail,
  studentCatalogQuery,
  studentsApi,
  useStudentRefresh,
} from './students-api'

type Grant = StudentDetail['grants'][number]
type Label = Pick<Grant, 'course' | 'module' | 'unit' | 'lesson'>
export const studentAccessTitle = ({ course, module, unit, lesson }: Label) =>
  [course, module, unit, lesson].filter(Boolean).join(' · ')

const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' })
const calendarDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' })
export const studentDate = (iso: string) => dateTime.format(new Date(iso))
const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 0 })

export function StudentCard({
  siteId,
  data,
  onRemoved,
}: {
  siteId: string
  data: StudentDetail
  onRemoved: () => void
}) {
  const id = useId()
  const { student, grants } = data
  const name = student.name || 'Без имени'
  const studentId = student.id
  const param = { siteId, studentId }
  const endpoint = studentsApi[':studentId']
  const confirm = useConfirm()
  const refresh = useStudentRefresh(siteId)
  const catalog = useQuery(studentCatalogQuery(siteId))
  const [choice, setChoice] = useState(emptyAccessChoice)
  const [extend, setExtend] = useState<Grant>()
  const [confirmation, setConfirmation] = useState<string>()
  const grant = chosenGrant(choice)
  const give = useMutation({
    mutationFn: () => {
      if (!grant) throw new Error('Выберите материал и срок доступа')
      return learnWrite(endpoint.access.$post({ param, json: grant }))
    },
    onSuccess: async () => {
      setConfirmation(student.invited ? 'Доступ откроется при первом входе.' : 'Доступ выдан.')
      setChoice(emptyAccessChoice)
      await refresh()
    },
  })
  const revoke = useMutation({
    mutationFn: (accessId: string) =>
      learnWrite(endpoint.access[':accessId'].$delete({ param: { ...param, accessId } })),
    onSuccess: async () => {
      setConfirmation('Доступ снят.')
      await refresh()
    },
  })
  const remove = useMutation({
    mutationFn: () => learnWrite(endpoint.$delete({ param })),
    onSuccess: async () => {
      onRemoved()
      await refresh()
    },
  })
  const pending = give.isPending || revoke.isPending || remove.isPending
  const noGrants = student.invited
    ? 'Доступ можно подготовить к первому входу.'
    : 'Только бесплатные уроки.'

  async function askRemove() {
    const title = student.invited ? 'Удалить приглашение?' : `Удалить ученика «${name}»?`
    if (
      await confirm({
        title,
        description: student.invited
          ? 'Приглашение и подготовленный доступ будут удалены.'
          : 'Аккаунт, прогресс, ответы, словарь и выданные доступы будут удалены.',
        confirmLabel: student.invited ? 'Удалить приглашение' : 'Удалить ученика',
      })
    )
      remove.mutate()
  }

  async function askRevoke(grant: Grant) {
    if (
      await confirm({
        title: 'Снять доступ?',
        description: studentAccessTitle(grant),
        confirmLabel: 'Снять доступ',
      })
    )
      revoke.mutate(grant.id)
  }

  return (
    <aside className={styles.card} aria-labelledby={id}>
      <header className={styles.cardHeader}>
        <span className={styles.avatar} aria-hidden="true">
          {(student.name || student.email).slice(0, 1).toLocaleUpperCase('ru')}
        </span>
        <div className={styles.identity}>
          <h2 id={id}>{name}</h2>
          <div className={styles.muted}>{student.email}</div>
          <div className={styles.muted}>
            {student.invited ? 'Дата приглашения' : 'В кабинете с'}{' '}
            <time dateTime={student.createdAt}>{studentDate(student.createdAt)}</time>
          </div>
        </div>
        <LearnActions
          label="Действия с учеником"
          actions={[
            {
              label: student.invited ? 'Удалить приглашение' : 'Удалить ученика',
              icon: 'trash',
              danger: true,
              disabled: pending,
              run: () => void askRemove(),
            },
          ]}
        />
      </header>
      <section className={styles.cardSection} aria-labelledby={`${id}-access`}>
        <h3 id={`${id}-access`}>
          {student.invited ? 'Доступ при первом входе' : 'Открытый доступ'}
        </h3>
        <LearnWriteError error={remove.error ?? revoke.error ?? give.error} />
        {confirmation && (
          <InlineAlert tone="success" live>
            {confirmation}
          </InlineAlert>
        )}
        {!grants.length ? (
          <p className={styles.muted}>{noGrants}</p>
        ) : (
          <ul className={styles.grantList}>
            {grants.map((grant) => (
              <li key={grant.id} className={styles.grant}>
                <div className={styles.grantInfo}>
                  <strong>{studentAccessTitle(grant)}</strong>
                  <div className={styles.grantMeta}>
                    <AccessTerm expiresAt={grant.expiresAt} />
                    <span>{grant.source === 'payment' ? 'Оплата' : 'Выдан вручную'}</span>
                    {grant.grantedBy && <span>Выдал: {grant.grantedBy}</span>}
                    {!grant.available && <StatusPill tone="neutral">Материал скрыт</StatusPill>}
                  </div>
                </div>
                {grant.source === 'manual' && (
                  <div className={styles.grantActions}>
                    {grant.expiresAt && grant.available && (
                      <Button size="small" disabled={pending} onClick={() => setExtend(grant)}>
                        Продлить
                      </Button>
                    )}
                    <Button
                      size="small"
                      variant="danger"
                      disabled={pending}
                      onClick={() => void askRevoke(grant)}
                    >
                      Снять
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <LearnWriteError error={catalog.error} />
        {catalog.isPending && (
          <p role="status" className={styles.muted}>
            Загружаем материалы…
          </p>
        )}
        {catalog.data?.length === 0 && <p className={styles.muted}>Курсы пока не опубликованы.</p>}
        {Boolean(catalog.data?.length) && (
          <form
            aria-label="Открыть доступ"
            onSubmit={(event) => {
              event.preventDefault()
              if (grant) {
                setConfirmation(undefined)
                give.mutate()
              }
            }}
          >
            <fieldset className={styles.grantForm} disabled={pending}>
              <legend>Открыть доступ</legend>
              <StudentAccessFields
                catalog={catalog.data ?? []}
                choice={choice}
                onChange={setChoice}
              />
              <Button
                type="submit"
                variant="primary"
                size="small"
                loading={give.isPending}
                disabled={!grant}
              >
                Открыть доступ
              </Button>
            </fieldset>
          </form>
        )}
      </section>
      {Boolean(data.purchases?.length) && (
        <section className={styles.cardSection} aria-labelledby={`${id}-purchases`}>
          <h3 id={`${id}-purchases`}>Покупки</h3>
          <ul className={styles.grantList}>
            {data.purchases.map((purchase) => (
              <li className={styles.grant} key={purchase.id}>
                <div className={styles.grantInfo}>
                  <Link to="/sales" search={{ paymentId: purchase.id }}>
                    {purchase.title}
                  </Link>
                  <div className={styles.grantMeta}>
                    {formatLearnPrice(purchase.priceKopecks)} · {studentDate(purchase.createdAt)}
                    <PaymentStatus status={purchase.status} refundStatus={purchase.refundStatus} />
                    {purchase.test && <StatusPill tone="neutral">Тест</StatusPill>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!student.invited && <StudentProgress data={data} id={`${id}-progress`} />}
      {extend && (
        <ExtendAccess
          siteId={siteId}
          studentId={studentId}
          grant={extend}
          onClose={() => setExtend(undefined)}
          onExtended={() => setConfirmation('Срок доступа продлён.')}
        />
      )}
    </aside>
  )
}

function StudentProgress({ data, id }: { data: StudentDetail; id: string }) {
  const { courses, progress } = data
  const passed = courses.reduce((total, course) => total + course.passed, 0)
  const total = courses.reduce((sum, course) => sum + course.total, 0)
  const placement = progress.placement.toSorted((a, b) =>
    b.result.takenAt.localeCompare(a.result.takenAt),
  )[0]
  return (
    <section className={styles.cardSection} aria-labelledby={id}>
      <h3 id={id}>Прогресс</h3>
      <dl className={styles.metrics}>
        <div>
          <dt>Уроков пройдено</dt>
          <dd>
            {passed} из {total}
          </dd>
        </div>
        <div>
          <dt>Верных ответов</dt>
          <dd>{progress.attempts ? percent.format(progress.correct / progress.attempts) : '—'}</dd>
        </div>
        <div>
          <dt>Тест уровня</dt>
          <dd title={placement?.course}>{placement?.result.level ?? '—'}</dd>
        </div>
      </dl>
      {progress.recent.length > 0 && (
        <ul className={styles.recent} aria-label="Последние пройденные уроки">
          {progress.recent.map(({ id, title, score, date }) => (
            <li key={id}>
              <Icon name="check" />
              <span>{title}</span>
              <span className={styles.muted}>
                {percent.format(score)} ·{' '}
                <time dateTime={date}>{calendarDate.format(new Date(date))}</time>
              </span>
            </li>
          ))}
        </ul>
      )}
      {progress.topics.length > 0 && (
        <p className={styles.muted}>
          Чаще ошибается: <strong>{progress.topics.join(', ')}</strong>
        </p>
      )}
    </section>
  )
}

function ExtendAccess({
  siteId,
  studentId,
  grant,
  onClose,
  onExtended,
}: {
  siteId: string
  studentId: string
  grant: Grant
  onClose: () => void
  onExtended: () => void
}) {
  const [term, setTerm] = useState(defaultTerm)
  const refresh = useStudentRefresh(siteId)
  const from = new Date(Math.max(Date.now(), grant.expiresAt ? Date.parse(grant.expiresAt) : 0))
  const expiresAt = expiry(term, from)
  const write = useMutation({
    mutationFn: (expiresAt: string | null) =>
      learnWrite(
        studentsApi[':studentId'].access[':accessId'].$put({
          param: { siteId, studentId, accessId: grant.id },
          json: { expiresAt },
        }),
      ),
    onSuccess: async () => {
      onExtended()
      onClose()
      await refresh()
    },
  })
  return (
    <Dialog open onClose={onClose} title="Продлить доступ" description={studentAccessTitle(grant)}>
      <form
        className={formClassName}
        onSubmit={(event) => {
          event.preventDefault()
          if (expiresAt !== undefined) write.mutate(expiresAt)
        }}
      >
        <AccessTerm expiresAt={grant.expiresAt} />
        <TermFields term={term} onChange={setTerm} from={from} />
        <LearnWriteError error={write.error} />
        <FormActions>
          <Button onClick={onClose}>Отмена</Button>
          <Button
            type="submit"
            variant="primary"
            loading={write.isPending}
            disabled={expiresAt === undefined}
          >
            Продлить доступ
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}
