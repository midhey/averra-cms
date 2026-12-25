import { LearnCourse } from '@averra/schema'
import { type SQLWrapper, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { learnAttempts, learnLessons } from '../../db/schema'
import { createTestApiForTest, type TestApi } from '../../testing'
import { importLearnCourses } from './import'
import { daysFrom, overviewPeriod } from './overview-period'
import { firstAttempts } from './overview-repo'
import { insertStudents } from './student-fixtures'
import { lastAttempts } from './student-overview'

const course = LearnCourse.parse({
  slug: 'english',
  content: {
    title: 'Английский',
    description: '',
    modules: ['A1', 'A2'].map((title) => ({ id: title.toLowerCase(), title, description: '' })),
  },
  units: ['a1', 'a2'].map((moduleId) => ({
    id: `unit-${moduleId}`,
    content: { title: `Юнит ${moduleId}`, description: '', moduleId },
    lessons: [{ id: `lesson-${moduleId}`, content: { title: 'Урок', blocks: [] } }],
  })),
})
const now = new Date('2026-11-30T12:00:00Z')
const retentionDays = 180

type PlanNode = {
  'Relation Name'?: string
  'Actual Rows'?: number
  'Actual Loops'?: number
  'Rows Removed by Filter'?: number
  'Rows Removed by Join Filter'?: number
  Plans?: PlanNode[]
}

/** Сколько строк журнала ответов прочитал узел плана и все вложенные */
function journalRows(node: PlanNode): number {
  const own =
    node['Relation Name'] === 'learn_attempts'
      ? ((node['Actual Rows'] ?? 0) + (node['Rows Removed by Filter'] ?? 0)) *
        (node['Actual Loops'] ?? 1)
      : 0
  return own + (node.Plans ?? []).reduce((total, plan) => total + journalRows(plan), 0)
}

describe('Запросы к журналу ответов', () => {
  let api: TestApi
  let students: string[]
  let lessons: Map<string, string>
  beforeEach(async () => {
    api = await createTestApiForTest({ learnEnabled: true })
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const rows = await insertStudents(
      api.db,
      ['Анна', 'Борис', 'Вера'].map((name, index) => ({
        siteId: api.demoSiteId,
        email: `student-${index}@example.test`,
        name,
        consentAt: now,
        consentText: 'Согласие',
        consentPolicyUrl: 'https://example.test/privacy',
      })),
    )
    students = rows.map(({ id }) => id)
    const saved = await api.db.select().from(learnLessons)
    lessons = new Map(saved.map(({ key, id }) => [key, id]))
  })

  const attempt = (
    student: number,
    lesson: 'lesson-a1' | 'lesson-a2',
    days: number,
    correct = true,
    exercise = 'choice',
  ) => ({
    id: crypto.randomUUID(),
    studentId: students[student] ?? '',
    lessonId: lessons.get(lesson) ?? '',
    exercise,
    answer: 0,
    correct,
    answeredAt: daysFrom(now, days),
  })
  const last = () => lastAttempts(api.db, api.demoSiteId, students, daysFrom(now, -retentionDays))
  const first = (period: '7d' | '365d') =>
    firstAttempts(
      api.db,
      { siteId: api.demoSiteId, salesEnabled: false, window: overviewPeriod(period, now) },
      retentionDays,
    )

  it('последний ответ каждого ученика — с его юнитом и модулем', async () => {
    await api.db
      .insert(learnAttempts)
      .values([
        attempt(0, 'lesson-a2', -10),
        attempt(0, 'lesson-a1', -1),
        attempt(1, 'lesson-a1', -3),
        attempt(1, 'lesson-a2', -2),
        attempt(2, 'lesson-a1', -retentionDays - 1),
      ])
    const found = new Map((await last()).map(({ studentId, ...row }) => [studentId, row]))
    expect(found).toEqual(
      new Map([
        [students[0], { date: daysFrom(now, -1), unit: 'Юнит a1', module: 'A1' }],
        [students[1], { date: daysFrom(now, -2), unit: 'Юнит a2', module: 'A2' }],
      ]),
    )
  })

  it('первый ответ на упражнение — только если он дан в выбранном периоде', async () => {
    await api.db.insert(learnAttempts).values([
      // Первый ответ раньше периода: повтор не считается первым
      attempt(0, 'lesson-a1', -20, false),
      attempt(0, 'lesson-a1', -1),
      // Другое упражнение того же урока начато в периоде
      attempt(0, 'lesson-a1', -3, false, 'input'),
      attempt(0, 'lesson-a1', -2, true, 'input'),
      // Более ранний ответ уже за сроком хранения
      attempt(1, 'lesson-a1', -retentionDays - 1, false),
      attempt(1, 'lesson-a1', -1),
      // Ответ с часами из будущего не учитывается
      attempt(2, 'lesson-a1', 1),
    ])
    const rows = (await first('7d')).map(({ exercise, correct }) => ({ exercise, correct }))
    expect(rows).toHaveLength(2)
    expect(rows).toEqual(
      expect.arrayContaining([
        { exercise: 'input', correct: false },
        { exercise: 'choice', correct: true },
      ]),
    )
    // Период длиннее срока хранения: границу задаёт срок хранения
    expect(await first('365d')).toHaveLength(3)
  })

  it('на большом журнале читают малую его часть', async () => {
    const perStudent = 3000
    for (const [index, studentId] of students.entries())
      await api.db.execute(sql`
        insert into ${learnAttempts} (student_id, id, lesson_id, exercise, answer, correct, answered_at)
        select ${studentId}::uuid, gen_random_uuid(), ${lessons.get('lesson-a1')}::uuid,
          'exercise-' || (n % 300), '0'::jsonb, true,
          ${daysFrom(now, -1).toISOString()}::timestamptz - (n + ${index}) * interval '50 minutes'
        from generate_series(1, ${perStudent}::int) as n`)
    await api.db.execute(sql`analyze ${learnAttempts}`)
    const total = students.length * perStudent
    const read = async (query: SQLWrapper) => {
      const { rows } = await api.db.execute<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
        sql`explain (analyze, format json) ${query}`,
      )
      const [plan] = rows[0]?.['QUERY PLAN'] ?? []
      if (!plan) throw new Error('Нет плана запроса')
      return journalRows(plan.Plan)
    }
    expect(await read(last())).toBeLessThan(total / 100)
    expect(await read(first('7d'))).toBeLessThan(total / 4)
  })
})
