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
  ])
} finally {
  await close()
}
