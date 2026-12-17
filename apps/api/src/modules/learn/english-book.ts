import { readdir, readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  type LearnBlock,
  LearnCourse,
  LearnCourseModule,
  LearnDialogue,
  LearnExercise,
  LearnKey,
  LearnLessonContent,
  LearnLevel,
  LearnPlacementBank,
  LearnReferenceArticle,
  LearnSource,
  LearnTextPairs,
  LearnUnitContent,
  LearnVocabItem,
} from '@averra/schema'
import { z } from 'zod'
import type { LearnImportCourse } from './import'

// Эти поля описывают исходные файлы, а общий формат блоков проверяют схемы Learn.
const SourceLesson = LearnLessonContent.omit({ blocks: true }).extend({
  id: LearnKey,
  theory: z.string().min(40),
  examples: LearnTextPairs,
  vocab: z.array(LearnVocabItem).default([]),
  dialogue: LearnDialogue.optional(),
  exercises: z.array(LearnExercise).min(5),
  summary: z.array(z.string()).min(2).max(5),
  phrases: LearnTextPairs.optional(),
  sources: z.array(LearnSource).optional(),
})
const SourceUnit = LearnUnitContent.extend({ id: LearnKey, lessons: z.array(SourceLesson).min(1) })
const SourceLevel = LearnCourseModule.omit({ id: true }).extend({ level: LearnLevel })
const SourceTrack = LearnCourseModule.extend({ level: LearnLevel, levelLabel: z.string() })

// Курсы выгрузки EnglishBook: основной A1–C2 и треки IT. Слаги — по умолчанию, команда импорта
// может положить курсы под другими
export const englishBookCourses = { main: 'english', it: 'english-it' }
export type EnglishBookCourses = typeof englishBookCourses
export const englishBookLessonCounts: Record<keyof EnglishBookCourses, number> = {
  main: 228,
  it: 48,
}
export const englishBookArticleCount = 68
const trackOrder = ['basics', 'team', 'code', 'career']

function parseSource<T extends z.ZodType>(schema: T, input: unknown, source: string) {
  const parsed = schema.safeParse(input)
  if (parsed.success) return parsed.data
  throw new Error(`Ошибка в ${source}\n${z.prettifyError(parsed.error)}`)
}

async function readModule<T extends z.ZodType>(path: string, schema: T) {
  // У файлов EnglishBook только импорты типов. Загружаем ESM независимо от package.json,
  // чтобы на сервер можно было передать одну папку content/.
  const code = stripTypeScriptTypes(await readFile(path, 'utf8'), {
    sourceUrl: pathToFileURL(path).href,
  })
  const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  const imported: { default?: unknown } = await import(/* @vite-ignore */ url)
  return parseSource(schema, imported.default, path)
}

async function readModules<T extends z.ZodType>(
  dir: string,
  pattern: RegExp,
  schema: T,
  optional = false,
) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (optional && error.code === 'ENOENT') return []
      throw error
    },
  )
  const names = entries
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => entry.name)
    .sort()
  if (names.length === 0 && !optional) throw new Error(`В папке ${dir} не найдены файлы контента`)
  return Promise.all(names.map((name) => readModule(join(dir, name), schema)))
}

export async function loadEnglishBookReference(from: string, optional = false) {
  const articles = await readModules(
    resolve(from, 'content', 'grammar'),
    /^[a-z0-9-]+\.ts$/,
    LearnReferenceArticle,
    optional,
  )
  const keys = new Set(articles.map(({ slug }) => slug))
  if (keys.size !== articles.length) throw new Error('Ключи статей EnglishBook повторяются')
  for (const { slug, related } of articles) {
    for (const key of related) {
      if (!keys.has(key)) throw new Error(`В статье ${slug} указана неизвестная тема ${key}`)
    }
  }
  return articles
}

function checkLessonReferences(articles: LearnReferenceArticle[], courses: LearnCourse[]) {
  // Старые выгрузки без папки справочника по-прежнему можно импортировать.
  if (articles.length === 0) return
  const keys = new Set(articles.map(({ slug }) => slug))
  for (const course of courses) {
    for (const unit of course.units) {
      for (const {
        id,
        content: { grammarRef },
      } of unit.lessons) {
        if (grammarRef && !keys.has(grammarRef))
          throw new Error(`В уроке ${id} указана неизвестная статья ${grammarRef}`)
      }
    }
  }
}

function lessonOf(lesson: z.infer<typeof SourceLesson>, isIt: boolean) {
  const {
    id,
    title,
    topic,
    grammarRef,
    theory,
    examples,
    vocab,
    dialogue,
    exercises,
    summary,
    phrases,
    sources,
  } = lesson
  const blocks: LearnBlock[] = [
    { id: 'theory', type: 'theory', props: { text: theory } },
    { id: 'examples', type: 'examples', props: { items: examples } },
  ]
  if (phrases?.length) {
    blocks.push({
      id: 'phrases',
      type: 'phrases',
      props: { title: isIt ? 'Готовые фразы для работы' : 'Фразы в духе фильма', items: phrases },
    })
  }
  if (dialogue) blocks.push({ id: 'dialogue', type: 'dialogue', props: dialogue })
  if (vocab.length > 0)
    blocks.push({ id: 'vocabulary', type: 'vocabulary', props: { items: vocab } })
  if (sources?.length) blocks.push({ id: 'sources', type: 'sources', props: { items: sources } })
  for (const exercise of exercises)
    blocks.push({ id: `exercise-${exercise.id}`, type: 'exercise', props: exercise })
  blocks.push({ id: 'summary', type: 'summary', props: { items: summary } })
  return {
    id,
    content: {
      title,
      ...(topic === undefined ? {} : { topic }),
      ...(grammarRef ? { grammarRef } : {}),
      blocks,
    },
  }
}

async function readModuleUnits(
  dir: string,
  filePrefix: string,
  moduleId: string,
  allFree: boolean,
  isIt = false,
) {
  const units = await readModules(dir, new RegExp(`^${filePrefix}-u\\d+\\.ts$`), SourceUnit)
  return units.map(({ id, lessons, ...content }, index) => ({
    id,
    access: allFree || (moduleId === 'a1' && index === 0) ? 'free' : 'locked',
    content: { ...content, moduleId },
    lessons: lessons.map((lesson) => lessonOf(lesson, isIt)),
  }))
}

export async function loadEnglishBook(
  from: string,
  allFree = false,
  slugs: EnglishBookCourses = englishBookCourses,
): Promise<LearnImportCourse[]> {
  const content = resolve(from, 'content')
  const levels = await Promise.all(
    LearnLevel.options.map(async (level) => {
      const id = level.toLowerCase()
      const dir = join(content, 'course', id)
      const meta = await readModule(join(dir, 'meta.ts'), SourceLevel)
      if (meta.level !== level) throw new Error(`В ${dir} ожидался уровень ${level}`)
      const units = await readModuleUnits(dir, id, id, allFree)
      return { meta: { ...meta, id }, units }
    }),
  )

  const itDir = join(content, 'it')
  const entries = await readdir(itDir, { withFileTypes: true })
  const trackIds = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  for (const track of trackOrder) {
    if (!trackIds.includes(track)) throw new Error(`В ${itDir} отсутствует трек ${track}`)
  }
  const extraTracks = trackIds.filter((id) => !trackOrder.includes(id)).sort()
  const tracks = await Promise.all(
    [...trackOrder, ...extraTracks].map(async (id) => {
      parseSource(LearnKey, id, itDir)
      const dir = join(itDir, id)
      const meta = await readModule(join(dir, 'meta.ts'), SourceTrack)
      if (meta.id !== id) throw new Error(`Ключ трека в ${dir} не совпал с именем папки`)
      const units = await readModuleUnits(dir, `it-${id}`, id, allFree, true)
      return { meta, units }
    }),
  )

  const placementDir = join(content, 'placement')
  const banks = await readModules(placementDir, /^[a-zA-Z0-9-]+\.ts$/, LearnPlacementBank)
  const placement = parseSource(LearnPlacementBank, banks.flat(), placementDir)
  const english = parseSource(
    LearnCourse,
    {
      slug: slugs.main,
      content: {
        title: 'Английский A1–C2',
        description:
          'Уроки английского от начального до продвинутого уровня. В каждом уровне есть юнит «Кино».',
        modules: levels.map(({ meta }) => meta),
        exerciseSets: ['basic', 'language'],
      },
      units: levels.flatMap(({ units }) => units),
    },
    join(content, 'course'),
  )
  const it = parseSource(
    LearnCourse,
    {
      slug: slugs.it,
      content: {
        title: 'Английский для IT',
        description: 'IT-словарь, общение в команде, работа с кодом и собеседования.',
        modules: tracks.map(({ meta }) => meta),
        exerciseSets: ['basic', 'language'],
      },
      units: tracks.flatMap(({ units }) => units),
    },
    itDir,
  )
  const articles = await loadEnglishBookReference(from, true)
  checkLessonReferences(articles, [english, it])
  return [{ ...english, placement, articles }, it]
}
