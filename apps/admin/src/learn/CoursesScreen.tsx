import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { stableJson } from '../editor/draft-state'
import {
  canCreateUnits,
  canDeleteLearnContent,
  canManageCourses,
  canPublishCourses,
} from '../permissions'
import { siteQuery } from '../queries'
import { Button, IconButton } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { type Column, DataTable } from '../ui/DataTable'
import { EmptyState } from '../ui/EmptyState'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, Screen, Section } from '../ui/Screen'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import { exerciseSetTitles, LearnAccessLabel, LearnStatus, LearnWriteError } from './authoring-ui'
import {
  CourseSettingsDialog,
  LessonAccessDialog,
  NewLessonDialog,
  UnitSettingsDialog,
} from './ContentDialogs'
import { CourseTree } from './CourseTree'
import { LearnHistoryDialog } from './LearnHistoryDialog'
import {
  type CourseRow,
  courseApi,
  courseQuery,
  coursesQuery,
  type LearnTarget,
  type LessonRow,
  lessonApi,
  type UnitRow,
  unitApi,
  useLearnWrite,
} from './learn-api'

const columns: Column<CourseRow>[] = [
  {
    key: 'title',
    header: 'Курс',
    cell: (row) => (
      <Link to="/courses/$slug" params={{ slug: row.slug }}>
        {row.draft.title}
      </Link>
    ),
  },
  { key: 'slug', header: 'Адрес', cell: (row) => row.slug, wrap: 'anywhere' },
  {
    key: 'sets',
    header: 'Упражнения',
    cell: (row) => row.draft.exerciseSets.map((set) => exerciseSetTitles[set]).join(', '),
  },
  {
    key: 'state',
    header: 'Состояние',
    cell: (row) => (
      <LearnStatus
        published={Boolean(row.published)}
        changed={stableJson(row.draft) !== stableJson(row.published)}
      />
    ),
  },
]

export function CoursesScreen() {
  usePageTitle('Курсы')
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: courses } = useSuspenseQuery(coursesQuery(siteId))
  const canCreate = canManageCourses(site.access)
  const [create, setCreate] = useState(false)
  const navigate = useNavigate()
  const addButton = canCreate && (
    <Button variant="primary" icon="plus" onClick={() => setCreate(true)}>
      Создать курс
    </Button>
  )
  return (
    <Screen>
      <PageHeader title="Курсы" actions={courses.length > 0 ? addButton : undefined} />
      {courses.length ? (
        <DataTable
          caption="Курсы"
          rows={courses}
          rowKey={(course) => course.id}
          columns={columns}
        />
      ) : (
        <EmptyState icon="book" title="Курсов пока нет" action={addButton} />
      )}
      {create && (
        <CourseSettingsDialog
          siteId={siteId}
          onClose={() => setCreate(false)}
          onCreated={(slug) => void navigate({ to: '/courses/$slug', params: { slug } })}
        />
      )}
    </Screen>
  )
}

type CourseDialog =
  | { type: 'settings' }
  | { type: 'unit'; unit?: UnitRow }
  | { type: 'new-lesson'; unit: UnitRow }
  | { type: 'access'; lesson: LessonRow }
  | { type: 'history'; target: LearnTarget }

type PendingOrder = { unit?: string; ids: string[] }

function orderRows<T>(rows: readonly T[], keyOf: (row: T) => string, order?: string[]) {
  if (!order) return rows
  const indexes = new Map(order.map((id, index) => [id, index]))
  return rows.toSorted(
    (a, b) => (indexes.get(keyOf(a)) ?? Infinity) - (indexes.get(keyOf(b)) ?? Infinity),
  )
}

export function CourseScreen({ slug }: { slug: string }) {
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: course } = useSuspenseQuery(courseQuery(siteId, slug))
  const manage = canManageCourses(site.access)
  const canPublish = canPublishCourses(site.access)
  const canDelete = canDeleteLearnContent(site.access)
  const [dialog, setDialog] = useState<CourseDialog>()
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [pendingOrder, setPendingOrder] = useState<PendingOrder>()
  const write = useLearnWrite(siteId)
  const confirm = useConfirm()
  const navigate = useNavigate()
  const param = { siteId, slug }
  const close = () => setDialog(undefined)
  usePageTitle(course.draft.title)

  function toggle(unitId: string) {
    setExpanded((current) => {
      const next = new Set(current)
      if (!next.delete(unitId)) next.add(unitId)
      return next
    })
  }

  async function publish(unit?: UnitRow) {
    if (
      !(await confirm({
        title: unit ? `Опубликовать юнит «${unit.draft.title}»?` : 'Опубликовать курс целиком?',
        description: unit
          ? 'В кабинет попадут черновики юнита и его уроков, включая настройки доступа и порядок уроков.'
          : 'В кабинет попадут черновики курса, его юнитов, уроков и теста уровня.',
        confirmLabel: unit ? 'Опубликовать юнит' : 'Опубликовать курс',
        tone: 'primary',
      }))
    )
      return
    write.mutate(() =>
      unit
        ? unitApi.publish.$post({ param: { ...param, id: unit.key } })
        : courseApi.publish.$post({ param }),
    )
  }

  async function archive(type: 'unit' | 'lesson', id: string, title: string) {
    const name = type === 'unit' ? 'юнит' : 'урок'
    if (
      !(await confirm({
        title: `Удалить ${name} «${title}»?`,
        description:
          type === 'unit'
            ? 'Юнит и его уроки исчезнут из оглавления. Прогресс и ответы учеников сохранятся.'
            : 'Урок исчезнет из оглавления. Прогресс и ответы учеников сохранятся.',
        confirmLabel: `Удалить ${name}`,
      }))
    )
      return
    write.mutate(() => (type === 'unit' ? unitApi : lessonApi).$delete({ param: { ...param, id } }))
  }

  function reorder(ids: string[], unit?: string) {
    setPendingOrder({ unit, ids })
    write.mutate(
      () =>
        unit
          ? unitApi['lesson-order'].$put({ param: { ...param, id: unit }, json: { ids } })
          : courseApi['unit-order'].$put({ param, json: { ids } }),
      { onSettled: () => setPendingOrder(undefined) },
    )
  }

  function lessons(unit: UnitRow) {
    const rows = orderRows(
      unit.lessons,
      (lesson) => lesson.id,
      pendingOrder?.unit === unit.key ? pendingOrder.ids : undefined,
    )
    return (
      <>
        <CourseTree
          noun="урок"
          pending={write.isPending}
          onOrder={manage ? (ids) => reorder(ids, unit.key) : undefined}
          entries={rows.map((lesson) => ({
            id: lesson.id,
            label: lesson.title,
            heading: (
              <>
                <Link to="/courses/$slug/lessons/$lessonId" params={{ slug, lessonId: lesson.id }}>
                  {lesson.title}
                </Link>
                <LearnAccessLabel access={lesson.effectiveDraftAccess} />
                <LearnStatus
                  published={lesson.published}
                  changed={
                    lesson.hasChanges ||
                    lesson.draftPosition !== null ||
                    lesson.draftAccess !== null
                  }
                />
              </>
            ),
            actions: (
              <>
                {manage && (
                  <IconButton
                    label={`Доступ к уроку «${lesson.title}»`}
                    icon={lesson.effectiveDraftAccess === 'locked' ? 'lock' : 'unlock'}
                    size="small"
                    onClick={() => setDialog({ type: 'access', lesson })}
                  />
                )}
                {canDelete && (
                  <IconButton
                    label={`Удалить урок «${lesson.title}»`}
                    icon="trash"
                    size="small"
                    disabled={write.isPending}
                    onClick={() => void archive('lesson', lesson.id, lesson.title)}
                  />
                )}
              </>
            ),
          }))}
        />
        <FormActions>
          <Button size="small" icon="plus" onClick={() => setDialog({ type: 'new-lesson', unit })}>
            Добавить урок
          </Button>
        </FormActions>
      </>
    )
  }

  const ordered = orderRows(
    course.units,
    (unit) => unit.key,
    pendingOrder?.unit === undefined ? pendingOrder?.ids : undefined,
  )
  return (
    <Screen>
      <Link to="/courses">Все курсы</Link>
      <PageHeader
        title={course.draft.title}
        eyebrow={course.slug}
        meta={
          <LearnStatus
            published={Boolean(course.published)}
            changed={stableJson(course.draft) !== stableJson(course.published)}
          />
        }
        actions={
          <>
            {manage && (
              <Button icon="settings" onClick={() => setDialog({ type: 'settings' })}>
                Настройки курса
              </Button>
            )}
            <Button
              icon="history"
              onClick={() => setDialog({ type: 'history', target: { type: 'course' } })}
            >
              История курса
            </Button>
            {canPublish && (
              <Button variant="primary" disabled={write.isPending} onClick={() => void publish()}>
                Опубликовать курс
              </Button>
            )}
          </>
        }
      />
      {course.draft.description && <p>{course.draft.description}</p>}
      {manage && (
        <Link to="/courses/$slug/placement" params={{ slug }}>
          Банк вопросов теста уровня
        </Link>
      )}
      <LearnWriteError error={write.error} />
      {write.isSuccess && (
        <InlineAlert tone="success" live>
          Изменения сохранены.
        </InlineAlert>
      )}
      <Section
        title="Оглавление"
        actions={
          canCreateUnits(site.access) && (
            <Button icon="plus" onClick={() => setDialog({ type: 'unit' })}>
              Добавить юнит
            </Button>
          )
        }
      >
        {!ordered.length && (
          <EmptyState title="В курсе пока нет юнитов" icon="book" headingLevel={3} />
        )}
        <CourseTree
          noun="юнит"
          pending={write.isPending}
          onOrder={manage ? (ids) => reorder(ids) : undefined}
          entries={ordered.map((unit) => {
            const open = expanded.has(unit.key)
            const title = unit.draft.title
            return {
              id: unit.key,
              label: title,
              heading: (
                <>
                  <Button
                    variant="ghost"
                    icon={open ? 'chevron-down' : 'chevron-right'}
                    size="small"
                    aria-expanded={open}
                    onClick={() => toggle(unit.key)}
                  >
                    {title}
                  </Button>
                  <LearnAccessLabel access={unit.draftAccess ?? unit.access} />
                  <LearnStatus
                    published={Boolean(unit.published)}
                    changed={
                      stableJson(unit.draft) !== stableJson(unit.published) ||
                      unit.draftAccess !== null ||
                      unit.draftPosition !== null
                    }
                  />
                </>
              ),
              actions: (
                <>
                  {manage && (
                    <IconButton
                      label={`Настройки юнита «${title}»`}
                      icon="settings"
                      size="small"
                      onClick={() => setDialog({ type: 'unit', unit })}
                    />
                  )}
                  <IconButton
                    label={`История юнита «${title}»`}
                    icon="history"
                    size="small"
                    onClick={() =>
                      setDialog({ type: 'history', target: { type: 'unit', id: unit.key } })
                    }
                  />
                  {canPublish && (
                    <Button
                      size="small"
                      disabled={write.isPending}
                      aria-label={`Опубликовать юнит «${title}»`}
                      onClick={() => void publish(unit)}
                    >
                      Опубликовать юнит
                    </Button>
                  )}
                  {canDelete && (
                    <IconButton
                      label={`Удалить юнит «${title}»`}
                      icon="trash"
                      size="small"
                      disabled={write.isPending}
                      onClick={() => void archive('unit', unit.key, title)}
                    />
                  )}
                </>
              ),
              children: open && lessons(unit),
            }
          })}
        />
      </Section>
      {dialog?.type === 'settings' && (
        <CourseSettingsDialog siteId={siteId} course={course} onClose={close} />
      )}
      {dialog?.type === 'unit' && (
        <UnitSettingsDialog siteId={siteId} course={course} unit={dialog.unit} onClose={close} />
      )}
      {dialog?.type === 'new-lesson' && (
        <NewLessonDialog
          siteId={siteId}
          slug={slug}
          unit={dialog.unit}
          onClose={close}
          onCreated={(lessonId) =>
            void navigate({ to: '/courses/$slug/lessons/$lessonId', params: { slug, lessonId } })
          }
        />
      )}
      {dialog?.type === 'access' && (
        <LessonAccessDialog siteId={siteId} slug={slug} lesson={dialog.lesson} onClose={close} />
      )}
      {dialog?.type === 'history' && (
        <LearnHistoryDialog
          siteId={siteId}
          slug={slug}
          target={dialog.target}
          theme={site.theme}
          canRestore={manage}
          onClose={close}
        />
      )}
    </Screen>
  )
}
