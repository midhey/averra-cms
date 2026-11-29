import { resolve } from 'node:path'
import { invocationDirectory } from '../config'
import { englishBookLessonCounts, loadEnglishBook } from '../modules/learn/english-book'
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
    for (const { slug, units, lessons, exercises, questions } of stats) {
      const expected = englishBookLessonCounts[slug as keyof typeof englishBookLessonCounts]
      console.log(
        `${slug} — юнитов: ${units}, уроков: ${lessons} (ожидалось ${expected}), упражнений: ${exercises}, вопросов теста: ${questions}`,
      )
      if (lessons !== expected)
        console.warn(`Число уроков ${slug} отличается от контрольной суммы EnglishBook`)
    }
  } finally {
    await close()
  }
})
