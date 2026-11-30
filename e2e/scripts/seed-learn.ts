import { fileURLToPath } from 'node:url'
import { demoSiteId, LearnCourse, LearnPlacementBank } from '@averra/schema'
import { createDb } from '../../apps/api/src/db/client'
import { migrateDb } from '../../apps/api/src/db/migrate'
import {
  learnAccess,
  learnCourses,
  learnLessons,
  learnProgress,
  learnStudents,
} from '../../apps/api/src/db/schema'
import { seedDemo } from '../../apps/api/src/db/seed'
import { importLearnCourses } from '../../apps/api/src/modules/learn/import'
import { daysFrom, isoDay } from '../../apps/api/src/modules/learn/overview-period'

// Сид и сервер работают с одной базой e2e по очереди, чтобы PGlite не открывал её дважды.
const { db, close } = createDb(fileURLToPath(new URL('../.data/pglite', import.meta.url)))
try {
  await migrateDb(db)
  await seedDemo(db)
  const course = LearnCourse.parse({
    slug: 'e2e-english',
    content: {
      title: 'Английский для начинающих',
      description: 'Уроки для проверки кабинета.',
      modules: [{ id: 'a1', title: 'Уровень A1', description: '', level: 'A1' }],
      tutorFormPath: '/learn-demo/#course-form',
    },
    units: [
      {
        id: 'basics',
        access: 'free',
        content: { title: 'Начало', description: '', moduleId: 'a1' },
        lessons: [
          {
            id: 'open',
            content: {
              title: 'Знакомство',
              blocks: [
                {
                  id: 'rule',
                  type: 'theory',
                  props: {
                    text: 'У глагола **to be** несколько форм.\n\n- **I am** — я\n- **we are** — мы',
                  },
                },
                {
                  id: 'samples',
                  type: 'examples',
                  props: { items: [['I am at home.', 'Я дома.']] },
                },
                {
                  id: 'words',
                  type: 'vocabulary',
                  props: { items: [{ word: 'student', translation: 'ученик' }] },
                },
                {
                  id: 'choice',
                  type: 'exercise',
                  props: {
                    id: 'pronoun',
                    type: 'choice',
                    prompt: '___ am a student.',
                    options: ['I', 'She'],
                    answer: 0,
                  },
                },
                {
                  id: 'gap',
                  type: 'exercise',
                  props: {
                    id: 'form',
                    type: 'gap',
                    prompt: 'I ___ ready.',
                    answers: ['am'],
                    explanation: 'После I нужна форма am.',
                  },
                },
                { id: 'summary', type: 'summary', props: { items: ['После I ставим am.'] } },
              ],
            },
          },
          {
            id: 'next',
            content: {
              title: 'Приветствие',
              blocks: [
                {
                  id: 'rule',
                  type: 'theory',
                  props: { text: 'Скажи **Hello!**, чтобы поздороваться.' },
                },
              ],
            },
          },
        ],
      },
      {
        id: 'closed-unit',
        content: { title: 'Разговорная практика', description: '', moduleId: 'a1' },
        lessons: [
          {
            id: 'locked',
            content: {
              title: 'Разговор в классе',
              blocks: [
                { id: 'secret', type: 'theory', props: { text: 'Текст закрытого задания' } },
              ],
            },
          },
        ],
      },
    ],
  })
  const placement = LearnPlacementBank.parse([
    {
      id: 'one',
      level: 'A1',
      skill: 'grammar',
      prompt: 'We ___ students.',
      options: ['are', 'am', 'is'],
      answer: 0,
    },
  ])
  const placementCourse = LearnCourse.parse({
    slug: 'e2e-placement',
    content: { title: 'Английский по навыкам', description: 'Тест из двух частей.' },
    units: [],
  })
  const overviewCourse = LearnCourse.parse({
    slug: 'e2e-overview',
    content: { title: 'Курс для обзора', description: '' },
    units: [
      {
        id: 'intro',
        access: 'free',
        content: { title: 'Введение', description: '' },
        lessons: [{ id: 'intro', content: { title: 'Первый урок', blocks: [] } }],
      },
    ],
  })
  const parts = LearnPlacementBank.parse([
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `vocabulary-${i + 1}`,
      level: 'A1',
      skill: 'vocabulary',
      topic: 'Еда и покупки',
      prompt: 'Which one is a fruit?',
      options: ['apple', 'bread', 'milk'],
      answer: 0,
    })),
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `grammar-${i + 1}`,
      level: 'A2',
      skill: 'grammar',
      topic: 'Present Simple',
      prompt: 'She ___ to work at eight.',
      options: ['go', 'going', 'is go', 'goes'],
      answer: 3,
    })),
  ])
  await importLearnCourses(db, demoSiteId, [
    { ...course, placement },
    { ...placementCourse, placement: parts },
    overviewCourse,
  ])

  const overview = (await db.select().from(learnCourses)).find(
    ({ slug }) => slug === overviewCourse.slug,
  )
  const intro = (await db.select().from(learnLessons)).find(
    ({ courseId }) => courseId === overview?.id,
  )
  if (!overview || !intro) throw new Error('Курс для обзора не создан')
  const now = new Date()
  const students = [
    {
      name: 'Ученик с истекающим доступом',
      email: 'overview-expiring@e2e.test',
      createdAt: daysFrom(now, -1),
    },
    {
      name: 'Ученик начала месяца',
      email: 'overview-earlier@e2e.test',
      createdAt: daysFrom(now, -21),
    },
  ]
  const rows = await db
    .insert(learnStudents)
    .values(
      students.map((student) => ({
        ...student,
        siteId: demoSiteId,
        consentAt: student.createdAt,
        consentText: 'Согласие для теста',
        consentPolicyUrl: 'https://example.test/privacy',
      })),
    )
    .returning({ id: learnStudents.id, createdAt: learnStudents.createdAt })
  await db.insert(learnProgress).values(
    rows.map(({ id, createdAt }) => ({
      studentId: id,
      lessonId: intro.id,
      score: 1,
      completedAt: isoDay(createdAt),
    })),
  )
  const expiring = rows[0]
  if (!expiring) throw new Error('Ученик для обзора не создан')
  await db.insert(learnAccess).values({
    studentId: expiring.id,
    courseId: overview.id,
    expiresAt: daysFrom(now, 3),
  })
} finally {
  await close()
}
