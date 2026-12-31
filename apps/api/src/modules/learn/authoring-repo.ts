import { isDeepStrictEqual } from 'node:util'
import {
  countRu,
  draftVersion,
  type LearnCourseContent,
  type LearnLessonAccess,
  type LearnLessonContent,
  type LearnPlacementBank,
  type LearnPublishDraft,
  type LearnPublishSeen,
  type LearnRestoredPlacement,
  LearnRevisionContent,
  type LearnUnitContent,
  LearnUnitRevisionContent,
  learnExerciseSetIssues,
  learnLessonAccess,
} from '@averra/schema'
import { and, count, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm'
import type { z } from 'zod'
import { notFound } from '../../auth/middleware'
import type { Db } from '../../db/client'
import {
  learnAccess,
  learnCourses,
  learnLessons,
  learnPaidModuleAccess,
  learnPlacement,
  learnProducts,
  learnRevisions,
  learnUnitRevisions,
  learnUnits,
  sites,
} from '../../db/schema'
import { conflict, draftChanged, type Issue, paidAccessLost } from '../../errors'
import { courseCoverIssue } from './course-cover'
import {
  courseDraftVersion,
  courseIs,
  draftLessonAccess,
  draftUnitOrder,
  lessonPublishVersion,
  placementDraftVersion,
  unitDraftVersion,
} from './repo'

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Course = typeof learnCourses.$inferSelect
type Unit = typeof learnUnits.$inferSelect
type Lesson = typeof learnLessons.$inferSelect
// seen — что видел человек перед публикацией (LearnPublishSeen): изменившееся после — 409.
// paid — владелец знает, что покупатели модулей потеряют юниты, которые из них уходят
type Seen = Pick<z.infer<typeof LearnPublishDraft>, 'seen' | 'paid' | 'salesVersion'>
type Scope =
  | ({ type: 'course' } & Seen)
  | ({ type: 'unit'; id: string } & Seen)
  | ({ type: 'units'; ids: string[] } & Seen)
  // access: false — публикует тот, кто не меняет доступ: открытие из черновика ждёт владельца,
  // закрытие применяется сразу. seenAccess — доступ из черновика на экране у того, кто его меняет.
  | {
      type: 'lesson'
      id: string
      revision?: number | undefined
      access?: boolean
      seenAccess?: LearnLessonAccess | undefined
      unitAccess?: Unit['access'] | undefined
    }

const ok = { ok: true } as const
const courseMissing = { status: 404, body: notFound('Курс не найден') } as const
const unitMissing = { status: 404, body: notFound('Юнит не найден') } as const
const lessonMissing = { status: 404, body: notFound('Урок не найден') } as const
const revisionMissing = { status: 404, body: notFound('Версия не найдена') } as const
const rejected = (message: string, issues: Issue[] = []) =>
  ({ status: 409, body: conflict(message, issues) }) as const
/** Черновик урока поменяли после того, как редактор его открыл: ревизия уже другая */
const lessonChanged = {
  status: 409,
  body: draftChanged(
    'Черновик урока изменили в другом месте (другая вкладка, коллега или токен MCP), пока он был открыт',
  ),
} as const
/** Черновик юнита или банка теста поменяли после того, как его открыли: версия уже другая */
const draftDiffers = (what: string) =>
  ({
    status: 409,
    body: draftChanged(
      `Черновик ${what} изменили в другом месте (другая вкладка, коллега или токен MCP), пока он был открыт`,
    ),
  }) as const
/** Черновик урока сохранён: новая ревизия — для следующего сохранения из того же редактора */
type LessonSaved = { ok: true; draftRevision: number }
/** Черновик юнита или банка сохранён: новая версия — для следующего сохранения */
type DraftSaved = { ok: true; version: string }
/** Версия курса возвращена в черновик: новая версия настроек и что стало с банком теста */
type CourseRestored = { ok: true; version: string; placement: LearnRestoredPlacement }

/** Сколько изменившихся материалов назвать в тексте 409 — остальные «и ещё N» */
const LISTED_CHANGES = 5

/**
 * 409 на «Опубликовать правки»: что изменили после того, как человек открыл оглавление. Список —
 * в issues (путь до урока или юнита), первые названия — в тексте
 */
function changedSinceSeen(changes: { path: string; title: string }[]) {
  const named = changes.slice(0, LISTED_CHANGES).map(({ title }) => `«${title}»`)
  const rest = changes.length - named.length
  const list = rest > 0 ? `${named.join(', ')} и ещё ${rest}` : named.join(', ')
  return {
    status: 409,
    body: draftChanged(
      `Пока оглавление было открыто, черновики изменили в другом месте: ${list}. Ничего не опубликовано — обновите оглавление, проверьте правки и опубликуйте снова`,
      changes.map(({ path, title }) => ({ path, message: `«${title}» изменили после просмотра` })),
    ),
  } as const
}

export type LearnWriteResult =
  | typeof ok
  | LessonSaved
  | DraftSaved
  | CourseRestored
  | ReturnType<typeof changedSinceSeen>
  | NonNullable<Awaited<ReturnType<typeof paidUnitsLeaving>>>
  | typeof courseMissing
  | ReturnType<typeof rejected>
  | typeof lessonChanged
  | ReturnType<typeof draftDiffers>

/** Следующая ревизия черновика урока: её ставит каждая запись draft */
const nextDraftRevision = sql`${learnLessons.draftRevision} + 1`

const unitsOf = (courseId: string) =>
  and(eq(learnUnits.courseId, courseId), isNull(learnUnits.archivedAt))
const lessonsOf = (courseId: string) =>
  and(eq(learnLessons.courseId, courseId), isNull(learnLessons.archivedAt))

async function findUnit(tx: Tx, courseId: string, key: string) {
  const [unit] = await tx
    .select()
    .from(learnUnits)
    .where(and(unitsOf(courseId), eq(learnUnits.key, key)))
  return unit
}

// При том же количестве покупателей могут измениться сами выдачи или их сроки.
// Считаем версию в базе, чтобы не загружать в память список всех покупателей.
function salesSummary(
  table: typeof learnPaidModuleAccess | typeof learnAccess | typeof learnProducts,
) {
  const date = 'expiresAt' in table ? table.expiresAt : table.updatedAt
  return {
    count: count(),
    version: sql<
      string | null
    >`md5(string_agg(concat(${table.id}, ':', ${date}), ',' order by ${table.id}))`,
  }
}

/** Действующие платные доступы к модулям курса */
async function moduleBuyers(tx: Tx, courseId: string, moduleIds: string[]) {
  if (!moduleIds.length) return { count: 0, version: null }
  const [grants] = await tx
    .select(salesSummary(learnPaidModuleAccess))
    .from(learnPaidModuleAccess)
    .where(
      and(
        eq(learnPaidModuleAccess.courseId, courseId),
        inArray(learnPaidModuleAccess.moduleId, moduleIds),
        or(
          isNull(learnPaidModuleAccess.expiresAt),
          gt(learnPaidModuleAccess.expiresAt, new Date()),
        ),
      ),
    )
  return grants ?? { count: 0, version: null }
}

const paidGrantForms = [
  'действующий платный доступ',
  'действующих платных доступа',
  'действующих платных доступов',
] as const

/**
 * 409, если юниты уходят из модулей с действующими платными доступами. Доступ к модулю открывает
 * уроки по модулю опубликованного юнита, поэтому после переноса покупатель их теряет. Открытые
 * всем уроки ни у кого не пропадают
 */
async function paidUnitsLeaving(tx: Tx, course: Course, units: Unit[], lessons: Lesson[]) {
  const leaving = []
  for (const unit of units) {
    const from = unit.published?.moduleId
    if (!from || from === unit.draft.moduleId) continue
    const access = unit.draftAccess ?? unit.access
    const closed = lessons.some(
      (lesson) =>
        lesson.unitId === unit.id &&
        learnLessonAccess(access, draftLessonAccess(lesson)) === 'locked',
    )
    if (closed && (await moduleBuyers(tx, course.id, [from])).count)
      leaving.push({ id: unit.id, title: unit.draft.title, from })
  }
  if (!leaving.length) return undefined
  const titles = new Map(course.published?.modules.map(({ id, title }) => [id, title]))
  const named = leaving
    .slice(0, LISTED_CHANGES)
    .map(({ title, from }) => `«${title}» — из модуля «${titles.get(from) ?? from}»`)
  const rest = leaving.length - named.length
  const buyers = await moduleBuyers(tx, course.id, [...new Set(leaving.map(({ from }) => from))])
  return {
    status: 409,
    body: {
      salesVersion: draftVersion([leaving, buyers]),
      ...paidAccessLost(
        `Юниты уходят из купленных модулей: ${named.join(', ')}${rest > 0 ? ` и ещё ${rest}` : ''}. У прежних модулей ${countRu(buyers.count, paidGrantForms)}: покупатели потеряют эти уроки до конца оплаченного срока, деньги сами не вернутся`,
      ),
    },
  } as const
}

/**
 * Что потеряют покупатели, если удалить юнит: действующие платные доступы к нему и к его модулю,
 * товары, которые его продают. Доступ ко всему курсу не считаем — в нём остаются другие юниты
 */
async function unitSales(tx: Tx, courseId: string, unit: Unit) {
  const unitId = unit.id
  const moduleId = unit.published?.moduleId
  const [grants] = await tx
    .select(salesSummary(learnAccess))
    .from(learnAccess)
    .where(
      and(
        eq(learnAccess.courseId, courseId),
        eq(learnAccess.unitId, unitId),
        eq(learnAccess.source, 'payment'),
        or(isNull(learnAccess.expiresAt), gt(learnAccess.expiresAt, new Date())),
      ),
    )
  const [products] = await tx
    .select(salesSummary(learnProducts))
    .from(learnProducts)
    .where(
      and(
        eq(learnProducts.courseId, courseId),
        eq(learnProducts.unitId, unitId),
        isNull(learnProducts.archivedAt),
      ),
    )
  const module = await moduleBuyers(tx, courseId, moduleId ? [moduleId] : [])
  return {
    version: draftVersion([unitId, moduleId, grants, module, products]),
    paidGrants: grants?.count ?? 0,
    moduleGrants: module.count,
    products: products?.count ?? 0,
  }
}

async function findLesson(tx: Tx, courseId: string, key: string) {
  const [lesson] = await tx
    .select()
    .from(learnLessons)
    .where(and(lessonsOf(courseId), eq(learnLessons.key, key)))
  return lesson
}

function nextPosition(rows: { position: number; draftPosition?: number | null }[]) {
  return 1 + rows.reduce((last, row) => Math.max(last, row.position, row.draftPosition ?? -1), -1)
}

function badOrder(rows: { key: string }[], ids: string[]) {
  const keys = new Set(rows.map(({ key }) => key))
  if (ids.length !== keys.size || ids.some((key) => !keys.has(key))) {
    return rejected('Оглавление изменилось. Обновите его и повторите сортировку', [
      { path: 'ids', message: 'Передайте все ключи из списка в новом порядке' },
    ])
  }
}

const moduleIssue = (course: LearnCourseContent, unit: LearnUnitContent): Issue[] =>
  unit.moduleId && !course.modules.some(({ id }) => id === unit.moduleId)
    ? [{ path: 'content.moduleId', message: `Модуль «${unit.moduleId}» не найден в курсе` }]
    : []

function draftLessonProblem(course: Course, content: LearnLessonContent) {
  const issues = learnExerciseSetIssues(content, course.draft.exerciseSets)
  if (issues.length) return rejected('Проверьте наборы упражнений курса', issues)
}

function revisionProblem(version: number, issues: { path: PropertyKey[]; message: string }[]) {
  return rejected(
    `Версия ${version} не подходит под нынешние схемы`,
    issues.map(({ path, message }) => ({ path: path.map(String).join('.'), message })),
  )
}

export async function recordLearnRevision(
  tx: Tx,
  courseId: string,
  lessonId: string | null,
  version: number,
  content: LearnRevisionContent,
  publishedBy?: string,
) {
  await tx
    .insert(learnRevisions)
    .values({ courseId, lessonId, version, title: content.content.title, content, publishedBy })
}

export async function recordLearnUnitRevision(
  tx: Tx,
  unitId: string,
  version: number,
  content: LearnUnitRevisionContent,
  publishedBy?: string,
) {
  await tx
    .insert(learnUnitRevisions)
    .values({ unitId, version, title: content.content.title, content, publishedBy })
}

async function savePlacement(tx: Tx, courseId: string, questions: LearnPlacementBank) {
  await tx
    .insert(learnPlacement)
    .values({ courseId, draft: questions })
    .onConflictDoUpdate({
      target: learnPlacement.courseId,
      set: { draft: questions },
    })
}

async function publishLesson(
  tx: Tx,
  lesson: Lesson,
  unit: Unit,
  publishOrder: boolean,
  userId?: string,
  applyAccess = true,
) {
  const position = publishOrder ? (lesson.draftPosition ?? lesson.position) : lesson.position
  // Закрытие, которое ждёт в черновике, применяется при любой публикации: иначе редактор выпустил
  // бы новый материал открытым, хотя владелец урок уже закрыл. Открытие по-прежнему ждёт владельца.
  const closes =
    learnLessonAccess(unit.access, draftLessonAccess(lesson)) === 'locked' &&
    learnLessonAccess(unit.access, lesson.access) === 'free'
  const apply = applyAccess || closes
  const access = apply ? draftLessonAccess(lesson) : lesson.access
  const draftAccess = apply ? null : lesson.draftAccess
  const changed =
    position !== lesson.position ||
    access !== lesson.access ||
    !isDeepStrictEqual(lesson.draft, lesson.published)
  if (
    !changed &&
    draftAccess === lesson.draftAccess &&
    (!publishOrder || lesson.draftPosition === null)
  )
    return false

  const version = lesson.version + Number(changed)
  await tx
    .update(learnLessons)
    .set({
      position,
      ...(publishOrder && { draftPosition: null }),
      access,
      draftAccess,
      published: lesson.draft,
      version,
    })
    .where(eq(learnLessons.id, lesson.id))
  if (changed)
    await recordLearnRevision(
      tx,
      lesson.courseId,
      lesson.id,
      version,
      {
        type: 'lesson',
        position,
        unitId: unit.key,
        access,
        content: lesson.draft,
      },
      userId,
    )
  return changed
}

async function publishUnit(
  tx: Tx,
  unit: Unit,
  publishOrder: boolean,
  lessonsChanged: boolean,
  userId?: string,
) {
  const position = publishOrder ? (unit.draftPosition ?? unit.position) : unit.position
  const access = unit.draftAccess ?? unit.access
  const changed =
    unit.version === 0 ||
    lessonsChanged ||
    position !== unit.position ||
    access !== unit.access ||
    !isDeepStrictEqual(unit.draft, unit.published)
  if (!changed && unit.draftAccess === null && (!publishOrder || unit.draftPosition === null))
    return false

  const version = unit.version + Number(changed)
  await tx
    .update(learnUnits)
    .set({
      position,
      ...(publishOrder && { draftPosition: null }),
      access,
      draftAccess: null,
      published: unit.draft,
      version,
    })
    .where(eq(learnUnits.id, unit.id))
  if (changed)
    await recordLearnUnitRevision(
      tx,
      unit.id,
      version,
      { type: 'unit', position, access, content: unit.draft },
      userId,
    )
  return changed
}

async function publishCourse(tx: Tx, course: Course, unitsChanged: boolean, userId?: string) {
  const [bank] = await tx
    .select()
    .from(learnPlacement)
    .where(eq(learnPlacement.courseId, course.id))
  const questions = bank?.draft.length ? bank.draft : null
  const bankChanged = bank && !isDeepStrictEqual(bank.published, questions)
  if (bankChanged)
    await tx
      .update(learnPlacement)
      .set({ published: questions })
      .where(eq(learnPlacement.courseId, course.id))
  if (!unitsChanged && !bankChanged && isDeepStrictEqual(course.draft, course.published)) return

  const version = course.version + 1
  await tx
    .update(learnCourses)
    .set({ published: course.draft, version })
    .where(eq(learnCourses.id, course.id))
  await recordLearnRevision(
    tx,
    course.id,
    null,
    version,
    {
      type: 'course',
      position: course.position,
      content: course.draft,
      placement: questions,
    },
    userId,
  )
}

/**
 * Что изменилось после того, как человек открыл оглавление: уроки с другой версией или которых не
 * было в списке, юниты с другой версией, а у публикации курса — настройки и банк теста. Вкладка
 * прежней версии админки присылает у уроков числа — ревизии черновика, без доступа и порядка
 */
async function changesAfterSeen(
  tx: Tx,
  seen: LearnPublishSeen,
  course: Course,
  units: Unit[],
  lessons: Lesson[],
  wholeCourse: boolean,
) {
  const changes: { path: string; title: string }[] = []
  if (wholeCourse && seen.course !== undefined && courseDraftVersion(course) !== seen.course) {
    changes.push({ path: 'course', title: `Настройки курса «${course.draft.title}»` })
  }
  if (wholeCourse && (seen.order || units.some((unit) => unit.draftPosition !== null))) {
    const order = units.map(({ key }) => key)
    if (!isDeepStrictEqual(order, seen.order)) {
      changes.push({ path: 'order', title: 'Порядок юнитов' })
    }
  }
  for (const unit of units) {
    if (seen.units[unit.key] !== unitDraftVersion(unit)) {
      changes.push({ path: `units.${unit.key}`, title: unit.draft.title })
    }
  }
  for (const lesson of lessons) {
    const known = seen.lessons[lesson.key]
    if (known !== lessonPublishVersion(lesson)) {
      changes.push({ path: `lessons.${lesson.key}`, title: lesson.draft.title })
    }
  }
  if (wholeCourse && seen.placement !== undefined) {
    const [bank] = await tx
      .select({ draft: learnPlacement.draft })
      .from(learnPlacement)
      .where(eq(learnPlacement.courseId, course.id))
    if (placementDraftVersion(bank?.draft) !== seen.placement) {
      changes.push({ path: 'placement', title: 'Банк вопросов теста уровня' })
    }
  }
  return changes
}

export function learnAuthoringRepo(db: Db) {
  function edit(
    siteId: string,
    slug: string,
    operation: (tx: Tx, course: Course) => Promise<LearnWriteResult>,
    locksMedia = false,
  ) {
    return db.transaction(async (tx) => {
      // Новая ссылка на картинку и удаление из медиатеки берут замок сайта до замка курса.
      if (locksMedia)
        await tx.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId)).for('update')
      // Общий замок курса сериализует публикацию, правки дерева и повторный импорт.
      const [course] = await tx
        .select()
        .from(learnCourses)
        .where(courseIs(siteId, slug))
        .for('update')
      return course ? operation(tx, course) : courseMissing
    })
  }

  return {
    async exerciseCounts(courseId: string) {
      const rows = await db
        .select({
          key: learnLessons.key,
          count:
            sql`jsonb_array_length(jsonb_path_query_array(${learnLessons.draft}, '$.blocks[*] ? (@.type == "exercise")'))`.mapWith(
              Number,
            ),
        })
        .from(learnLessons)
        .where(lessonsOf(courseId))
      return new Map(rows.map(({ key, count }) => [key, count]))
    },

    createCourse(siteId: string, slug: string, content: LearnCourseContent) {
      return db.transaction(async (tx) => {
        const [site] = await tx
          .select({ id: sites.id })
          .from(sites)
          .where(eq(sites.id, siteId))
          .for('update')
        if (!site) return courseMissing
        const coverIssue = await courseCoverIssue(tx, siteId, content.coverMediaId)
        if (coverIssue) return rejected('Проверьте обложку курса', [coverIssue])
        const courses = await tx
          .select({ position: learnCourses.position })
          .from(learnCourses)
          .where(eq(learnCourses.siteId, siteId))
        const [created] = await tx
          .insert(learnCourses)
          .values({ siteId, slug, draft: content, position: nextPosition(courses) })
          .onConflictDoNothing()
          .returning({ id: learnCourses.id })
        return created
          ? ok
          : rejected('Курс с таким адресом уже есть', [
              { path: 'slug', message: 'Выберите другой адрес' },
            ])
      })
    },

    /**
     * version — версия настроек курса, от которой шли правки (draftVersion из оглавления): другая —
     * 409, ничего не записано. Сверка под замком курса
     */
    saveCourse(siteId: string, slug: string, content: LearnCourseContent, version?: string) {
      return edit(
        siteId,
        slug,
        async (tx, course) => {
          if (version !== undefined && courseDraftVersion(course) !== version) {
            return draftDiffers('настроек курса')
          }
          const coverIssue = await courseCoverIssue(tx, siteId, content.coverMediaId)
          if (coverIssue) return rejected('Проверьте обложку курса', [coverIssue])
          await tx
            .update(learnCourses)
            .set({ draft: content })
            .where(eq(learnCourses.id, course.id))
          return { ok: true, version: courseDraftVersion({ draft: content }) } satisfies DraftSaved
        },
        Boolean(content.coverMediaId),
      )
    },

    createUnit(siteId: string, slug: string, key: string, content: LearnUnitContent) {
      return edit(siteId, slug, async (tx, course) => {
        const issues = moduleIssue(course.draft, content)
        if (issues.length) return rejected('Проверьте модуль юнита', issues)
        const rows = await tx
          .select({ position: learnUnits.position, draftPosition: learnUnits.draftPosition })
          .from(learnUnits)
          .where(unitsOf(course.id))
        const [created] = await tx
          .insert(learnUnits)
          .values({ courseId: course.id, key, draft: content, position: nextPosition(rows) })
          .onConflictDoNothing()
          .returning({ id: learnUnits.id })
        return created
          ? ok
          : rejected('Ключ юнита уже использовался в этом курсе', [
              { path: 'id', message: 'Задайте новый ключ' },
            ])
      })
    },

    /**
     * version — версия черновика юнита, от которой шли правки: другая — 409, ничего не записано.
     * Сверка под замком курса
     */
    saveUnit(
      siteId: string,
      slug: string,
      key: string,
      content: LearnUnitContent,
      access: Unit['access'],
      version?: string,
    ) {
      return edit(siteId, slug, async (tx, course) => {
        const unit = await findUnit(tx, course.id, key)
        if (!unit) return unitMissing
        if (version !== undefined && unitDraftVersion(unit) !== version) {
          return draftDiffers('юнита')
        }
        const issues = moduleIssue(course.draft, content)
        if (issues.length) return rejected('Проверьте модуль юнита', issues)
        await tx
          .update(learnUnits)
          .set({ draft: content, draftAccess: access === unit.access ? null : access })
          .where(eq(learnUnits.id, unit.id))
        const saved = { draft: content, access: unit.access, draftAccess: access }
        return { ok: true, version: unitDraftVersion(saved) } satisfies DraftSaved
      })
    },

    saveUnitAccess(siteId: string, slug: string, ids: string[], access: Unit['access']) {
      return edit(siteId, slug, async (tx, course) => {
        const filter = and(unitsOf(course.id), inArray(learnUnits.key, ids))
        const units = await tx.select({ id: learnUnits.id }).from(learnUnits).where(filter)
        if (units.length !== ids.length) return unitMissing
        await tx
          .update(learnUnits)
          .set({
            draftAccess: sql`case when ${learnUnits.access} = ${access} then null else ${access} end`,
          })
          .where(filter)
        return ok
      })
    },

    createLesson(
      siteId: string,
      slug: string,
      unitKey: string,
      key: string,
      content: LearnLessonContent,
    ) {
      return edit(siteId, slug, async (tx, course) => {
        const unit = await findUnit(tx, course.id, unitKey)
        if (!unit) return unitMissing
        const problem = draftLessonProblem(course, content)
        if (problem) return problem
        const rows = await tx
          .select({ position: learnLessons.position, draftPosition: learnLessons.draftPosition })
          .from(learnLessons)
          .where(and(eq(learnLessons.unitId, unit.id), isNull(learnLessons.archivedAt)))
        const [created] = await tx
          .insert(learnLessons)
          .values({
            courseId: course.id,
            unitId: unit.id,
            key,
            draft: content,
            position: nextPosition(rows),
          })
          .onConflictDoNothing()
          .returning({ id: learnLessons.id })
        return created
          ? ok
          : rejected('Ключ урока уже использовался в этом курсе', [
              { path: 'id', message: 'Задайте новый ключ' },
            ])
      })
    },

    /**
     * revision — ревизия черновика, которую видел редактор: другая — 409, черновик не меняется.
     * Сверка под замком курса, так что запись между сверкой и сохранением не проскочит
     */
    saveLesson(
      siteId: string,
      slug: string,
      key: string,
      content: LearnLessonContent,
      revision?: number,
    ) {
      return edit(siteId, slug, async (tx, course) => {
        const lesson = await findLesson(tx, course.id, key)
        if (!lesson) return lessonMissing
        if (revision !== undefined && revision !== lesson.draftRevision) return lessonChanged
        const problem = draftLessonProblem(course, content)
        if (problem) return problem
        const [saved] = await tx
          .update(learnLessons)
          .set({ draft: content, draftRevision: nextDraftRevision })
          .where(eq(learnLessons.id, lesson.id))
          .returning({ draftRevision: learnLessons.draftRevision })
        if (!saved) return lessonMissing
        return { ok: true, draftRevision: saved.draftRevision } satisfies LessonSaved
      })
    },

    saveLessonAccess(siteId: string, slug: string, key: string, access: LearnLessonAccess) {
      return edit(siteId, slug, async (tx, course) => {
        const lesson = await findLesson(tx, course.id, key)
        if (!lesson) return lessonMissing
        await tx
          .update(learnLessons)
          .set({ draftAccess: access === (lesson.access ?? 'inherit') ? null : access })
          .where(eq(learnLessons.id, lesson.id))
        return ok
      })
    },

    orderUnits(siteId: string, slug: string, ids: string[]) {
      return edit(siteId, slug, async (tx, course) => {
        const rows = await tx
          .select({ id: learnUnits.id, key: learnUnits.key, position: learnUnits.position })
          .from(learnUnits)
          .where(unitsOf(course.id))
        const problem = badOrder(rows, ids)
        if (problem) return problem
        const positions = new Map(ids.map((key, index) => [key, index]))
        for (const row of rows) {
          const position = positions.get(row.key)
          await tx
            .update(learnUnits)
            .set({ draftPosition: position === row.position ? null : position })
            .where(eq(learnUnits.id, row.id))
        }
        return ok
      })
    },

    orderLessons(siteId: string, slug: string, unitKey: string, ids: string[]) {
      return edit(siteId, slug, async (tx, course) => {
        const unit = await findUnit(tx, course.id, unitKey)
        if (!unit) return unitMissing
        const rows = await tx
          .select({ id: learnLessons.id, key: learnLessons.key, position: learnLessons.position })
          .from(learnLessons)
          .where(and(eq(learnLessons.unitId, unit.id), isNull(learnLessons.archivedAt)))
        const problem = badOrder(rows, ids)
        if (problem) return problem
        const positions = new Map(ids.map((key, index) => [key, index]))
        for (const row of rows) {
          const position = positions.get(row.key)
          await tx
            .update(learnLessons)
            .set({ draftPosition: position === row.position ? null : position })
            .where(eq(learnLessons.id, row.id))
        }
        return ok
      })
    },

    publish(siteId: string, slug: string, scope: Scope, userId?: string) {
      return edit(siteId, slug, async (tx, course) => {
        if (scope.type === 'lesson') {
          const lesson = await findLesson(tx, course.id, scope.id)
          if (!lesson) return lessonMissing
          // Публикуется только черновик, который видел человек
          if (scope.revision !== undefined && scope.revision !== lesson.draftRevision)
            return lessonChanged
          if (
            scope.access &&
            scope.revision !== undefined &&
            scope.seenAccess === undefined &&
            lesson.draftAccess !== null
          )
            return lessonChanged
          if (
            scope.access &&
            scope.seenAccess !== undefined &&
            scope.seenAccess !== (draftLessonAccess(lesson) ?? 'inherit')
          )
            return lessonChanged
          const [unit] = await tx
            .select()
            .from(learnUnits)
            .where(and(unitsOf(course.id), eq(learnUnits.id, lesson.unitId)))
          if (!unit) return unitMissing
          // Отдельная публикация урока не применяет черновик доступа юнита.
          if (
            scope.access &&
            scope.seenAccess === 'inherit' &&
            (scope.unitAccess !== undefined
              ? scope.unitAccess !== unit.access
              : lesson.draftAccess === 'inherit' || unit.draftAccess !== null)
          )
            return rejected('Доступ юнита изменился. Обновите страницу и проверьте доступ к уроку')
          const issues = learnExerciseSetIssues(
            lesson.draft,
            (course.published ?? course.draft).exerciseSets,
          )
          if (issues.length)
            return rejected(
              'Проверьте упражнения или опубликуйте курс с обновлёнными наборами',
              issues,
            )
          // Порядок меняем сразу для всего списка, чтобы между публикациями двух уроков не было двух первых позиций.
          await publishLesson(tx, lesson, unit, false, userId, scope.access ?? true)
          return ok
        }

        const ids = scope.type === 'units' ? scope.ids : scope.type === 'unit' ? [scope.id] : null
        const wholeCourse = ids === null
        const units = await tx
          .select()
          .from(learnUnits)
          .where(and(unitsOf(course.id), ids ? inArray(learnUnits.key, ids) : undefined))
          .orderBy(...draftUnitOrder)
        if (ids && units.length !== ids.length) return unitMissing
        const lessons = await tx
          .select()
          .from(learnLessons)
          .where(
            and(
              lessonsOf(course.id),
              ids
                ? inArray(
                    learnLessons.unitId,
                    units.map(({ id }) => id),
                  )
                : undefined,
            ),
          )
        const content = wholeCourse ? course.draft : (course.published ?? course.draft)
        if (wholeCourse) {
          const coverIssue = await courseCoverIssue(tx, siteId, content.coverMediaId)
          if (coverIssue) return rejected('Проверьте обложку курса', [coverIssue])
        }
        const issues = [
          ...units.flatMap((unit) =>
            moduleIssue(content, unit.draft).map((issue) => ({
              ...issue,
              path: `units.${unit.key}.${issue.path}`,
            })),
          ),
          ...lessons.flatMap((lesson) =>
            learnExerciseSetIssues(lesson.draft, content.exerciseSets).map((issue) => ({
              ...issue,
              path: `lessons.${lesson.key}.${issue.path}`,
            })),
          ),
        ]
        if (issues.length)
          return rejected(
            'Проверьте модули и наборы упражнений. Изменения настроек вступают в силу при публикации курса',
            issues,
          )
        if (scope.seen) {
          const changes = await changesAfterSeen(
            tx,
            scope.seen,
            course,
            units,
            lessons,
            wholeCourse,
          )
          if (changes.length) return changedSinceSeen(changes)
        }
        const leaving = await paidUnitsLeaving(tx, course, units, lessons)
        if (
          leaving &&
          (scope.paid !== 'confirm' || scope.salesVersion !== leaving.body.salesVersion)
        )
          return leaving

        const byUnit = Map.groupBy(lessons, ({ unitId }) => unitId)
        let unitsChanged = false
        for (const unit of units) {
          let lessonsChanged = false
          for (const lesson of byUnit.get(unit.id) ?? []) {
            if (await publishLesson(tx, lesson, unit, true, userId)) lessonsChanged = true
          }
          if (await publishUnit(tx, unit, wholeCourse, lessonsChanged, userId)) unitsChanged = true
        }
        if (wholeCourse) await publishCourse(tx, course, unitsChanged, userId)
        return ok
      })
    },

    /**
     * version — версия черновика банка, от которой шли правки: другая — 409, ничего не записано.
     * Сверка под замком курса: банк пишут только под ним
     */
    savePlacement(siteId: string, slug: string, questions: LearnPlacementBank, version?: string) {
      return edit(siteId, slug, async (tx, course) => {
        if (version !== undefined) {
          const [current] = await tx
            .select({ draft: learnPlacement.draft })
            .from(learnPlacement)
            .where(eq(learnPlacement.courseId, course.id))
          if (placementDraftVersion(current?.draft) !== version) {
            return draftDiffers('теста уровня')
          }
        }
        await savePlacement(tx, course.id, questions)
        return { ok: true, version: placementDraftVersion(questions) } satisfies DraftSaved
      })
    },

    /**
     * version — версия настроек курса на экране: другая — 409, ничего не записано. Банк теста из
     * снимка возвращается, только если в снимке есть вопросы и bankVersion совпала с банком в базе:
     * снимок без банка значит «банка тогда не было», а не «очистить», и работа, сохранённая после
     * (человеком или токеном), молча не стирается. Что стало с банком — в ответе
     */
    restoreCourse(
      siteId: string,
      slug: string,
      revisionId: string,
      versions: { version?: string | undefined; bankVersion?: string | undefined } = {},
    ) {
      return edit(
        siteId,
        slug,
        async (tx, course) => {
          if (versions.version !== undefined && courseDraftVersion(course) !== versions.version) {
            return draftDiffers('курса')
          }
          const [revision] = await tx
            .select()
            .from(learnRevisions)
            .where(
              and(
                eq(learnRevisions.courseId, course.id),
                isNull(learnRevisions.lessonId),
                eq(learnRevisions.id, revisionId),
              ),
            )
          if (revision?.content.type !== 'course') return revisionMissing
          const parsed = LearnRevisionContent.safeParse(revision.content)
          if (!parsed.success) return revisionProblem(revision.version, parsed.error.issues)
          if (parsed.data.type !== 'course') return revisionMissing
          const coverIssue = await courseCoverIssue(tx, siteId, parsed.data.content.coverMediaId)
          if (coverIssue) return rejected('Проверьте обложку курса', [coverIssue])
          await tx
            .update(learnCourses)
            .set({ draft: parsed.data.content })
            .where(eq(learnCourses.id, course.id))
          let placement: LearnRestoredPlacement = 'untouched'
          const questions = parsed.data.placement
          if (questions?.length) {
            const [bank] = await tx
              .select({ draft: learnPlacement.draft })
              .from(learnPlacement)
              .where(eq(learnPlacement.courseId, course.id))
            if (placementDraftVersion(bank?.draft) === versions.bankVersion) {
              await savePlacement(tx, course.id, questions)
              placement = 'restored'
            } else placement = 'kept'
          }
          const version = courseDraftVersion({ draft: parsed.data.content })
          return { ok: true, version, placement } satisfies CourseRestored
        },
        true,
      )
    },

    /** version — версия черновика юнита на экране, как у saveUnit: другая — 409, ничего не записано */
    restoreUnit(siteId: string, slug: string, key: string, revisionId: string, version?: string) {
      return edit(siteId, slug, async (tx, course) => {
        const unit = await findUnit(tx, course.id, key)
        if (!unit) return unitMissing
        if (version !== undefined && unitDraftVersion(unit) !== version) {
          return draftDiffers('юнита')
        }
        const [revision] = await tx
          .select()
          .from(learnUnitRevisions)
          .where(and(eq(learnUnitRevisions.unitId, unit.id), eq(learnUnitRevisions.id, revisionId)))
        if (!revision) return revisionMissing
        const parsed = LearnUnitRevisionContent.safeParse(revision.content)
        if (!parsed.success) return revisionProblem(revision.version, parsed.error.issues)
        const { content, access } = parsed.data
        const issues = moduleIssue(course.draft, content)
        if (issues.length) return rejected('Версия ссылается на отсутствующий модуль курса', issues)
        await tx
          .update(learnUnits)
          .set({ draft: content, draftAccess: access === unit.access ? null : access })
          .where(eq(learnUnits.id, unit.id))
        const saved = { draft: content, access: unit.access, draftAccess: access }
        return { ok: true, version: unitDraftVersion(saved) } satisfies DraftSaved
      })
    },

    /** revision — как у saveLesson: возврат не затирает черновик, сохранённый за это время */
    restoreLesson(
      siteId: string,
      slug: string,
      key: string,
      revisionId: string,
      revision?: number,
    ) {
      return edit(siteId, slug, async (tx, course) => {
        const lesson = await findLesson(tx, course.id, key)
        if (!lesson) return lessonMissing
        if (revision !== undefined && revision !== lesson.draftRevision) return lessonChanged
        const [stored] = await tx
          .select()
          .from(learnRevisions)
          .where(and(eq(learnRevisions.lessonId, lesson.id), eq(learnRevisions.id, revisionId)))
        if (stored?.content.type !== 'lesson') return revisionMissing
        const parsed = LearnRevisionContent.safeParse(stored.content)
        if (!parsed.success) return revisionProblem(stored.version, parsed.error.issues)
        if (parsed.data.type !== 'lesson') return revisionMissing
        const problem = draftLessonProblem(course, parsed.data.content)
        if (problem) return problem
        const [saved] = await tx
          .update(learnLessons)
          .set({ draft: parsed.data.content, draftRevision: nextDraftRevision })
          .where(eq(learnLessons.id, lesson.id))
          .returning({ draftRevision: learnLessons.draftRevision })
        if (!saved) return lessonMissing
        return { ok: true, draftRevision: saved.draftRevision } satisfies LessonSaved
      })
    },

    archiveLesson(siteId: string, slug: string, key: string) {
      return edit(siteId, slug, async (tx, course) => {
        const lesson = await findLesson(tx, course.id, key)
        if (!lesson) return lessonMissing
        // На строку урока ссылаются попытки, прогресс и выдачи. Ключ остаётся занятым и после удаления.
        await tx
          .update(learnLessons)
          .set({ published: null, archivedAt: new Date() })
          .where(eq(learnLessons.id, lesson.id))
        return ok
      })
    },

    /** Сколько платных доступов и товаров заденет удаление юнита — для подтверждения в админке */
    unitSales(siteId: string, slug: string, key: string) {
      return db.transaction(async (tx) => {
        const [course] = await tx
          .select({ id: learnCourses.id })
          .from(learnCourses)
          .where(courseIs(siteId, slug))
        const unit = course && (await findUnit(tx, course.id, key))
        return unit ? unitSales(tx, course.id, unit) : undefined
      })
    },

    /**
     * `salesVersion` — владелец видел, сколько платных доступов и товаров заденет удаление. Без
     * подтверждения такое удаление не проходит: покупатели потеряли бы оплаченный материал молча
     */
    archiveUnit(siteId: string, slug: string, key: string, salesVersion?: string) {
      return edit(siteId, slug, async (tx, course) => {
        const unit = await findUnit(tx, course.id, key)
        if (!unit) return unitMissing
        const sales = await unitSales(tx, course.id, unit)
        if (
          (sales.paidGrants || sales.moduleGrants || sales.products) &&
          salesVersion !== sales.version
        )
          return rejected(
            `У юнита ${countRu(sales.paidGrants, paidGrantForms)}, ${countRu(sales.moduleGrants, paidGrantForms)} к модулю и ${countRu(sales.products, ['товар', 'товара', 'товаров'])}. Подтвердите удаление: покупатели потеряют этот материал, товары перестанут продаваться`,
          )
        const archive = { published: null, archivedAt: new Date() }
        await tx
          .update(learnLessons)
          .set(archive)
          .where(and(eq(learnLessons.unitId, unit.id), isNull(learnLessons.archivedAt)))
        await tx.update(learnUnits).set(archive).where(eq(learnUnits.id, unit.id))
        return ok
      })
    },
  }
}
