import { LearnLevel, learnReferenceCoursePath, pluralRu } from '@averra/schema'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Outlet, useLocation, useMatchRoute } from '@tanstack/react-router'
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { EmptyState } from '../ui/EmptyState'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { levelAt } from '../ui/notebook'
import { Sticker } from '../ui/Sticker'
import { Tabs } from '../ui/Tabs'
import { Tape } from '../ui/Tape'
import { TextLink, textLinkClassName } from '../ui/TextLink'
import { type CourseOutline, type CourseProducts, LearnVersionError, learnQueries } from './api'
import { CourseHeading } from './CourseHeading'
import { CourseTag } from './CourseTag'
import cabinet from './cabinet.module.scss'
import { LearnSkeleton } from './LearnSkeleton'
import { LessonFrame } from './LessonFrame'
import styles from './learn.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import { offersForUnit } from './PurchasePanel'
import {
  courseProgress,
  courseStudy,
  isLevel,
  lessonAttempt,
  lessonIsOpen,
  lessonsProgress,
  passScore,
} from './progress'
import type { LearnRouter } from './router'
import type { CourseProgress } from './state-schema'
import { useStudent } from './student-store'
import { CabinetUpdate, LoadFailure, LockIcon, Meter, usePageTitle } from './View'

const Course = createContext<CourseOutline | null>(null)

export function useCourse() {
  const course = useContext(Course)
  if (!course) throw new Error('Оглавление курса ещё не загружено')
  return course
}

export function CourseOutlet({ slug }: { slug: string }) {
  const { studentId } = useStudent()
  const course = useQuery(learnQueries.course(slug))
  const personalized = useQuery(learnQueries.studentCourse(slug, studentId))
  const match = useMatchRoute<LearnRouter>()
  const incompatible =
    course.error instanceof LearnVersionError || personalized.error instanceof LearnVersionError
  const inLesson = match({ to: '/courses/$slug/lessons/$id' })
  const lessonId = inLesson ? inLesson.id : undefined
  const queryClient = useQueryClient()
  const outlineLoaded = Boolean(course.data)
  // Урок по прямой ссылке запрашиваем вместе с оглавлением, а не после него: иначе до первого
  // кадра урока на мобильной сети уходил лишний круг к API. Доступ урока ещё неизвестен, поэтому
  // берём общий адрес — его же урок использует для бесплатных уроков. Закрытый ответит 403, и урок
  // запросит личный адрес, как раньше
  useEffect(() => {
    if (lessonId && !outlineLoaded)
      void queryClient.prefetchQuery(learnQueries.lesson(slug, lessonId))
  }, [queryClient, slug, lessonId, outlineLoaded])
  // Оглавление уже на экране: неудачная фоновая перезагрузка его не убирает — иначе вместе с ним
  // пропал бы начатый урок и ответы в нём. Ошибку показываем, только когда показывать нечего
  if (course.error && !course.data) {
    const failure = <LoadFailure error={course.error} retry={() => void course.refetch()} />
    return inLesson ? (
      <LessonFrame slug={slug} title="Урок">
        {failure}
      </LessonFrame>
    ) : match({ to: '/courses/$slug' }) ? (
      // Программа курса — полноширинная страница кабинета: без контейнера ошибка тянулась бы
      // во всю ширину окна
      <div className={cabinet.sections}>{failure}</div>
    ) : (
      failure
    )
  }
  if (!course.data) {
    if (inLesson)
      return (
        <LessonFrame slug={slug} title="Урок">
          <LearnSkeleton view="lesson" />
        </LessonFrame>
      )
    if (match({ to: '/courses/$slug/test', fuzzy: true })) return <LearnSkeleton view="placement" />
    if (match({ to: '/courses/$slug/certificate', fuzzy: true }))
      return <LearnSkeleton view="certificate" />
    return <LearnSkeleton view="course" />
  }
  return (
    // Личное оглавление остаётся и после неудачной перезагрузки: иначе ученик на миг видел бы
    // общее, с закрытыми уроками, а урок перезапросился бы заново без его ответов
    <Course.Provider value={personalized.data ?? course.data}>
      {incompatible && <CabinetUpdate />}
      <Outlet />
    </Course.Provider>
  )
}

type Unit = CourseOutline['units'][number]
type Module = CourseOutline['modules'][number]

export function CoursePage() {
  const course = useCourse()
  usePageTitle(course.title)
  return <CourseOverview key={course.slug} course={course} />
}

function CourseOverview({ course }: { course: CourseOutline }) {
  const { state } = useStudent()
  const { data: site } = useQuery(learnQueries.theme)
  const { data: products, error: productsError } = useQuery(
    learnQueries.products(course.slug, Boolean(site?.salesEnabled)),
  )
  const [selection, setSelection] = useState<string>()
  const modulePanel = useRef<HTMLDivElement>(null)
  const hash = useLocation({ select: ({ hash }) => hash })
  const progress = courseProgress(state, course.slug)
  const units = course.units.map((unit, index) => ({ unit, number: index + 1 }))
  const lessons = units.flatMap(({ unit }) => unit.lessons)
  const { lastStudiedAt, next } = courseStudy(course, progress)
  const recommended = course.modules.find(
    (module) => isLevel(module) && module.level === progress.placement?.level,
  )
  const tabs = course.modules.map((module) => {
    const entries = units.filter(({ unit }) => unit.moduleId === module.id)
    const lessons = entries.flatMap(({ unit }) => unit.lessons)
    return {
      module,
      units: entries,
      lessons,
      progress: lessonsProgress(lessons, progress),
    }
  })
  const selected =
    tabs.find(({ module }) => module.id === selection) ??
    tabs.find(({ module }) => module.id === hash) ??
    tabs.find(({ module }) => module.id === (lastStudiedAt && next?.unit.moduleId)) ??
    tabs.find(({ module }) => module.id === recommended?.id) ??
    tabs.find(({ lessons }) => lessons.some(lessonIsOpen)) ??
    tabs[0]
  const selectedId = selected?.module.id
  // Закладка «вы здесь» — уровень следующего урока, если ученик уже начинал курс
  const here = lastStudiedAt ? next?.unit.moduleId : undefined
  useLayoutEffect(() => {
    // Роутер может обработать якорь до загрузки программы, когда вкладки ещё нет в DOM.
    if (hash && selectedId === hash) modulePanel.current?.scrollIntoView({ block: 'start' })
  }, [hash, selectedId])
  const ungrouped = units.filter(
    ({ unit }) => !course.modules.some(({ id }) => id === unit.moduleId),
  )
  const tutor = tutorFormUrl(course.tutorFormPath, site?.siteUrl)
  const unitProps = {
    slug: course.slug,
    progress,
    nextId: next?.lesson.id,
    tutor,
    products: site?.salesEnabled ? products : undefined,
  }

  return (
    <>
      <CourseHeading
        course={course}
        next={next}
        progress={progress}
        started={Boolean(lastStudiedAt)}
        reference={course.hasReference ? learnReferenceCoursePath(course.slug) : undefined}
      />
      <div className={cabinet.sections}>
        {units.length === 0 && (
          <div role="status">
            <EmptyState icon="book" title="Уроки пока не опубликованы" />
          </div>
        )}
        {productsError instanceof LearnVersionError && <CabinetUpdate />}
        {selected && (
          <Tabs
            label={
              course.modules.every(isLevel)
                ? 'Уровни'
                : course.modules.some(isLevel)
                  ? 'Уровни и модули'
                  : 'Модули'
            }
            items={tabs.map(({ module, progress }, index) => ({
              id: module.id,
              label: isLevel(module) ? (module.level ?? module.title) : module.title,
              detail: `${progress.done} из ${progress.total}`,
              level: levelAt(isLevel(module) ? LearnLevel.options.indexOf(module.level) : index),
              note: here === module.id ? 'вы здесь' : undefined,
            }))}
            value={selected.module.id}
            onChange={setSelection}
            appearance="folder"
            // В панели свои ссылки на уроки: лишняя остановка Tab на самой панели не нужна
            panelFocusable={false}
          >
            <div className={styles.stack} id={selected.module.id} ref={modulePanel}>
              <ModuleHeading
                module={selected.module}
                slug={course.slug}
                certificate={Boolean(progress.certificates[selected.module.id])}
                recommended={selected.module.id === recommended?.id}
                progress={selected.progress}
                free={selected.lessons.filter(({ access }) => access === 'free').length}
                position={tabs.indexOf(selected) + 1}
                count={tabs.length}
              />
              {selected.units.length === 0 ? (
                <EmptyState
                  icon="book"
                  title="Уроки в этом модуле пока не опубликованы"
                  headingLevel={3}
                />
              ) : (
                // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка
                <ul role="list" className={styles.unitGrid}>
                  {selected.units.map(({ unit, number }) => (
                    <li key={unit.id}>
                      <UnitCard unit={unit} number={number} {...unitProps} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Tabs>
        )}
        {ungrouped.length > 0 && (
          <section className={styles.stack} aria-labelledby="learn-units">
            <h2 id="learn-units" className={styles.sectionTitle}>
              {selected ? 'Другие юниты' : 'Юниты'}
            </h2>
            {/* biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка */}
            <ul role="list" className={styles.unitGrid}>
              {ungrouped.map(({ unit, number }) => (
                <li key={unit.id}>
                  <UnitCard unit={unit} number={number} {...unitProps} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {tutor && lessons.some((lesson) => !lessonIsOpen(lesson)) && (
          // Наклейка — та же, что «Не уверены в уровне?» в каталоге: жёлтая, со скотчем
          <Sticker tone={1} font="body" tilt="left" className={styles.tutorCallout}>
            <Tape position="top-left" />
            <section aria-labelledby="learn-tutor-callout">
              <h2 id="learn-tutor-callout">Остальное открывает преподаватель</h2>
              <HandNote size="small" tone="text">
                запишитесь на занятие, обсудим доступ
              </HandNote>
            </section>
            <a href={tutor} className={styles.tutorLink}>
              Записаться <Icon name="external" size={16} />
            </a>
          </Sticker>
        )}
      </div>
    </>
  )
}

const freeForms = ['урок бесплатно', 'урока бесплатно', 'уроков бесплатно'] as const

function ModuleHeading({
  module,
  slug,
  certificate,
  recommended,
  progress,
  free,
  position,
  count,
}: {
  module: Module
  slug: string
  certificate: boolean
  recommended: boolean
  progress: { done: number; total: number }
  free: number
  position: number
  count: number
}) {
  const level = module.levelLabel ?? module.level
  return (
    <div className={styles.levelCard}>
      <div className={styles.levelInfo}>
        <HandNote>
          {isLevel(module) ? 'уровень' : 'модуль'} {position} из {count}
        </HandNote>
        <h2>
          {level && !module.title.includes(level) && `${level} — `}
          {module.title}
        </h2>
        {module.description && <p>{module.description}</p>}
        {recommended && <p>Рекомендованный уровень по результатам теста</p>}
      </div>
      <div className={styles.levelAside}>
        {certificate && isLevel(module) ? (
          <LearnLink
            className={buttonClassName()}
            to="/courses/$slug/certificate/$moduleId"
            params={{ slug, moduleId: module.id }}
          >
            Сертификат {module.level}
          </LearnLink>
        ) : (
          free > 0 && (
            <CourseTag tone="free">
              {free} {pluralRu(free, freeForms)}
            </CourseTag>
          )
        )}
        <span className={styles.muted}>
          Пройдено {progress.done} из {progress.total}
        </span>
      </div>
    </div>
  )
}

const lessonForms = ['урок', 'урока', 'уроков'] as const

function UnitCard({
  unit,
  number,
  slug,
  progress,
  nextId,
  tutor,
  products,
}: {
  unit: Unit
  number: number
  slug: string
  progress: CourseProgress
  nextId?: string
  tutor?: string
  products?: CourseProducts
}) {
  const titleId = useId()
  const locked =
    unit.lessons.length === 0 ? unit.access === 'locked' : !unit.lessons.some(lessonIsOpen)
  const free = unit.lessons.filter(({ access }) => access === 'free').length
  const offers = offersForUnit(products, unit).length
  const firstLocked = unit.lessons.find((lesson) => !lessonIsOpen(lesson))
  const passedAll =
    unit.lessons.length > 0 &&
    unit.lessons.every(({ id }) => (lessonAttempt(progress.lessons, id)?.score ?? 0) >= passScore)
  // Закрытый доступ важнее прежнего прохождения: после отзыва уроки снова заперты, и метка
  // «Пройден» спорила бы со строками уроков
  const tag = locked
    ? { tone: offers > 0 ? 'paid' : 'new', label: offers > 0 ? 'Платный' : 'Закрыт' }
    : passedAll
      ? { tone: 'done', label: 'Пройден ✓' }
      : free > 0
        ? { tone: 'free', label: free === unit.lessons.length ? 'Бесплатно' : `${free} бесплатно` }
        : undefined
  return (
    <Card
      as="article"
      className={styles.unit}
      aria-labelledby={titleId}
      data-locked={locked || undefined}
    >
      <div className={styles.cardHeading}>
        <p className={styles.eyebrow}>
          Юнит {number}
          {unit.lessons.length > 0 &&
            ` · ${unit.lessons.length} ${pluralRu(unit.lessons.length, lessonForms)}`}
        </p>
        {tag && (
          <CourseTag tone={tag.tone as 'done' | 'paid' | 'new' | 'free'}>{tag.label}</CourseTag>
        )}
      </div>
      <h3 id={titleId}>{unit.title}</h3>
      {unit.description && <p className={styles.muted}>{unit.description}</p>}
      {/* biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка */}
      <ol role="list" className={styles.lessonList}>
        {unit.lessons.map((entry, index) => {
          const attempt = lessonAttempt(progress.lessons, entry.id)
          const status =
            (attempt?.score ?? 0) >= passScore
              ? 'done'
              : entry.id === nextId
                ? 'next'
                : attempt
                  ? 'retry'
                  : 'new'
          return (
            <li key={entry.id}>
              {lessonIsOpen(entry) ? (
                <LearnLink
                  to="/courses/$slug/lessons/$id"
                  params={{ slug, id: entry.id }}
                  className={styles.lessonLink}
                  data-lesson-state={status}
                  aria-current={status === 'next' ? 'step' : undefined}
                >
                  <span className={styles.lessonStatusMark} aria-hidden="true">
                    {status === 'done' && <Icon name="check" size={15} />}
                    {status === 'retry' && <Icon name="history" size={15} />}
                  </span>
                  <span className={styles.lessonTitle}>{entry.title}</span>
                  <span className={styles.lessonStatus}>
                    {status === 'done' && `Пройден · ${Math.round((attempt?.score ?? 0) * 100)}%`}
                    {status === 'next' && (
                      // Цвет окружения: строка залита стикером, а чернила пометок темы на нём
                      // контраст не гарантируют
                      <HandNote as="span" size="small" tone="text">
                        {attempt ? 'дальше · повторите' : 'дальше'}
                      </HandNote>
                    )}
                    {status === 'retry' && 'Повтори'}
                    {status === 'new' && 'Не начат'}
                  </span>
                </LearnLink>
              ) : offers > 0 ? (
                <LearnLink
                  className={styles.lessonLink}
                  data-lesson-state="paid"
                  to="/courses/$slug/lessons/$id"
                  params={{ slug, id: entry.id }}
                >
                  <span className={styles.lessonStatusMark} aria-hidden="true">
                    <LockIcon />
                  </span>
                  <span className={styles.lessonTitle}>{entry.title}</span>
                  <span className={styles.lessonStatus}>
                    Платный<span className="visually-hidden"> · закрыт</span>
                  </span>
                </LearnLink>
              ) : (
                <span className={styles.lessonLink} data-lesson-state="locked">
                  <span className={styles.lessonStatusMark} aria-hidden="true">
                    <LockIcon />
                  </span>
                  <span className={styles.lessonTitle}>{entry.title}</span>
                  <span className={styles.lessonStatus}>Урок {index + 1} · закрыт</span>
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {locked && offers > 0 && firstLocked ? (
        <div className={styles.unitEnd}>
          <LearnLink
            className={textLinkClassName({ variant: 'action', size: 'caption' })}
            to="/courses/$slug/lessons/$id"
            params={{ slug, id: firstLocked.id }}
          >
            {offers === 1 ? 'Открыть доступ' : 'Выбрать доступ'}
            <Icon name="arrow-right" size={15} />
          </LearnLink>
        </div>
      ) : locked ? (
        <div className={styles.unitEnd}>
          <p>Откроется, когда преподаватель даст доступ</p>
          {tutor && (
            <TextLink variant="action" size="caption" href={tutor}>
              Попросить доступ у преподавателя <Icon name="external" size={15} />
            </TextLink>
          )}
        </div>
      ) : (
        <div className={styles.unitEnd}>
          <Meter
            {...lessonsProgress(unit.lessons, progress)}
            label={`Пройдено в юните «${unit.title}»`}
          />
        </div>
      )}
    </Card>
  )
}
