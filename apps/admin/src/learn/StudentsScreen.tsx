import { type LearnGrantAccess, learnStudentsPageSize } from '@averra/schema'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { type FormEvent, useState } from 'react'
import { apiRequestError, messageOf } from '../errors'
import { RelativeTime } from '../pages/PagesTable'
import { queryKeys } from '../queries'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { type Column, DataTable } from '../ui/DataTable'
import { EmptyState } from '../ui/EmptyState'
import { Select, TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, formClassName, Screen, Section } from '../ui/Screen'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import { AccessTerm } from './AccessTerm'
import {
  type StudentDetail,
  type StudentRow,
  studentCourseQuery,
  studentQuery,
  studentsApi,
  studentsKey,
  studentsQuery,
} from './students-api'

const columns: Column<StudentRow>[] = [
  {
    key: 'email',
    header: 'Почта',
    wrap: 'anywhere',
    cell: ({ id, email }) => (
      <Link to="/students/$studentId" params={{ studentId: id }}>
        {email}
      </Link>
    ),
  },
  { key: 'name', header: 'Имя', wrap: 'anywhere', cell: ({ name }) => name || '—' },
  {
    key: 'created',
    header: 'Регистрация',
    muted: true,
    cell: ({ createdAt }) => <RelativeTime iso={createdAt} />,
  },
]

export function StudentsScreen() {
  usePageTitle('Ученики')
  const siteId = useSiteId()
  const [text, setText] = useState('')
  const [filters, setFilters] = useState({ q: '', offset: 0 })
  const { q, offset } = filters
  const list = useQuery(studentsQuery(siteId, q, offset))
  const total = list.data?.total ?? 0
  return (
    <Screen>
      <PageHeader title="Ученики" />
      <Section
        title="Список учеников"
        actions={
          <search>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                setFilters({ q: text.trim(), offset: 0 })
              }}
            >
              <FormActions>
                <TextInput
                  label="Имя или почта ученика"
                  type="search"
                  icon="search"
                  maxLength={254}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
                <Button type="submit">Найти</Button>
              </FormActions>
            </form>
          </search>
        }
      >
        {list.isError ? (
          <InlineAlert
            tone="danger"
            title="Не удалось загрузить учеников"
            action={<Button onClick={() => void list.refetch()}>Повторить</Button>}
          >
            {messageOf(list.error)}
          </InlineAlert>
        ) : list.isPending ? (
          <p role="status">Загружаем список…</p>
        ) : (
          <>
            <DataTable
              caption="Список учеников"
              columns={columns}
              rows={list.data.items}
              rowKey={(student) => student.id}
              empty={
                <EmptyState
                  title={q ? 'Ученики не найдены' : 'Учеников пока нет'}
                  icon="user"
                  headingLevel={3}
                >
                  {q
                    ? 'Проверьте имя или адрес почты.'
                    : 'Пригласите ученика по почте. Он появится в списке после первого входа.'}
                </EmptyState>
              }
            />
            {(offset > 0 || total > learnStudentsPageSize) && (
              <FormActions>
                <Button
                  disabled={!offset}
                  onClick={() => setFilters({ q, offset: offset - learnStudentsPageSize })}
                >
                  Назад
                </Button>
                <span>
                  {Math.min(offset + 1, total)}–{Math.min(offset + learnStudentsPageSize, total)} из{' '}
                  {total}
                </span>
                <Button
                  disabled={offset + learnStudentsPageSize >= total}
                  onClick={() => setFilters({ q, offset: offset + learnStudentsPageSize })}
                >
                  Дальше
                </Button>
              </FormActions>
            )}
          </>
        )}
      </Section>
      <InviteStudent siteId={siteId} />
    </Screen>
  )
}

function InviteStudent({ siteId }: { siteId: string }) {
  const [email, setEmail] = useState('')
  const invite = useMutation({
    mutationFn: async () => {
      const response = await studentsApi.invite.$post({ param: { siteId }, json: { email } })
      if (response.status !== 200) throw await apiRequestError(response)
    },
    onSuccess: () => setEmail(''),
  })
  return (
    <Section
      title="Пригласить ученика"
      description="Письмо содержит ссылку на кабинет. При первом входе ученик запросит код и подтвердит согласие."
      card
    >
      <form
        className={formClassName}
        onSubmit={(event) => {
          event.preventDefault()
          invite.mutate()
        }}
      >
        <TextInput
          label="Электронная почта ученика"
          type="email"
          required
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        {invite.isSuccess && (
          <InlineAlert tone="success" live>
            Приглашение поставлено в очередь отправки.
          </InlineAlert>
        )}
        {invite.isError && <InlineAlert tone="danger">{messageOf(invite.error)}</InlineAlert>}
        <FormActions>
          <Button variant="primary" type="submit" loading={invite.isPending}>
            Отправить приглашение
          </Button>
        </FormActions>
      </form>
    </Section>
  )
}

type Course = StudentDetail['courses'][number]
const progressColumns: Column<Course>[] = [
  { key: 'course', header: 'Курс', cell: ({ title }) => title },
  {
    key: 'progress',
    header: 'Пройдено уроков',
    cell: ({ passed, total }) => `${passed} из ${total}`,
  },
]

type Access = StudentDetail['grants'][number]
const accessTitle = (grant: Access) =>
  [grant.course, grant.unit, grant.lesson].filter(Boolean).join(' / ')

export function StudentScreen({ studentId }: { studentId: string }) {
  const siteId = useSiteId()
  const { data } = useSuspenseQuery(studentQuery(siteId, studentId))
  const client = useQueryClient()
  const confirm = useConfirm()
  const navigate = useNavigate()
  const param = { siteId, studentId }
  const name = data.student.name || data.student.email
  usePageTitle(name, 'ученик')
  const refresh = () =>
    client.invalidateQueries({ queryKey: studentQuery(siteId, studentId).queryKey })
  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const response = await studentsApi[':studentId'].access[':accessId'].$delete({
        param: { ...param, accessId: id },
      })
      if (response.status !== 200) throw await apiRequestError(response)
    },
    onSuccess: refresh,
  })
  const remove = useMutation({
    mutationFn: async () => {
      const response = await studentsApi[':studentId'].$delete({ param })
      if (response.status !== 200) throw await apiRequestError(response)
    },
    onSuccess: async () => {
      await navigate({ to: '/students' })
      client.removeQueries({ queryKey: studentQuery(siteId, studentId).queryKey })
      await Promise.all([
        client.invalidateQueries({ queryKey: studentsKey(siteId) }),
        client.invalidateQueries({ queryKey: queryKeys.site(siteId), exact: true }),
      ])
    },
  })

  async function askRemove() {
    const agreed = await confirm({
      title: `Удалить ученика ${name}?`,
      description: 'Аккаунт, прогресс, ответы, словарь и выданные доступы будут удалены.',
      confirmLabel: 'Удалить ученика',
    })
    if (agreed) remove.mutate()
  }
  async function askRevoke(grant: Access) {
    const agreed = await confirm({
      title: 'Снять доступ?',
      description: accessTitle(grant),
      confirmLabel: 'Снять доступ',
    })
    if (agreed) revoke.mutate(grant.id)
  }
  const grants: Column<Access>[] = [
    { key: 'target', header: 'Материал', wrap: 'anywhere', cell: accessTitle },
    { key: 'term', header: 'Срок', cell: ({ expiresAt }) => <AccessTerm expiresAt={expiresAt} /> },
    {
      key: 'actor',
      header: 'Кто выдал',
      wrap: 'anywhere',
      cell: ({ grantedBy }) => grantedBy ?? '—',
    },
    {
      key: 'issued',
      header: 'Когда',
      muted: true,
      cell: ({ grantedAt }) => <RelativeTime iso={grantedAt} />,
    },
    {
      key: 'remove',
      header: '',
      pinned: true,
      cell: (grant) =>
        grant.source === 'manual' && (
          <Button size="small" disabled={revoke.isPending} onClick={() => void askRevoke(grant)}>
            Снять доступ
          </Button>
        ),
    },
  ]

  return (
    <Screen>
      <Link to="/students">К списку учеников</Link>
      <PageHeader
        title={name}
        meta={data.student.name ? data.student.email : undefined}
        actions={
          <Button variant="danger" loading={remove.isPending} onClick={() => void askRemove()}>
            Удалить ученика
          </Button>
        }
      />
      {remove.isError && <InlineAlert tone="danger">{messageOf(remove.error)}</InlineAlert>}
      <Section title="Прогресс по курсам">
        <DataTable
          caption="Прогресс по курсам"
          columns={progressColumns}
          rows={data.courses}
          rowKey={(course) => course.slug}
          empty={<EmptyState title="Курсы ещё не опубликованы" icon="pages" headingLevel={3} />}
        />
      </Section>
      <Section title="Выданный доступ">
        {revoke.isError && <InlineAlert tone="danger">{messageOf(revoke.error)}</InlineAlert>}
        <DataTable
          caption="Выданный доступ"
          columns={grants}
          rows={data.grants}
          rowKey={(grant) => grant.id}
          empty={
            <EmptyState title="Выдач ещё нет" icon="key" headingLevel={3}>
              Открытые уроки доступны всем ученикам.
            </EmptyState>
          }
        />
      </Section>
      {data.courses.length > 0 && <GrantForm {...param} courses={data.courses} onGrant={refresh} />}
    </Screen>
  )
}

function GrantForm({
  siteId,
  studentId,
  courses,
  onGrant,
}: {
  siteId: string
  studentId: string
  courses: Course[]
  onGrant: () => Promise<void>
}) {
  const [course, setCourse] = useState(courses[0]?.slug ?? '')
  const [type, setType] = useState<LearnGrantAccess['target']>('course')
  const [key, setKey] = useState('')
  const [term, setTerm] = useState('')
  const catalog = useQuery({
    ...studentCourseQuery(siteId, course),
    enabled: Boolean(course && type !== 'course'),
  })
  const grant = useMutation({
    mutationFn: async (json: LearnGrantAccess) => {
      const response = await studentsApi[':studentId'].access.$post({
        param: { siteId, studentId },
        json,
      })
      if (response.status !== 200) throw await apiRequestError(response)
    },
    onSuccess: onGrant,
  })
  const units = catalog.data?.units.filter((unit) => unit.published) ?? []
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = { course, expiresAt: term ? new Date(term).toISOString() : null }
    if (type === 'course') grant.mutate({ ...target, target: type })
    else if (key)
      grant.mutate(
        type === 'unit'
          ? { ...target, target: type, unit: key }
          : { ...target, target: type, lesson: key },
      )
  }
  return (
    <Section title="Выдать доступ" card>
      <form className={formClassName} onSubmit={submit}>
        <Select
          label="Курс"
          value={course}
          onChange={(event) => {
            setCourse(event.target.value)
            setKey('')
          }}
        >
          {courses.map(({ slug, title }) => (
            <option key={slug} value={slug}>
              {title}
            </option>
          ))}
        </Select>
        <Select
          label="Выдать доступ к"
          value={type}
          onChange={(event) => {
            setType(event.target.value as LearnGrantAccess['target'])
            setKey('')
          }}
        >
          <option value="course">Курсу целиком</option>
          <option value="unit">Юниту</option>
          <option value="lesson">Уроку</option>
        </Select>
        {type !== 'course' && (
          <Select
            label={type === 'unit' ? 'Юнит' : 'Урок'}
            required
            disabled={!catalog.isSuccess}
            value={key}
            onChange={(event) => setKey(event.target.value)}
          >
            <option value="">{catalog.isPending ? 'Загружаем…' : 'Выберите материал'}</option>
            {type === 'unit'
              ? units.map((unit) => (
                  <option key={unit.key} value={unit.key}>
                    {unit.published?.title}
                  </option>
                ))
              : units.map((unit) => (
                  <optgroup key={unit.key} label={unit.published?.title ?? unit.key}>
                    {unit.lessons
                      .filter((lesson) => lesson.published)
                      .map((lesson) => (
                        <option key={lesson.id} value={lesson.id}>
                          {lesson.title}
                        </option>
                      ))}
                  </optgroup>
                ))}
          </Select>
        )}
        {type !== 'course' && catalog.isError && (
          <InlineAlert tone="danger">{messageOf(catalog.error)}</InlineAlert>
        )}
        <TextInput
          label="Доступ действует до"
          hint="Оставьте поле пустым для бессрочного доступа. Время указано в часовом поясе браузера."
          type="datetime-local"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
        {grant.isError && <InlineAlert tone="danger">{messageOf(grant.error)}</InlineAlert>}
        {grant.isSuccess && (
          <InlineAlert tone="success" live>
            Доступ выдан.
          </InlineAlert>
        )}
        <FormActions>
          <Button
            variant="primary"
            type="submit"
            loading={grant.isPending}
            disabled={!course || (type !== 'course' && !key)}
          >
            Выдать доступ
          </Button>
        </FormActions>
      </form>
    </Section>
  )
}
