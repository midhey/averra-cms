import { fileURLToPath } from 'node:url'
import { demoSiteId, LearnCourse, LearnPlacementBank, LearnReferenceArticle } from '@averra/schema'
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
      modules: [
        {
          id: 'a1',
          title: 'Уровень A1',
          description: 'Первые фразы для общения.',
          level: 'A1',
        },
        {
          id: 'a2',
          title: 'A2 — Элементарный',
          description: 'Уроки о городе и повседневных делах.',
          level: 'A2',
        },
        { id: 'b1', title: 'B1 — Средний', description: '', level: 'B1' },
        { id: 'b2', title: 'B2 — Выше среднего', description: '', level: 'B2' },
        { id: 'c1', title: 'C1 — Продвинутый', description: '', level: 'C1' },
        { id: 'c2', title: 'C2 — В совершенстве', description: '', level: 'C2' },
      ],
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
              grammarRef: 'e2e-to-be',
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
                  id: 'dialogue',
                  type: 'dialogue',
                  props: {
                    title: 'Первый день',
                    lines: [
                      { speaker: 'Anna', text: 'Hello!', translation: 'Привет!' },
                      { speaker: 'Sam', text: 'Hi, Anna!', translation: 'Привет, Анна!' },
                    ],
                  },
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
      {
        id: 'city',
        content: { title: 'Прогулка по городу', description: '', moduleId: 'a2' },
        lessons: [{ id: 'street', content: { title: 'Как спросить дорогу', blocks: [] } }],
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
  const photoCourse = LearnCourse.parse({
    slug: 'e2e-photo',
    content: {
      title: 'Мобильная фотография',
      description: 'Композиция и работа со светом.',
      modules: [
        { id: 'basics', title: 'Основы', description: 'Настройки камеры телефона.' },
        { id: 'practice', title: 'Практика', description: 'Съёмка в вечернем городе.' },
      ],
    },
    units: [
      {
        id: 'camera',
        access: 'free',
        content: { title: 'Камера телефона', description: '', moduleId: 'basics' },
        lessons: [
          {
            id: 'focus',
            content: {
              title: 'Экспозиция и фокус',
              blocks: [
                {
                  id: 'rule',
                  type: 'theory',
                  props: { text: 'Коснись объекта на экране, чтобы навести фокус.' },
                },
                {
                  id: 'choice',
                  type: 'exercise',
                  props: {
                    id: 'focus-choice',
                    type: 'choice',
                    prompt: 'Как навести фокус?',
                    options: ['Коснуться объекта на экране', 'Включить вспышку'],
                    answer: 0,
                  },
                },
                { id: 'summary', type: 'summary', props: { items: ['Проверь резкость снимка.'] } },
              ],
            },
          },
        ],
      },
      {
        id: 'outdoors',
        content: { title: 'Съёмка на улице', description: '', moduleId: 'practice' },
        lessons: [
          {
            id: 'evening',
            content: {
              title: 'Вечерний кадр',
              blocks: [
                { id: 'rule', type: 'theory', props: { text: 'Поставь телефон на опору.' } },
              ],
            },
          },
        ],
      },
    ],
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
  const article = LearnReferenceArticle.parse({
    slug: 'e2e-to-be',
    title: 'Формы глагола to be',
    description: 'Употребление am, is и are.',
    level: 'A1',
    intro: 'Форма зависит от подлежащего.',
    sections: [
      {
        heading: 'Утвердительная форма',
        text: 'С **I** используем **am**.',
        formula: ['I am', 'he, she, it is', 'you, we, they are'],
        examples: [
          ['I am ready.', 'Я готов.'],
          ['She is here.', 'Она здесь.'],
          ['They are at home.', 'Они дома.'],
        ],
      },
    ],
    mistakes: [
      { wrong: 'I is ready.', right: 'I am ready.', note: 'С I нужна форма am.' },
      { wrong: 'They is here.', right: 'They are here.', note: 'С they нужна форма are.' },
    ],
    quiz: [
      {
        prompt: 'I ___ ready.',
        options: ['am', 'is'],
        answer: 0,
        explanation: 'После I используем am.',
      },
      {
        prompt: 'They ___ at home.',
        options: ['are', 'is'],
        answer: 0,
        explanation: 'С they используем are.',
      },
    ],
  })
  const questionArticle = LearnReferenceArticle.parse({
    slug: 'e2e-to-be-questions',
    title: 'Вопросы с глаголом to be',
    description: 'Порядок слов в общих вопросах.',
    level: 'A2',
    intro: 'В вопросе форма to be предшествует подлежащему.',
    sections: [{ heading: 'Общий вопрос', text: 'Сначала поставьте глагол, затем подлежащее.' }],
    mistakes: [{ wrong: 'You are ready?', right: 'Are you ready?', note: 'Are стоит перед you.' }],
    quiz: [
      {
        prompt: '___ she here?',
        options: ['Is', 'Are'],
        answer: 0,
        explanation: 'Is согласуется с she.',
      },
    ],
    related: [article.slug],
  })
  const apertureArticle = LearnReferenceArticle.parse({
    slug: 'e2e-aperture',
    title: 'Диафрагма и свет',
    description: 'Как диафрагма влияет на снимок.',
    level: 'Основы',
    intro: 'Диафрагма регулирует поток света.',
    sections: [{ heading: 'Отверстие', text: 'На f/2 отверстие шире, чем на f/8.' }],
    mistakes: [{ wrong: 'f/8 шире f/2', right: 'f/2 шире f/8', note: 'Сравнивайте знаменатели.' }],
    quiz: [
      {
        prompt: 'Где отверстие шире?',
        options: ['f/2', 'f/8'],
        answer: 0,
        explanation: 'f/2 меньше f/8.',
      },
    ],
  })
  await importLearnCourses(db, demoSiteId, [
    { ...course, placement, articles: [article, questionArticle] },
    { ...photoCourse, articles: [apertureArticle] },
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
