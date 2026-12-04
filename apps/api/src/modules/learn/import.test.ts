import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defaultTheme, LearnLevel, legacyTheme } from '@averra/schema'
import { asc, count, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { createDb } from '../../db/client'
import { migrateDb } from '../../db/migrate'
import {
  learnCourses,
  learnLessons,
  learnPlacement,
  learnReferenceArticles,
  learnRevisions,
  learnUnits,
  sites,
} from '../../db/schema'
import { englishBookArticleCount, englishBookLessonCounts, loadEnglishBook } from './english-book'
import { importLearnCourses } from './import'

const englishBook = fileURLToPath(new URL('../../../../../../englishbook/', import.meta.url))
const placementQuestion = {
  id: 'grammar-1',
  level: 'A1',
  skill: 'grammar',
  prompt: 'I ___ happy.',
  options: ['am', 'is', 'are'],
  answer: 0,
}
const sourceArticle = {
  slug: 'to-be',
  title: 'Глагол to be',
  description: 'Формы глагола и тренажёр.',
  level: 'A1',
  intro: 'Форма зависит от подлежащего.',
  sections: [
    {
      heading: 'Формы',
      text: 'После I пишем am.',
      formula: ['I am'],
      examples: [['I am ready.', 'Я готов.']],
    },
  ],
  mistakes: [{ wrong: 'I is', right: 'I am', note: 'Форма первого лица.' }],
  quiz: [
    { prompt: 'I ___ ready.', options: ['am', 'is'], answer: 0, explanation: 'После I пишем am.' },
  ],
  related: ['question-words'],
}

async function writeSource(root: string, part: string, content: unknown) {
  const path = join(root, 'content', part)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `export default ${JSON.stringify(content)}\n`)
}

function sourceUnit(id: string, kind?: 'film') {
  return {
    id,
    title: 'Знакомство',
    description: 'Короткий разговор.',
    kind,
    lessons: [
      {
        id: `${id}-l1`,
        title: 'Знакомство',
        topic: 'Present Simple',
        grammarRef: 'to-be',
        theory: '**Present Simple** нужен, чтобы говорить о привычках.',
        examples: [
          ['I walk to school.', 'Я хожу в школу.'],
          ['I study English.', 'Я учу английский.'],
        ],
        vocab: [{ word: 'school', ipa: '/skuːl/', translation: 'школа' }],
        dialogue: {
          title: 'At school',
          lines: [
            { speaker: 'Tess', text: 'Hello!', translation: 'Привет!' },
            { speaker: 'Amy', text: 'Hi, Tess!', translation: 'Привет, Тесс!' },
          ],
        },
        phrases: [['Nice to meet you.', 'Приятно познакомиться.']],
        sources: [{ title: 'Источник', url: 'https://example.org/', license: 'CC BY-SA 4.0' }],
        exercises: Array.from({ length: 5 }, (_, index) => ({
          id: `gap-${index}`,
          type: 'gap',
          prompt: 'I ___ happy.',
          answers: ['am'],
        })),
        summary: ['Помни о подлежащем', 'Глагол зависит от лица'],
      },
    ],
  }
}

async function createSource(root: string) {
  for (const level of LearnLevel.options) {
    const id = level.toLowerCase()
    await writeSource(root, `course/${id}/meta.ts`, { level, title: level, description: '' })
    await writeSource(root, `course/${id}/${id}-u01.ts`, sourceUnit(`${id}-u1`))
  }
  await writeSource(root, 'course/a1/a1-u02.ts', sourceUnit('a1-u2', 'film'))
  for (const id of ['basics', 'team', 'code', 'career']) {
    await writeSource(root, `it/${id}/meta.ts`, {
      id,
      title: id,
      description: '',
      level: 'A2',
      levelLabel: 'A2–B1',
    })
    await writeSource(root, `it/${id}/it-${id}-u01.ts`, sourceUnit(`it-${id}-u1`))
  }
  await writeSource(root, 'placement/bank.ts', [placementQuestion])
  await writeSource(root, 'grammar/to-be.ts', sourceArticle)
  await writeSource(root, 'grammar/question-words.ts', {
    ...sourceArticle,
    slug: 'question-words',
    title: 'Вопросительные слова',
    related: ['to-be'],
  })
}

async function createSite(db: ReturnType<typeof createDb>['db']) {
  await migrateDb(db)
  const [site] = await db
    .insert(sites)
    .values({ name: 'Сайт курса', theme: legacyTheme(defaultTheme) })
    .returning({ id: sites.id })
  if (!site) throw new Error('Нет сайта для импорта')
  return site.id
}

describe('импорт EnglishBook', () => {
  it('переносит исходники TS, публикует, сохраняет ключи и историю при повторе', async () => {
    const root = await mkdtemp(join(tmpdir(), 'averra-learn-'))
    const { db, close } = createDb()
    try {
      const siteId = await createSite(db)
      await createSource(root)
      const courses = await loadEnglishBook(root)
      const [english, itCourse] = courses
      expect(english?.content.modules.map(({ level }) => level)).toEqual(LearnLevel.options)
      expect(itCourse?.content.modules.map(({ id }) => id)).toEqual([
        'basics',
        'team',
        'code',
        'career',
      ])
      expect(english?.units.map(({ access }) => access)).toEqual([
        'free',
        ...Array(6).fill('locked'),
      ])
      expect(english?.units[1]?.content.kind).toBe('film')
      const importedLesson = english?.units[0]?.lessons[0]
      expect(importedLesson?.content.grammarRef).toBe('to-be')
      expect(importedLesson?.content.blocks.map(({ type }) => type)).toEqual([
        'theory',
        'examples',
        'phrases',
        'dialogue',
        'vocabulary',
        'sources',
        ...Array(5).fill('exercise'),
        'summary',
      ])
      expect(english?.placement).toEqual([placementQuestion])
      expect(itCourse?.placement).toBeUndefined()
      expect(english?.articles).toContainEqual(sourceArticle)
      expect(itCourse?.articles).toBeUndefined()

      const expected = [
        { slug: 'english', units: 7, lessons: 7, exercises: 35, questions: 1, articles: 2 },
        { slug: 'english-it', units: 4, lessons: 4, exercises: 20, questions: 0, articles: 0 },
      ]
      expect(await importLearnCourses(db, siteId, courses)).toEqual(expected)
      const rows = await db.select().from(learnLessons).orderBy(asc(learnLessons.id))
      expect(rows).toHaveLength(11)
      const articles = await db
        .select()
        .from(learnReferenceArticles)
        .orderBy(asc(learnReferenceArticles.key))
      const beforeArticle = articles.find(({ key }) => key === sourceArticle.slug)
      const { slug: _slug, ...articleContent } = sourceArticle
      expect(articles).toHaveLength(2)
      expect(beforeArticle).toMatchObject({
        draft: articleContent,
        published: articleContent,
        version: 1,
      })
      expect(rows.find(({ key }) => key === importedLesson?.id)).toMatchObject({
        access: null,
        draft: importedLesson?.content,
        published: importedLesson?.content,
        version: 1,
      })
      expect(await importLearnCourses(db, siteId, await loadEnglishBook(root))).toEqual(expected)
      expect(await db.select().from(learnLessons).orderBy(asc(learnLessons.id))).toEqual(rows)
      expect(
        await db.select().from(learnReferenceArticles).orderBy(asc(learnReferenceArticles.key)),
      ).toEqual(articles)
      expect(await db.select({ total: count() }).from(learnRevisions)).toEqual([{ total: 13 }])
      expect(await db.select({ total: count() }).from(learnPlacement)).toEqual([{ total: 1 }])

      await writeSource(root, 'grammar/to-be.ts', { ...sourceArticle, title: 'Уточнённая статья' })
      const free = await loadEnglishBook(root, true)
      const lesson = free[0]?.units[0]?.lessons[0]
      if (!lesson) throw new Error('Нет урока для повторного импорта')
      lesson.content.title = 'Уточнённый заголовок'
      await importLearnCourses(db, siteId, free)
      const [updatedArticle] = await db
        .select()
        .from(learnReferenceArticles)
        .where(eq(learnReferenceArticles.key, sourceArticle.slug))
      expect(updatedArticle).toMatchObject({
        id: beforeArticle?.id,
        version: 2,
        draft: { title: 'Уточнённая статья' },
        published: { title: 'Уточнённая статья' },
      })
      const [updated] = await db.select().from(learnLessons).where(eq(learnLessons.key, lesson.id))
      expect(updated).toMatchObject({
        id: rows.find((row) => row.key === lesson.id)?.id,
        version: 2,
        published: { title: 'Уточнённый заголовок' },
      })
      const before = rows.find((row) => row.key === lesson.id)
      if (!before) throw new Error('Нет первой версии урока')
      const snapshots = await db
        .select()
        .from(learnRevisions)
        .where(eq(learnRevisions.lessonId, before.id))
        .orderBy(asc(learnRevisions.version))
      expect(snapshots.map(({ version, title }) => ({ version, title }))).toEqual([
        { version: 1, title: 'Знакомство' },
        { version: 2, title: 'Уточнённый заголовок' },
      ])
      expect(await db.select({ access: learnUnits.access }).from(learnUnits)).toEqual(
        Array.from({ length: 11 }, () => ({ access: 'free' })),
      )
    } finally {
      await close()
      await rm(root, { recursive: true, force: true })
    }
  })

  it.skipIf(!existsSync(join(englishBook, 'content', 'course', 'a1', 'meta.ts')))(
    'валидирует и импортирует полный EnglishBook из соседнего репозитория',
    async () => {
      const { db, close } = createDb()
      try {
        const siteId = await createSite(db)
        const courses = await loadEnglishBook(englishBook)
        const stats = await importLearnCourses(db, siteId, courses)
        expect(stats).toMatchObject([
          {
            slug: 'english',
            units: 66,
            lessons: englishBookLessonCounts.english,
            articles: englishBookArticleCount,
          },
          {
            slug: 'english-it',
            units: 16,
            lessons: englishBookLessonCounts['english-it'],
            articles: 0,
          },
        ])
        const total = stats.reduce((lessons, course) => lessons + course.lessons, 0)
        expect(await db.select({ total: count() }).from(learnLessons)).toEqual([{ total }])
        expect(await db.select({ total: count() }).from(learnCourses)).toEqual([{ total: 2 }])
        expect(await importLearnCourses(db, siteId, courses)).toEqual(stats)
        expect(await db.select({ total: count() }).from(learnReferenceArticles)).toEqual([
          { total: englishBookArticleCount },
        ])
        expect(await db.select({ total: count() }).from(learnRevisions)).toEqual([
          { total: total + 2 },
        ])
        const blocks = courses
          .flatMap(({ units }) => units)
          .flatMap(({ lessons }) => lessons)
          .flatMap(({ content }) => content.blocks)
        const exerciseTypes = new Set(
          blocks.flatMap((block) => (block.type === 'exercise' ? [block.props.type] : [])),
        )
        expect(exerciseTypes).toEqual(
          new Set(['choice', 'gap', 'order', 'match', 'listen', 'dictation', 'speak', 'reading']),
        )
      } finally {
        await close()
      }
    },
  )
})
