import { fileURLToPath } from 'node:url'
import { demoSiteId, LearnCourse, LearnPlacementBank } from '@averra/schema'
import { createDb } from '../../apps/api/src/db/client'
import { migrateDb } from '../../apps/api/src/db/migrate'
import { seedDemo } from '../../apps/api/src/db/seed'
import { importLearnCourses } from '../../apps/api/src/modules/learn/import'

// Сид и сервер работают с одной базой e2e по очереди, чтобы PGlite не открывал её дважды.
const { db, close } = createDb(fileURLToPath(new URL('../.data/pglite', import.meta.url)))
try {
  await migrateDb(db)
  await seedDemo(db)
  const course = LearnCourse.parse({
    slug: 'e2e-english',
    content: {
      title: 'Английский для начинающих',
      description: 'Два урока для проверки кабинета.',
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
  await importLearnCourses(db, demoSiteId, [{ ...course, placement }])
} finally {
  await close()
}
