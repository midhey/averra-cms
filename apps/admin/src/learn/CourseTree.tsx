import type { LearnAccess } from '@averra/schema'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { isLevel } from '../learn-app/progress'
import { Button, buttonClassName, IconButton } from '../ui/Button'
import { Checkbox, Select, TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { SegmentedControl } from '../ui/SegmentedControl'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { StatusPill } from '../ui/StatusPill'
import { Switch } from '../ui/Switch'
import { moveItem } from '../ui/sortable'
import { type TabItem, Tabs } from '../ui/Tabs'
import { NARROW_SCREEN, useMediaQuery } from '../ui/use-media-query'
import styles from './Authoring.module.scss'
import { LearnAccessLabel, LessonStatus } from './authoring-ui'
import { exercisesCount, lessonChanged, lessonsCount, unitChanged } from './course-outline'
import { type LearnAction, LearnActions } from './LearnActions'
import type { CourseDetail, LessonRow, UnitRow } from './learn-api'

type Filter = 'all' | 'changed' | 'closed'
const ungrouped = '~'
type Props = {
  course: CourseDetail
  pending: boolean
  selected: ReadonlySet<string>
  onSelect: (key: string) => void
  onFocusUnit: (key: string) => void
  onAccess?: (key: string, access: LearnAccess) => void
  onOrder?: (ids: string[], unit?: string) => void
  unitActions: (unit: UnitRow) => readonly LearnAction[]
  lessonActions: (lesson: LessonRow) => readonly LearnAction[]
  onAddUnit?: (moduleId?: string) => void
  onAddLesson: (unit: UnitRow) => void
  bulkActions?: ReactNode
}

function moveWithin(ids: readonly string[], subset: readonly string[], from: number, to: number) {
  const ordered = moveItem(subset, from, to)
  const members = new Set(subset)
  let index = 0
  return ids.map((id) => (members.has(id) ? (ordered[index++] ?? id) : id))
}

function moveActions(
  index: number,
  count: number,
  pending: boolean,
  move: (to: number) => void,
): LearnAction[] {
  if (count < 2) return []
  return [
    {
      label: 'Переместить выше',
      icon: 'arrow-up',
      disabled: pending || index === 0,
      run: () => move(index - 1),
    },
    {
      label: 'Переместить ниже',
      icon: 'arrow-down',
      disabled: pending || index === count - 1,
      run: () => move(index + 1),
    },
  ]
}

export function UnitAccessSwitch({
  title,
  access,
  disabled,
  onChange,
}: {
  title: string
  access: LearnAccess
  disabled?: boolean
  onChange: (value: LearnAccess) => void
}) {
  // Видимая подпись («Открыт», «Закрыт») входит в имя: голосовой ввод находит переключатель по ней.
  // Пока доступ сохраняется — aria-disabled, а не disabled: нажатый переключатель не теряет фокус
  return (
    <Switch
      aria-label={`Доступ к юниту «${title}»: ${access === 'locked' ? 'закрыт' : 'открыт'}`}
      label={<LearnAccessLabel access={access} />}
      checked={access === 'free'}
      aria-disabled={disabled || undefined}
      aria-busy={disabled || undefined}
      onChange={(event) => {
        if (!disabled) onChange(event.target.checked ? 'free' : 'locked')
      }}
    />
  )
}

export function CourseTree(props: Props) {
  const { course, pending, selected, onSelect, onFocusUnit, onAccess, onOrder } = props
  const narrow = useMediaQuery(NARROW_SCREEN)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [openUnits, setOpenUnits] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [chosenModule, setChosenModule] = useState<string>()
  const modules: TabItem<string>[] = course.draft.modules.map((module) => ({
    id: module.id,
    label: (isLevel(module) && module.level) || module.title,
    title: module.title,
    count: course.units.filter((unit) => unit.draft.moduleId === module.id).length,
  }))
  const allLevels = course.draft.modules.every(isLevel)
  const hasLevels = course.draft.modules.some(isLevel)
  const moduleIds = new Set(modules.map(({ id }) => id))
  const unitModule = (unit: UnitRow) =>
    unit.draft.moduleId && moduleIds.has(unit.draft.moduleId) ? unit.draft.moduleId : ungrouped
  const ungroupedCount = course.units.filter((unit) => unitModule(unit) === ungrouped).length
  if (!modules.length || ungroupedCount)
    modules.push({ id: ungrouped, label: 'Без модуля', count: ungroupedCount })
  const term = search.trim().toLocaleLowerCase('ru')
  const filtering = Boolean(term) || filter !== 'all'
  const changedCount = course.units.reduce(
    (sum, unit) => sum + unit.lessons.filter(lessonChanged).length,
    0,
  )
  const matching = course.units.flatMap((unit) => {
    const access = unit.draftAccess ?? unit.access
    const unitMatches =
      filter === 'all' ||
      (filter === 'changed' && unitChanged(unit)) ||
      (filter === 'closed' && access === 'locked')
    const lessons = unit.lessons.flatMap((lesson, index) =>
      lesson.title.toLocaleLowerCase('ru').includes(term) &&
      (filter === 'all' ||
        (filter === 'changed' && (unitMatches || lessonChanged(lesson))) ||
        (filter === 'closed' && lesson.effectiveDraftAccess === 'locked'))
        ? [{ lesson, number: index + 1 }]
        : [],
    )
    return lessons.length || (!term && unitMatches) ? [{ unit, lessons, access }] : []
  })
  const visibleModules = new Set(matching.map(({ unit }) => unitModule(unit)))
  const module =
    (
      modules.find(({ id }) => id === chosenModule) ??
      modules.find(({ id }) => visibleModules.has(id)) ??
      modules[0]
    )?.id ?? ungrouped
  const moduleUnits = course.units.filter((unit) => unitModule(unit) === module)
  const entries = matching.filter(({ unit }) => unitModule(unit) === module)
  const sortable = Boolean(onOrder) && !filtering
  function moveUnit(from: number, to: number) {
    if (!sortable || pending) return
    onOrder?.(
      moveWithin(
        course.units.map(({ key }) => key),
        moduleUnits.map(({ key }) => key),
        from,
        to,
      ),
    )
  }
  const body = (
    <>
      <SortableList
        entries={entries.map(({ unit }) => ({ id: unit.key, label: unit.draft.title }))}
        noun="юнит"
        onMove={moveUnit}
      >
        <ol className={styles.outlineList} aria-label="Юниты курса">
          {entries.map(({ unit, lessons, access }, index) => {
            const title = unit.draft.title
            const number = moduleUnits.findIndex(({ key }) => key === unit.key) + 1
            const open = openUnits.get(unit.key) ?? (filtering || index === 0)
            const lessonDrafts = unit.lessons.filter(lessonChanged).length
            function moveLesson(from: number, to: number) {
              if (!sortable || pending) return
              onOrder?.(
                moveItem(unit.lessons, from, to).map(({ id }) => id),
                unit.key,
              )
            }
            return (
              <OutlineRow
                key={unit.key}
                id={unit.key}
                drag={sortable && entries.length > 1 ? `Перетащить юнит «${title}»` : undefined}
                selected={selected.has(unit.key)}
                className={styles.unitRow}
                details={
                  open && (
                    <>
                      <SortableList
                        entries={lessons.map(({ lesson }) => ({
                          id: lesson.id,
                          label: lesson.title,
                        }))}
                        noun="урок"
                        onMove={moveLesson}
                      >
                        <ol className={styles.outlineList} aria-label={`Уроки юнита «${title}»`}>
                          {lessons.map(({ lesson, number }) => (
                            <OutlineRow
                              key={lesson.id}
                              id={lesson.id}
                              className={styles.lessonRow}
                              drag={
                                sortable && lessons.length > 1
                                  ? `Перетащить урок «${lesson.title}»`
                                  : undefined
                              }
                            >
                              <span className={styles.rowNumber}>{number}</span>
                              <Link
                                className={styles.rowTitle}
                                to="/courses/$slug/lessons/$lessonId"
                                params={{ slug: course.slug, lessonId: lesson.id }}
                              >
                                {lesson.title}
                              </Link>
                              {lesson.effectiveDraftAccess === 'locked' && (
                                <span className={styles.access}>
                                  <Icon name="lock" />
                                  <span className="visually-hidden">Урок закрыт</span>
                                </span>
                              )}
                              <span className={styles.rowMeta}>
                                {exercisesCount(lesson.exerciseCount)}
                              </span>
                              <LessonStatus
                                published={lesson.published}
                                changed={lessonChanged(lesson)}
                              />
                              <Link
                                to="/courses/$slug/lessons/$lessonId"
                                params={{ slug: course.slug, lessonId: lesson.id }}
                                aria-label={`Править урок «${lesson.title}»`}
                                className={buttonClassName({ size: 'small' })}
                              >
                                Править
                              </Link>
                              <LearnActions
                                label={`Действия с уроком «${lesson.title}»`}
                                actions={[
                                  ...props.lessonActions(lesson),
                                  ...(sortable
                                    ? moveActions(number - 1, lessons.length, pending, (to) =>
                                        moveLesson(number - 1, to),
                                      )
                                    : []),
                                ]}
                              />
                            </OutlineRow>
                          ))}
                        </ol>
                      </SortableList>
                      <div className={styles.lessonAdd}>
                        <Button
                          size="small"
                          variant="quiet"
                          icon="plus"
                          onClick={() => props.onAddLesson(unit)}
                        >
                          Урок в юнит
                        </Button>
                      </div>
                    </>
                  )
                }
                controls={
                  onAccess && (
                    <Checkbox
                      label={<span className="visually-hidden">{`Выбрать юнит «${title}»`}</span>}
                      checked={selected.has(unit.key)}
                      onChange={() => onSelect(unit.key)}
                    />
                  )
                }
              >
                <IconButton
                  size="small"
                  icon={open ? 'chevron-down' : 'chevron-right'}
                  label={`${open ? 'Свернуть' : 'Развернуть'} юнит «${title}»`}
                  aria-expanded={open}
                  onClick={() => {
                    setOpenUnits((current) => new Map(current).set(unit.key, !open))
                    onFocusUnit(unit.key)
                  }}
                />
                <div className={styles.rowTitle}>
                  <span className={styles.rowMeta}>Юнит {number} · </span>
                  <strong>{title}</strong>
                  <span className={styles.rowMeta}> · {lessonsCount(unit.lessons.length)}</span>
                  {lessonDrafts > 0 && (
                    <span className={styles.rowMeta}> · {lessonDrafts} с правками</span>
                  )}
                </div>
                {unitChanged(unit) && (
                  <StatusPill tone={unit.published ? 'warning' : 'neutral'}>
                    {unit.published ? 'Есть правки' : 'Черновик'}
                  </StatusPill>
                )}
                {onAccess ? (
                  <UnitAccessSwitch
                    title={title}
                    access={access}
                    disabled={pending}
                    onChange={(value) => onAccess(unit.key, value)}
                  />
                ) : (
                  <LearnAccessLabel access={access} />
                )}
                <LearnActions
                  label={`Действия с юнитом «${title}»`}
                  actions={[
                    ...props.unitActions(unit),
                    ...(sortable
                      ? moveActions(index, entries.length, pending, (to) => moveUnit(index, to))
                      : []),
                  ]}
                />
              </OutlineRow>
            )
          })}
        </ol>
      </SortableList>
      {!entries.length && (
        <p className={styles.treeMessage}>
          {filtering ? 'По этому фильтру ничего не найдено.' : 'Здесь пока нет юнитов.'}
        </p>
      )}
      {props.onAddUnit && (
        <div className={styles.treeToolbar}>
          <Button
            icon="plus"
            size="small"
            onClick={() => props.onAddUnit?.(module === ungrouped ? undefined : module)}
          >
            {/* Модуль уже выбран вкладкой: «Юнит в Уровень A1» читалось криво */}
            Добавить юнит
          </Button>
        </div>
      )}
    </>
  )
  return (
    <section className={styles.panel} aria-label="Оглавление">
      <div className={styles.treeToolbar}>
        <h2>Оглавление</h2>
        <TextInput
          label="Найти урок"
          hideLabel
          placeholder="Найти урок"
          type="search"
          icon="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setOpenUnits(new Map())
            setChosenModule(undefined)
          }}
        />
        <SegmentedControl
          legend="Показать уроки"
          hideLegend
          appearance="chips"
          value={filter}
          options={[
            { value: 'all', label: 'Все' },
            { value: 'changed', label: `Правки · ${changedCount}` },
            { value: 'closed', label: 'Закрытые' },
          ]}
          onChange={(value) => {
            setFilter(value)
            setOpenUnits(new Map())
            setChosenModule(undefined)
          }}
        />
      </div>
      {course.draft.modules.length > 0 && narrow && (
        <Select
          className={styles.moduleSelect}
          label={allLevels ? 'Уровень' : hasLevels ? 'Уровень или модуль' : 'Модуль'}
          value={module}
          onChange={(event) => setChosenModule(event.target.value)}
        >
          {modules.map(({ id, label, title, count }) => (
            <option key={id} value={id}>
              {title && !title.includes(label) ? `${label} — ${title}` : (title ?? label)} · {count}
            </option>
          ))}
        </Select>
      )}
      {course.draft.modules.length > 0 && !narrow ? (
        <Tabs
          className={styles.moduleTabs}
          label={allLevels ? 'Уровни' : hasLevels ? 'Уровни и модули' : 'Модули'}
          items={modules}
          value={module}
          wrap
          panelFocusable={false}
          onChange={setChosenModule}
        >
          {body}
        </Tabs>
      ) : (
        body
      )}
      {props.bulkActions}
    </section>
  )
}

function OutlineRow({
  id,
  drag,
  selected,
  className,
  controls,
  children,
  details,
}: {
  id: string
  drag?: string | undefined
  selected?: boolean
  className?: string | undefined
  controls?: ReactNode
  children: ReactNode
  details?: ReactNode
}) {
  const item = useSortableItem(id)
  return (
    <li
      ref={item.ref}
      style={item.style}
      data-dragging={item.dragging}
      data-selected={selected}
      className={styles.outlineItem}
    >
      <div className={className}>
        {controls}
        {drag && <DragHandle handle={item.handle} label={drag} />}
        {children}
      </div>
      {details}
    </li>
  )
}
