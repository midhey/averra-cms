import { type LearnAccess, PAID_ACCESS_CODE } from '@averra/schema'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { stableJson } from '../editor/draft-state'
import { isDraftChanged } from '../editor/use-draft-save'
import { ApiRequestError } from '../errors'
import {
  canCreateUnits,
  canDeleteLearnContent,
  canManageCourses,
  canManageStudents,
  canPublishCourses,
} from '../permissions'
import { siteQuery } from '../queries'
import { Breadcrumbs } from '../ui/Breadcrumbs'
import { Button, buttonClassName } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { CopyButton } from '../ui/CopyButton'
import { type Column, DataTable } from '../ui/DataTable'
import { EmptyState } from '../ui/EmptyState'
import { ExternalLink } from '../ui/ExternalLink'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { Screen } from '../ui/Screen'
import { StatusPill } from '../ui/StatusPill'
import { textLinkClassName } from '../ui/TextLink'
import { useSiteId, useSitePageTitle } from '../use-site'
import styles from './Authoring.module.scss'
import { exerciseSetTitles, LearnStatus, LearnWriteError, LessonStatus } from './authoring-ui'
import {
  CourseSettingsDialog,
  LessonAccessDialog,
  NewLessonDialog,
  UnitSettingsDialog,
} from './ContentDialogs'
import { CourseTree } from './CourseTree'
import {
  changedTitles,
  LISTED_CHANGES,
  lessonChanged,
  publishSeen,
  unitChanged,
} from './course-outline'
import { LearnActions } from './LearnActions'
import { LearnHistoryDialog } from './LearnHistoryDialog'
import {
  type CourseDetail,
  type CourseRow,
  courseApi,
  courseQuery,
  coursesQuery,
  type LearnTarget,
  type LessonRow,
  lessonApi,
  type UnitRow,
  unitApi,
  useLearnRefresh,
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
  useSitePageTitle('Курсы')
  const siteId = useSiteId()
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: courses } = useSuspenseQuery(coursesQuery(siteId))
  const [create, setCreate] = useState(false)
  const navigate = useNavigate()
  const addButton = canManageCourses(site.access) && (
    <Button variant="primary" icon="plus" onClick={() => setCreate(true)}>
      Создать курс
    </Button>
  )
  return (
    <Screen layout="wide">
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
  | { type: 'unit'; unit?: UnitRow; moduleId?: string | undefined }
  | { type: 'new-lesson'; unit: UnitRow }
  | { type: 'access'; lesson: LessonRow }
  | { type: 'history'; target: LearnTarget }

type PendingOrder = { unit?: string | undefined; ids: string[] }

function orderRows<T>(rows: T[], keyOf: (row: T) => string, order?: string[]) {
  if (!order) return rows
  const indexes = new Map(order.map((id, index) => [id, index]))
  return [...rows].sort(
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
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [focusedUnit, setFocusedUnit] = useState<string>()
  const [pendingOrder, setPendingOrder] = useState<PendingOrder>()
  const write = useLearnWrite(siteId)
  const refresh = useLearnRefresh(siteId)
  const confirm = useConfirm()
  const navigate = useNavigate()
  const param = { siteId, slug }
  // Публикацию отклонили: черновики изменили после того, как оглавление загрузилось
  const publishConflict = isDraftChanged(write.error)
  const close = () => setDialog(undefined)
  const studentUrl = site.learnAppUrl ? new URL(`courses/${slug}`, site.learnAppUrl) : undefined
  const selected = course.units.filter(({ key }) => picked.has(key))
  const selectedKeys = selected.map(({ key }) => key)
  const draftCount = course.units.reduce(
    (sum, unit) => sum + unit.lessons.filter(lessonChanged).length + Number(unitChanged(unit)),
    Number(stableJson(course.draft) !== stableJson(course.published)) +
      Number(course.placementHasChanges === true),
  )
  useSitePageTitle(course.draft.title)

  function toggleSelection(id: string) {
    setPicked((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  async function publish(units?: UnitRow[]) {
    const one = units?.length === 1 ? units[0] : undefined
    const confirmLabel = one ? 'Опубликовать юнит' : 'Опубликовать правки'
    // Что именно уйдёт в кабинет: изменённые юниты и уроки по оглавлению на экране
    const changed = changedTitles(units ?? course.units)
    const listed = changed.slice(0, LISTED_CHANGES)
    const rest = changed.length - listed.length
    if (
      !(await confirm({
        title: one
          ? `Опубликовать юнит «${one.draft.title}»?`
          : units
            ? `Опубликовать выбранные юниты (${units.length})?`
            : 'Опубликовать правки курса?',
        description: (
          <>
            <p>
              {units
                ? 'В кабинет попадут правки выбранных юнитов и их уроков, включая доступ и порядок уроков.'
                : 'В кабинет попадут черновики курса, его юнитов, уроков и теста уровня.'}
            </p>
            {listed.length > 0 && (
              <>
                <p>Изменены:</p>
                <ul>
                  {listed.map((title) => (
                    <li key={title}>{title}</li>
                  ))}
                  {rest > 0 && <li>и ещё {rest}</li>}
                </ul>
              </>
            )}
          </>
        ),
        confirmLabel,
        tone: 'primary',
      }))
    )
      return
    // Публикуется то, что человек видел: изменённое после загрузки оглавления API отклонит
    const seen = publishSeen(course)
    const send = (salesVersion?: string) => {
      const paid = salesVersion ? ('confirm' as const) : undefined
      let warning: string | undefined
      write.mutate(
        async () => {
          const response = await (units
            ? courseApi['publish-units'].$post({
                param,
                json: { ids: units.map(({ key }) => key), seen, paid, salesVersion },
              })
            : courseApi.publish.$post({ param, json: { seen, paid, salesVersion } }))
          if (response.status === 409) {
            const body = (await response.clone().json()) as { salesVersion?: string }
            warning = body.salesVersion
          }
          return response
        },
        {
          onError: async (error) => {
            // Оглавление устарело: показываем свежее, человек проверит правки и опубликует снова
            if (isDraftChanged(error)) void refresh()
            // Юнит уходит из купленного модуля: числа знает сервер, решает владелец
            if (!(error instanceof ApiRequestError) || error.code !== PAID_ACCESS_CODE || !warning)
              return
            if (
              await confirm({
                title: 'Забрать уроки у покупателей?',
                description: error.message,
                confirmLabel: 'Опубликовать, несмотря на оплаты',
              })
            )
              send(warning)
          },
        },
      )
    }
    send()
  }

  function changeAccess(ids: string[], access: LearnAccess) {
    write.mutate(() => courseApi['unit-access'].$put({ param, json: { ids, access } }))
  }

  async function archive(type: 'unit' | 'lesson', id: string, title: string) {
    const name = type === 'unit' ? 'юнит' : 'урок'
    // Купленный материал пропадёт вместе с юнитом: владелец видит числа до подтверждения.
    // Если запрос не удался, сервер сам откажет (409) и объяснит почему
    const sales =
      type === 'unit'
        ? await unitApi.sales
            .$get({ param: { ...param, id } })
            .then((response) => (response.ok ? response.json() : undefined))
            .catch(() => undefined)
        : undefined
    const paid = Boolean(
      sales && (sales.paidGrants > 0 || sales.moduleGrants > 0 || sales.products > 0),
    )
    if (
      !(await confirm({
        title: `Удалить ${name} «${title}»?`,
        description:
          sales && paid
            ? `Действующих платных доступов к юниту: ${sales.paidGrants}, к его модулю: ${sales.moduleGrants}, товаров: ${sales.products}. Покупатели потеряют этот материал до конца оплаченного срока, деньги сами не вернутся. Товары перестанут продаваться. Прогресс и ответы учеников сохранятся.`
            : type === 'unit'
              ? 'Юнит и его уроки исчезнут из оглавления. Прогресс и ответы учеников сохранятся.'
              : 'Урок исчезнет из оглавления. Прогресс и ответы учеников сохранятся.',
        confirmLabel: paid ? 'Удалить, несмотря на оплаты' : `Удалить ${name}`,
      }))
    )
      return
    write.mutate(() =>
      type === 'unit'
        ? unitApi.$delete({
            param: { ...param, id },
            query: paid && sales ? { paid: 'confirm', salesVersion: sales.version } : {},
          })
        : lessonApi.$delete({ param: { ...param, id } }),
    )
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

  const units = orderRows(
    course.units,
    (unit) => unit.key,
    pendingOrder?.unit === undefined ? pendingOrder?.ids : undefined,
  ).map((unit) =>
    pendingOrder?.unit === unit.key
      ? { ...unit, lessons: orderRows(unit.lessons, (lesson) => lesson.id, pendingOrder.ids) }
      : unit,
  )

  return (
    <Screen layout="wide">
      <Breadcrumbs
        label="Путь"
        items={[
          { label: 'Курсы', link: (props) => <Link to="/courses" {...props} /> },
          { label: course.draft.title },
        ]}
      />
      <PageHeader
        title={course.draft.title}
        meta={
          <div className={styles.toolbar}>
            <StatusPill appearance="dot" tone={course.published ? 'success' : 'neutral'}>
              {course.published ? 'Опубликован' : 'Черновик'}
            </StatusPill>
            {draftCount > 0 && (
              <StatusPill appearance="dot" tone="warning">
                Есть неопубликованные правки
              </StatusPill>
            )}
            {studentUrl && (
              <span>
                {studentUrl.host}
                {studentUrl.pathname}
              </span>
            )}
          </div>
        }
        actions={
          <>
            {studentUrl && (
              <ExternalLink href={studentUrl.href} button={{}}>
                Открыть как ученик
              </ExternalLink>
            )}
            {manage && (
              <Button icon="settings" onClick={() => setDialog({ type: 'settings' })}>
                Настройки курса
              </Button>
            )}
            {manage && course.hasPlacement && (
              <Link to="/courses/$slug/placement" params={{ slug }} className={buttonClassName()}>
                <Icon name="book" /> Банк вопросов теста уровня
              </Link>
            )}
            <Link to="/courses/$slug/reference" params={{ slug }} className={buttonClassName()}>
              <Icon name="pages" /> Справочник
            </Link>
            {canPublish && (
              // aria-disabled, а не disabled: после публикации правок нет, а нажатая кнопка не должна
              // терять фокус
              <Button
                variant="primary"
                aria-disabled={write.isPending || draftCount === 0 || undefined}
                onClick={() => {
                  if (!write.isPending && draftCount > 0) void publish()
                }}
              >
                {draftCount ? `Опубликовать правки · ${draftCount}` : 'Все правки опубликованы'}
              </Button>
            )}
            <LearnActions
              label="Действия с курсом"
              actions={[
                {
                  label: 'История курса',
                  icon: 'history',
                  run: () => setDialog({ type: 'history', target: { type: 'course' } }),
                },
                ...(manage && !course.hasPlacement
                  ? [
                      {
                        label: 'Создать банк вопросов теста уровня',
                        run: () =>
                          void navigate({ to: '/courses/$slug/placement', params: { slug } }),
                      },
                    ]
                  : []),
              ]}
            />
          </>
        }
      />
      <LearnWriteError
        error={write.error}
        note={
          publishConflict
            ? 'Ничего не опубликовано. Оглавление обновлено — проверьте эти правки и опубликуйте снова.'
            : undefined
        }
      />
      {write.isSuccess && (
        <InlineAlert tone="success" live>
          Изменения сохранены.
        </InlineAlert>
      )}
      <div className={styles.courseLayout}>
        <CourseTree
          course={{ ...course, units }}
          pending={write.isPending}
          selected={picked}
          onSelect={toggleSelection}
          onFocusUnit={setFocusedUnit}
          {...(manage && {
            onAccess: (id: string, access: LearnAccess) => changeAccess([id], access),
            onOrder: reorder,
          })}
          {...(canCreateUnits(site.access) && {
            onAddUnit: (moduleId?: string) => setDialog({ type: 'unit', moduleId }),
          })}
          onAddLesson={(unit) => setDialog({ type: 'new-lesson', unit })}
          unitActions={(unit) => [
            ...(manage
              ? [
                  {
                    label: 'Переименовать и настроить',
                    run: () => setDialog({ type: 'unit', unit }),
                  },
                ]
              : []),
            {
              label: 'История юнита',
              icon: 'history',
              run: () => setDialog({ type: 'history', target: { type: 'unit', id: unit.key } }),
            },
            ...(canPublish
              ? [
                  {
                    label: 'Опубликовать юнит',
                    disabled: write.isPending,
                    run: () => void publish([unit]),
                  },
                ]
              : []),
            ...(canDelete
              ? [
                  {
                    label: 'Удалить юнит',
                    danger: true,
                    disabled: write.isPending,
                    run: () => void archive('unit', unit.key, unit.draft.title),
                  },
                ]
              : []),
          ]}
          lessonActions={(lesson) => [
            ...(manage
              ? [{ label: 'Доступ к уроку', run: () => setDialog({ type: 'access', lesson }) }]
              : []),
            ...(canDelete
              ? [
                  {
                    label: 'Удалить урок',
                    danger: true,
                    disabled: write.isPending,
                    run: () => void archive('lesson', lesson.id, lesson.title),
                  },
                ]
              : []),
          ]}
          bulkActions={
            selected.length > 0 && (
              <section aria-label="Действия с выбранными" className={styles.bulk}>
                <strong>Выбрано {selected.length}</strong>
                {/* Пока идёт запрос — aria-disabled: нажатая кнопка остаётся в фокусе */}
                <Button
                  aria-disabled={write.isPending || undefined}
                  onClick={() => {
                    if (!write.isPending) changeAccess(selectedKeys, 'free')
                  }}
                >
                  Открыть всем
                </Button>
                <Button
                  aria-disabled={write.isPending || undefined}
                  onClick={() => {
                    if (!write.isPending) changeAccess(selectedKeys, 'locked')
                  }}
                >
                  Закрыть
                </Button>
                {canPublish && (
                  <Button
                    variant="primary"
                    aria-disabled={write.isPending || undefined}
                    onClick={() => {
                      if (!write.isPending) void publish(selected)
                    }}
                  >
                    Опубликовать правки
                  </Button>
                )}
              </section>
            )
          }
        />
        <CourseSidebar
          course={course}
          unit={selected.at(-1) ?? units.find(({ key }) => key === focusedUnit) ?? units[0]}
          studentsLink={canManageStudents(site.access)}
        />
      </div>
      {dialog?.type === 'settings' && (
        <CourseSettingsDialog siteId={siteId} course={course} onClose={close} />
      )}
      {dialog?.type === 'unit' && (
        <UnitSettingsDialog
          siteId={siteId}
          course={course}
          unit={dialog.unit}
          moduleId={dialog.moduleId}
          onClose={close}
        />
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

function CourseSidebar({
  course,
  unit,
  studentsLink,
}: {
  course: CourseDetail
  unit?: UnitRow | undefined
  studentsLink: boolean
}) {
  const promptRef = useRef<HTMLPreElement>(null)
  const module = course.draft.modules.find(({ id }) => id === unit?.draft.moduleId)
  const level = module?.level ? ` Уровень ${module.level}.` : ' Возьми уровень соседних уроков.'
  const prompt = unit
    ? `Используй сценарий generate_lessons. Курс «${course.draft.title}» (${course.slug}), юнит «${unit.draft.title}» (${unit.key}).${level} Подготовь 3 урока в продолжение темы юнита и сохрани черновики.`
    : ''
  return (
    <aside className={styles.courseAside}>
      <section className={styles.asideCard}>
        <h2>Новые уроки с ИИ</h2>
        <p>
          Claude Code или Codex с подключённым MCP сайта подготовит черновики уроков. Вы проверите
          их перед публикацией.
        </p>
        {prompt ? (
          <>
            <pre ref={promptRef} className={styles.prompt}>
              {prompt}
            </pre>
            {/* key: у другого юнита свой запрос — строка «скопирован» от прежнего не остаётся */}
            <CopyButton
              key={prompt}
              size="small"
              text={prompt}
              copied="Запрос скопирован"
              source={promptRef}
            >
              Скопировать запрос
            </CopyButton>
          </>
        ) : (
          <p>Добавьте юнит, чтобы подготовить запрос.</p>
        )}
      </section>
      <section className={styles.asideCard}>
        <h2>Доступ учеников</h2>
        <p>
          Закрытые уроки отмечены замком в кабинете. Доступ из оглавления меняется при публикации.
        </p>
        {studentsLink && (
          <Link to="/students" className={textLinkClassName({ variant: 'action' })}>
            Ученики
          </Link>
        )}
      </section>
      <section className={styles.asideCard}>
        <h2>Состояния уроков</h2>
        <ul className={styles.list}>
          <li>
            <LessonStatus published changed={false} /> <span>виден в кабинете</span>
          </li>
          <li>
            <LessonStatus published changed /> <span>есть новая версия черновика</span>
          </li>
          <li>
            <LessonStatus published={false} changed /> <span>ещё не публиковался</span>
          </li>
        </ul>
      </section>
    </aside>
  )
}
