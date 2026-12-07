import { resolve } from 'node:path'
import { englishBookSlugs } from '@averra/schema'
import { invocationDirectory } from '../config'
import {
  englishBookArticleCount,
  englishBookLessonCounts,
  loadEnglishBook,
  loadEnglishBookReference,
} from '../modules/learn/english-book'
import { importLearnCourses, importLearnReference } from '../modules/learn/import'
import { args, CliError, openDb, resolveSite, run } from './common'

function cliError(message: string) {
  return (error: unknown): never => {
    throw new CliError(`${message} ${error instanceof Error ? error.message : String(error)}`)
  }
}

function checkArticleCount(count: number) {
  if (count !== englishBookArticleCount)
    console.warn(
      `Число статей ${englishBookSlugs.main} отличается от контрольного числа ${englishBookArticleCount}`,
    )
}

await run(async () => {
  const {
    from,
    'all-free': allFree,
    only,
  } = args(
    {
      from: { type: 'string' },
      'all-free': { type: 'boolean' },
      only: { type: 'string' },
    },
    'pnpm learn:import --from <папка EnglishBook> [--all-free | --only reference]',
  )
  if (!from?.trim()) throw new CliError('Укажите --from <папка EnglishBook>')

  if (only !== undefined && only !== 'reference')
    throw new CliError('Поддерживаемое значение флага — --only reference')
  if (only === 'reference' && allFree)
    throw new CliError('Используйте --only reference без --all-free')

  const source = resolve(invocationDirectory(), from)
  const readError = cliError('Не удалось прочитать EnglishBook.')
  if (only === 'reference') {
    const articles = await loadEnglishBookReference(source).catch(readError)
    const { db, close } = await openDb()
    try {
      const site = await resolveSite(db, undefined)
      const count = await importLearnReference(db, site.id, articles).catch(
        cliError('Не удалось импортировать справочник.'),
      )
      console.log(
        `Сайт «${site.name}», курс ${englishBookSlugs.main}: импортировано статей — ${count}`,
      )
      checkArticleCount(count)
    } finally {
      await close()
    }
    return
  }

  const courses = await loadEnglishBook(source, allFree).catch(readError)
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
      if (slug === englishBookSlugs.main) checkArticleCount(articles)
    }
  } finally {
    await close()
  }
})
