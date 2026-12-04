import { resolve } from 'node:path'
import { englishBookSlugs } from '@averra/schema'
import { invocationDirectory } from '../config'
import {
  englishBookArticleCount,
  englishBookLessonCounts,
  loadEnglishBook,
} from '../modules/learn/english-book'
import { importLearnCourses } from '../modules/learn/import'
import { args, CliError, openDb, resolveSite, run } from './common'

await run(async () => {
  const { from, 'all-free': allFree } = args(
    {
      from: { type: 'string' },
      'all-free': { type: 'boolean' },
    },
    'pnpm learn:import --from <папка EnglishBook> [--all-free]',
  )
  if (!from?.trim()) throw new CliError('Укажите --from <папка EnglishBook>')

  const source = resolve(invocationDirectory(), from)
  const courses = await loadEnglishBook(source, allFree).catch((error: unknown) => {
    throw new CliError(
      `Не удалось прочитать EnglishBook. ${error instanceof Error ? error.message : String(error)}`,
    )
  })
  const { db, close } = await openDb()
  try {
    const site = await resolveSite(db, undefined)
    const stats = await importLearnCourses(db, site.id, courses)
    console.log(`Сайт «${site.name}»: импортировано курсов — ${stats.length}`)
    for (const { slug, units, lessons, exercises, questions, articles } of stats) {
      const expected = englishBookLessonCounts[slug as keyof typeof englishBookLessonCounts]
      console.log(
        `${slug} — юнитов: ${units}, уроков: ${lessons} (ожидалось ${expected}), упражнений: ${exercises}, вопросов теста: ${questions}, статей: ${articles}`,
      )
      if (lessons !== expected)
        console.warn(`Число уроков ${slug} отличается от контрольной суммы EnglishBook`)
      if (slug === englishBookSlugs.main && articles !== englishBookArticleCount)
        console.warn(
          `Число статей ${slug} отличается от контрольного числа ${englishBookArticleCount}`,
        )
    }
  } finally {
    await close()
  }
})
